// The dashboard page. It draws the view the server streams (src/dashboard/view.ts): the summary,
// today's numbers, Needs you, the team map of one run, the runs list, details and activity.
// Watch-only: it sends nothing back. No build step, no dependencies. Every value from the team's
// files is set with textContent, never as HTML.

const SVG_NS = "http://www.w3.org/2000/svg";
const STATUS = {
  not_started: ["Not started", "○", "s-not"],
  working: ["Working", "▶", "s-work"],
  passed: ["Passed", "✓", "s-pass"],
  failed: ["Failed", "✕", "s-fail"],
  needs_you: ["Needs you", "!", "s-need"],
  stopped: ["Stopped", "■", "s-stop"],
};
const RISK = {
  low: [1, "Low risk", "Only reads or reports. Nothing changes."],
  medium: [2, "Medium risk", "Changes the code. Easy to change again until it is built and reviewed."],
  high: [3, "High risk", "Deletes, pushes or spends money. Hard or impossible to undo."],
};
const COLX = [0, 236, 472, 728];
const COLW = [196, 196, 216, 190];
const NODE_H = 50;
const ROW = 64;
const STALE_MS = 20000;

const params = new URLSearchParams(location.search);
let source = params.get("source") === "eval" ? "eval" : "interactive";
let view = null;
let selectedRun = null;
let selectedNode = null;
let openItem = null;
let stream = null;
let lastHeard = 0;
let connected = false;
let showAllActivity = false;
const ACTIVITY_SHOWN = 8;
const seenAlerts = new Set(JSON.parse(sessionStorage.getItem("seen-alerts") || "[]"));

// ---------- small helpers ----------

function el(tag, attrs, text) {
  const e = tag.startsWith("svg:") ? document.createElementNS(SVG_NS, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v !== undefined && v !== null) e.setAttribute(k, String(v));
  if (text !== undefined && text !== null) e.textContent = text;
  return e;
}
const $ = (id) => document.getElementById(id);
const clear = (node) => node.replaceChildren();
const money = (v) => (Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`);
const plural = (n, one, many = one + "s") => `${n} ${n === 1 ? one : many}`;
const costPrefix = (c) => (c.partial ? "≥ " : c.estimated ? "≈ " : "");

function badge(status, small) {
  const [word, icon, cls] = STATUS[status] || STATUS.not_started;
  const b = el("span", { class: `badge ${cls}${small ? " sm" : ""}` });
  b.append(el("span", { "aria-hidden": "true" }, icon), document.createTextNode(word));
  return b;
}
function ring(status, extra) {
  const [word, icon, cls] = STATUS[status] || STATUS.not_started;
  return el("span", { class: `ring ${cls}${extra ? " " + extra : ""}`, role: "img", "aria-label": word }, icon);
}
function bar(share, hot) {
  const b = el("span", { class: `bar${hot ? " hot" : ""}`, "aria-hidden": "true" });
  const fill = el("span");
  fill.style.width = `${Math.max(0, Math.min(100, share * 100)).toFixed(0)}%`;
  b.append(fill);
  return b;
}
function riskBadge(level, long) {
  const [n, word] = RISK[level] || RISK.high;
  const r = el("span", { class: "risk", title: "How much a wrong answer could hurt" });
  for (let i = 0; i < 3; i += 1) r.append(el("i", { class: i < n ? "" : "o" }));
  r.append(document.createTextNode(long ? word : word.replace(" risk", " risk")));
  return r;
}

// Local times: "today 10:46 AM", "yesterday 11:50 PM", "Dec 12, 9:05 AM"; recent ones relative.
const dayStart = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
function when(iso, opts = {}) {
  if (!iso) return "not recorded";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "not recorded";
  const now = new Date();
  const ago = (now - d) / 1000;
  if (opts.relative && ago >= 0 && ago < 3600) {
    if (ago < 60) return "just now";
    return `${plural(Math.floor(ago / 60), "minute")} ago`;
  }
  const time = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
  const days = Math.round((dayStart(now) - dayStart(d)) / 86400000);
  if (days === 0) return opts.noToday ? time : `today ${time}`;
  if (days === 1) return `yesterday ${time}`;
  return `${d.toLocaleDateString([], { month: "short", day: "numeric" })}, ${time}`;
}
const tz = () => new Intl.DateTimeFormat([], { timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value || "";

// ---------- connection ----------

function connect() {
  if (stream) stream.close();
  stream = new EventSource(`/api/stream?source=${source}`);
  stream.addEventListener("view", (ev) => {
    lastHeard = Date.now();
    connected = true;
    try {
      view = JSON.parse(ev.data);
    } catch {
      return;
    }
    render();
  });
  stream.addEventListener("checked", () => {
    lastHeard = Date.now();
    connected = true;
    renderLive();
  });
  stream.onopen = () => {
    connected = true;
    renderLive();
  };
  stream.onerror = () => {
    connected = false;
    renderLive();
  };
}

function renderLive() {
  const live = $("live");
  const stale = !connected || Date.now() - lastHeard > STALE_MS;
  clear(live);
  live.classList.toggle("lost", stale);
  live.append(el("span", { class: "dot", "aria-hidden": "true" }, "● "));
  if (!lastHeard) live.append(document.createTextNode("Connecting…"));
  else
    live.append(
      document.createTextNode(
        `${stale ? "Not connected" : "Live"} · checked ${when(new Date(lastHeard).toISOString(), { relative: true })}` +
          (view?.last_change ? ` · last change ${when(view.last_change, { relative: true })}` : "") +
          ` · times in ${tz()}`,
      ),
    );
  const banner = $("banner");
  const lost = lastHeard && stale;
  if (lost) {
    banner.className = "banner";
    banner.textContent = "Lost connection to the team's dashboard server. Retrying… What you see may be out of date.";
    banner.hidden = false;
  } else if (view?.stats.cap_warning) {
    const s = view.stats;
    banner.className = "banner cap";
    banner.textContent = `Today's cost is ${s.cost_today.partial ? "at least " : s.cost_today.estimated ? "about " : ""}${money(s.cost_today.usd)}, ${Math.round((s.cost_today.usd / s.daily_cap) * 100)}% of the ${money(s.daily_cap)} daily cap.`;
    banner.hidden = false;
  } else banner.hidden = true;
}

