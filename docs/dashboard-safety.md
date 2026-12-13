# Dashboard safety plan

Status: built in phase 3. Every rule's test is in `test/talkback.test.ts` (rules 3 to 9), `test/dashboard.test.ts` (1, 2 and 10) and `test/settings.test.ts`.

The dashboard runs on the owner's Mac mini and, from phase 3, can change what the team does. These rules keep it reachable only from that Mac, keep every change on the record, and keep page input from ever becoming a command. Each rule has a test that must fail when the rule is broken.

| # | Rule | How | Test (must be rejected) |
|---|---|---|---|
| 1 | **Listen on 127.0.0.1 only** | The server binds `127.0.0.1`, and refuses to start on any other address. This is in place today (PR #32). | Starting with host `0.0.0.0` fails. |
| 2 | **Check the Host header on every request** | Allowlist: `127.0.0.1:<port>`, `localhost:<port>`, `[::1]:<port>`. Anything else gets 403. This blocks DNS rebinding, where a website points its own name at 127.0.0.1. In place today. | `Host: evil.example` → 403 |
| 3 | **Check Origin on anything that changes state or streams** | Every POST and the event stream need `Origin` equal to `http://127.0.0.1:<port>` or `http://localhost:<port>`. A missing or different Origin gets 403. The docs' own channel example warns that "a web page open in a browser on the same machine" can reach a 127.0.0.1 handler. | POST with `Origin: https://evil.example` → 403; POST with no Origin → 403; stream with a foreign Origin → 403 |
| 4 | **A secret on every state change** (approved by the owner, 2026-12-13) | The server writes a random token to a file only the owner can read (mode 0600, outside the repo) and serves it inside the page. Each POST carries it in a header, so another site's form can't send one. | POST without the token, or with a wrong one → 403 |
| 5 | **Write only through one append-only path** | The server's only write is `message.sh` appending one event to `orchestration/messages/<run_id>.jsonl`. It doesn't open, edit, rename or delete any other file. The run id is checked against `^\d{8}T\d{6}Z-[0-9a-f]{6}$`, and must be a run that exists. | A run id with `../`, or one that doesn't exist → 400. A test hashes the whole repo before and after a session: only that log may change, and only by growing. |
| 6 | **Never run a shell command built from page input** | The server starts `message.sh` with Node's `execFile` and a fixed argument list, with no shell. The owner's text goes in as JSON on standard input, never as an argument or in a command string. | A reply of `"; rm -rf ~ #`, `$(touch /tmp/x)` or backticks is stored as text, and the test checks that no file was created |
| 7 | **Stop only a process the run recorded itself** | Stop reads `pid`, `pid_started` and `pid_command` from that run's `run.json` (written by the SessionStart hook). It sends SIGINT only when the run hasn't ended, `ps` still shows that start time, and the command is `claude`. The page never sends a pid. | A stop for an ended run, a reused pid (start time differs), a non-claude process, or a request that names a pid → refused, with no signal sent |
| 8 | **Only valid, current decisions reach the team** | Replies to expired or changed requests are refused, as `dashboard/MESSAGES.md` rules 3 and 4 say. | A reply under an old `task_state` or an old `body_hash` → 409, and never delivered |
| 9 | **Everything on the record first** | The decision is appended to the log before it is delivered or a stop is sent. The response says what was recorded. | Delivery that finds no logged event does nothing |
| 10 | **Untrusted text stays text** | Agent and log text is inserted with `textContent` only. A strict Content-Security-Policy (`default-src 'self'`) blocks inline scripts. In place today. | A log line containing `<script>` shows as literal text |

## Also

- **No remote access.** Tunnels, port forwarding and phone access are out of scope. Any of them would need real login and TLS, and would be a separate decision.
- **Confirmation for anything with an effect:** stop, decline, and approving a review. The dialog names the run, the task and the effect, in the owner's words.
- **Turning it off:** `npm run dashboard -- --watch-only` turns talk-back off: no token is written, the page shows no controls, and every POST gets 403.
- **Only your own runs:** answers and stops are accepted only for your current interactive run (`source` `interactive`). Practice runs stay watch-only.
- **Messages (phase 4):** a `direction` goes only to your open run's team lead, or to an agent the event log shows as working now. The server checks this when the message arrives and never takes an agent id the log doesn't show. It passes through rules 3 to 9 like an answer: Origin, token, one append-only writer, no shell, record first, and 4000 characters at most. Its tests are listed with each rule in phase 4's PRs.
- **Only the owner writes as the owner (phase 4, PR 4):** no agent can record an owner message type, and no team event can claim `from` the owner. See `dashboard/MESSAGES.md`, "Receipts". Tests: `test/hooks.test.ts` (all four agents, 20 ways of writing the command) and `test/talkback.test.ts` (`from`).
- **The token** is in `~/.agent-dashboard/token` (folder 0700, file 0600), new each time the server starts.
