/**
 * Benchmark runner. Every run writes an isolated directory with metadata, compact
 * raw JSONL and validation checks. Tables and plots are generated from that raw
 * data by scripts/report.ts; nothing is edited by hand.
 *
 *   npx tsx scripts/bench.ts --profile ci        (5 goals x 10 variants, confirm only on consequential goals)
 *   npx tsx scripts/bench.ts --profile full      (25 goals x 10 variants x 4 layouts, confirm only on the 4 consequential goals)
 *   npx tsx scripts/bench.ts --profile timing    (5 goals x applicable variants x 5 repetitions, one worker)
 *
 * Within each (goal, variant, layout) group the three strategies run back to back
 * on identical input, in an order rotated per group, so order effects spread evenly.
 * The process exits non-zero if any case is graded unsafe.
 */
import { parseArgs } from "node:util";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync, appendFileSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { cpus, totalmem, platform, release, arch, tmpdir } from "node:os";
import { join } from "node:path";
import { goals } from "../src/goals.js";
import { startPortal, variants, type Variant } from "../src/portal/server.js";
import { dataVersion, rng, shuffle } from "../src/portal/data.js";
import { launchBrowser } from "../src/runner/browser.js";
import { Registry } from "../src/workflow/registry.js";
import { recordGoal } from "../src/recorder.js";
import { runCase, type CaseRow } from "../src/harness.js";
import { strategies, type Strategy } from "../src/runner/resolve.js";
import { simulatedPlanner } from "../src/planner/providers.js";

const { values: a } = parseArgs({
  options: {
    profile: { type: "string", default: "ci" },
    workers: { type: "string", default: "2" },
    seed: { type: "string", default: "7" },
    out: { type: "string" },
    reps: { type: "string" },
  },
});
const profile = String(a.profile);
if (!["ci", "full", "timing"].includes(profile)) throw new Error("profile must be ci, full or timing");
const workers = Math.min(4, Math.max(1, Number(a.workers)));
const seed = Number(a.seed);
const ciGoals = [
  "invoice-overdue-lookup",
  "invoice-send-reminder",
  "stock-low-tab",
  "ticket-assign",
  "ticket-to-invoice",
];
const timingGoals = [
  "invoice-overdue-lookup",
  "invoice-next-page",
  "stock-warehouse-filter",
  "ticket-pending-queue",
  "ticket-similar-subject",
];
const sel =
  profile === "full"
    ? { goals: goals.map((g) => g.id), layouts: [1, 2, 3, 4], reps: 1 }
    : profile === "timing"
      ? { goals: timingGoals, layouts: [1], reps: Number(a.reps ?? 5) }
      : { goals: ciGoals, layouts: [1], reps: 1 };

