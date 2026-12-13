// The dashboard page: draws the graph the server streams, in two lanes (product, audit),
// as columns project -> run -> task -> agent. No build step, no dependencies. Every value from
// the log files is set with textContent, never as HTML.

const SVG_NS = "http://www.w3.org/2000/svg";
const COL = 270; // column width
const W = 246; // node width
const H = 44; // node height
const ROW = 54; // row height
const STATUSES = ["running", "passed", "failed", "blocked", "pending", "finished"];
const COLUMN = { project: 0, run: 1, task: 2, agent: 3 };

let source = new URLSearchParams(location.search).get("source") === "eval" ? "eval" : "interactive";
let graph = null;
let selected = null;
let stream = null;

function el(tag, attrs, text) {
  const e = tag.startsWith("svg:") ? document.createElementNS(SVG_NS, tag.slice(4)) : document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) e.setAttribute(k, String(v));
  if (text !== undefined) e.textContent = text;
  return e;
}

const fit = (s, n) => (s.length <= n ? s : s.slice(0, n - 1) + "…");

function legend() {
  const ul = document.getElementById("legend");
  for (const s of STATUSES) {
    const li = el("li");
    li.append(el("span", { class: `swatch ${s}` }), document.createTextNode(s));
    ul.append(li);
  }
}

/** Places a lane's nodes: leaves get one row each, a parent sits level with the middle of its children. */
function layout(nodes) {
  const kids = new Map();
  for (const n of nodes) {
    if (n.parent === null) continue;
    if (!kids.has(n.parent)) kids.set(n.parent, []);
    kids.get(n.parent).push(n);
  }
  // A run's own agents (lead, architect) come before its tasks.
  for (const list of kids.values()) list.sort((a, b) => (a.kind === "agent" ? 0 : 1) - (b.kind === "agent" ? 0 : 1));
  const pos = new Map();
  let row = 0;
  const place = (n) => {
    const children = kids.get(n.id) || [];
    let y;
    if (children.length === 0) {
      y = row * ROW;
      row += 1;
    } else {
      const ys = children.map(place);
      // A project sits level with its newest run; others sit in the middle of their children.
      y = n.kind === "project" ? ys[0] : (ys[0] + ys[ys.length - 1]) / 2;
    }
    pos.set(n.id, { x: COLUMN[n.kind] * COL, y });
    return y;
  };
  for (const root of nodes.filter((n) => n.parent === null)) place(root);
  return { pos, rows: row };
}

function drawLane(title, nodes, emptyText) {
  const section = el("section", { class: "lane" });
  section.append(el("h2", {}, title));
  if (nodes.length === 0) {
    section.append(el("p", { class: "empty" }, emptyText));
    return section;
  }
  const cols = el("div", { class: "columns" });
  for (const c of ["Project", "Run", "Task", "Agent"]) cols.append(el("span", {}, c));
  section.append(cols);

  const { pos, rows } = layout(nodes);
  const svg = el("svg:svg", { width: 3 * COL + W + 4, height: rows * ROW + 4, role: "list" });
  for (const n of nodes) {
    if (n.parent === null || !pos.has(n.parent)) continue;
    const a = pos.get(n.parent);
    const b = pos.get(n.id);
    const x1 = a.x + W;
    const y1 = a.y + H / 2 + 2;
    const x2 = b.x;
    const y2 = b.y + H / 2 + 2;
    const mid = (x1 + x2) / 2;
    svg.append(el("svg:path", { class: "edge", d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}` }));
  }
  for (const n of nodes) {
    const p = pos.get(n.id);
    const g = el("svg:g", {
      class: `node ${n.status}${n.id === selected ? " selected" : ""}`,
      transform: `translate(${p.x + 2},${p.y + 2})`,
      tabindex: 0,
      role: "listitem",
      "data-id": n.id,
    });
    g.append(el("svg:title", {}, `${n.kind}: ${n.label} (${n.status})`));
    g.append(el("svg:rect", { width: W, height: H }));
    g.append(el("svg:text", { class: "label", x: 10, y: 18 }, fit(n.label, 32)));
    g.append(el("svg:text", { class: "sub", x: 10, y: 35 }, fit(n.sublabel, 40)));
    const choose = () => {
      selected = n.id;
      render();
    };
    g.addEventListener("click", choose);
    g.addEventListener("keydown", (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        choose();
      }
    });
    svg.append(g);
  }
  section.append(svg);
  return section;
}

function renderDetails() {
  const panel = document.getElementById("details");
  panel.replaceChildren();
  const n = graph && selected ? graph.nodes.find((x) => x.id === selected) : null;
  if (!n) {
    panel.append(el("p", { class: "hint" }, selected ? "That node is not in this view." : "Click a node to see its details."));
    return;
  }
  panel.append(el("p", { class: "kind" }, n.kind), el("h2", {}, n.label), el("span", { class: `badge ${n.status}` }, n.status));
  const dl = el("dl");
  for (const [k, v] of n.fields) dl.append(el("dt", {}, k), el("dd", {}, v));
  panel.append(dl);
  panel.append(el("h3", {}, `Recent events (${n.events.length})`));
  if (n.events.length === 0) {
    panel.append(el("p", { class: "hint" }, "No events logged for this node."));
    return;
  }
  const ol = el("ol");
  for (const e of [...n.events].reverse()) {
    const li = el("li");
    li.append(el("span", { class: "t" }, e.ts.slice(11, 19)), document.createTextNode(`${e.event} · ${e.agent}${e.tool ? ` · ${e.tool}` : ""}`));
    if (e.detail) li.append(el("span", { class: "d" }, e.detail));
    ol.append(li);
  }
  panel.append(ol);
}

function render() {
  const lanes = document.getElementById("lanes");
  lanes.replaceChildren();
  if (!graph) return;
  const product = graph.nodes.filter((n) => n.lane === "product");
  const audit = graph.nodes.filter((n) => n.lane === "audit");
  const none =
    source === "interactive"
      ? "No interactive runs recorded yet. Start one with: claude --agent orchestrator"
      : "No eval runs with run tracking yet. Start one with: evals/run.sh <task>";
  lanes.append(drawLane("Product work", product, none));
  lanes.append(
    drawLane(
      "Audit lane (/audit-team, /slop-report)",
      audit,
      source === "interactive" ? "No audit runs recorded yet." : "Audit runs are interactive: switch to Interactive to see them.",
    ),
  );
  renderDetails();
}

function connect() {
  if (stream) stream.close();
  const conn = document.getElementById("conn");
  conn.className = "conn";
  conn.textContent = "connecting…";
  stream = new EventSource(`/api/stream?source=${source}`);
  stream.addEventListener("graph", (e) => {
    graph = JSON.parse(e.data);
    conn.className = "conn live";
    conn.textContent = `live · updated ${new Date().toLocaleTimeString()}`;
    render();
  });
  stream.onerror = () => {
    conn.className = "conn down";
    conn.textContent = "disconnected, retrying…";
  };
}

function setSource(s) {
  source = s;
  const url = new URL(location.href);
  if (s === "interactive") url.searchParams.delete("source");
  else url.searchParams.set("source", s);
  history.replaceState(null, "", url);
  graph = null;
  render();
  connect();
}

legend();
for (const input of document.querySelectorAll('input[name="source"]')) {
  input.checked = input.value === source;
  input.addEventListener("change", () => setSource(input.value));
}
connect();
