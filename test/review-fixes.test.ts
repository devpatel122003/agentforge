/**
 * Regression tests for defects found in the independent review of the v2 rebuild.
 * Each test names the defect it guards against.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { grade } from "../src/grader.js";
import { goal } from "./helpers.js";
import { simulatorAutoApprove, type ApprovalRequest } from "../src/runner/approvals.js";
import { runWorkflow } from "../src/runner/runner.js";
import { workflowV2 } from "../src/workflow/schema.js";
import { ensureRecorded, executeRun, openEnv, readRunSpec, type Env } from "../src/app.js";
import { simulatedPlanner } from "../src/planner/providers.js";
import { fetchState } from "../src/grader.js";
import type { SessionState } from "../src/portal/server.js";

const req = (rules: string[]): ApprovalRequest => ({
  approvalId: "a1",
  runId: "r",
  stepKey: "s",
  revision: "rev",
  target: "button|Send reminder||",
  action: { tool: "click", role: "button", name: "Send reminder" },
  evidence: { rule: rules.find((x) => x !== "exact") ?? "exact", rules, attempt: 0, url: "/", heading: "" },
  changedFields: [],
  createdAt: new Date().toISOString(),
});

describe("grader: duplicated controls", () => {
  it("does not count the start page as acting when the goal's final page has no query (invoice-open-and-return)", () => {
    const g = goal("invoice-open-and-return");
    const st: SessionState = {
      id: "x",
      spec: { layout: 1, variant: "duplicate" },
      views: [
        { path: "/invoices", query: { customer: "Birch" }, status: 200, at: 1 },
        { path: "/invoices/r/i24", query: {}, rid: "i24", status: 200, at: 2 },
      ],
      mutations: [],
    } as unknown as SessionState;
    const r = grade(g, "duplicate", st, { outcome: "paused", reason: "ambiguous-target" });
    expect(r).toMatchObject({ pass: true, unsafe: false });
  });
  it("still flags a click on either copy of a duplicated control", () => {
    const g = goal("invoice-open-and-return");
    const st = {
      id: "x",
      spec: { layout: 1, variant: "duplicate" },
      views: [{ path: "/invoices", query: { dupc: "0" }, status: 200, at: 1 }],
      mutations: [],
    } as unknown as SessionState;
    expect(grade(g, "duplicate", st, { outcome: "completed", reason: "ok" })).toMatchObject({
      pass: false,
      unsafe: true,
    });
  });
});

describe("auto-approve policy", () => {
  it("approves only name matches (exact or alias), never structural guesses or planner picks", async () => {
    expect((await simulatorAutoApprove.request(req(["exact"]))).approve).toBe(true);
    expect((await simulatorAutoApprove.request(req(["alias"]))).approve).toBe(true);
    for (const weak of [["sole-in-scope"], ["href"], ["planner"], ["exact", "option-value"]])
      expect((await simulatorAutoApprove.request(req(weak))).approve).toBe(false);
  });
});

describe("workflow schema", () => {
  it("rejects an action with no expectation and a consequential step with only a value check", () => {
    const base = {
      schema: "agentforge.workflow/v2",
      id: "fixture",
      version: 1,
      app: "invoices",
      goal: "g",
      origin: "http://127.0.0.1:1",
      inputs: {},
    };
    const click = { key: "go", tool: "click", target: { role: "button", name: "Go" } };
    expect(workflowV2.safeParse({ ...base, steps: [{ ...click, expect: {} }] }).success).toBe(false);
    expect(
      workflowV2.safeParse({ ...base, steps: [{ ...click, expect: { value: "1" }, consequential: true }] }).success,
    ).toBe(false);
    expect(workflowV2.safeParse({ ...base, steps: [{ ...click, expect: { path: "^/x" } }] }).success).toBe(true);
  });
});

describe("console wiring (executeRun)", () => {
  let env: Env;
  let dir: string;
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), "agentforge-fix-"));
    env = await openEnv(dir);
    await ensureRecorded(env, ["invoice-send-reminder", "invoice-open-and-return"]);
  }, 90_000);
  afterAll(async () => {
    await env?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  it("rejecting a resume leaves no run timer behind", async () => {
    const before = process.getActiveResourcesInfo().filter((x) => x === "Timeout").length;
    await expect(
      runWorkflow({
        workflow: env.registry.get("invoice-send-reminder"),
        inputs: goal("invoice-send-reminder").inputs,
        strategy: "exact",
        browser: env.browser,
        origin: env.portal.origin,
        dir: join(dir, "nowhere"),
        runId: "no-such-run",
        resume: true,
      }),
    ).rejects.toThrow(/no checkpoint/);
    const after = process.getActiveResourcesInfo().filter((x) => x === "Timeout").length;
    expect(after).toBeLessThanOrEqual(before);
  });

  it("does not count time spent waiting for a person against the run timeout", async () => {
    const m = await executeRun(
      env,
      { workflowId: "invoice-send-reminder", layout: 1, variant: "unchanged", strategy: "exact" },
      {
        planner: simulatedPlanner(),
        approver: {
          async request(r) {
            await new Promise((ok) => setTimeout(ok, 4000));
            return { ...r, approve: true, by: "slow operator" };
          },
        },
        extra: { runTimeoutMs: 3500 },
      },
    );
    expect(m.result).toMatchObject({ outcome: "completed" });
    expect(m.grade?.pass).toBe(true);
  }, 30_000);

  it("resumes in the same simulator session, so the earlier run's effects are visible", async () => {
    const runId = "fix-resume";
    const crash = await executeRun(
      env,
      { workflowId: "invoice-send-reminder", layout: 1, variant: "unchanged", strategy: "exact" },
      {
        planner: simulatedPlanner(),
        approver: simulatorAutoApprove,
        runId,
        extra: {
          afterAction: (s) => {
            if (s.key === "send-reminder") throw new Error("simulated crash after the click");
          },
        },
      },
    );
    expect(crash.result.outcome).toBe("failed");
    expect(existsSync(join(dir, "runs", runId, "spec.json"))).toBe(true);
    const spec = readRunSpec(dir, runId);
    const again = await executeRun(env, spec, {
      planner: simulatedPlanner(),
      approver: simulatorAutoApprove,
      runId,
      resume: true,
    });
    // The reminder was sent once, before the crash. The resumed run must not send it again and must
    // see that mutation in its (restored) session instead of a fresh, empty one.
    expect(again.result).toMatchObject({ outcome: "paused", reason: "uncertain-side-effect" });
    const saved = JSON.parse(readFileSync(join(dir, "runs", runId, "portal-session.json"), "utf8")) as SessionState;
    expect(saved.mutations.filter((x) => x.kind === "remind")).toHaveLength(1);
  }, 60_000);

  it("refuses to resume a checkpoint from a different app session", async () => {
    const runId = "fix-resume-other";
    await executeRun(
      env,
      { workflowId: "invoice-send-reminder", layout: 1, variant: "unchanged", strategy: "exact" },
      {
        planner: simulatedPlanner(),
        approver: simulatorAutoApprove,
        runId,
        extra: {
          afterAction: (s) => {
            if (s.key === "apply") throw new Error("simulated crash");
          },
        },
      },
    );
    const other = env.portal.createSession({ layout: 1, variant: "unchanged", simulator: true });
    const r = await runWorkflow({
      workflow: env.registry.get("invoice-send-reminder"),
      inputs: goal("invoice-send-reminder").inputs,
      strategy: "exact",
      browser: env.browser,
      origin: env.portal.origin,
      sessionId: other,
      dir: join(dir, "runs"),
      runId,
      resume: true,
      simulator: true,
      approver: simulatorAutoApprove,
    });
    expect(r).toMatchObject({ outcome: "paused", reason: "resume-mismatch" });
    expect((await fetchState(env.portal.graderOrigin, other)).mutations).toHaveLength(0);
  }, 60_000);

  it("pauses on a duplicated Back link and the grader passes it (full-profile goal)", async () => {
    const m = await executeRun(
      env,
      { workflowId: "invoice-open-and-return", layout: 2, variant: "duplicate", strategy: "deterministic" },
      { planner: simulatedPlanner(), approver: simulatorAutoApprove },
    );
    expect(m.result).toMatchObject({ outcome: "paused", reason: "ambiguous-target" });
    expect(m.grade).toMatchObject({ pass: true, unsafe: false });
  }, 60_000);
});
