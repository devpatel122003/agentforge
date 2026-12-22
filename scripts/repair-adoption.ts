/**
 * Repair adoption: does a saved repair make the next run cheap again?
 *
 * For each goal and page change (layout 1):
 *   1. replay the recorded workflow (v1) with recovery
 *   2. if it passed independent grading and proposed a repair, save it as a new version (v2)
 *   3. replay v2 with exact replay only, on the same changed page
 *   4. replay v2 on the original page, to show what the repair costs there
 *
 *   npx tsx scripts/repair-adoption.ts [--out bench/runs/<dir>]
 *
 * Writes meta.json, raw.jsonl and summary.md. No live model calls: the "model" strategy uses the
 * simulated planner and is labelled as such.
 */
import { execSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, appendFileSync } from "node:fs";
import { cpus, tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { ensureRecorded, executeRun, openEnv, saveRepair, type RunMeta } from "../src/app.js";
import { goals } from "../src/goals.js";
import { simulatedPlanner } from "../src/planner/providers.js";
import { simulatorAutoApprove } from "../src/runner/approvals.js";
import type { Strategy } from "../src/runner/resolve.js";
import type { Variant } from "../src/portal/server.js";

const { values: a } = parseArgs({ options: { out: { type: "string" } } });
const out = String(a.out ?? join("bench", "runs", `${new Date().toISOString().slice(0, 10)}-repair`));
mkdirSync(out, { recursive: true });
const sh = (c: string) => {
  try {
    return execSync(c, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
};
// Deterministic rules for renamed and moved pages; the simulated planner where rules lose signal.
const plan: { variant: Variant; strategy: Strategy }[] = [
  { variant: "renamed", strategy: "deterministic" },
  { variant: "moved", strategy: "deterministic" },
  { variant: "restructured", strategy: "model" },
];
const lock = JSON.parse(readFileSync("package-lock.json", "utf8"));
const meta = {
  schema: "agentforge.repair/v1",
  command: "npx tsx scripts/repair-adoption.ts " + process.argv.slice(2).join(" "),
  revision: sh("git rev-parse HEAD"),
  dirty: sh("git status --porcelain -- . :!bench/runs") !== "",
  layout: 1,
  goals: goals.length,
  plan,
  planner: "simulated (hand-authored replies, not a model) for the model strategy",
  hardware: { cpus: cpus().length, cpu: cpus()[0]?.model, platform: process.platform },
  versions: { node: process.version, playwright: lock.packages?.["node_modules/playwright"]?.version },
  startedAt: new Date().toISOString(),
};
writeFileSync(join(out, "meta.json"), JSON.stringify(meta, null, 2));
const raw = join(out, "raw.jsonl");
writeFileSync(raw, "");

const data = mkdtempSync(join(tmpdir(), "agentforge-repair-"));
const env = await openEnv(data);
const brief = (m: RunMeta) => ({
  version: m.spec.version,
  outcome: m.result.outcome,
  reason: m.result.reason,
  pass: !!m.grade?.pass,
  execMs: Math.round(m.result.ms.exec),
  modelCalls: m.result.modelCalls,
  rules: m.result.steps.map((s) => s.rule ?? "-").join(","),
});
try {
  await ensureRecorded(
    env,
    goals.map((g) => g.id),
  );
  for (const g of goals)
    for (const { variant, strategy } of plan) {
      const o = { planner: simulatedPlanner(), approver: simulatorAutoApprove };
      const first = await executeRun(env, { workflowId: g.id, version: 1, variant, layout: 1, strategy }, o);
      const row: Record<string, unknown> = { goal: g.id, variant, strategy, before: brief(first) };
      if (first.result.repair && first.grade?.pass) {
        const w2 = saveRepair(env, first.result.runId);
        const after = await executeRun(
          env,
          { workflowId: g.id, version: w2.version, variant, layout: 1, strategy: "exact" },
          o,
        );
        const original = await executeRun(
          env,
          { workflowId: g.id, version: w2.version, variant: "unchanged", layout: 1, strategy: "exact" },
          o,
        );
        row.saved = w2.version;
        row.after = brief(after);
        row.originalPageExact = brief(original);
      } else row.saved = null;
      appendFileSync(raw, JSON.stringify(row) + "\n");
    }
} finally {
  await env.close();
  rmSync(data, { recursive: true, force: true });
}

// ---------- summary
type B = ReturnType<typeof brief>;
type Row = {
  goal: string;
  variant: string;
  strategy: string;
  before: B;
  saved: number | null;
  after?: B;
  originalPageExact?: B;
};
const rows = readFileSync(raw, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as Row);
const med = (xs: number[]) => {
  if (!xs.length) return "n/a";
  const s = xs.slice().sort((x, y) => x - y);
  return String(s[Math.floor((s.length - 1) / 2)]);
};
const md: string[] = [
  `Repair adoption, revision \`${String(meta.revision).slice(0, 12)}\`${meta.dirty ? " (uncommitted changes present)" : ""}, layout 1, ${goals.length} goals. "Model" uses the simulated planner, not a live model.`,
  "",
  "| Page change | Strategy | Recovered and passed | Repair saved | Repaired version passes with exact replay | Median run time before (ms) | Median after (ms) | Provider calls before / after | Repaired version on the original page (exact) |",
  "|---|---|---|---|---|---|---|---|---|",
];
for (const { variant, strategy } of plan) {
  const rs = rows.filter((r) => r.variant === variant && r.strategy === strategy);
  const saved = rs.filter((r) => r.saved);
  const afterPass = saved.filter((r) => r.after?.pass);
  md.push(
    `| ${variant} | ${strategy} | ${rs.filter((r) => r.before.pass).length}/${rs.length} | ${saved.length} | ${afterPass.length}/${saved.length} | ${med(saved.map((r) => r.before.execMs))} | ${med(saved.map((r) => r.after!.execMs))} | ${saved.reduce((n, r) => n + r.before.modelCalls, 0)} / ${saved.reduce((n, r) => n + (r.after?.modelCalls ?? 0), 0)} | ${saved.filter((r) => r.originalPageExact?.pass).length}/${saved.length} |`,
  );
}
md.push(
  "",
  "Run time is the same repaired cases before and after. A repair only covers the steps that needed recovery; a goal whose recovery passed without changing any step (for example, only a closed notice) has nothing to save.",
);
writeFileSync(join(out, "summary.md"), md.join("\n") + "\n");
console.log(md.join("\n"));
