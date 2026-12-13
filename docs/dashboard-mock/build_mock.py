"""Builds the phase 1 static mock of the redesigned dashboard from the saved eval runs.

Usage: python3 -I build_mock.py <evals/runs folder> <evals/results.jsonl> <out.html>
Open out.html#dark for the dark theme, #review to open the review panel.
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
                s = f"The builder started “{plain(t['title'])}” (try {t['attempts']} of 3)." if t else "A builder started."
            if s:
                items.append((x["ts"], r, f"{r['name']}: {s[0].lower() + s[1:] if s.startswith('The ') or s.startswith('A ') else s}"))
    items.sort(key=lambda i: i[0], reverse=True)
    return items[:limit]


# ---------- the page ----------
def today(ts):
    a = time.localtime(datetime.strptime(ts[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp())
    b = time.localtime(datetime.strptime(NOW[:19], "%Y-%m-%dT%H:%M:%S").replace(tzinfo=timezone.utc).timestamp())
    return a.tm_yday == b.tm_yday


runs_today = [r for r in runs if today(r["run"]["started_at"])]
passed_today = [r for r in runs_today if r["status"] == "passed"]
cost_today = sum(r["res"].get("cost_usd") or 0 for r in runs_today)
working = [r for r in runs if not r["run"]["ended_at"]]


def more(text):
    return f'<details class="more"><summary>More</summary><p>{text}</p></details>'


summary = f"""
<section class="summary" aria-label="Summary">
  <div class="tile"><span class="ring s-pass" aria-hidden="true">✓</span><div>
    <p class="tile-k">Is anything broken?</p><p class="tile-v">Nothing is broken.</p>
    <p class="tile-s">One run failed earlier when this Mac slept. Its re-run passed.</p>
    {more(f"“{e(slept['name'])}” broke {local(slept['run']['started_at'], at=True)} when this computer went to sleep. “{e(rerun['name'])}” ran the same task {local(rerun['run']['started_at'], at=True)} and passed.")}</div></div>
  <div class="tile"><span class="ring s-pass" aria-hidden="true">✓</span><div>
    <p class="tile-k">Is anything waiting on me?</p><p class="tile-v">Nothing needs you.</p>
    <p class="tile-s">No questions or approvals are waiting.</p>
    {more(f"The practice run “{e(money['name'])}” stopped with {len(plain_q)} questions, as that practice is meant to. Practice runs never need you; its questions are kept for reference.")}</div></div>
  <div class="tile"><span class="ring s-not" aria-hidden="true">○</span><div>
    <p class="tile-k">What is each agent doing?</p><p class="tile-v">{"Nobody is working." if not working else ""}</p>
    <p class="tile-s">The last run passed {local(newest['run']['ended_at'], at=True)}.</p>
    {more(f"“{e(newest['name'])}”: the team lead, planner, builder and reviewer all finished. It cost ${newest['res']['cost_usd']:.2f} of its $5 cap.")}</div></div>
</section>"""

yday = len(runs) - len(runs_today)
stats = f"""
<section class="stats" aria-label="Today in numbers">
  <div class="stat"><p class="sk">Runs today</p><p class="sv">{len(runs_today)}</p><p class="ss">since midnight · {yday} more yesterday evening</p></div>
  <div class="stat"><p class="sk">Passed today</p><p class="sv">{len(passed_today) / len(runs_today) * 100:.0f}%</p><p class="ss">{len(passed_today)} of {len(runs_today)} runs · 1 failed</p></div>
  <div class="stat"><p class="sk">Cost today</p><p class="sv">${cost_today:.2f}</p><p class="ss">each run capped at $5 · no daily cap set</p></div>
  <div class="stat"><p class="sk">Waiting on you</p><p class="sv">0</p><p class="ss">nothing to answer</p></div>
