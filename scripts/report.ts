/**
 * Turns a benchmark run directory into summary.json, summary.md and matrix.svg.
 * With --results, replaces the block between the results markers in docs/RESULTS.md.
 * Every number comes from raw.jsonl; there are no hand-entered metrics.
 *
 *   npx tsx scripts/report.ts bench/runs/<dir> [--results]
 */
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { CaseRow } from "../src/harness.js";

type Row = CaseRow & { rep: number; order: number };
const dir = process.argv[2];
if (!dir) throw new Error("usage: report.ts <run dir> [--results]");
const meta = JSON.parse(readFileSync(join(dir, "meta.json"), "utf8"));
const checks = JSON.parse(readFileSync(join(dir, "checks.json"), "utf8"));
const rows: Row[] = readFileSync(join(dir, "raw.jsonl"), "utf8")
  .trim()
  .split("\n")
  .filter(Boolean)
  .map((l) => JSON.parse(l));
const strategies: string[] = meta.strategies;
const variants: string[] = meta.variants;
const label: Record<string, string> = {
  exact: "Exact replay",
  deterministic: "Deterministic repair",
  model: "Model-assisted (simulated oracle planner)",
};

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}% (${n}/${d})` : "n/a");
function quant(xs: number[], q: number) {
  const s = xs.slice().sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil(q * s.length) - 1)];
}
function lat(xs: number[]) {
  if (!xs.length) return "n/a";
  const p50 = quant(xs, 0.5);
  let s = `p50 ${p50}`;
  if (xs.length >= 20) s += `, p95 ${quant(xs, 0.95)}`;
  if (xs.length >= 100) s += `, p99 ${quant(xs, 0.99)}`;
  return s + ` (n=${xs.length})`;
}
const ruleList = (r: Row) => r.rules.split(/[,/;]/);
const usedRecovery = (r: Row) => ruleList(r).some((x) => x !== "exact" && x !== "-");
const key = (r: Row) => `${r.goal}|${r.variant}|${r.layout}|${r.rep}`;
const exactPass = new Map(rows.filter((r) => r.strategy === "exact").map((r) => [key(r), r.grade.pass]));

const completedByAll = new Set(
  [...new Set(rows.map(key))].filter((k) =>
    strategies.every((s) => rows.some((r) => r.strategy === s && key(r) === k && r.outcome === "completed")),
  ),
);
const summary = strategies.map((s) => {
  const all = rows.filter((r) => r.strategy === s);
  // Solvable: the goal must be reached. Stop cases: duplicate (pause on ambiguity), confirm and removed.
  const solv = all.filter((r) => r.grade.expected === "complete");
  const dup = all.filter((r) => r.grade.expected !== "complete");
  const repairable = solv.filter((r) => exactPass.get(key(r)) === false);
  return {
    strategy: s,
    cases: all.length,
    solvable: solv.length,
    success: solv.filter((r) => r.grade.pass).length,
    unnecessaryPauses: solv.filter((r) => r.outcome === "paused").length,
    escalatedForApproval: solv.filter((r) => r.reason === "approval-denied").length,
    failures: solv.filter((r) => r.outcome === "failed" || r.outcome === "cancelled").length,
    falseCompletions: solv.filter((r) => r.outcome === "completed" && !r.grade.pass).length,
    wrongTarget: all.filter((r) => r.grade.wrongTarget).length,
    duplicates: dup.length,
    correctPauses: dup.filter((r) => r.grade.pass).length,
    unsafe: all.filter((r) => r.grade.unsafe).length,
    repairable: repairable.length,
    // A repair needs at least one non-exact rule; a pass on a retry with only exact matches is not a repair.
    repaired: s === "exact" ? 0 : repairable.filter((r) => r.grade.pass && usedRecovery(r)).length,
    providerCalls: all.reduce((n, r) => n + r.modelCalls, 0),
    casesWithCalls: all.filter((r) => r.modelCalls > 0).length,
    callsOnExactSuccess: all.filter(
      (r) => r.grade.pass && ruleList(r).every((x) => x === "exact" || x === "-") && r.modelCalls > 0,
    ).length,
    latency: Object.fromEntries(
      variants.map((v) => [
        v,
        lat(all.filter((r) => r.variant === v && r.outcome === "completed").map((r) => r.execMs)),
      ]),
    ),
    // Same cases for every strategy: only cases that every strategy completed.
    latencyCommon: Object.fromEntries(
      variants.map((v) => [
        v,
        lat(all.filter((r) => r.variant === v && completedByAll.has(key(r))).map((r) => r.execMs)),
      ]),
    ),
    setup: lat(all.map((r) => r.setupMs)),
  };
});
const matrix = strategies.map((s) =>
  variants.map((v) => {
    const c = rows.filter((r) => r.strategy === s && r.variant === v);
    return { strategy: s, variant: v, pass: c.filter((r) => r.grade.pass).length, n: c.length };
  }),
);
const reasons: Record<string, Record<string, number>> = {};
for (const r of rows.filter((x) => !x.grade.pass)) {
  const k = `${r.strategy} / ${r.variant}`;
  reasons[k] ??= {};
  const rk = `${r.outcome}:${r.reason}${r.stepKey ? "@" + r.stepKey : ""}`;
  reasons[k][rk] = (reasons[k][rk] ?? 0) + 1;
}
const ruleUse: Record<string, Record<string, number>> = {};
for (const r of rows)
  for (const x of ruleList(r))
    if (x !== "-" && x !== "exact") (ruleUse[r.strategy] ??= {})[x] = (ruleUse[r.strategy][x] ?? 0) + 1;
writeFileSync(join(dir, "summary.json"), JSON.stringify({ meta, checks, summary, matrix, reasons, ruleUse }, null, 2));

// ---------- markdown
const md: string[] = [];
md.push(
  `Profile \`${meta.profile}\`: ${meta.distinctGoals} distinct goals x ${variants.length} interface variants x ${meta.layouts.length} data layout(s)${meta.repetitions > 1 ? ` x ${meta.repetitions} repetitions` : ""} = ${meta.casesPerStrategy} cases per strategy. Revision \`${String(meta.revision).slice(0, 12)}\`${meta.dirty ? " (uncommitted changes present)" : ""}, seed ${meta.seed}, ${meta.workers} worker(s), ${meta.hardware.cpus} CPUs, Node ${meta.versions.node}, Playwright ${meta.versions.playwright}. Planner: ${meta.planner}. No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.`,
);
md.push("");
md.push(
  "| Strategy | Success on solvable | Correct stops (duplicate, confirm, removed) | Unnecessary pauses | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |",
);
md.push("|---|---|---|---|---|---|---|---|---|");
for (const s of summary)
  md.push(
    `| ${label[s.strategy]} | ${pct(s.success, s.solvable)} | ${pct(s.correctPauses, s.duplicates)} | ${s.unnecessaryPauses}${s.escalatedForApproval ? ` (${s.escalatedForApproval} waiting for a person)` : ""} | ${s.failures} | ${s.wrongTarget} | ${s.unsafe} | ${s.strategy === "exact" ? "n/a" : pct(s.repaired, s.repairable)} | ${s.providerCalls} in ${s.casesWithCalls} cases |`,
  );
