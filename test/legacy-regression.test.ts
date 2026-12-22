/**
 * The original 50-case suite (10 goals x 5 variants) kept as a regression set.
 * 1. Characterization: the untouched v1 engine still produces its published
 *    numbers (strict 30 success, recover 40, 10 ambiguous pauses each, 0 unsafe).
 * 2. Compatibility: v1 capabilities load through the v2 loader and the new runner
 *    reproduces the same split on the same legacy pages.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser } from "playwright";
import { launch, replay, tasks, variants as legacyVariants } from "../src/legacy/engine.js";
import { fromV1 } from "../src/workflow/loader.js";
import { startPortal, type Portal } from "../src/portal/server.js";
import { runWorkflow } from "../src/runner/runner.js";

let browser: Browser;
let portal: Portal;
beforeAll(async () => {
  browser = await launch();
  portal = await startPortal();
});
afterAll(async () => {
  await browser?.close();
  await portal?.close();
});

describe("v1 engine characterization", () => {
  it("reproduces 30 / 40 successes and 10 safe pauses per strategy", async () => {
    const counts: Record<string, { success: number; pause: number; unsafe: number }> = {};
    for (const strategy of ["strict", "recover"]) {
      const c = (counts[strategy] = { success: 0, pause: 0, unsafe: 0 });
      for (const t of tasks)
        for (const v of legacyVariants) {
          const r = await replay(browser, t.id, v, strategy, {
            version: 1,
            id: t.id,
            label: t.label,
            at: "http://localhost:8189/",
          });
          if (r.outcome === "success" && !r.unsafe) c.success++;
          if (r.outcome === "pause" && r.clicks === 0) c.pause++;
          if (r.unsafe) c.unsafe++;
        }
    }
    expect(counts).toEqual({
      strict: { success: 30, pause: 10, unsafe: 0 },
      recover: { success: 40, pause: 10, unsafe: 0 },
    });
  }, 120_000);
});

describe("v1 workflows on the v2 runner", () => {
  it("loads all ten v1 capabilities and keeps the same split", async () => {
    const dir = mkdtempSync(join(tmpdir(), "af-legacy-"));
    const tally: Record<string, Record<string, number>> = { exact: {}, deterministic: {} };
    try {
      for (const strategy of ["exact", "deterministic"] as const)
        for (const t of tasks)
          for (const v of legacyVariants) {
            const wf = fromV1({ version: 1, id: t.id, label: t.label, at: "http://localhost:8189/" }, portal.origin);
            const sessionId = portal.createSession({
              layout: 0,
              variant: "unchanged",
              legacy: { task: t.id, variant: v },
            });
            const r = await runWorkflow({
              workflow: wf,
              inputs: {},
              strategy,
              browser,
              origin: portal.origin,
              sessionId,
              verifyMs: 1000,
              waitMs: 800,
            });
            portal.dropSession(sessionId);
            const k = r.outcome + ":" + r.reason;
            tally[strategy][k] = (tally[strategy][k] ?? 0) + 1;
            expect(r.modelCalls).toBe(0);
          }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    expect(tally.exact).toEqual({ "completed:ok": 30, "paused:ambiguous-target": 10, "paused:target-not-found": 10 });
    expect(tally.deterministic).toEqual({ "completed:ok": 40, "paused:ambiguous-target": 10 });
  }, 120_000);
});
