// The dashboard's local web server. Read-only and localhost-only (docs/dashboard-safety.md):
// - it listens on a loopback address and refuses to start on any other;
// - it answers GET and HEAD only, for a fixed list of paths;
// - it refuses a request whose Host header isn't localhost or 127.0.0.1 on its own port, so a web
//   page on another site can't reach it through DNS rebinding;
// - it refuses a data request (/api/...) that carries an Origin other than its own, so another
//   site's page can't open the live stream;
// - it sends no CORS headers, so other origins can't read its answers;
// - it never writes a file.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { buildGraph, SOURCES, type Graph, type Source } from "./graph.ts";
import { loadRuns, type Locations } from "./load.ts";
import { buildView, type View } from "./view.ts";

export const PUBLIC_DIR = fileURLToPath(new URL("../../dashboard/public/", import.meta.url));

const STATIC: Record<string, [file: string, type: string]> = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};

const LOOPBACK = new Set(["127.0.0.1", "::1", "localhost"]);

export interface ServerOptions extends Locations {
  port?: number;
  host?: string;
  /** How often the tracking files are read again for changes, in ms. */
  intervalMs?: number;
  /** The clock, for tests. */
  now?: () => Date;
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
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain", "read-only: GET only\n");
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
    if (url.pathname.startsWith("/api/") && !allowedOrigin(req)) return send(res, 403, "text/plain", "forbidden: wrong origin\n");

    const file = STATIC[url.pathname];
    if (file) return send(res, 200, file[1], readFileSync(join(PUBLIC_DIR, file[0]), "utf8"));

    if (url.pathname === "/api/graph") return send(res, 200, "application/json", graphJson(build(parseSource(url.searchParams.get("source")))));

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
