// The dashboard's local web server, localhost-only (docs/dashboard-safety.md):
// - it listens on a loopback address and refuses to start on any other;
// - it answers GET and HEAD for a fixed list of paths, and POST only for /api/reply, /api/stop and /api/direction
//   (talk-back, src/dashboard/talkback.ts). A POST needs this server's own Origin, a JSON body and
//   the secret token: a random value the server makes at start, writes to a file only the owner
//   can read (mode 0600, outside the repo) and puts in the page. With watchOnly, every POST is
//   refused and the page has no controls;
// - it refuses a request whose Host header isn't localhost or 127.0.0.1 on its own port, so a web
//   page on another site can't reach it through DNS rebinding;
// - it refuses a data request (/api/...) that carries an Origin other than its own, so another
//   site's page can't open the live stream;
// - it sends no CORS headers, so other origins can't read its answers;
// - its only writes are the token file and, through talkback.ts, message.sh appending one event.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { buildGraph, SOURCES, type Graph, type Source } from "./graph.ts";
import { loadRuns, type Locations } from "./load.ts";
import { buildHistory, buildView, type View } from "./view.ts";
import { createTalkback, type Outcome, type TalkbackOptions } from "./talkback.ts";

/** The only paths that take a POST (docs/dashboard-safety.md). */
const POSTS = ["/api/reply", "/api/stop", "/api/direction"];

export const PUBLIC_DIR = fileURLToPath(new URL("../../dashboard/public/", import.meta.url));

const STATIC: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
  "/history": ["history.html", "text/html; charset=utf-8"],
  "/history.js": ["history.js", "text/javascript; charset=utf-8"],
};

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export interface ServerOptions extends Locations {
  port?: number;
  host?: string;
  /** How often the tracking files are read again for changes, in ms. */
  intervalMs?: number;
  /** The clock, for tests. */
  now?: () => Date;
  /** Talk-back off: the page only watches, and every POST is refused. */
  watchOnly?: boolean;
  /** Where the secret token is written. Default: ~/.agent-dashboard/token. */
  tokenFile?: string;
  /** Test doubles for the writer, the signal and ps. */
  talkback?: Pick<TalkbackOptions, "messageSh" | "kill" | "ps">;
}

export const DEFAULT_TOKEN_FILE = join(homedir(), ".agent-dashboard", "token");
const MAX_BODY = 32 * 1024;

/** A new random token for this server's lifetime, in a file only the owner can read. */
function makeToken(file: string): string {
  const token = randomBytes(32).toString("hex");
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, token + "\n", { mode: 0o600 });
  chmodSync(file, 0o600);
  return token;
}

function readBody(req: IncomingMessage): Promise<string | null> {
  return new Promise((done) => {
    let size = 0;
    const parts: Buffer[] = [];
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        done(null);
        req.destroy();
      } else parts.push(c);
    });
    req.on("end", () => done(Buffer.concat(parts).toString("utf8")));
    req.on("error", () => done(null));
  });
}

export interface Dashboard {
  server: Server;
  url: string;
  close: () => Promise<void>;
}

const SECURITY_HEADERS = {
  "Content-Security-Policy": "default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self'; frame-ancestors 'none'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Cache-Control": "no-store",
};

function send(res: ServerResponse, status: number, type: string, body: string): void {
  res.writeHead(status, { ...SECURITY_HEADERS, "Content-Type": type });
  res.end(body);
}

const parseSource = (v: string | null): Source => (v === "eval" ? "eval" : "interactive");

const graphJson = (g: Graph) => JSON.stringify(g);

/** The view JSON, and the same without its build time, to tell whether anything changed. */
function viewJson(v: View): { json: string; key: string } {
  return { json: JSON.stringify(v), key: JSON.stringify({ ...v, generated_at: "" }) };
}

