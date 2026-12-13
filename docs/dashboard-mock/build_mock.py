"""Builds the phase 1 static mock of the redesigned dashboard from the saved eval runs.

Usage: python3 -I build_mock.py <evals/runs folder> <evals/results.jsonl> <out.html>
Throwaway design artifact: not part of the dashboard code. It reads run.json, task-graph.json,
reviews/, logs/ and spec.md / stream.jsonl of the 2026-12-13 runs, and writes one HTML file.
"""
import glob
import html
import json
import os
import sys
import time
from datetime import datetime, timezone

RUNS, RESULTS, OUT = sys.argv[1], sys.argv[2], sys.argv[3]

STATUS = {  # word, icon, css class (docs/dashboard-standards.md section 2)
    "not_started": ("Not started", "○", "s-not"),
    "working": ("Working", "▶", "s-work"),
    "passed": ("Passed", "✓", "s-pass"),
    "failed": ("Failed", "✕", "s-fail"),
    "needs_you": ("Needs you", "!", "s-need"),
    "stopped": ("Stopped", "■", "s-stop"),
}
ROLE = {"orchestrator": "Team lead", "architect": "Planner", "implementer": "Builder", "reviewer": "Reviewer"}
NAMES = {  # plain names for the eval tasks
    "clamp": "Add clamp", "clamp-index": "Add clamp to the index", "money": "Format money",
    "pluralize": "Add pluralize", "slugify-truncate": "Add slugify and truncate",
    "utilization": "Credit utilization", "validate-signup": "Validate signup",
}
e = html.escape


NOW = max(json.load(open(p))["ended_at"] for p in glob.glob(os.path.join(RUNS, "20261213T*", "run.json")))