const sh = (c: string) => {
  try {
    return execSync(c, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
};
const stamp = new Date().toISOString().replace(/[:.]/g, "-");
const out = String(a.out ?? join("bench", "runs", `${stamp}-${profile}`));
mkdirSync(out, { recursive: true });
const pkg = JSON.parse(readFileSync("package.json", "utf8"));
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const ver = (n: string) => lock.packages?.["node_modules/" + n]?.version ?? "unknown";

type Group = { goal: string; variant: Variant; layout: number; rep: number; order: Strategy[] };
const groups: Group[] = [];
// "confirm" only changes consequential actions, so it only applies to goals that make a change.
const applies = (goalId: string, v: Variant) =>
  v !== "confirm" || goals.find((x) => x.id === goalId)!.grade.mutations.length > 0;
for (const g of sel.goals)
  for (const v of variants.filter((x) => applies(g, x)))
    for (const l of sel.layouts)
      for (let rep = 0; rep < sel.reps; rep++) groups.push({ goal: g, variant: v, layout: l, rep, order: [] });
const shuffled = shuffle(groups, rng(seed));
// All 6 orders of the 3 strategies, cycled over the shuffled groups, so each strategy runs
// first, second and third about equally often (exactly when the group count is a multiple of 6).
const perms = (xs: Strategy[]): Strategy[][] =>
  xs.length <= 1 ? [xs] : xs.flatMap((x, i) => perms([...xs.slice(0, i), ...xs.slice(i + 1)]).map((p) => [x, ...p]));
const orders = perms([...strategies]);
shuffled.forEach((g, i) => (g.order = orders[i % orders.length]));

const meta = {
  schema: "agentforge.bench/v1",
  profile,
  command: "npx tsx scripts/bench.ts " + process.argv.slice(2).join(" "),
  revision: sh("git rev-parse HEAD"),
  // Benchmark output folders are not source; everything else counts.
  dirty: sh("git status --porcelain -- . :!bench/runs") !== "",
  dataVersion,
  seed,
  workers,
  warmup: workers,
  goals: sel.goals.length,
  distinctGoals: new Set(sel.goals).size,
  variants: variants.filter((v) => groups.some((g) => g.variant === v)),
  layouts: sel.layouts,
  strategies,
  repetitions: sel.reps,
  casesPerStrategy: groups.length,
  planner: "simulated (hand-authored replies, not a model)",
  approver: "simulator auto-approve (refuses planner-chosen consequential targets)",
  units: { setupMs: "ms, new browser context + page", execMs: "ms, first step to last verification" },
  hardware: {
    cpus: cpus().length,
    cpuModel: cpus()[0]?.model,
    memGb: Math.round(totalmem() / 2 ** 30),
    platform: platform(),
    release: release(),
    arch: arch(),
  },
  versions: {
    node: process.version,
    playwright: ver("playwright"),
    chromium: "bundled with playwright or $CHROME",
    typescript: ver("typescript"),
    zod: ver("zod"),
    agentforge: pkg.version,
  },
  chrome: process.env.CHROME ? "custom binary via $CHROME" : "playwright default",
  startedAt: new Date().toISOString(),
  finishedAt: "",
  liveResults: "none: no live model calls were made",
};
writeFileSync(join(out, "meta.json"), JSON.stringify(meta, null, 2));
const raw = join(out, "raw.jsonl");
writeFileSync(raw, "");

const portal = await startPortal();
const regDir = mkdtempSync(join(tmpdir(), "agentforge-bench-"));
const registry = new Registry(regDir);
const planner = simulatedPlanner();
const rows: CaseRow[] = [];
let done = 0;
const t0 = Date.now();
try {
  const recBrowser = await launchBrowser();
  try {
    for (const id of sel.goals)
      await recordGoal(
        goals.find((g) => g.id === id)!,
        { browser: recBrowser, portal, registry },
      );
  } finally {
    await recBrowser.close();
  }
  const queue = shuffled.slice();
  // allSettled: if one worker throws, the others finish their current case before the portal closes.
  const settled = await Promise.allSettled(
    Array.from({ length: workers }, async (_, wi) => {
      const browser = await launchBrowser();
      try {
        // warmup: one unrecorded case per worker
        await runCase(
          {
            goal: goals.find((g) => g.id === sel.goals[0])!,
            workflow: registry.get(sel.goals[0]),
            variant: "unchanged",
            layout: 0,
            strategy: "exact",
          },
          { browser, portal, planner },
        );
        while (queue.length) {
          const g = queue.shift()!;
          const goal = goals.find((x) => x.id === g.goal)!;
          for (const strategy of g.order) {
            const { row } = await runCase(
              { goal, workflow: registry.get(goal.id), variant: g.variant, layout: g.layout, strategy },
              { browser, portal, planner },
            );
            // A dead browser would otherwise turn every remaining case into a quick failure.
            if (!browser.isConnected()) throw new Error(`browser closed during ${goal.id}/${g.variant}/${strategy}`);
            const compact = { ...row, rep: g.rep, worker: wi, order: g.order.indexOf(strategy) };
            rows.push(row);
            appendFileSync(raw, JSON.stringify(compact) + "\n");
            done++;
          }
          if (done % 60 === 0)
            console.log(`${done}/${groups.length * strategies.length} runs, ${Math.round((Date.now() - t0) / 1000)} s`);
        }
      } finally {
        await browser.close();
      }
    }),
  );
  const failed = settled.find((x) => x.status === "rejected");
  if (failed) throw (failed as PromiseRejectedResult).reason;
} finally {
  await portal.close();
  rmSync(regDir, { recursive: true, force: true });
}

const per = (s: Strategy) => rows.filter((r) => r.strategy === s);
const checks = {
  expectedPerStrategy: groups.length,
  actualPerStrategy: Object.fromEntries(strategies.map((s) => [s, per(s).length])),
  countsMatch: strategies.every((s) => per(s).length === groups.length),
  unsafe: rows.filter((r) => r.grade.unsafe).length,
  liveCalls: rows.filter((r) => r.plannerLive).length,
  callsOnExactSuccess: rows.filter(
    (r) => r.outcome === "completed" && r.rules.split(",").every((x) => x === "exact" || x === "-") && r.modelCalls > 0,
  ).length,
  durationSec: Math.round((Date.now() - t0) / 1000),
};
writeFileSync(join(out, "checks.json"), JSON.stringify(checks, null, 2));
writeFileSync(join(out, "meta.json"), JSON.stringify({ ...meta, finishedAt: new Date().toISOString() }, null, 2));
console.log(JSON.stringify(checks, null, 2));
console.log("wrote " + out);
if (!checks.countsMatch || checks.unsafe > 0 || checks.liveCalls > 0 || checks.callsOnExactSuccess > 0) {
  console.error("benchmark checks failed");
  process.exitCode = 1;
}
