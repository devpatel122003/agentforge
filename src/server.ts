/**
 * Local-only operator console API. Binds to 127.0.0.1, rejects other Host
 * headers (DNS rebinding) and cross-origin POSTs (CSRF). Runs execute against
 * the in-process simulator with a bounded number of concurrent workers.
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { goals } from "./goals.js";
import { variants } from "./portal/server.js";
import { strategies } from "./runner/resolve.js";
import { ApprovalBroker } from "./runner/approvals.js";
import type { RunEvent } from "./runner/events.js";
import {
  ensureRecorded,
  executeRun,
  listRuns,
  makePlanner,
  openEnv,
  readMeta,
  saveRepair,
  type Env,
  type RunMeta,
  type RunSpec,
} from "./app.js";

const here = dirname(fileURLToPath(import.meta.url));
const pub = join(here, "..", "public");

interface Active {
  runId: string;
  spec: RunSpec;
  planner: string;
  status: "queued" | "running" | "done";
  events: RunEvent[];
  clients: Set<ServerResponse>;
  abort: AbortController;
  meta?: RunMeta;
  error?: string;
}

export async function serve(o: { port: number; dataDir: string; workers: number; host?: string }) {
  const env: Env = await openEnv(o.dataDir);
  const broker = new ApprovalBroker();
  const active = new Map<string, Active>();
  const maxWorkers = Math.min(4, Math.max(1, o.workers || 1));
  const queue: Active[] = [];
  let running = 0;
  const host = o.host ?? "127.0.0.1";

  const pump = () => {
    while (running < maxWorkers && queue.length) {
      const a = queue.shift()!;
      if (a.abort.signal.aborted) {
        a.status = "done";
        a.error = "cancelled before start";
        end(a);
        continue;
      }
      running++;
      a.status = "running";
      executeRun(env, a.spec, {
        planner: makePlanner(a.planner, false),
        approver: broker,
        runId: a.runId,
        signal: a.abort.signal,
        onEvent: (e) => {
          a.events.push(e);
          for (const c of a.clients) c.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`);
        },
      })
        .then((m) => (a.meta = m))
        .catch((e) => (a.error = String((e as Error).message)))
        .finally(() => {
          running--;
          a.status = "done";
          end(a);
          pump();
          // keep finished runs briefly for late SSE subscribers
          setTimeout(() => active.delete(a.runId), 10 * 60_000).unref();
        });
    }
  };
  const end = (a: Active) => {
    for (const c of a.clients) {
      c.write(`event: end\ndata: ${JSON.stringify({ meta: a.meta ? brief(a.meta) : undefined, error: a.error })}\n\n`);
      c.end();
    }
    a.clients.clear();
  };

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", "http://x");
      const okHost = new RegExp(`^(127\\.0\\.0\\.1|localhost):${o.port}$`).test(req.headers.host ?? "");
      if (!okHost) return send(res, 421, { error: "local console only" });
      if (req.method === "POST") {
        const origin = req.headers.origin;
        if (origin && !new RegExp(`^http://(127\\.0\\.0\\.1|localhost):${o.port}$`).test(origin))
          return send(res, 403, { error: "cross-origin request refused" });
        if (!(req.headers["content-type"] ?? "").startsWith("application/json"))
          return send(res, 415, { error: "json only" });
      }
      await route(req, res, url);
    } catch (e) {
      send(res, 400, { error: String((e as Error).message) });
    }
  });

  async function route(req: IncomingMessage, res: ServerResponse, url: URL) {
    const p = url.pathname;
    if (req.method === "GET" && (p === "/" || p === "/index.html"))
      return file(res, "index.html", "text/html; charset=utf-8");
    if (req.method === "GET" && p === "/app.js") return file(res, "app.js", "text/javascript; charset=utf-8");
    if (req.method === "GET" && p === "/app.css") return file(res, "app.css", "text/css; charset=utf-8");

    if (req.method === "GET" && p === "/api/config")
      return send(res, 200, {
        variants,
        strategies,
        layouts: [0, 1, 2, 3, 4],
        planners: ["none", "simulated"],
        workers: maxWorkers,
      });
    if (req.method === "GET" && p === "/api/workflows") {
      const saved = env.registry.list();
      return send(res, 200, {
        workflows: saved,
        unrecorded: goals
          .filter((g) => !saved.some((s) => s.id === g.id))
          .map((g) => ({ id: g.id, app: g.app, goal: g.goal })),
      });
    }
    let m = /^\/api\/workflows\/([a-z0-9-]+)$/.exec(p);
    if (req.method === "GET" && m) {
      const versions = env.registry.versions(m[1]).map((v) => env.registry.get(m![1], v));
      return send(res, 200, { versions, recordShots: shotsFor("record-" + m[1]) });
    }
    m = /^\/api\/workflows\/([a-z0-9-]+)\/record$/.exec(p);
    if (req.method === "POST" && m) {
      await ensureRecorded(env, [m[1]]);
      return send(res, 200, { ok: true, versions: env.registry.versions(m[1]) });
    }
    if (req.method === "GET" && p === "/api/runs") {
      const done = listRuns(env.dataDir, 40)
        .filter((r) => !r.result.runId.startsWith("record-"))
        .map(brief);
      const live = [...active.values()]
        .filter((a) => a.status !== "done")
        .map((a) => ({ runId: a.runId, spec: a.spec, status: a.status }));
      return send(res, 200, { live, done, approvals: broker.list() });
    }
    if (req.method === "POST" && p === "/api/runs") {
      const b = JSON.parse(await body(req)) as Partial<RunSpec> & { planner?: string };
      if (!b.workflowId || !env.registry.versions(b.workflowId).length)
        throw new Error("unknown or unrecorded workflow");
      if (!variants.includes(b.variant as never)) throw new Error("bad variant");
      if (!strategies.includes(b.strategy as never)) throw new Error("bad strategy");
      const layout = Number(b.layout);
      if (!Number.isInteger(layout) || layout < 0 || layout > 4) throw new Error("bad layout");
      const planner = b.planner ?? "none";
      if (!["none", "simulated"].includes(planner)) throw new Error("the console only offers no-network planners");
      if (queue.length >= 20) return send(res, 429, { error: "too many queued runs" });
      const a: Active = {
        runId: randomUUID(),
        spec: { workflowId: b.workflowId, version: b.version, variant: b.variant!, layout, strategy: b.strategy! },
        planner,
        status: "queued",
        events: [],
        clients: new Set(),
        abort: new AbortController(),
      };
      active.set(a.runId, a);
      queue.push(a);
      pump();
      return send(res, 202, { runId: a.runId });
    }
    m = /^\/api\/runs\/([\w-]+)$/.exec(p);
    if (req.method === "GET" && m) {
      const a = active.get(m[1]);
      if (a && a.status !== "done") return send(res, 200, { status: a.status, spec: a.spec, events: a.events });
      const meta = readMeta(env.dataDir, m[1]);
      const ev = join(env.dataDir, "runs", m[1], "events.jsonl");
      const events = existsSync(ev)
        ? readFileSync(ev, "utf8")
            .trim()
            .split("\n")
            .filter(Boolean)
            .map((l) => JSON.parse(l))
        : [];
      return send(res, 200, {
        status: "done",
        meta,
        events,
        shots: shotsFor(m[1]),
        recordShots: shotsFor("record-" + meta.spec.workflowId),
      });
    }
    m = /^\/api\/runs\/([\w-]+)\/events$/.exec(p);
    if (req.method === "GET" && m) {
      const a = active.get(m[1]);
      res.writeHead(200, {
        "content-type": "text/event-stream",
        "cache-control": "no-store",
        connection: "keep-alive",
      });
      if (!a) {
        res.write(`event: end\ndata: {}\n\n`);
        return res.end();
      }
      const since = Number(req.headers["last-event-id"] ?? 0);
      for (const e of a.events) if (e.seq > since) res.write(`id: ${e.seq}\ndata: ${JSON.stringify(e)}\n\n`);
      if (a.status === "done") return end({ ...a, clients: new Set([res]) });
      a.clients.add(res);
      req.on("close", () => a.clients.delete(res));
      return;
    }
    m = /^\/api\/runs\/([\w-]+)\/cancel$/.exec(p);
    if (req.method === "POST" && m) {
      const a = active.get(m[1]);
      if (!a || a.status === "done") return send(res, 409, { error: "run is not active" });
      a.abort.abort();
      broker.invalidate(a.runId);
      return send(res, 202, { ok: true });
    }
    m = /^\/api\/runs\/([\w-]+)\/approvals\/([\w-]+)$/.exec(p);
    if (req.method === "POST" && m) {
      const b = JSON.parse(await body(req)) as { approve: boolean; revision: string; target: string; stepKey: string };
      const err = broker.decide({
        approvalId: m[2],
        runId: m[1],
        stepKey: b.stepKey,
        revision: b.revision,
        target: b.target,
        approve: !!b.approve,
        by: "console operator",
      });
      return err ? send(res, 409, { error: err }) : send(res, 200, { ok: true });
    }
    m = /^\/api\/runs\/([\w-]+)\/repair$/.exec(p);
    if (req.method === "POST" && m) {
      const w = saveRepair(env, m[1]);
      return send(res, 200, { id: w.id, version: w.version, parent: w.parent });
    }
    m = /^\/api\/runs\/([\w-]+)\/files\/([\w.-]+\.png)$/.exec(p);
    if (req.method === "GET" && m) {
      const f = join(env.dataDir, "runs", m[1], m[2]);
      if (!existsSync(f)) return send(res, 404, { error: "no such file" });
      const png = readFileSync(f);
      res.writeHead(200, { "content-type": "image/png", "cache-control": "no-store" });
      return res.end(png);
    }
    send(res, 404, { error: "not found" });
  }

  function shotsFor(runId: string): string[] {
    const d = join(env.dataDir, "runs", runId);
    return existsSync(d)
      ? readdirSync(d)
          .filter((f) => f.endsWith(".png"))
          .sort()
      : [];
  }

  await new Promise<void>((r) => server.listen(o.port, host, () => r()));
  const shown = host === "0.0.0.0" ? "127.0.0.1" : host;
  console.log(`AgentForge console: http://${shown}:${o.port}  (local only; Ctrl+C to stop)`);
  const stop = async () => {
    for (const a of active.values()) a.abort.abort();
    server.closeAllConnections();
    server.close();
    await env.close();
    process.exit(0);
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  return { server, stop, env };
}

function brief(m: RunMeta) {
  return {
    runId: m.result.runId,
    spec: m.spec,
    outcome: m.result.outcome,
    reason: m.result.reason,
    stepKey: m.result.stepKey,
    detail: m.result.detail,
    modelCalls: m.result.modelCalls,
    planner: m.result.planner,
    cost: m.result.cost,
    grade: m.grade,
    hasRepair: !!m.result.repair,
    ms: m.result.ms,
    createdAt: m.createdAt,
  };
}
function send(res: ServerResponse, status: number, v: unknown) {
  res.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" });
  res.end(JSON.stringify(v));
}
function file(res: ServerResponse, name: string, type: string) {
  const content = readFileSync(join(pub, name));
  res.writeHead(200, {
    "content-type": type,
    "cache-control": "no-store",
    "content-security-policy":
      "default-src 'self'; img-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'",
  });
  res.end(content);
}
function body(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let b = "";
    req.on("data", (c) => {
      b += c;
      if (b.length > 1e5) req.destroy(new Error("body too large"));
    });
    req.on("end", () => resolve(b || "{}"));
    req.on("error", reject);
  });
}