// ---------- alerts: only Needs you, Broken, and the daily cap warning ----------

function renderAlerts() {
  const alerts = view.alerts || [];
  document.title = alerts.length ? `(${alerts.length}) Your agent team` : "Your agent team";
  for (const a of alerts) {
    if (seenAlerts.has(a.id)) continue;
    seenAlerts.add(a.id);
    const st = a.kind === "needs_you" ? "needs_you" : "failed";
    const t = el("div", { class: `toast ${STATUS[st][2]}`, role: "status" });
    t.append(ring(st, "sm"), el("span", {}, a.text));
    const close = el("button", { type: "button", "aria-label": "Dismiss" }, "✕");
    close.addEventListener("click", () => t.remove());
    t.append(close);
    $("toasts").append(t);
    if ("Notification" in window && Notification.permission === "granted") new Notification("Your agent team", { body: a.text });
  }
  sessionStorage.setItem("seen-alerts", JSON.stringify([...seenAlerts]));
}

// ---------- sections ----------

function renderHeader() {
  for (const b of document.querySelectorAll("[data-source]")) {
    const s = b.dataset.source;
    b.setAttribute("aria-pressed", String(s === source));
    b.textContent = `${s === "eval" ? "Practice runs" : "Your runs"} (${view.counts[s]})`;
  }
  const note = $("note");
  if (source === "eval") note.textContent = "You're looking at practice runs: small test tasks the team runs on a separate copy, so your real project isn't changed. Practice runs never need you.";
  else if (view.counts.interactive === 0) note.textContent = "No runs of your own yet. Start one with the team lead (claude --agent orchestrator) and it shows here as it happens.";
  else note.textContent = "";
}

function renderSummary() {
  const box = $("summary");
  clear(box);
  const cards = [
    ["Is anything broken?", view.summary.broken],
    ["Is anything waiting on me?", view.summary.waiting],
    ["What is each agent doing?", view.summary.working],
  ];
  for (const [k, c] of cards) {
    const tile = el("div", { class: "tile" });
    const body = el("div");
    body.append(el("p", { class: "tile-k" }, k), el("p", { class: "tile-v" }, c.line), el("p", { class: "tile-s" }, c.sentence));
    if (c.more) {
      const d = el("details", { class: "more" });
      d.append(el("summary", {}, "More"), el("p", {}, c.more));
      body.append(d);
    }
    tile.append(ring(c.status), body);
    box.append(tile);
  }
}