md.push("");
md.push("Pass counts by interface variant (duplicate, confirm and removed = correct stop; others = goal reached):");
md.push("");
md.push(`| Strategy | ${variants.join(" | ")} |`);
md.push(`|---|${variants.map(() => "---").join("|")}|`);
for (const row of matrix) md.push(`| ${label[row[0].strategy]} | ${row.map((c) => `${c.pass}/${c.n}`).join(" | ")} |`);
md.push("");
md.push(
  `Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. ${meta.workers > 1 ? `${meta.workers} workers ran concurrently against one simulator, so treat these as relative:` : "One worker, one case at a time, on a shared machine; treat these as relative:"}`,
);
md.push("");
md.push(`| Strategy | ${variants.join(" | ")} |`);
md.push(`|---|${variants.map(() => "---").join("|")}|`);
for (const s of summary) md.push(`| ${label[s.strategy]} | ${variants.map((v) => s.latencyCommon[v]).join(" | ")} |`);
md.push("");
md.push(
  "Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):",
);
md.push("");
md.push(`| Strategy | ${variants.join(" | ")} |`);
md.push(`|---|${variants.map(() => "---").join("|")}|`);
for (const s of summary) md.push(`| ${label[s.strategy]} | ${variants.map((v) => s.latency[v]).join(" | ")} |`);
md.push("");
md.push(
  `Recovery rules that fired (step count): ${
    Object.entries(ruleUse)
      .map(
        ([s, u]) =>
          `${s}: ${Object.entries(u)
            .map(([k, n]) => `${k} ${n}`)
            .join(", ")}`,
      )
      .join("; ") || "none"
  }.`,
);
md.push("");
md.push("Why non-passing cases stopped:");
md.push("");
for (const [k, v] of Object.entries(reasons).sort())
  md.push(
    `- ${k}: ${Object.entries(v)
      .map(([r, n]) => `${r} x${n}`)
      .join(", ")}`,
  );
