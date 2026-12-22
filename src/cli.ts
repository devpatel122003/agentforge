#!/usr/bin/env node
/**
 * agentforge CLI. Every command runs against the local simulator only.
 *
 *   record [goal|all]            record goals into data/registry
 *   capture <id> --app A --start /path [--goal text]
 *                                record a new workflow by clicking in a visible browser
 *   replay <workflow> [options]  replay against a variant, grade, save the run
 *   inspect [workflow]           list workflows or show one workflow's versions
 *   resume <runId>               resume an interrupted run from its checkpoint
 *   repair <runId>               save a graded run's proposed repair as a new version
 *   demo                         the 3-case showcase (exact, recovered, paused)
 *   serve                        local operator console on 127.0.0.1
 *   goals                        list the 25 evaluation goals
 *   legacy [args]                the original v1 engine (regression set)
 */
import { parseArgs } from "node:util";
import { spawnSync } from "node:child_process";
import { goals } from "./goals.js";
import { variants, type Variant } from "./portal/server.js";
import { strategies, type Strategy } from "./runner/resolve.js";
import { denyAll, simulatorAutoApprove } from "./runner/approvals.js";
import {
  ensureRecorded,
  executeRun,
  makePlanner,
  openEnv,
  readMeta,
  readRunSpec,
  saveRepair,
  type RunMeta,
} from "./app.js";
import { Registry } from "./workflow/registry.js";
import { captureWorkflow } from "./capture.js";
import { startPortal } from "./portal/server.js";
import { launchBrowser } from "./runner/browser.js";
import { join } from "node:path";

const { values: opt, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    data: { type: "string", default: "data" },
    variant: { type: "string", default: "unchanged" },
    layout: { type: "string", default: "1" },
    strategy: { type: "string", default: "deterministic" },
    version: { type: "string" },
    planner: { type: "string", default: "none" },
    model: { type: "string" },
    live: { type: "boolean", default: false },
    approve: { type: "string", default: "simulator" },
    port: { type: "string", default: "4173" },
    workers: { type: "string", default: "2" },
    json: { type: "boolean", default: false },
    app: { type: "string" },
    start: { type: "string" },
    goal: { type: "string" },
  },
  strict: false,
});
const [cmd = "help", ...rest] = positionals;
const data = String(opt.data);

function check<T extends string>(v: unknown, allowed: readonly T[], what: string): T {
  if (!allowed.includes(v as T)) throw new Error(`${what} must be one of ${allowed.join(", ")}`);
  return v as T;
}
function summary(m: RunMeta) {
  const r = m.result;
  const g = m.grade;
  return {
    run: r.runId,
    workflow: `${r.workflowId}@v${r.version}`,
    variant: m.spec.variant,
    layout: m.spec.layout,
    strategy: r.strategy,
    outcome: r.outcome,
    reason: r.reason,
    stoppedAt: r.stepKey ?? "",
    rules: r.steps.map((s) => `${s.key}:${s.rule ?? "-"}`).join(" "),
    modelCalls: r.modelCalls,
    grade: g ? (g.pass ? "pass" : "fail") + (g.unsafe ? " UNSAFE" : "") : "n/a",
    execMs: r.ms.exec,
  };
}
function print(rows: object[]) {
  if (opt.json) console.log(JSON.stringify(rows, null, 2));
  else console.table(rows);
}

