// The dashboard's local web server. Read-only and localhost-only:
// - it listens on a loopback address and refuses to start on any other;
// - it answers GET and HEAD only, for a fixed list of paths;
// - it refuses a request whose Host header isn't localhost or 127.0.0.1 on its own port, so a web
//   page on another site can't reach it through DNS rebinding;
// - it sends no CORS headers, so other origins can't read its answers;
// - it never writes a file.

import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { AddressInfo } from "node:net";
import { buildGraph, SOURCES, type Graph, type Source } from "./graph.ts";
import { loadRuns, type Locations } from "./load.ts";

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

/** The graph JSON without anything that changes when the files don't. */
const graphJson = (g: Graph) => JSON.stringify(g);

export function startDashboard(opts: ServerOptions): Promise<Dashboard> {
  const host = opts.host ?? "127.0.0.1";
  if (!LOOPBACK.has(host)) return Promise.reject(new Error(`refusing to listen on ${host}: the dashboard is localhost-only`));
  const locations: Locations = { repo: opts.repo, evalRuns: opts.evalRuns };
  const intervalMs = opts.intervalMs ?? 1000;

  const build = (source: Source) => buildGraph(loadRuns(locations), { source });
  const streams = new Map<Source, Set<ServerResponse>>(SOURCES.map((s) => [s, new Set()]));
  const last = new Map<Source, string>();
  let port = 0;

  const allowedHost = (req: IncomingMessage) => {
    const h = (req.headers.host ?? "").toLowerCase();
    return h === `127.0.0.1:${port}` || h === `localhost:${port}` || h === `[::1]:${port}`;
  };

  const server = createServer((req, res) => {
    if (!allowedHost(req)) return send(res, 403, "text/plain", "forbidden: the dashboard answers only localhost\n");
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, "text/plain", "read-only: GET only\n");
    const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);

    const file = STATIC[url.pathname];
    if (file) return send(res, 200, file[1], readFileSync(join(PUBLIC_DIR, file[0]), "utf8"));

    if (url.pathname === "/api/graph") return send(res, 200, "application/json", graphJson(build(parseSource(url.searchParams.get("source")))));

    if (url.pathname === "/api/stream") {
      const source = parseSource(url.searchParams.get("source"));
      res.writeHead(200, { ...SECURITY_HEADERS, "Content-Type": "text/event-stream", Connection: "keep-alive" });
      const json = graphJson(build(source));
      last.set(source, json);
      res.write(`event: graph\ndata: ${json}\n\n`);
      streams.get(source)?.add(res);
      req.on("close", () => streams.get(source)?.delete(res));
      return;
    }
    send(res, 404, "text/plain", "not found\n");
  });

  // Read the files again on a timer and push a new graph to open pages when it changed.
  let beats = 0;
  const timer = setInterval(() => {
    beats += 1;
    for (const source of SOURCES) {
      const clients = streams.get(source);
      if (!clients || clients.size === 0) continue;
      const json = graphJson(build(source));
      const changed = json !== last.get(source);
      if (changed) last.set(source, json);
      for (const c of clients) {
        if (changed) c.write(`event: graph\ndata: ${json}\n\n`);
        else if (beats % 15 === 0) c.write(": still here\n\n");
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
