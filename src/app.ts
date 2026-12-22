/** Shared wiring for the CLI and the local server. */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Browser } from "playwright";
import { goals, type Goal } from "./goals.js";
import { startPortal, type Portal, type Variant } from "./portal/server.js";
import { launchBrowser } from "./runner/browser.js";
import { Registry } from "./workflow/registry.js";
import { recordGoal } from "./recorder.js";
import { runWorkflow, type RunOptions, type RunResult } from "./runner/runner.js";
import type { Strategy } from "./runner/resolve.js";
import type { Approver } from "./runner/approvals.js";
import { simulatedPlanner, noPlanner } from "./planner/providers.js";
import { anthropicPlanner } from "./planner/anthropic.js";
import type { Planner } from "./planner/types.js";
import { fetchState, grade, type Grade } from "./grader.js";
import type { RunEvent } from "./runner/events.js";

export interface Env {
  dataDir: string;
  portal: Portal;
  browser: Browser;
  registry: Registry;
  close(): Promise<void>;
}

export async function openEnv(dataDir = "data"): Promise<Env> {
  mkdirSync(join(dataDir, "runs"), { recursive: true });
  const portal = await startPortal();
  let browser: Browser;
  try {
    browser = await launchBrowser();
  } catch (e) {
    await portal.close();
    throw e;
  }
  const registry = new Registry(join(dataDir, "registry"));
  return {
    dataDir,
    portal,
    browser,
    registry,
    async close() {
      await browser.close().catch(() => {});
      await portal.close();
    },
  };
}

export function goalById(id: string): Goal {
  const g = goals.find((x) => x.id === id);
  if (!g) throw new Error("unknown goal " + id + ". Known: " + goals.map((x) => x.id).join(", "));
  return g;
}

export async function ensureRecorded(env: Env, ids: string[]) {
  for (const id of ids)
    if (!env.registry.versions(id).length)
      await recordGoal(goalById(id), {
        browser: env.browser,
        portal: env.portal,
        registry: env.registry,
        dir: join(env.dataDir, "runs"),
        maxScreenshots: 12,
      });
}

export function makePlanner(name: string, live: boolean, model?: string): Planner {
  if (name === "none") return noPlanner;
  if (name === "simulated") return simulatedPlanner();
  if (name === "anthropic") {
    if (!live) throw new Error("the anthropic planner makes paid network calls; pass --live to allow it");
    return anthropicPlanner({ model });
  }
  throw new Error("unknown planner " + name);
}

export interface RunSpec {
  workflowId: string;
  version?: number;
  variant: Variant;
  layout: number;
  strategy: Strategy;
  inputs?: Record<string, string>;
}
export interface RunMeta {
  spec: RunSpec;
  result: RunResult;
  grade?: Grade;
  sessionSpec: unknown;
  createdAt: string;
}

/** Run a saved workflow against a fresh simulator session, grade it, persist meta.json. */
export async function executeRun(
  env: Env,
  spec: RunSpec,
  o: {
    planner: Planner;
    approver: Approver;
    runId?: string;
    signal?: AbortSignal;
    onEvent?: (e: RunEvent) => void;
    resume?: boolean;
    extra?: Partial<RunOptions>;
  },
): Promise<RunMeta> {
  const w = env.registry.get(spec.workflowId, spec.version);
  const goal = goals.find((g) => g.id === w.id);
  const d = goal?.grade.duplicate;
  const sessionSpec = {
    layout: spec.layout,
    variant: spec.variant,
    simulator: true,
    ...(d ? { duplicate: d.kind === "row" ? { kind: "row" as const, key: d.key } : d } : {}),
  };
  const sessionId = env.portal.createSession(sessionSpec);
  try {
    const result = await runWorkflow({
      workflow: w,
      inputs: spec.inputs ?? goal?.inputs ?? {},
      strategy: spec.strategy,
      browser: env.browser,
      origin: env.portal.origin,
      sessionId,
      planner: o.planner,
      approver: o.approver,
      simulator: true,
      dir: join(env.dataDir, "runs"),
      runId: o.runId,
      maxScreenshots: 12,
      signal: o.signal,
      onEvent: o.onEvent,
      resume: o.resume,
      ...o.extra,
    });
    const g = goal
      ? grade(goal, spec.variant, await fetchState(env.portal.graderOrigin, sessionId), result)
      : undefined;
    const meta: RunMeta = {
      spec: { ...spec, version: w.version },
      result,
      grade: g,
      sessionSpec,
      createdAt: new Date().toISOString(),
    };
    writeFileSync(join(env.dataDir, "runs", result.runId, "meta.json"), JSON.stringify(meta, null, 2));
    return meta;
  } finally {
    env.portal.dropSession(sessionId);
  }
}

export function readMeta(dataDir: string, runId: string): RunMeta {
  if (!/^[\w-]+$/.test(runId)) throw new Error("bad run id");
  const f = join(dataDir, "runs", runId, "meta.json");
  if (!existsSync(f)) throw new Error("no run " + runId);
  return JSON.parse(readFileSync(f, "utf8")) as RunMeta;
}

export function listRuns(dataDir: string, limit = 50): RunMeta[] {
  const d = join(dataDir, "runs");
  if (!existsSync(d)) return [];
  return readdirSync(d)
    .filter((x) => existsSync(join(d, x, "meta.json")))
    .map((x) => JSON.parse(readFileSync(join(d, x, "meta.json"), "utf8")) as RunMeta)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
    .slice(0, limit);
}

/** Save a proposed repair as a new workflow version, only if the run passed grading. */
export function saveRepair(env: Pick<Env, "registry" | "dataDir">, runId: string) {
  const m = readMeta(env.dataDir, runId);
  if (!m.result.repair) throw new Error("run has no proposed repair");
  if (m.result.outcome !== "completed" || !m.grade?.pass)
    throw new Error("repairs are saved only after the run passed independent grading");
  const base = env.registry.get(m.spec.workflowId, m.spec.version);
  const changed = m.result.steps.filter((s) => s.rule && s.rule !== "exact").map((s) => `${s.key}:${s.rule}`);
  return env.registry.saveRepair(
    base,
    m.result.repair,
    `run ${runId} (${m.spec.variant}, ${m.spec.strategy}) recovered ${changed.join(", ")}`,
  );
}