</section>"""

# Team map: the latest run only. Project -> run -> task -> agent.
r = newest
ag = agent_rows(r)
lead_rows = [a for a in ag.values() if a["type"] in ("orchestrator", "architect")]
task_rows = [(t, [a for a in ag.values() if a["task"] == t["task_id"] and a["type"] in ("implementer", "reviewer")]) for t in r["tasks"]]
COLX, W, H, ROW = [0, 236, 472, 728], [196, 196, 216, 190], 50, 64
nodes, edges, y = [], [], 0


def node(col, yy, st, label, sub, sel=False):
    w, i, c = STATUS[st]
    nodes.append(f'<div class="nd {c}{" sel" if sel else ""}" style="left:{COLX[col]}px;top:{yy}px;width:{W[col]}px" tabindex="0">'
                 f'<span class="ni" aria-hidden="true">{i}</span><span class="nt"><b>{e(label)}</b><small>{e(sub)}</small></span></div>')


def edge(c1, y1, c2, y2):
    x1, x2 = COLX[c1] + W[c1], COLX[c2]
    m = (x1 + x2) / 2
    edges.append(f'<path d="M{x1},{y1 + H / 2} C{m},{y1 + H / 2} {m},{y2 + H / 2} {x2},{y2 + H / 2}"/>')


agent_y = []
for a in lead_rows:
    agent_y.append(("run", None, a, y)); y += ROW
task_y = []
for tk, ags in task_rows:
    ys = []
    for a in ags:
        agent_y.append(("task", tk, a, y)); ys.append(y); y += ROW
    task_y.append((tk, sum(ys) / len(ys) if ys else y))
run_y = (agent_y[0][3] + agent_y[-1][3]) / 2
for kind, tk, a, yy in agent_y:
    node(3, yy, "passed", ROLE[a["type"]], "Passed · finished")
for tk, ty in task_y:
    rv = r["reviews"].get(tk["task_id"], {})
    node(2, ty, "passed", plain(tk["title"]), f"Passed review · try {tk['attempts']} of 3")
    edge(1, run_y, 2, ty)
    for kind, t2, a, yy in agent_y:
        if t2 is tk:
            edge(2, ty, 3, yy)
for kind, tk, a, yy in agent_y:
    if kind == "run":
        edge(1, run_y, 3, yy)
node(1, run_y, r["status"], r["name"], f"Passed · ${r['res']['cost_usd']:.2f}", sel=True)
node(0, run_y, "passed", "Subscriber website", f"{len(runs)} practice runs")
edge(0, run_y, 1, run_y)
map_h = y - ROW + H
team_map = f"""<div class="map" style="height:{map_h}px;width:{COLX[3] + W[3]}px">
<svg width="{COLX[3] + W[3]}" height="{map_h}" aria-hidden="true">{''.join(edges)}</svg>{''.join(nodes)}</div>"""

# Runs by status: one table, grouped by status.
order = {"needs_you": 0, "failed": 1, "stopped": 2, "working": 3, "passed": 4}
rows = ""
for rr in sorted(sorted(runs, key=lambda x: x["run"]["started_at"], reverse=True), key=lambda x: order[x["status"]]):
    c = rr["res"].get("cost_usd")
    note = {"failed": "cut off when this Mac slept · re-run passed", "stopped": "asked 5 questions, as this practice is meant to", "passed": "passed review, try 1 of 3"}[rr["status"]]
    rows += (f'<tr{" class=sel" if rr is newest else ""}><td><b>{e(rr["name"])}</b><small>{note}</small></td><td>{badge(rr["status"], True)}</td>'
             f'<td>{local(rr["run"]["started_at"])}</td>'
             f'<td><span class="cost">${c:.2f}</span><span class="bar"><span style="width:{c / 5 * 100:.0f}%"></span></span></td>'
             f'<td>{rr["res"].get("turns", "not recorded")}</td><td class="chev" aria-hidden="true">›</td></tr>')
# the stats above are for today, but these lists sort in reverse-chronological order within each group
runs_table = f"""<table class="runs"><thead><tr><th>Run</th><th>Status</th><th>Started</th><th>Cost of $5 cap</th><th>Turns of 80</th><th></th></tr></thead><tbody>{rows}</tbody></table>"""

feed = "".join(f'<li><span class="ft">{local(ts).replace("today ", "")}</span><span class="fx">{e(s)}</span></li>' for ts, rr, s in activity(6))

queue = f"""
<section class="card queue" aria-labelledby="q-h">
  <div class="ch"><h2 id="q-h">Needs you</h2><span class="pill">0 waiting</span></div>
  <p class="sub">Questions and approvals from your own runs land here, with an alert.</p>
  <div class="empty"><span class="ring s-pass sm" aria-hidden="true">✓</span>You're all caught up.</div>
  <p class="ref">For reference · from a practice run</p>
  <article class="req">
    <div class="rq"><b>Planner · Format money</b><span>5 questions on how money amounts look</span><small>asked {local(money['run']['ended_at'])} · run ended, no answer needed</small></div>
    <div class="ra"><span class="risk r2" title="How much a wrong answer could hurt"><i></i><i></i><i class="o"></i>Medium risk</span><a class="btn ghost" href="#review">Review</a></div>
  </article>