def local(ts: str, fmt="%-I:%M %p", at=False) -> str:
    """Local time; prefixed with "yesterday" when it's the day before the newest run."""
    dt = datetime.strptime(ts[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    now = datetime.strptime(NOW[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc)
    t, n = time.localtime(dt.timestamp()), time.localtime(now.timestamp())
    day = "today " if t.tm_yday == n.tm_yday else "yesterday "
    return day + ("at " if at else "") + time.strftime(fmt, t)


def plain(title: str) -> str:
    """A task title without test-runner jargon."""
    for a, b in ((" and its node:test tests", ""), (" and node:test tests", ""), (" and node:test", ""), ("node:test ", "")):
        title = title.replace(a, b)
    return title


def fit(s: str, n: int) -> str:
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"


def badge(st: str, small=False) -> str:
    w, i, c = STATUS[st]
    return f'<span class="badge {c}{" sm" if small else ""}"><span class="ic" aria-hidden="true">{i}</span>{w}</span>'


def jl(path):
    out = []
    if os.path.exists(path):
        for line in open(path):
            try:
                out.append(json.loads(line))
            except ValueError:
                pass
    return out


results = {r["run_id"]: r for r in jl(RESULTS) if r.get("run_id")}
runs = []
for d in sorted(glob.glob(os.path.join(RUNS, "20261213T*"))):
    rj = json.load(open(os.path.join(d, "run.json")))
    tg = json.load(open(os.path.join(d, "task-graph.json")))["tasks"]
    reviews = {t["task_id"]: json.load(open(os.path.join(d, "reviews", t["task_id"] + ".json"))) for t in tg if os.path.exists(os.path.join(d, "reviews", t["task_id"] + ".json"))}
    ev = jl(os.path.join(d, "logs", rj["run_id"] + ".jsonl"))
    key = os.path.basename(d).split("Z-", 1)[1]
    res = results.get(rj["run_id"], {})
    stream_result = next((x for x in jl(os.path.join(d, "stream.jsonl")) if x.get("type") == "result"), {})
    spec_first = open(os.path.join(d, "spec.md")).readline().strip() if os.path.exists(os.path.join(d, "spec.md")) else ""
    if tg and all(t["status"] == "completed" for t in tg):
        st = "passed"
    elif spec_first == "Status: DRAFT":
        st = "stopped"  # a practice run that ended to ask: nothing for the owner to do
    else:
        st = "failed"
    runs.append(dict(dir=d, key=key, name=NAMES.get(key, key), run=rj, tasks=tg, reviews=reviews, events=ev, res=res,
                     result_text=stream_result.get("result") or "", spec_first=spec_first, status=st))
runs.sort(key=lambda r: r["run"]["started_at"])
for r in runs:
    same = [x for x in runs if x["key"] == r["key"]]
    if len(same) > 1:
        r["base"], r["n"] = r["name"], same.index(r) + 1
        r["name"] = f"{r['name']} (run {r['n']})"
runs.reverse()

newest = runs[0]
money = next(r for r in runs if r["key"] == "money")
slept = next(r for r in runs if r["status"] == "failed")
rerun = next(r for r in runs if r["key"] == "validate-signup" and r["status"] == "passed")
passed = [r for r in runs if r["status"] == "passed"]

# The planner's open questions, from the money run's draft plan (spec.md, "Risks").
spec = open(os.path.join(money["dir"], "spec.md")).read()
qs = [l[2:] for l in spec.split("## Risks", 1)[1].splitlines() if l.startswith("- Q")]
plain_q = [
    ("Are amounts stored as whole cents or as dollars?", "The team suggests whole cents, so 1999 shows as $19.99.",
     "If the data is really in dollars, every amount shown to subscribers would be 100 times too big."),
    ("US dollars only?", "The team suggests US dollars only, shown like $1,234.56.", "Other currencies would need a separate change later."),
    ("How should negative amounts look?", "The team suggests -$19.99.", "Other styles are ($19.99) or $-19.99."),
    ("What if an amount is bad data?", "The team suggests stopping with an error.", "The other choice is showing a dash so one bad row can't break the page."),
    ("Fractions of a cent?", "The team suggests rejecting them.", "The other choice is rounding them."),
]
assert len(qs) == len(plain_q), "the mock's plain-language questions must match the plan's questions"


def agent_rows(r):
    """One entry per agent: role, status, task, tool calls, first and last time."""
    agents = {}
    for x in r["events"]:
        aid = x.get("agent_id") or "lead"
        a = agents.setdefault(aid, {"type": x.get("agent_type") or "orchestrator", "task": "", "n": 0, "start": x["ts"], "end": x["ts"]})
        a["end"] = x["ts"]
        if x.get("task_id") and not a["task"]:
            a["task"] = x["task_id"]
        if x.get("event") == "PreToolUse":
            a["n"] += 1
    for t in r["tasks"]:
        if t.get("agent_id") in agents:
            agents[t["agent_id"]]["task"] = t["task_id"]
    return agents


def sentence(r, x, tasks):
    """The activity line for one event, or None."""
    role = ROLE.get(x.get("agent_type") or "orchestrator", "An agent")
    t = tasks.get(x.get("task_id") or "")
    title = f"“{plain(t['title'])}”" if t else ""
    ev = x.get("event")
    if ev == "SessionStart" and not x.get("agent_id"):
        return f"The team lead started the run “{r['name']}”."
    if ev == "SubagentStart" and role == "Planner":
        return "The planner started writing the plan."
    if ev == "SubagentStop" and role == "Planner":
        return "The planner finished. The plan is waiting for your answers." if r["spec_first"] == "Status: DRAFT" else "The planner finished the plan, and it's ready to build."
    if ev == "SubagentStop" and role == "Builder":
        return f"The builder finished {title} and sent it to review."
    if ev == "SubagentStart" and role == "Reviewer":
        return f"The reviewer started checking {title}." if title else "The reviewer started checking the work."
    if ev == "SubagentStop" and role == "Reviewer":
        rv = r["reviews"].get(x.get("task_id") or next(iter(r["reviews"]), ""), {})
        ok = rv.get("result") == "pass"
        return f"The reviewer {'passed' if ok else 'failed'} {title or 'the work'} on try {rv.get('attempt', 1)} of 3."
    if ev == "SessionEnd" and not x.get("agent_id"):
        cost = r["res"].get("cost_usd")
        return f"The run ended: {STATUS[r['status']][0].lower()}" + (f", ${cost:.2f} of its $5 cap." if cost is not None else ".")
    return None


def activity(limit=9):
    items = []
    for r in runs[:3]:
        tasks = {t["task_id"]: t for t in r["tasks"]}
        for x in r["events"]:
            s = sentence(r, x, tasks)
            if x.get("event") == "SubagentStart" and x.get("agent_type") == "implementer":
                # The builder's task is known from the task graph (event-log links it once its handoff exists).
                t = next((t for t in r["tasks"] if t.get("agent_id") == x.get("agent_id")), None)
                s = f"A builder started “{plain(t['title'])}” (try {t['attempts']} of 3)." if t else "A builder started."
            if s:
                items.append((x["ts"], r, f"{r['name']}: {s[0].lower() + s[1:] if s.startswith('The ') or s.startswith('A ') else s}"))
    items.sort(key=lambda i: i[0], reverse=True)
    return items[:limit]


# ---------- the page ----------
need_count = 1
q_items = "".join(
    f"""<li class="q"><div class="q-h"><span class="num">{i + 1}</span><strong>{e(q)}</strong></div>
<p class="qa"><span class="lab">Team's suggestion:</span> {e(sugg.replace("The team suggests ", "")[0].upper() + sugg.replace("The team suggests ", "")[1:])}</p><p class="qa"><span class="lab">Why it matters:</span> {e(why)}</p></li>"""
    for i, (q, sugg, why) in enumerate(plain_q)
)
asked = datetime.strptime(money["run"]["ended_at"][:19], "%Y-%m-%dT%H:%M:%S")
waited = round((datetime.strptime(NOW[:19], "%Y-%m-%dT%H:%M:%S") - asked).total_seconds() / 3600)
total_cost = sum(r["res"].get("cost_usd") or 0 for r in runs)

inbox = f"""
<section class="card inbox" aria-labelledby="inbox-h">
  <h2 id="inbox-h"><span class="badge s-need"><span class="ic">!</span>Needs you</span> <span class="count">nothing right now</span></h2>
  <p class="empty">When the team needs an answer, a decision or your help, it shows here, and you get an alert.</p>
  <h3 class="ref">For reference: questions from a practice run (no answer needed)</h3>
  <article class="item">
    <p class="item-title">“{e(money['name'])}”: the planner has {len(plain_q)} questions before the team can build anything</p>
    <p class="meta">Practice run · asked {local(money['run']['ended_at'])} · the run has ended</p>
    <dl class="ask">
      <dt>What to do</dt><dd>Answer the {len(plain_q)} questions below, or accept all of the team's suggestions.</dd>
      <dt>Why</dt><dd>The goal didn't say how money should look. These are choices about what subscribers see, so the team won't guess.</dd>
      <dt>What changes</dt><dd>The planner finishes the plan with your answers, then a builder writes it and the reviewer checks it.</dd>
      <dt>How to undo</dt><dd>Until a builder starts, change your answer here. After that, ask the team for a change.</dd>
      <dt>If you don't</dt><dd>Nothing gets built for this task.</dd>
    </dl>
    <p class="later">In a real run you will answer here with <strong>Approve</strong>, <strong>Change</strong>, <strong>Reply</strong> or <strong>Decline</strong>. Those buttons come in the next update.</p>
    <ol class="qs">{q_items}</ol>
  </article>
</section>"""

all_working = [r for r in runs if r["run"]["ended_at"] == ""]
summary = f"""
<section class="summary" aria-label="Summary">
  <div class="tile t-ok"><span class="big-ic s-pass" aria-hidden="true">✓</span><div><p class="tile-k">Is anything broken?</p>
    <p class="tile-v">Nothing is broken now.</p>
    <p class="tile-s">Earlier, “{e(slept['name'])}” broke {local(slept['run']['started_at'], at=True)} when this computer went to sleep, which cut the team off mid-run. “{e(rerun['name'])}” ran the same task {local(rerun['run']['started_at'], at=True)} and passed.</p></div></div>
  <div class="tile t-ok"><span class="big-ic s-pass" aria-hidden="true">✓</span><div><p class="tile-k">Is anything waiting on me?</p>
    <p class="tile-v">Nothing needs you now.</p>
    <p class="tile-s">The practice run “{e(money['name'])}” stopped with {len(plain_q)} questions. That practice tests whether the team asks instead of guessing. No answer is needed.</p></div></div>
  <div class="tile t-idle"><span class="big-ic s-not" aria-hidden="true">○</span><div><p class="tile-k">What is each agent doing right now?</p>
    <p class="tile-v">{"Nobody is working right now." if not all_working else ""}</p>
    <p class="tile-s">The last run, “{e(newest['name'])}”, finished {local(newest['run']['ended_at'], at=True)} and passed. All 4 of its agents are done. Usage cost of these {len(runs)} practice runs: ${total_cost:.2f}.</p></div></div>
</section>"""

# Team map: project -> runs -> tasks -> agents. Agents shown for the selected run and the newest run.
expand = {money["run"]["run_id"], newest["run"]["run_id"]}
ROW, COLX, H = 46, [0, 160, 330, 552], 38
WIDTHS = [152, 160, 214, 168]
bands = []
nodes, edges, row = [], [], 0


def node(col, y, st, label, sub, sel=False):
    w, i, c = STATUS[st]
    width = WIDTHS[col]
    nodes.append(f'<g class="n {c}{" sel" if sel else ""}" transform="translate({COLX[col]},{y})"><rect width="{width}" height="{H}" rx="7"/>'
                 f'<text class="ni" x="10" y="16">{i}</text><text class="nl" x="26" y="16">{e(fit(label, [19, 20, 29, 20][col]))}</text><text class="ns" x="26" y="31">{e(fit(sub, [24, 25, 33, 25][col]))}</text>'
                 f'<title>{e(label)}: {e(sub)}</title></g>')


def edge(c1, y1, c2, y2):
    x1, x2 = COLX[c1] + WIDTHS[c1], COLX[c2]
    m = (x1 + x2) / 2
    edges.append(f'<path d="M{x1},{y1 + H / 2} C{m},{y1 + H / 2} {m},{y2 + H / 2} {x2},{y2 + H / 2}"/>')


run_ys = []
for r in runs:
    y_run = row * ROW
    kids = []
    if r["run"]["run_id"] in expand:
        ag = agent_rows(r)
        own = [(aid, a) for aid, a in ag.items() if a["type"] in ("orchestrator", "architect")]
        for aid, a in own:
            kids.append(("agent", None, a))
        for t in r["tasks"]:
            kids.append(("task", t, [a for a in ag.values() if a["task"] == t["task_id"] and a["type"] in ("implementer", "reviewer")]))
    else:
        for t in r["tasks"]:
            kids.append(("task", t, None))
    if not kids:
        kids = [("none", None, None)]
    first = row
    n_rows = sum(1 + (max(len(x[2]) - 1, 0) if x[0] == "task" and x[2] else 0) for x in kids)
    y_run = ((first + first + n_rows - 1) / 2) * ROW if r["run"]["run_id"] in expand else first * ROW
    for kind, t, extra in kids:
        if kind == "agent":
            a = extra
            asked = r["status"] == "stopped"
            st = "stopped" if asked else "passed"
            sub = ("stopped to ask" if a["type"] == "orchestrator" else "left 5 questions") if asked else "done"
            node(3, row * ROW, st, ROLE.get(a["type"], a["type"]), sub)
            edge(1, y_run, 3, row * ROW)
            row += 1
        elif kind == "task":
            rv = r["reviews"].get(t["task_id"], {})
            ty = row * ROW
            node(2, ty, "passed" if t["status"] == "completed" else "working", plain(t["title"]),
                 f"passed review · try {t['attempts']} of 3" if rv.get("result") == "pass" else f"try {t['attempts']} of 3")
            edge(1, y_run, 2, ty)
            if extra:
                for a in extra:
                    node(3, row * ROW, "passed", ROLE[a["type"]], "done")
                    edge(2, ty, 3, row * ROW)
                    row += 1
            else:
                row += 1
        else:
            row += 1
    y_mid = y_run
    if r["run"]["run_id"] in expand:
        bands.append(f'<rect class="band" x="{COLX[1] - 8}" y="{first * ROW - 5}" width="{COLX[3] + WIDTHS[3] - COLX[1] + 14}" height="{(row - first) * ROW + 2}" rx="10"/>'
                     f'<text class="bandl" x="{COLX[3] + WIDTHS[3] + 2}" y="{first * ROW + 6}" text-anchor="end"></text>')
    run_ys.append(y_mid)
    cost = r["res"].get("cost_usd")
    sub = {"passed": "passed", "stopped": "stopped to ask", "failed": "broke"}[r["status"]]
    node(1, y_mid, r["status"], r.get("base", r["name"]), (f"run {r['n']} · " if "n" in r else "") + sub + (f" · ${cost:.2f}" if cost is not None else ""), sel=r is money)
    edge(0, 0, 1, y_mid)
node(0, 0, "passed", "Subscriber website", f"{len(runs)} practice runs")
map_h = row * ROW + 4
team_map = f"""<svg class="map" width="{COLX[3] + WIDTHS[3] + 4}" height="{map_h}" role="img" aria-label="Team map">
<g class="bands">{''.join(bands)}</g><g class="edges">{''.join(edges)}</g>{''.join(nodes)}</svg>"""

groups = [("stopped", [money]), ("failed", [slept]), ("passed", passed)]
list_view = "".join(
    f'<div class="lg"><h3>{badge(st)} <span class="count">{len(rs)}{" · its re-run passed" if st == "failed" else ""}</span></h3><p class="lh">Run · started · cost</p><ul>' +
    "".join(f'<li><span class="ln">{e(r["name"])}</span><span class="lt">{local(r["run"]["started_at"])} · ${r["res"].get("cost_usd", 0):.2f}</span></li>' for r in rs) + "</ul></div>"
    for st, rs in groups)

feed = "".join(f'<li><span class="ft">{local(ts)}</span><span class="fx">{e(s)}</span></li>' for ts, r, s in activity())
money_res = money["res"]
details = f"""
<section class="card details" aria-labelledby="d-h">
  <p class="kicker">Details for the highlighted run. Click any box on the map to see its details.</p>
  <h2 id="d-h">“{e(money['name'])}”</h2>
  {badge('stopped')}
  <dl class="facts">
    <dt>Goal</dt><dd>Show money amounts on the subscriber dashboard, from a function called formatMoney.</dd>
    <dt>Doing now</dt><dd>Nothing. The run stopped to ask {len(plain_q)} questions, and has ended.</dd>
    <dt>Last result</dt><dd>The planner wrote a draft plan and stopped to ask rather than guess.</dd>
    <dt>Review</dt><dd>Not reviewed yet: nothing has been built. Each task gets 3 tries to pass review; after a third fail it comes to you.</dd>
    <dt>Cost</dt><dd><div class="meter"><span style="width:{money_res['cost_usd'] / 5 * 100:.0f}%"></span></div>${money_res['cost_usd']:.2f} of this run's $5 cap</dd>
    <dt>Turns</dt><dd><div class="meter"><span style="width:{money_res['turns'] / 80 * 100:.0f}%"></span></div>{money_res['turns']} of the 80 turns a run may take (the limit stops a run that goes on too long)</dd>
    <dt>Started</dt><dd>{local(money['run']['started_at'])}, ended {local(money['run']['ended_at'])}</dd>
  </dl>
  <details><summary>Technical details, for engineers (ids, branch names, raw log)</summary><p>run id, branch, agent ids and raw log lines</p></details>
</section>"""

page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Agent team (mock)</title><style>
:root{{--not:#999999;--work:#0072B2;--pass:#009E73;--fail:#D55E00;--need:#F0E442;--stop:#000000;--ink:#1d1f23;--muted:#5d646d;--line:#d9dde2;--bg:#f6f6f3;
font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Helvetica,Arial,sans-serif;font-size:15px;color:var(--ink);background:var(--bg)}}
*{{box-sizing:border-box}}body{{margin:0}}
header{{display:flex;align-items:center;gap:22px;padding:12px 24px;background:#fff;border-bottom:1px solid var(--line)}}
header h1{{font-size:19px;margin:0}}.seg{{display:flex;border:1px solid var(--line);border-radius:8px;overflow:hidden}}
.seg span{{padding:6px 12px;font-size:14px}}.seg .on{{background:var(--ink);color:#fff}}.upd{{margin-left:auto;color:var(--muted);font-size:14px}}.upd b{{color:var(--pass)}}
.note{{margin:10px 24px 0;color:var(--muted);font-size:14px}}
.summary{{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;padding:14px 24px}}
.tile{{display:flex;gap:16px;background:#fff;border:1px solid var(--line);border-radius:12px;padding:18px 20px;border-left:8px solid var(--not)}}
.t-need{{border-left-color:var(--need);box-shadow:inset 0 0 0 1px #c9bd2b}}.t-ok{{border-left-color:var(--pass)}}
.big-ic{{flex:none;width:46px;height:46px;border-radius:50%;display:grid;place-items:center;font-size:24px;font-weight:700}}
.tile-k{{margin:0;color:var(--muted);font-size:14px}}.tile-v{{margin:2px 0 6px;font-size:24px;font-weight:700;line-height:1.2}}.tile-s{{margin:0;font-size:15px;line-height:1.4}}
.grid{{display:grid;grid-template-columns:390px minmax(0,1fr) 360px;gap:16px;padding:0 24px 24px;align-items:start}}
.card{{background:#fff;border:1px solid var(--line);border-radius:12px;padding:16px 18px}}
h2{{font-size:17px;margin:0 0 10px}}h3{{font-size:14px;margin:12px 0 6px}}.count{{color:var(--muted);font-weight:400;font-size:14px}}
.badge{{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 8px;border-radius:999px;font-size:13px;font-weight:600;border:2px solid transparent}}
.badge .ic{{font-weight:800}}.badge.sm{{font-size:12px}}
.s-not{{background:#fff;color:#3f4349;border-color:var(--not)}}.s-work{{background:var(--work);color:#fff}}.s-pass{{background:var(--pass);color:#000}}
.s-fail{{background:var(--fail);color:#000}}.s-need{{background:var(--need);color:#000}}.s-stop{{background:var(--stop);color:#fff}}
.big-ic.s-not{{border:3px solid var(--not)}}
.item-title{{font-weight:700;font-size:16px;margin:4px 0 2px;line-height:1.35}}.meta{{color:var(--muted);font-size:13px;margin:0 0 10px}}
dl.ask,dl.facts{{display:grid;grid-template-columns:110px 1fr;gap:6px 12px;margin:0 0 12px;font-size:14.5px;line-height:1.4}}dt{{color:var(--muted)}}dd{{margin:0}}
ol.qs{{list-style:none;margin:0;padding:0}}.q{{border-top:1px solid var(--line);padding:10px 0}}.q-h{{display:flex;gap:8px;align-items:center;margin-bottom:6px}}
.num{{width:22px;height:22px;border-radius:50%;background:#eef0f2;display:grid;place-items:center;font-size:12px;font-weight:700}}
.q dl{{display:grid;grid-template-columns:70px 1fr;gap:4px 10px;margin:0;font-size:14px;line-height:1.4}}
.qa{{margin:0 0 3px 30px;font-size:14px;line-height:1.4}}.lab{{font-weight:600}}.empty{{margin:0 0 12px;font-size:14.5px}}.ref{{font-size:13px;color:var(--muted);margin:6px 0 4px;text-transform:uppercase;letter-spacing:.04em}}.why{{color:var(--muted)}}.lh{{margin:0 0 2px;color:var(--muted);font-size:12px}}
.key{{color:var(--muted);font-size:13px;align-self:center}}.hint{{margin:-4px 0 8px;color:var(--muted);font-size:13px}}
.more{{margin:8px 0;color:var(--work);font-weight:600;font-size:14px}}.later{{margin:4px 0 12px;padding:8px 10px;background:#f3f4f6;border-radius:8px;color:var(--muted);font-size:13.5px}}
.mapwrap{{overflow:auto}}.map .edges path{{fill:none;stroke:#b9c0c8;stroke-width:1.4}}
.n rect{{stroke-width:2}}.n .ni{{font-size:13px;font-weight:800}}.n .nl{{font-size:12.5px;font-weight:650}}.n .ns{{font-size:11.5px;fill:#4a5058}}
.n.s-not rect{{fill:#fff;stroke:var(--not)}}.n.s-pass rect{{fill:#e3f4ee;stroke:var(--pass)}}.n.s-fail rect{{fill:#fbe9de;stroke:var(--fail)}}
.n.s-need rect{{fill:var(--need);stroke:#000;stroke-width:1.5}}.band{{fill:#eef2f6;stroke:#c9d2dc;stroke-dasharray:4 3}}.n.s-work rect{{fill:#e1eef7;stroke:var(--work)}}.n.s-stop rect{{fill:#ececec;stroke:var(--stop)}}
.n.sel rect{{stroke-width:4}}.n text{{fill:var(--ink)}}
.cols{{display:grid;grid-template-columns:160px 170px 222px 170px;color:var(--muted);font-size:13px;margin-bottom:6px}}
.lists{{display:grid;grid-template-columns:1fr 1fr;gap:12px 24px}}.lg:last-child{{grid-column:1 / -1}}.lg:last-child ul{{columns:2;column-gap:24px}}.lg ul{{list-style:none;margin:0;padding:0;font-size:14px}}
.lg li{{display:flex;justify-content:space-between;gap:8px;border-top:1px solid #eef0f2;padding:5px 0}}.lt{{color:var(--muted)}}
.feed{{list-style:none;margin:0;padding:0}}.feed li{{display:grid;grid-template-columns:76px 1fr;gap:8px;padding:7px 0;border-top:1px solid #eef0f2;font-size:14.5px;line-height:1.4}}
.ft{{color:var(--muted);font-variant-numeric:tabular-nums}}
.meter{{height:8px;background:#eef0f2;border-radius:4px;margin:4px 0;overflow:hidden}}.meter span{{display:block;height:100%;background:var(--work)}}
.kicker{{margin:0;color:var(--muted);font-size:13px}}details{{margin-top:8px;border-top:1px solid var(--line);padding-top:8px;font-size:14px}}summary{{cursor:pointer;color:var(--work);font-weight:600}}
.lane{{margin-top:16px}}.lane p{{color:var(--muted);margin:4px 0 0;font-size:14px}}
.legend{{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 10px}}
</style></head><body>
<header><h1>Your agent team</h1>
<div class="seg" role="group" aria-label="Which runs"><span>Your runs (0)</span><span class="on">Practice runs ({len(runs)})</span></div>
<p class="upd"><b>●</b> Updates by itself · last change {local(newest['run']['ended_at'])} · times are {time.strftime("%Z")}</p></header>
<p class="note">Showing <strong>practice runs</strong>: small test tasks the team ran since yesterday evening, filed under your Subscriber website project. Runs you start with the team lead in Claude appear under “Your runs”, the default view. You get an alert only when something needs you or breaks.</p>
{summary}
<div class="grid">
{inbox}
<section class="card"><h2>Team map</h2>
<div class="legend"><span class="key">Key:</span>{''.join(badge(k, True) for k in STATUS)}</div>
<p class="hint">“Try 1 of 3”: each task gets 3 tries to pass review, then it comes to you. Team members are shown for the highlighted run and the latest run (shaded); click any run to see its team.</p>
<div class="cols"><span>Project</span><span>Run</span><span>Task</span><span>Agent</span></div>
<div class="mapwrap">{team_map}</div>
<h2 style="margin-top:16px">Runs by status</h2><div class="lists">{list_view}</div>
<div class="lane"><h2>Health checks</h2><p>The team's checks of its own setup and work quality (audits) show here, apart from product work. None yet.</p></div>
</section>
<div>{details}
<section class="card" style="margin-top:16px" aria-labelledby="a-h"><h2 id="a-h">What happened, newest first</h2><ul class="feed">{feed}</ul></section></div>
</div></body></html>"""
open(OUT, "w").write(page)
print(f"wrote {OUT}: {len(runs)} runs, {len(nodes)} map nodes")