export function startDashboard(opts: ServerOptions): Promise<Dashboard> {
  const host = opts.host ?? "127.0.0.1";
  if (!LOOPBACK.has(host)) return Promise.reject(new Error(`refusing to listen on ${host}: the dashboard is localhost-only`));
  const locations: Locations = { repo: opts.repo, evalRuns: opts.evalRuns };
  const intervalMs = opts.intervalMs ?? 1000;

  const now = opts.now ?? (() => new Date());
  const watchOnly = opts.watchOnly ?? false;
  const token = watchOnly ? "" : makeToken(opts.tokenFile ?? DEFAULT_TOKEN_FILE);
  const talkback = createTalkback({ ...locations, ...opts.talkback });
  // One decision at a time, so two clicks can't both pass the checks before either is recorded.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(f: () => Promise<T>): Promise<T> => {
    const next = queue.then(f, f);
    queue = next.catch(() => undefined);
    return next;
  };
  const tokenOk = (req: IncomingMessage) => {
    const got = Buffer.from(String(req.headers["x-dashboard-token"] ?? ""));
    const want = Buffer.from(token);
    return token !== "" && got.length === want.length && timingSafeEqual(got, want);
  };
  const page = () =>
    readFileSync(join(PUBLIC_DIR, "index.html"), "utf8")
      .replace('<meta name="dashboard-token" content="">', `<meta name="dashboard-token" content="${token}">`)
      .replace('<meta name="dashboard-talkback" content="">', `<meta name="dashboard-talkback" content="${watchOnly ? "off" : "on"}">`);
  const build = (source: Source) => buildGraph(loadRuns(locations), { source });
  const view = (source: Source) => viewJson(buildView(loadRuns(locations), { source, now: now() }));
  const streams = new Map<Source, Set<ServerResponse>>(SOURCES.map((s) => [s, new Set()]));
  const last = new Map<Source, string>();
  let port = 0;

  const allowedHost = (req: IncomingMessage) => {
    const h = (req.headers.host ?? "").toLowerCase();
    return h === `127.0.0.1:${port}` || h === `localhost:${port}` || h === `[::1]:${port}`;
  };
  // A browser sends Origin on cross-origin requests and on EventSource. Absent is fine (curl,
  // same-origin GET); present, it must be this server.
  const allowedOrigin = (req: IncomingMessage) => {
    const o = req.headers.origin;
    if (o === undefined) return true;
    return o === `http://127.0.0.1:${port}` || o === `http://localhost:${port}` || o === `http://[::1]:${port}`;
  };

  const server = createServer((req, res) => {
    if (!allowedHost(req)) return send(res, 403, "text/plain", "forbidden: the dashboard answers only localhost\n");
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (req.method === "POST" && POSTS.includes(url.pathname)) return void post(req, res, url.pathname);
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain", "GET, or POST to /api/reply, /api/stop and /api/direction only\n");
    if (url.pathname.startsWith("/api/") && !allowedOrigin(req)) return send(res, 403, "text/plain", "forbidden: wrong origin\n");

    if (url.pathname === "/") return send(res, 200, STATIC["/"][1], page());
    const file = STATIC[url.pathname];
    if (file) return send(res, 200, file[1], readFileSync(join(PUBLIC_DIR, file[0]), "utf8"));

    if (url.pathname === "/api/graph") return send(res, 200, "application/json", graphJson(build(parseSource(url.searchParams.get("source")))));

    // The history page's data: read-only, your own runs only (dashboard/MESSAGES.md, "The history page").
    if (url.pathname === "/api/history") return send(res, 200, "application/json", JSON.stringify(buildHistory(loadRuns(locations))));

    if (url.pathname === "/api/view") return send(res, 200, "application/json", view(parseSource(url.searchParams.get("source"))).json);

    if (url.pathname === "/api/stream") {
      const source = parseSource(url.searchParams.get("source"));
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": "text/event-stream", Connection: "keep-alive" });
      const v = view(source);
      last.set(source, v.key);
      res.write(`event: view\ndata: ${v.json}\n\n`);
      streams.get(source)?.add(res);
      req.on("close", () => streams.get(source)?.delete(res));
      return;
    }
    send(res, 404, "text/plain", "not found\n");
  });

  const json = (res: ServerResponse, o: Outcome) => send(res, o.status, "application/json", JSON.stringify(o.body));
  async function post(req: IncomingMessage, res: ServerResponse, path: string): Promise<void> {
    // Rule 3: a POST must carry this server's own Origin; a missing one is refused too.
    const o = req.headers.origin;
    if (o !== `http://127.0.0.1:${port}` && o !== `http://localhost:${port}` && o !== `http://[::1]:${port}`) return json(res, { status: 403, body: { ok: false, error: "forbidden: wrong or missing origin" } });
    if (watchOnly) return json(res, { status: 403, body: { ok: false, error: "talk-back is off: this dashboard only watches" } });
    if (!tokenOk(req)) return json(res, { status: 403, body: { ok: false, error: "forbidden: missing or wrong token" } });
    if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) return json(res, { status: 415, body: { ok: false, error: "send JSON" } });
    const raw = await readBody(req);
    if (raw === null) return json(res, { status: 413, body: { ok: false, error: "too large" } });
    let input: unknown;
    try {
      input = JSON.parse(raw);
    } catch {
      return json(res, { status: 400, body: { ok: false, error: "not JSON" } });
    }
    if (typeof input !== "object" || input === null || Array.isArray(input)) return json(res, { status: 400, body: { ok: false, error: "send a JSON object" } });
    const body = input as Record<string, unknown>;
    const out = await serial(() => (path === "/api/reply" ? talkback.reply(body) : path === "/api/stop" ? talkback.stop(body) : talkback.direction(body)));
    json(res, out);
    // Push the new state to open pages now, not at the next tick.
    for (const source of SOURCES) last.delete(source);
  }

  // Read the files again on a timer. Push a new view to open pages when something changed, and a
  // "checked" beat every 5 ticks otherwise, so the page can show when it last heard from the server.
  let beats = 0;
  const timer = setInterval(() => {
    beats += 1;
    for (const source of SOURCES) {
      const clients = streams.get(source);
      if (!clients || clients.size === 0) continue;
      const v = view(source);
      const changed = v.key !== last.get(source);
      if (changed) last.set(source, v.key);
      for (const c of clients) {
        if (changed) c.write(`event: view\ndata: ${v.json}\n\n`);
        else if (beats % 5 === 0) c.write(`event: checked\ndata: ${JSON.stringify({ at: now().toISOString() })}\n\n`);
      }
    }
  }, intervalMs);
  timer.unref();

  return new Promise((resolveStart, rejectStart) => {
    server.once("error", rejectStart);
    server.listen(opts.port ?? 4317, host, () => {
      port = (server.address() as AddressInfo).port;
      const shown = host === "::1" ? "[::1]" : host;
      resolveStart({
        server,
        url: `http://${shown}:${port}/`,
        close: () =>
          new Promise((done) => {
            clearInterval(timer);
            for (const set of streams.values()) for (const c of set) c.end();
            server.close(() => done());
          }),
      });
    });
  });
}