function stat(label, value, sub, opts = {}) {
  const s = el("div", { class: `stat${opts.warn ? " warn" : ""}` });
  const v = el("p", { class: "sv" });
  if (opts.prefix) v.append(el("small", {}, opts.prefix));
  v.append(document.createTextNode(value));
  s.append(el("p", { class: "sk" }, label), v, el("p", { class: "ss" }, sub));
  if (opts.share !== undefined) s.append(bar(opts.share, opts.warn));
  return s;
}

function renderStats() {
  const s = view.stats;
  const box = $("stats");
  clear(box);
  const kind = source === "eval" ? "practice runs" : "runs";
  box.append(stat("Runs today", String(s.runs_today), `${kind.replace(/^(\w+) runs$/, (m, w) => (s.runs_today === 1 ? `${w} run` : m))} since midnight${s.runs_earlier ? ` · ${s.runs_earlier} earlier` : ""}`));
  box.append(
    s.finished_today
      ? stat("Passed today", `${Math.round((s.passed_today / s.finished_today) * 100)}%`, `${s.passed_today} of ${plural(s.finished_today, "finished run")} · ${s.failed_today} failed`)
      : stat("Passed today", "–", "no finished runs today yet"),
  );
  const c = s.cost_today;
  box.append(
    c
      ? stat("Cost today", money(c.usd), `of the ${money(s.daily_cap)} daily cap · all runs${s.cost_not_recorded ? ` · ${s.cost_not_recorded} not recorded` : ""}`, {
          prefix: c.partial ? "at least " : c.estimated ? "about " : "",
          share: c.usd / s.daily_cap,
          warn: s.cap_warning,
        })
      : s.cost_not_recorded
        ? stat("Cost today", "–", `of the ${money(s.daily_cap)} daily cap · not recorded yet for ${plural(s.cost_not_recorded, "run")} today`, { share: 0 })
        : stat("Cost today", "$0", `of the ${money(s.daily_cap)} daily cap · no runs today`, { share: 0 }),
  );
  box.append(stat("Waiting on you", String(s.waiting), s.waiting ? "see Needs you" : "nothing to answer"));
}

function queueCard(item, reference) {
  const a = el("article", { class: `req${reference ? "" : " live-item"}` });
  const rq = el("div", { class: "rq" });
  rq.append(el("b", {}, `${item.who} · ${item.run_name}`), el("span", {}, item.title), el("small", {}, `asked ${when(item.asked_at)}${reference ? " · run ended, no answer needed" : ""}`));
  const ra = el("div", { class: "ra" });
  const btn = el("button", { type: "button", class: `btn${reference ? " ghost" : ""}` }, reference ? "View" : "Review");
  btn.addEventListener("click", () => openReview(item));
  ra.append(riskBadge(item.risk), btn);
  a.append(rq, ra);
  return a;
}

function renderQueue() {
  const box = $("queue");
  clear(box);
  $("queue-count").textContent = `${view.inbox.length} waiting`;
  if (view.inbox.length === 0) {
    const e = el("div", { class: "empty" });
    e.append(ring("passed", "sm"), document.createTextNode("You're all caught up."));
    box.append(e);
  }
  for (const item of view.inbox) box.append(queueCard(item, false));
  if (view.reference.length) {
    box.append(el("p", { class: "ref" }, "For reference · from practice runs"));
    for (const item of view.reference) box.append(queueCard(item, true));
  }
}

