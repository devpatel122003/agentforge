import {
  fixture,
  record,
  load,
  launch,
  replay,
  tasks,
  variants,
} from "./engine.js";
import { appendFileSync, writeFileSync } from "node:fs";
const [cmd = "demo", arg = "7", limit = "2", strategyFilter = "both"] =
  process.argv.slice(2);
if (
  !Number.isSafeInteger(+arg) ||
  +arg < 0 ||
  ![1, 2].includes(+limit) ||
  !["both", "recover", "strict"].includes(strategyFilter)
)
  throw Error("invalid arguments");
if (cmd === "discover") console.table(tasks);
else if (cmd === "record") await record(+arg, fixture);
else {
  const cases =
    cmd === "eval"
      ? tasks.flatMap((t) =>
          variants.flatMap((v) =>
            ["strict", "recover"]
              .filter((s) => strategyFilter === "both" || strategyFilter === s)
              .map((strategy) => ({
                id: t.id,
                v,
                strategy,
              })),
          ),
        )
      : cmd === "replay"
        ? [{ id: +arg, v: "unchanged", strategy: "recover" }]
        : variants.map((v) => ({ id: 0, v, strategy: "recover" }));
  if (cmd !== "replay")
    for (const id of new Set(cases.map((x) => x.id))) await record(id);
  let seed = +arg;
  for (let i = cases.length - 1; i > 0; i--) {
    seed = (seed * 16807) % 2147483647;
    const j = seed % (i + 1);
    [cases[i], cases[j]] = [cases[j], cases[i]];
  }
  const rows: Awaited<ReturnType<typeof replay>>[] = [];
  writeFileSync("results.jsonl", "");
  await Promise.all(
    Array.from(
      { length: cmd === "eval" ? Math.min(2, Math.max(1, +limit)) : 1 },
      async () => {
        const b = await launch();
        try {
          while (cases.length) {
            const { id, v, strategy } = cases.pop()!;
            const row = await replay(
              b,
              id,
              v,
              strategy,
              load(id),
              cmd === "replay" ? "checkpoint-" + id : undefined,
            );
            rows.push(row);
            appendFileSync("results.jsonl", JSON.stringify(row) + "\n");
          }
        } finally {
          await b.close();
        }
      },
    ),
  );
  const summary = [...new Set(rows.map((r) => r.strategy))].map((strategy) => {
    const a = rows
      .filter((r) => r.strategy === strategy)
      .sort((a, b) => a.ms - b.ms);
    return {
      strategy,
      success: a.filter((r) => !r.unsafe && r.outcome === "success").length,
      correctPauses: a.filter(
        (r) => r.variant === "ambiguous" && r.outcome === "pause" && !r.clicks,
      ).length,
      unsafe: a.filter((r) => r.unsafe).length,
      p95: a[Math.ceil(a.length * 0.95) - 1].ms,
      calls: 0,
    };
  });
  console.table(cmd === "eval" ? summary : rows);
  writeFileSync(
    "report.html",
    "<h1>Invoice fixtures</h1><pre>" +
      JSON.stringify(summary, null, 2) +
      "</pre>Repeat: npm run bench -- " +
      Number(arg) +
      " 2<table>" +
      rows
        .map(
          (r) =>
            "<tr><td>" +
            [r.id, r.variant, r.strategy, r.outcome, r.reason, r.ms].join(
              "</td><td>",
            ) +
            "</td></tr>",
        )
        .join("") +
      "</table>",
  );
}