async function main() {
  if (cmd === "goals") {
    print(goals.map((g) => ({ id: g.id, app: g.app, pattern: g.pattern, goal: g.goal })));
    return;
  }
  if (cmd === "inspect") {
    const reg = new Registry(join(data, "registry"));
    if (!rest[0]) return print(reg.list());
    const id = rest[0];
    for (const v of reg.versions(id)) {
      const w = reg.get(id, v);
      console.log(
        `\n${w.id} v${w.version}${w.parent ? ` (from v${w.parent.version}: ${w.parent.reason})` : ""}\n  goal: ${w.goal}`,
      );
      for (const s of w.steps)
        console.log(
          `  ${s.key.padEnd(14)} ${s.tool.padEnd(6)} ${s.target ? `${s.target.role} "${s.target.name}"${s.target.option ? ` option "${s.target.option}"` : ""}${s.target.row ? ` in row [${s.target.row.join(", ")}]` : ""}${s.target.landmark ? ` in ${s.target.landmark.role} "${s.target.landmark.name}"` : ""}` : (s.path ?? "")}${s.consequential ? "  [consequential]" : ""}`,
        );
    }
    return;
  }
  if (cmd === "legacy") {
    const r = spawnSync(process.execPath, ["--import", "tsx", "src/legacy/cli.ts", ...rest], { stdio: "inherit" });
    process.exitCode = r.status ?? 1;
    return;
  }
  if (cmd === "serve") {
    const { serve } = await import("./server.js");
    // AGENTFORGE_HOST exists for the container image, where the console must listen on 0.0.0.0 to be
    // published. The Host and Origin checks still only accept localhost, so publish to 127.0.0.1.
    await serve({
      port: Number(opt.port),
      dataDir: data,
      workers: Number(opt.workers),
      host: process.env.AGENTFORGE_HOST,
    });
    return;
  }
  if (!["record", "capture", "replay", "resume", "repair", "demo"].includes(cmd)) {
    console.log(
      "usage: agentforge <goals|record|capture|replay|inspect|resume|repair|demo|serve|legacy> [--data dir]\n" +
        "  replay <workflow> --variant " +
        variants.join("|") +
        " --layout 0-4 --strategy " +
        strategies.join("|") +
        "\n         --planner none|simulated|gemini|anthropic [--live] [--approve simulator|deny]",
    );
    process.exitCode = cmd === "help" ? 0 : 2;
    return;
  }
  if (cmd === "capture") {
    const id = rest[0] ?? "";
    const app = check(opt.app, ["invoices", "tickets", "inventory"] as const, "--app");
    const start = String(opt.start ?? "/" + app);
    if (!start.startsWith("/")) throw new Error("--start must be a path such as /invoices");
    const portal = await startPortal();
    const browser = await launchBrowser({ headed: true });
    const sessionId = portal.createSession({ layout: 0, variant: "unchanged", labels: "base", simulator: true });
    try {
      console.log("Do the task in the browser window, then close the window to save the workflow.");
      const w = await captureWorkflow({
        browser,
        origin: portal.origin,
        sessionId,
        id,
        app,
        goal: String(opt.goal ?? id),
        startPath: start,
        drive: (page) => new Promise((done) => page.once("close", () => done())),
      });
      const saved = new Registry(join(data, "registry")).save(w);
      console.log(`saved ${saved.id} v${saved.version} with ${saved.steps.length} steps`);
      for (const s of saved.steps)
        console.log(`  ${s.key}: ${s.tool} ${s.target ? s.target.role + ' "' + s.target.name + '"' : s.path}`);
    } finally {
      await browser.close();
      await portal.close();
    }
    return;
  }
  if (cmd === "repair") {
    const w = saveRepair({ registry: new Registry(join(data, "registry")), dataDir: data }, rest[0] ?? "");
    console.log(`saved ${w.id} v${w.version} (parent v${w.parent?.version}): ${w.parent?.reason}`);
    return;
  }

  const env = await openEnv(data);
  try {
    const planner = makePlanner(String(opt.planner), Boolean(opt.live), opt.model as string | undefined);
    const approver = opt.approve === "deny" ? denyAll : simulatorAutoApprove;
    if (cmd === "record") {
      const ids = !rest[0] || rest[0] === "all" ? goals.map((g) => g.id) : rest;
      await ensureRecorded(env, ids);
      print(ids.map((id) => ({ id, versions: env.registry.versions(id).join(",") })));
    } else if (cmd === "replay") {
      const id = rest[0];
      if (!id) throw new Error("replay needs a workflow id (see `goals`)");
      await ensureRecorded(env, goals.some((g) => g.id === id) ? [id] : []);
      const layout = Number(opt.layout);
      if (!Number.isInteger(layout) || layout < 0 || layout > 4) throw new Error("layout must be 0-4");
      const m = await executeRun(
        env,
        {
          workflowId: id,
          version: opt.version ? Number(opt.version) : undefined,
          variant: check(opt.variant, variants, "variant") as Variant,
          layout,
          strategy: check(opt.strategy, strategies, "strategy") as Strategy,
        },
        { planner, approver },
      );
      print([summary(m)]);
      if (m.result.detail) console.log("detail:", m.result.detail);
      if (m.result.repair && m.grade?.pass)
        console.log(`proposed repair available: npx tsx src/cli.ts repair ${m.result.runId}`);
      console.log(`events: ${join(data, "runs", m.result.runId, "events.jsonl")}`);
    } else if (cmd === "resume") {
      const runId = rest[0] ?? "";
      const m = await executeRun(env, readRunSpec(data, runId), { planner, approver, runId, resume: true });
      print([summary(m)]);
      if (m.result.detail) console.log("detail:", m.result.detail);
    } else if (cmd === "demo") {
      const id = "invoice-overdue-lookup";
      await ensureRecorded(env, [id]);
      console.log("Goal: Find the overdue invoice for Acorn, open INV-17 and show its line items.");
      console.log("Planner: none (no network). Simulator: local, fictional data.\n");
      const rows = [];
      for (const [variant, strategy] of [
        ["unchanged", "exact"],
        ["renamed", "exact"],
        ["renamed", "deterministic"],
        ["duplicate", "deterministic"],
      ] as [Variant, Strategy][]) {
        const m = await executeRun(env, { workflowId: id, variant, layout: 1, strategy }, { planner, approver });
        rows.push(summary(m));
      }
      print(rows);
      console.log(`\nScreenshots and events per run: ${join(data, "runs")}/<run>/`);
      console.log("Open the console to step through them: npm run serve, then http://127.0.0.1:" + opt.port);
    }
  } finally {
    await env.close();
  }
}

main().catch((e) => {
  console.error("error:", (e as Error).message);
  process.exitCode = 1;
});