function openReview(item) {
  openItem = item;
  const d = $("drawer");
  clear(d);
  const head = el("div", { class: "dh" });
  const t = el("div");
  t.append(el("p", { class: "kick" }, `${item.practice ? "Practice run" : "Your run"} · ${item.who} · ${item.run_name}`), el("h2", { id: "drawer-h" }, item.title));
  const x = el("button", { type: "button", class: "x", "aria-label": "Close" }, "✕");
  x.addEventListener("click", closeReview);
  head.append(t, x);
  d.append(head);
  if (item.note) d.append(el("p", { class: "practice" }, item.note));
  const rr = el("div", { class: "risk-row" });
  rr.append(riskBadge(item.risk, true), el("span", {}, (RISK[item.risk] || RISK.high)[2]));
  d.append(rr);
  const dl = el("dl", { class: "ask" });
  for (const [k, v] of [
    [item.practice ? "What it asked for" : "What to do", item.action],
    ["Why", item.why],
    [item.practice ? "What would change" : "What changes", item.what_changes],
    ["How to undo", item.undo],
    ...(item.practice ? [] : [["If you don't", item.if_not]]),
  ]) dl.append(el("dt", {}, k), el("dd", {}, v));
  d.append(dl);
  if (item.questions.length) {
    d.append(el("p", { class: "kick" }, `The ${item.who.toLowerCase()}'s ${plural(item.questions.length, "question")}, in their words`));
    const ol = el("ol", { class: "qlist" });
    for (const q of item.questions) ol.append(el("li", {}, q.text.replace(/`/g, "")));
    d.append(ol);
  }
  d.append(el("p", { class: "later" }, item.practice ? "In your own runs, this is where you'll answer: accept, change, reply or decline." : "Answering from this page comes in the next update. For now, answer the team lead in Claude."));
  d.hidden = false;
  $("scrim").hidden = false;
  x.focus();
}
function closeReview() {
  openItem = null;
  $("drawer").hidden = true;
  $("scrim").hidden = true;
}

/** Places one run's nodes: run-level agents first, then each task with its agents beneath. */
function layout(nodes) {
  const byParent = new Map();
  for (const n of nodes) {
    if (!byParent.has(n.parent)) byParent.set(n.parent, []);
    byParent.get(n.parent).push(n);
  }
  const run = nodes.find((n) => n.col === 1);
  const project = nodes.find((n) => n.col === 0);
  const pos = new Map();
  let row = 0;
  const kids = byParent.get(run?.id) || [];
  for (const a of kids.filter((n) => n.col === 3)) pos.set(a.id, row++ * ROW);
  for (const t of kids.filter((n) => n.col === 2)) {
    const agents = byParent.get(t.id) || [];
    if (agents.length === 0) pos.set(t.id, row++ * ROW);
    else {
      const ys = agents.map((a) => {
        const y = row++ * ROW;
        pos.set(a.id, y);
        return y;
      });
      pos.set(t.id, (ys[0] + ys[ys.length - 1]) / 2);
    }
  }
  const all = [...pos.values()];
  const mid = all.length ? (Math.min(...all) + Math.max(...all)) / 2 : 0;
  if (run) pos.set(run.id, mid);
  if (project) pos.set(project.id, mid);
  return { pos, height: Math.max(row, 1) * ROW - ROW + NODE_H };
}

function renderMap() {
  const box = $("map");
  clear(box);
  const run = view.runs.find((r) => r.id === selectedRun);
  if (!run) {
    $("map-sub").textContent = "";
    box.append(el("p", { class: "plain" }, source === "eval" ? "No practice runs yet." : "No run to show yet. When the team starts a run, its team appears here."));
    return;
  }
  const live = !run.ended_at;
  $("map-sub").textContent = `${live ? "Running now" : run.id === view.selected ? "Latest run" : "Selected run"} · ${run.name} · ${live ? `started ${when(run.started_at)}` : `ended ${when(run.ended_at)}`}`;
  const cols = el("div", { class: "colh", "aria-hidden": "true" });
  for (const c of ["Project", "Run", "Task", "Agents"]) cols.append(el("span", {}, c));
  box.append(cols);
  const { pos, height } = layout(run.map);
  const width = COLX[3] + COLW[3];
  const map = el("div", { class: "map", role: "group", "aria-label": `Team map of ${run.name}` });
  map.style.width = `${width}px`;
  map.style.height = `${height}px`;
  const svg = el("svg:svg", { width, height, "aria-hidden": "true" });
  for (const n of run.map) {
    const p = run.map.find((m) => m.id === n.parent);
    if (!p || !pos.has(n.id) || !pos.has(p.id)) continue;
    const x1 = COLX[p.col] + COLW[p.col];
    const x2 = COLX[n.col];
    const y1 = pos.get(p.id) + NODE_H / 2;
    const y2 = pos.get(n.id) + NODE_H / 2;
    const m = (x1 + x2) / 2;
    svg.append(el("svg:path", { d: `M${x1},${y1} C${m},${y1} ${m},${y2} ${x2},${y2}` }));
  }
  map.append(svg);
  for (const n of run.map) {
    if (!pos.has(n.id)) continue;
    const [word, icon, cls] = STATUS[n.status] || STATUS.not_started;
    const b = el("button", { type: "button", class: `nd ${cls}`, "aria-pressed": String(n.id === selectedNode), "aria-label": `${n.label}: ${n.sub}` });
    b.style.left = `${COLX[n.col]}px`;
    b.style.top = `${pos.get(n.id)}px`;
    b.style.width = `${COLW[n.col]}px`;
    const text = el("span", { class: "nt" });
    text.append(el("b", {}, n.label), el("small", {}, n.sub));
    b.append(el("span", { class: "ni", "aria-hidden": "true", title: word }, icon), text);
    b.title = `${n.label}: ${n.sub}`;
    b.addEventListener("click", () => {
      selectedNode = n.id;
      renderMap();
      renderDetails();
    });
    map.append(b);
  }
  box.append(map);
}

function runsTable(rows, empty) {
  if (rows.length === 0) return el("p", { class: "plain" }, empty);
  const t = el("table", { class: "runs" });
  const head = el("tr");
  for (const h of ["Run", "Status", "Started", "Cost of $5 cap", "Turns of 80", ""]) head.append(el("th", { scope: "col" }, h));
  const thead = el("thead");
  thead.append(head);
  t.append(thead);
  const body = el("tbody");
  for (const r of rows) {
    const tr = el("tr", { tabindex: "0", "aria-selected": String(r.id === selectedRun) });
    const name = el("td");
    name.append(el("b", {}, r.name), el("small", {}, r.reason));
    const cost = el("td", { class: "num" });
    if (r.cost) {
      cost.append(el("span", { class: "cost" }, `${costPrefix(r.cost)}${money(r.cost.usd)}`), bar(r.cost.usd / 5, r.cost.usd > 5));
      if (r.cost.estimated) cost.title = r.cost.partial ? "Finished agents only, so far; the team lead's share is added when it stops" : "Estimated from the team's logs";
    } else cost.textContent = "not recorded";
    const status = el("td");
    status.append(badge(r.status, true));
    tr.append(name, status, el("td", { class: "num" }, when(r.started_at)), cost, el("td", { class: "num" }, r.turns == null ? "not recorded" : String(r.turns)), el("td", { class: "chev", "aria-hidden": "true" }, "›"));
    const pick = () => {
      selectedRun = r.id;
      selectedNode = `run:${r.id}`;
      render();
      $("map").scrollIntoView({ behavior: "smooth", block: "center" });
    };
    tr.addEventListener("click", pick);
    tr.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pick();
      }
    });
    body.append(tr);
  }
  t.append(body);
  return t;
}

function renderRuns() {
  const box = $("runs");
  clear(box);
  $("runs-count").textContent = plural(view.runs.length, source === "eval" ? "practice run" : "run");
  box.append(runsTable(view.runs, source === "eval" ? "No practice runs yet." : "No runs of your own yet."));
  const health = $("health");
  clear(health);
  if (view.health.length === 0) health.append(el("p", { class: "plain" }, "When you ask the team to check its own setup (an audit), the result shows here, apart from product work. None yet."));
  else health.append(runsTable(view.health, ""));
}

function meter(label, value, cap, opts = {}) {
  const box = el("div");
  box.append(el("p", { class: "mk" }, label));
  if (value === null || value === undefined) {
    box.append(el("p", { class: "mv nr" }, "not recorded"));
    return box;
  }
  const v = el("p", { class: "mv" }, opts.text);
  if (cap) v.append(el("small", {}, ` of ${opts.capText}`));
  box.append(v);
  if (cap) box.append(bar(value / cap, value > cap));
  return box;
}

function renderDetails() {
  const box = $("details");
  clear(box);
  const d = view.details[selectedNode];
  if (!d) {
    $("details-kind").textContent = "Details";
    box.append(el("p", { class: "plain", id: "details-h" }, "Click a run or any box on the map to see its details."));
    return;
  }
  $("details-kind").textContent = `Selected ${d.kind}`;
  const head = el("div", { class: "dh" });
  head.append(el("h2", { id: "details-h" }, d.title), badge(d.status, true));
  box.append(head);
  const dl = el("dl", { class: "facts" });
  const rows = [
    ["Goal", d.goal ? d.goal[0].toUpperCase() + d.goal.slice(1) : d.goal],
    ["Now", d.now],
    ["Last result", d.last_result],
  ];
  if (d.review) rows.push(["Review", `Try ${d.review.attempt} of ${d.review.of}: ${d.review.text}. Each task gets ${d.review.of} tries; after a third fail it comes to you.`]);
  if (d.started_at) rows.push(["Started", when(d.started_at)]);
  if (d.ended_at) rows.push(["Ended", when(d.ended_at)]);
  for (const [k, v] of rows) dl.append(el("dt", {}, k), el("dd", {}, v));
  box.append(dl);
  if (d.kind === "run" || d.kind === "agent" || d.kind === "task") {
    const m = el("div", { class: "meters" });
    const c = d.cost;
    m.append(
      meter(c?.estimated ? "Cost (estimated)" : "Cost", c ? c.usd : null, c?.cap, { text: c ? `${costPrefix(c)}${money(c.usd)}` : "", capText: c?.cap ? `${money(c.cap)} cap` : "" }),
    );
    if (d.kind !== "task") m.append(meter("Turns", d.turns ? d.turns.n : null, d.turns?.cap, { text: d.turns ? String(d.turns.n) : "", capText: d.turns?.cap ? String(d.turns.cap) : "" }));
    box.append(m);
    box.append(el("p", { class: "cap" }, "A turn is one round of work: the agent asks the model, then a tool answers. A run stops at 80 turns or $5. ≈ means estimated from the team's logs, which can read a little low. ≥ means only finished agents are counted so far."));
  }
  const tech = el("details", { class: "tech" });
  tech.append(el("summary", {}, "Technical details: ids, branch, raw log"));
  const tdl = el("dl");
  for (const [k, v] of d.technical) tdl.append(el("dt", {}, k), el("dd", {}, v));
  tech.append(tdl);
  if (d.events.length) {
    const ol = el("ol");
    for (const e of d.events) ol.append(el("li", {}, e));
    tech.append(el("p", { class: "mk" }, "Most recent log lines"), ol);
  }
  box.append(tech);
}

function renderActivity() {
  const box = $("activity");
  clear(box);
  if (view.activity.length === 0) {
    box.append(el("li", { class: "more-row" }, "Nothing has happened yet."));
    return;
  }
  const items = showAllActivity ? view.activity : view.activity.slice(0, ACTIVITY_SHOWN);
  for (const a of items) {
    const li = el("li");
    li.append(ring(a.status, "sm"), el("span", { class: "ft" }, when(a.ts, { relative: true, noToday: true })), el("span", {}, a.text));
    box.append(li);
  }
  if (view.activity.length > ACTIVITY_SHOWN) {
    const li = el("li", { class: "more-row" });
    const b = el("button", { type: "button", class: "link-btn" }, showAllActivity ? "Show fewer" : `Show all ${view.activity.length}`);
    b.addEventListener("click", () => {
      showAllActivity = !showAllActivity;
      renderActivity();
    });
    li.append(b);
    box.append(li);
  }
}

function renderLegend() {
  const ul = $("legend");
  clear(ul);
  for (const s of Object.keys(STATUS)) {
    const li = el("li");
    li.append(badge(s, true));
    ul.append(li);
  }
}

function render() {
  if (!view) return;
  if (!view.runs.some((r) => r.id === selectedRun)) {
    selectedRun = view.selected || view.runs[0]?.id || null;
    selectedNode = selectedRun ? `run:${selectedRun}` : null;
  }
  if (selectedNode && !view.details[selectedNode]) selectedNode = selectedRun ? `run:${selectedRun}` : null;
  renderHeader();
  renderSummary();
  renderStats();
  renderQueue();
  renderMap();
  renderRuns();
  renderDetails();
  renderActivity();
  renderAlerts();
  renderLive();
  if (openItem) {
    const again = [...view.inbox, ...view.reference].find((i) => i.id === openItem.id);
    if (again) openReview(again);
    else closeReview();
  }
}

// ---------- controls ----------

function setTheme(t) {
  document.documentElement.classList.toggle("dark", t === "dark");
  for (const b of document.querySelectorAll("[data-theme]")) b.setAttribute("aria-pressed", String(b.dataset.theme === t));
  localStorage.setItem("theme", t);
}

for (const b of document.querySelectorAll("[data-source]"))
  b.addEventListener("click", () => {
    if (b.dataset.source === source) return;
    source = b.dataset.source;
    history.replaceState(null, "", source === "eval" ? "?source=eval" : location.pathname);
    selectedRun = null;
    selectedNode = null;
    closeReview();
    connect();
  });
for (const b of document.querySelectorAll("[data-theme]")) b.addEventListener("click", () => setTheme(b.dataset.theme));
$("scrim").addEventListener("click", closeReview);
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && openItem) closeReview();
});

setTheme(params.get("theme") || localStorage.getItem("theme") || "light");
renderLegend();
connect();
setInterval(renderLive, 5000);