</section>"""

q_items = "".join(
    f"""<li><p class="qq"><span class="num">{i + 1}</span>{e(q)}</p>
<p class="qa"><span class="lab">Suggested:</span> {e(sugg.replace("The team suggests ", "")[0].upper() + sugg.replace("The team suggests ", "")[1:])}</p>
<p class="qa why">{e(why)}</p></li>"""
    for i, (q, sugg, why) in enumerate(plain_q))
drawer = f"""
<aside class="drawer" aria-labelledby="dr-h">
  <div class="dh"><div><p class="kick">Practice run · Planner · Format money</p><h2 id="dr-h">5 questions on how money amounts look</h2></div><a class="x" href="#" aria-label="Close">✕</a></div>
  <p class="practice">Practice run, kept for reference. It has ended, so nothing is waiting on these answers. In your own runs, this is where you answer.</p>
  <div class="risk-row"><span class="risk r2"><i></i><i></i><i class="o"></i>Medium risk</span><span>A wrong answer changes what subscribers see. Easy to fix until a builder starts.</span></div>
  <dl class="ask">
    <dt>What to do</dt><dd>Answer the 5 questions, or accept all of the suggestions.</dd>
    <dt>Why</dt><dd>The goal didn't say how money should look, so the team asked instead of guessing.</dd>
    <dt>What changes</dt><dd>The planner finishes the plan with your answers. Then a builder writes it and the reviewer checks it.</dd>
    <dt>How to undo</dt><dd>Change your answer here until a builder starts. After that, ask the team for a change.</dd>
  </dl>
  <ol class="qlist">{q_items}</ol>
  <p class="later">In your own runs, answer buttons sit here: accept all, answer one by one, or decline.</p>
</aside><a class="scrim" href="#" aria-label="Close"></a>"""

res = newest["res"]
details = f"""
<section class="card details" aria-labelledby="d-h">
  <p class="kick">Selected run</p>
  <div class="ch"><h2 id="d-h">{e(newest['name'])}</h2>{badge(newest['status'], True)}</div>
  <dl class="facts">
    <dt>Goal</dt><dd>A small helper that keeps a number between a low and a high limit, with tests.</dd>
    <dt>Now</dt><dd>Finished {local(newest['run']['ended_at'], at=True)}.</dd>
    <dt>Last result</dt><dd>Passed review on try 1 of 3. Each task gets 3 tries, then it comes to you.</dd>
  </dl>
  <div class="meters">
    <div><p class="mk">Cost</p><p class="mv">${res['cost_usd']:.2f} <small>of $5 cap</small></p><span class="bar"><span style="width:{res['cost_usd'] / 5 * 100:.0f}%"></span></span></div>
    <div><p class="mk">Turns</p><p class="mv">{res['turns']} <small>of 80</small></p><span class="bar"><span style="width:{res['turns'] / 80 * 100:.0f}%"></span></span></div>
  </div>
  <p class="cap">A turn is one round of work by the team lead. A run stops at 80 turns or $5.</p>
  <details><summary>Technical details: ids, branch, raw log</summary><p>Run id, branch, agent ids and the raw log.</p></details>