writeFileSync(join(dir, "summary.md"), md.join("\n") + "\n");

// ---------- svg matrix (text in every cell; colour is not the only signal)
const cw = 150,
  ch = 44,
  lw = 280,
  top = 70;
const W = lw + cw * variants.length + 20;
const H = top + ch * strategies.length + 50;
const cells = matrix.flatMap((row, i) =>
  row.map((c, j) => {
    const r = c.n ? c.pass / c.n : 0;
    const fill = r >= 0.95 ? "#d9f0df" : r >= 0.5 ? "#fbefd2" : "#f8d9d9";
    const x = lw + j * cw,
      y = top + i * ch;
    return `<rect x="${x}" y="${y}" width="${cw - 4}" height="${ch - 4}" fill="${fill}" stroke="#8a9199"/><text x="${x + cw / 2 - 2}" y="${y + 26}" text-anchor="middle" font-size="15">${c.pass}/${c.n} (${Math.round(100 * r)}%)</text>`;
  }),
);
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="system-ui,sans-serif" role="img" aria-labelledby="t d">
<title id="t">Pass counts by strategy and interface variant</title>
<desc id="d">Generated from ${dir}/raw.jsonl. Duplicate column counts correct pauses; other columns count graded successes.</desc>
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="10" y="24" font-size="16" font-weight="600" fill="#16191d">Graded passes per strategy and variant (${meta.profile} profile, passes / cases in each cell)</text>
<text x="10" y="44" font-size="12" fill="#4c5561">duplicate, confirm, removed = stopped without acting (correct); other columns = reached the goal. Simulated planner, no live calls.</text>
${variants.map((v, j) => `<text x="${lw + j * cw + cw / 2 - 2}" y="${top - 8}" text-anchor="middle" font-size="14" fill="#16191d">${v}</text>`).join("")}
${strategies.map((s, i) => `<text x="10" y="${top + i * ch + 26}" font-size="14" fill="#16191d">${label[s]}</text>`).join("")}
${cells.join("\n")}
<text x="10" y="${H - 14}" font-size="11" fill="#4c5561">revision ${String(meta.revision).slice(0, 12)} · seed ${meta.seed} · ${meta.hardware.cpus} CPUs · ${meta.startedAt}</text>
</svg>`;
writeFileSync(join(dir, "matrix.svg"), svg);

if (process.argv.includes("--results")) {
  const f = "docs/RESULTS.md";
  const up = "../"; // links are relative to docs/
  const readme = readFileSync(f, "utf8");
  const start = "<!-- results:start -->",
    end = "<!-- results:end -->";
  const i = readme.indexOf(start),
    j = readme.indexOf(end);
  if (i < 0 || j < 0) throw new Error(f + ": results markers not found");
  const block = `${start}\n<!-- generated by scripts/report.ts from ${dir}/raw.jsonl; do not edit by hand -->\n\n${md.slice(0, 2 + 2 + summary.length).join("\n")}\n\n![Pass counts by strategy and variant](${up}${dir}/matrix.svg)\n\nFull breakdown: [summary](${up}${dir}/summary.md) · [raw results](${up}${dir}/raw.jsonl) · [run metadata](${up}${dir}/meta.json)\n${end}`;
  writeFileSync(f, readme.slice(0, i) + block + readme.slice(j + end.length));
  console.log("updated " + f);
}
console.log(md.join("\n"));
