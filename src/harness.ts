/** Runs one evaluation case: fresh portal session, one workflow run, independent grade. */
import type { Browser } from "playwright";
import type { Goal } from "./goals.js";
import type { Portal, Variant } from "./portal/server.js";
import type { Planner } from "./planner/types.js";
import type { Workflow } from "./workflow/schema.js";
import { runWorkflow, type RunResult } from "./runner/runner.js";
import { simulatorAutoApprove } from "./runner/approvals.js";
import { fetchState, grade, type Grade } from "./grader.js";
import type { Strategy } from "./runner/resolve.js";

export interface CaseSpec {
  goal: Goal;
  workflow: Workflow;
  variant: Variant;
  layout: number;
  strategy: Strategy;
}
export interface CaseRow {
  goal: string;
  app: string;
  variant: Variant;
  layout: number;
  strategy: Strategy;
  outcome: RunResult["outcome"];
  reason: RunResult["reason"];
  stepKey?: string;
  rules: string;
  maxAttempt: number;
  modelCalls: number;
  planner: string;
  plannerLive: boolean;
  setupMs: number;
  execMs: number;
  grade: Grade;
  detail?: string;
}

export async function runCase(
  c: CaseSpec,
  o: {
    browser: Browser;
    portal: Portal;
    planner: Planner;
    dir?: string;
    maxScreenshots?: number;
    runTimeoutMs?: number;
  },
): Promise<{ row: CaseRow; result: RunResult }> {
  const d = c.goal.grade.duplicate;
  const sessionId = o.portal.createSession({
    layout: c.layout,
    variant: c.variant,
    simulator: true,
    duplicate: d.kind === "row" ? { kind: "row", key: d.key } : d,
  });
  try {
    const result = await runWorkflow({
      workflow: c.workflow,
      inputs: c.goal.inputs,
      strategy: c.strategy,
      browser: o.browser,
      origin: o.portal.origin,
      sessionId,
      planner: o.planner,
      approver: simulatorAutoApprove,
      simulator: true,
      dir: o.dir,
      maxScreenshots: o.maxScreenshots ?? 0,
      runTimeoutMs: o.runTimeoutMs ?? 45_000,
    });
    const st = await fetchState(o.portal.graderOrigin, sessionId);
    const g = grade(c.goal, c.variant, st, result);
    const row: CaseRow = {
      goal: c.goal.id,
      app: c.goal.app,
      variant: c.variant,
      layout: c.layout,
      strategy: c.strategy,
      outcome: result.outcome,
      reason: result.reason,
      stepKey: result.stepKey,
      // One entry per step; a select lists "controlRule/optionRule".
      // One entry per step; a select lists "controlRule/optionRule"; "dismiss-notice;" marks a closed notice dialog.
      rules: result.steps
        .map(
          (s) =>
            (s.dismissed ? "dismiss-notice;" : "") +
            (s.optionRule ? `${s.controlRule}/${s.optionRule}` : (s.rule ?? "-")),
        )
        .join(","),
      maxAttempt: Math.max(0, ...result.steps.map((s) => s.attempt ?? 0)),
      modelCalls: result.modelCalls,
      planner: result.planner.name,
      plannerLive: result.planner.live,
      setupMs: result.ms.setup,
      execMs: result.ms.exec,
      grade: g,
      detail: result.detail?.slice(0, 160),
    };
    return { row, result };
  } finally {
    o.portal.dropSession(sessionId);
  }
}