</section>"""

CSS = """
:root{--bg:#F5F6F8;--card:#FFFFFF;--line:#E6E8EC;--ink:#14171C;--muted:#5D6573;--soft:#EEF1F4;--edge:#C3C9D2;--accent:#0072B2;
--not:#999999;--work:#0072B2;--pass:#009E73;--fail:#D55E00;--need:#F0E442;--stop:#000000;--stopline:#000000;--shadow:0 1px 2px rgba(16,24,40,.05),0 1px 3px rgba(16,24,40,.06)}
html.dark{--bg:#0F1318;--card:#171C23;--line:#262D37;--ink:#E6EAF0;--muted:#9AA4B2;--soft:#1E242D;--edge:#3A4452;--accent:#56B4E9;--stopline:#E8E8E8;--shadow:none}
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Inter","Segoe UI",Helvetica,Arial,sans-serif;font-size:15px;color:var(--ink);background:var(--bg);-webkit-font-smoothing:antialiased}
a{color:var(--accent)}header{display:flex;align-items:center;gap:20px;padding:22px 40px 0}
h1{font-size:22px;margin:0;font-weight:700;letter-spacing:-.01em}h2{font-size:16px;margin:0;font-weight:650}
.seg{display:flex;background:var(--soft);border-radius:10px;padding:3px}.seg span{padding:6px 14px;border-radius:8px;font-size:14px;color:var(--muted)}.seg .on{background:var(--card);color:var(--ink);font-weight:600;box-shadow:var(--shadow)}
.upd{margin:0 0 0 auto;color:var(--muted);font-size:13.5px}.upd b{color:var(--pass)}
.theme{display:flex;gap:2px;background:var(--soft);border-radius:10px;padding:3px;font-size:13px}.theme span{padding:5px 10px;border-radius:8px;color:var(--muted)}.theme .on{background:var(--card);color:var(--ink);box-shadow:var(--shadow)}
main{padding:26px 40px 40px;max-width:1520px;margin:0 auto}
.note{margin:0 0 22px;color:var(--muted);font-size:14px}
.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:20px}
.tile{display:flex;gap:16px;background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px 24px;box-shadow:var(--shadow)}
.ring{flex:none;display:grid;place-items:center;width:44px;height:44px;border-radius:50%;font-size:22px;font-weight:700}
.ring.sm{width:26px;height:26px;font-size:14px}
.ring.s-pass{background:var(--pass);color:#000}.ring.s-not{border:2.5px solid var(--not);color:var(--not)}
.tile-k{margin:0;color:var(--muted);font-size:13.5px}.tile-v{margin:4px 0 4px;font-size:24px;font-weight:700;letter-spacing:-.01em}.tile-s{margin:0;color:var(--muted);font-size:14.5px}
.more summary{margin-top:8px;font-size:13.5px;color:var(--accent);cursor:pointer;list-style:none}.more p{font-size:14px;margin:6px 0 0}
.stats{display:grid;grid-template-columns:repeat(4,1fr);gap:20px;margin:20px 0}
.stat{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px 24px;box-shadow:var(--shadow)}
.sk{margin:0;font-size:12.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--muted);font-weight:600}.sv{margin:6px 0 2px;font-size:38px;font-weight:700;letter-spacing:-.02em;font-variant-numeric:tabular-nums}.ss{margin:0;font-size:13.5px;color:var(--muted)}
.grid{display:grid;grid-template-columns:minmax(0,1fr) 400px;gap:20px;align-items:start}.col{display:grid;gap:20px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:22px 24px;box-shadow:var(--shadow)}
.ch{display:flex;align-items:center;justify-content:space-between;gap:12px}.sub{margin:4px 0 0;color:var(--muted);font-size:13.5px}
.pill{font-size:12.5px;padding:3px 10px;border-radius:99px;background:var(--soft);color:var(--muted);font-weight:600}
.badge{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:99px;font-size:13px;font-weight:600;white-space:nowrap}.badge.sm{font-size:12.5px;padding:2px 9px}
.s-not.badge{border:1.5px solid var(--not);color:var(--ink)}.s-work.badge{background:var(--work);color:#fff}.s-pass.badge{background:var(--pass);color:#000}
.s-fail.badge{background:var(--fail);color:#000}.s-need.badge{background:var(--need);color:#000}.s-stop.badge{background:var(--stop);color:#fff;box-shadow:0 0 0 1px var(--stopline)}
.legend{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 0}
.mapbox{margin-top:18px;padding:22px;border-radius:12px;background:var(--soft);overflow-x:auto}.colh{display:grid;grid-template-columns:236px 236px 256px 190px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;margin-bottom:10px;font-weight:600}
.map{position:relative}.map svg{position:absolute;inset:0;overflow:visible}.map path{fill:none;stroke:var(--edge);stroke-width:1.5}
.nd{position:absolute;height:50px;display:flex;align-items:center;gap:10px;padding:0 12px;background:var(--card);border:1px solid var(--line);border-left:4px solid var(--c);border-radius:10px;box-shadow:var(--shadow)}
.nd .ni{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--c);color:#000;font-size:12px;font-weight:700;flex:none}
.nd.s-stop .ni,.nd.s-work .ni{color:#fff}.nd .nt{display:flex;flex-direction:column;min-width:0}.nd b{font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.nd small{font-size:12px;color:var(--muted)}
.nd.sel{outline:2px solid var(--accent);outline-offset:2px}
.s-not{--c:var(--not)}.s-work{--c:var(--work)}.s-pass{--c:var(--pass)}.s-fail{--c:var(--fail)}.s-need{--c:var(--need)}.s-stop{--c:var(--stop)}
.maphint{margin:12px 0 0;font-size:13px;color:var(--muted)}
table.runs{width:100%;border-collapse:collapse;margin-top:12px;font-size:14px}.runs th{text-align:left;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;font-weight:600;padding:8px 10px;border-bottom:1px solid var(--line)}
.runs td{padding:11px 10px;border-bottom:1px solid var(--line);vertical-align:middle;white-space:nowrap}.runs td b{display:block;font-weight:600}.runs td small{color:var(--muted);font-size:12.5px}.runs tr.sel td{background:var(--soft)}.runs tr:last-child td{border-bottom:0}
.cost{display:inline-block;width:46px;font-variant-numeric:tabular-nums}.bar{display:inline-block;vertical-align:middle;width:90px;height:6px;border-radius:9px;background:var(--soft);overflow:hidden}.bar span{display:block;height:100%;background:var(--accent);border-radius:9px}
.empty{display:flex;align-items:center;gap:10px;margin:18px 0 6px;padding:14px;border-radius:12px;background:var(--soft);font-weight:600;font-size:14.5px}
.ref{margin:18px 0 8px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;font-weight:600}
.req{display:flex;gap:12px;align-items:center;padding:14px;border:1px solid var(--line);border-radius:12px}
.av{flex:none;display:grid;place-items:center;width:34px;height:34px;border-radius:10px;background:var(--soft);font-size:12px;font-weight:700;color:var(--muted)}
.rq{display:flex;flex-direction:column;min-width:0;flex:1}.rq b{font-size:14px}.rq span{font-size:13.5px}.rq small{font-size:12.5px;color:var(--muted);margin-top:2px}
.ra{display:flex;flex-direction:column;align-items:flex-end;gap:8px}
.risk{white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:2px;font-size:12px;font-weight:600;padding:2px 8px 2px 6px;border:1px solid var(--edge);border-radius:6px;color:var(--ink)}
.risk i{display:inline-block;width:4px;height:10px;border-radius:1px;background:var(--ink)}.risk i.o{background:transparent;box-shadow:inset 0 0 0 1px var(--ink)}.risk i:last-of-type{margin-right:5px}
.btn.ghost{background:transparent;color:var(--accent);box-shadow:inset 0 0 0 1px var(--edge)}html.dark .btn.ghost{color:var(--accent)}
.btn{display:inline-block;padding:6px 16px;border-radius:9px;background:var(--accent);color:#fff;text-decoration:none;font-size:13.5px;font-weight:600}html.dark .btn{color:#000}
.kick{margin:0 0 4px;font-size:12px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em;font-weight:600}
.facts{display:grid;grid-template-columns:96px 1fr;gap:10px 12px;margin:16px 0;font-size:14px}.facts dt{color:var(--muted)}.facts dd{margin:0}
.meters{display:grid;grid-template-columns:1fr 1fr;gap:16px;padding:14px 0;border-top:1px solid var(--line);border-bottom:1px solid var(--line)}
.mk{margin:0;font-size:12.5px;color:var(--muted)}.mv{margin:2px 0 8px;font-size:24px;font-weight:700;font-variant-numeric:tabular-nums}.mv small{font-size:13px;color:var(--muted);font-weight:500}.meters .bar{width:100%}
details summary{cursor:pointer;color:var(--accent);font-size:14px;margin-top:12px}
.feed{list-style:none;margin:10px 0 0;padding:0}.feed li{display:grid;grid-template-columns:72px 1fr;gap:10px;padding:9px 0;border-top:1px solid var(--line);font-size:14px}.feed li:first-child{border-top:0}.ft{color:var(--muted);font-variant-numeric:tabular-nums}
.lane{margin-top:0}.lane p{margin:4px 0 0;color:var(--muted);font-size:14px}
.drawer,.scrim{display:none}html.review .drawer{display:block;position:fixed;top:0;right:0;bottom:0;width:560px;background:var(--card);border-left:1px solid var(--line);padding:28px 32px;overflow:auto;z-index:2;box-shadow:-12px 0 40px rgba(0,0,0,.12)}
html.review .scrim{display:block;position:fixed;inset:0;background:rgba(15,19,24,.35);z-index:1}
.dh{display:flex;justify-content:space-between;gap:16px}.dh h2{font-size:21px;line-height:1.3}.x{text-decoration:none;color:var(--muted);font-size:18px}
.risk-row{display:flex;gap:10px;align-items:center;margin:14px 0;font-size:13.5px;color:var(--muted)}
.ask{display:grid;grid-template-columns:110px 1fr;gap:10px 14px;font-size:14px;margin:0 0 18px;padding:16px;background:var(--soft);border-radius:12px}.ask dt{color:var(--muted)}.ask dd{margin:0}
.qlist{list-style:none;padding:0;margin:0}.qlist li{padding:12px 0;border-top:1px solid var(--line)}
.qq{margin:0 0 4px;font-weight:650;display:flex;gap:10px;align-items:center}.num{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:var(--soft);font-size:12px;flex:none}
.qa{margin:2px 0 0 32px;font-size:14px}.qa.why{color:var(--muted)}.lab{font-weight:600}
.actions{display:flex;gap:8px;margin-top:18px}.actions button{padding:9px 14px;border-radius:9px;border:1px solid var(--line);background:var(--soft);color:var(--muted);font:inherit;font-size:14px}.practice{margin:14px 0 0;padding:10px 14px;border-radius:10px;background:var(--soft);font-size:13.5px}
.cap{margin:10px 0 0;font-size:12.5px;color:var(--muted)}.chev{color:var(--muted);font-size:18px;text-align:right}.runs tr:hover td{background:var(--soft);cursor:pointer}.later{font-size:13px;color:var(--muted);margin:10px 0 0}
"""

page = f"""<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Agent team (mock)</title><style>{CSS}</style>
<script>for(const k of ["dark","review"])if(location.hash.includes(k))document.documentElement.classList.add(k)</script></head><body>
<header><h1>Your agent team</h1>
<div class="seg" role="group" aria-label="Which runs"><span>Your runs (0)</span><span class="on">Practice runs ({len(runs)})</span></div>
<p class="upd"><b>●</b> Live · checked just now · last change {local(newest['run']['ended_at']).replace('today ', '')} · times in {time.strftime("%Z")}</p>
<div class="theme" role="group" aria-label="Theme"><span class="lt">Light</span><span class="dk">Dark</span></div></header>
<main>
<p class="note">You're looking at practice runs: small test tasks the team runs on a separate copy, so your real project isn't changed. The page opens on “Your runs” once you have one.</p>
{summary}{stats}
<div class="grid">
<div class="col">
<section class="card" aria-labelledby="m-h"><div class="ch"><div><h2 id="m-h">Team map</h2><p class="sub">Latest run · {e(newest['name'])} · finished {local(newest['run']['ended_at'], at=True)}</p></div>
<div class="legend">{''.join(badge(k, True) for k in STATUS)}</div></div>
<div class="mapbox"><div class="colh"><span>Project</span><span>Run</span><span>Task</span><span>Agents</span></div>{team_map}</div>
<p class="maphint">To see another run's team, pick it in the list below.</p></section>
<section class="card" aria-labelledby="r-h"><div class="ch"><h2 id="r-h">Runs by status</h2><span class="pill">{len(runs)} practice runs</span></div>{runs_table}</section>
<section class="card lane"><h2>Health checks</h2><p>When you ask the team to check its own setup (an audit), the result shows here. None yet.</p></section>
</div>
<div class="col">{queue}{details}
<section class="card" aria-labelledby="a-h"><h2 id="a-h">Activity</h2><p class="sub">Newest first</p><ul class="feed">{feed}</ul></section></div>
</div></main>{drawer}
<script>const d=document.documentElement.classList.contains("dark");document.querySelector(d?".dk":".lt").classList.add("on")</script>
</body></html>"""
open(OUT, "w").write(page)
print(f"wrote {OUT}: {len(runs)} runs, {len(nodes)} map nodes, {len(runs_today)} today")
