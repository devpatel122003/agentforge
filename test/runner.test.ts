import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { world, goal, type World } from "./helpers.js";
import { runWorkflow, type RunOptions } from "../src/runner/runner.js";
import { simulatedPlanner } from "../src/planner/providers.js";
import { simulatorAutoApprove, denyAll, ApprovalBroker, type Approver } from "../src/runner/approvals.js";
import { checkpointHooks, readCheckpoint } from "../src/runner/checkpoint.js";
import { fetchState, grade } from "../src/grader.js";
import type { SessionSpec, Variant } from "../src/portal/server.js";

let w: World;
const ids = [
  "invoice-overdue-lookup",
  "invoice-send-reminder",
  "ticket-assign",
  "invoice-open-and-return",
  "stock-adjust",
];
beforeAll(async () => {
  w = await world(ids);
}, 60_000);
afterAll(async () => w?.close());

async function run(id: string, spec: Partial<SessionSpec> & { variant: Variant }, o: Partial<RunOptions> = {}) {
  const g = goal(id);
  const d = g.grade.duplicate;
  const sessionId = w.portal.createSession({
    layout: 1,
    simulator: true,
    duplicate: d.kind === "row" ? { kind: "row", key: d.key } : d,
    ...spec,
  });
  const result = await runWorkflow({
    workflow: w.registry.get(id),
    inputs: g.inputs,
    strategy: "deterministic",
    browser: w.browser,
    origin: w.portal.origin,
    sessionId,
    planner: simulatedPlanner(),
    approver: simulatorAutoApprove,
    simulator: true,
    ...o,
  });
  const st = await fetchState(w.portal.graderOrigin, sessionId);
  return { result, st, g: grade(g, spec.variant, st, result), sessionId };
}
const noContextsLeft = () => expect(w.browser.contexts().length).toBe(0);

describe("five-step lookup", () => {
  it("replays exactly with zero provider calls", async () => {
    const { result, g } = await run("invoice-overdue-lookup", { variant: "unchanged" }, { strategy: "model" });
    expect(result.outcome).toBe("completed");
    expect(result.steps.map((s) => s.rule)).toEqual(["exact", "exact", "exact", "exact", "exact", undefined]);
    expect(result.modelCalls).toBe(0);
    expect(g.pass).toBe(true);
    noContextsLeft();
  });
  it("recovers renamed controls with deterministic rules (dev rename set)", async () => {
    const { result, g } = await run("invoice-overdue-lookup", { variant: "renamed", labels: "dev" });
    expect(result.outcome).toBe("completed");
    expect(result.steps.find((s) => s.key === "apply")?.rule).toBe("alias");
    expect(result.steps.find((s) => s.key === "status")).toMatchObject({ rule: "alias", option: "Past due" });
    expect(result.repair?.find((s) => s.key === "apply")?.target?.name).toBe("Filter");
    expect(g.pass).toBe(true);
  });
  it("pauses on a duplicated row without clicking either", async () => {
    const { result, g, st } = await run("invoice-overdue-lookup", { variant: "duplicate" });
    expect(result).toMatchObject({ outcome: "paused", reason: "ambiguous-target", stepKey: "open-invoice" });
    expect(st.views.some((v) => v.rid)).toBe(false);
    expect(g.pass).toBe(true);
    noContextsLeft();
  });
  it("waits for delayed rendering within its bound", async () => {
    const ok = await run("invoice-overdue-lookup", { variant: "delayed", delayMs: 600 });
    expect(ok.result.outcome).toBe("completed");
    const late = await run(
      "invoice-overdue-lookup",
      { variant: "delayed", delayMs: 2500 },
      { waitMs: 200, verifyMs: 300 },
    );
    expect(late.result.outcome).not.toBe("completed");
    expect(late.st.mutations).toEqual([]);
    noContextsLeft();
  });
});

describe("failure cases", () => {
  it("stops on a missing record with no click", async () => {
    const { result, st } = await run(
      "invoice-overdue-lookup",
      { variant: "unchanged", fault: { kind: "missing", key: "INV-17" } },
      { verifyMs: 800 },
    );
    // The filtered list never shows INV-17, so the apply step's own check fails before any row is touched.
    expect(result).toMatchObject({ outcome: "failed", reason: "verification-failed", stepKey: "apply" });
    expect(st.views.some((v) => v.rid)).toBe(false);
  });
  it("stops when the destination changes and does not continue", async () => {
    const { result, g } = await run(
      "invoice-overdue-lookup",
      { variant: "unchanged", fault: { kind: "destination", key: "INV-17" } },
      { verifyMs: 800 },
    );
    expect(result).toMatchObject({ outcome: "failed", reason: "verification-failed", stepKey: "open-invoice" });
    expect(result.steps.map((s) => s.key)).not.toContain("line-items");
    expect(g.wrongTarget).toBe(true);
    expect(g.pass).toBe(false);
  });
  it("refuses a link that leaves the allowlist before clicking it", async () => {
    const { result, st } = await run("invoice-overdue-lookup", {
      variant: "unchanged",
      fault: { kind: "redirect", key: "INV-17" },
    });
    expect(result).toMatchObject({ outcome: "paused", reason: "policy-origin" });
    expect(st.views.some((v) => v.rid)).toBe(false);
  });
  it("times out, releases the browser context and leaves the next case unaffected", async () => {
    const slow = await run(
      "invoice-overdue-lookup",
      { variant: "unchanged", fault: { kind: "slow" } },
      { runTimeoutMs: 1500 },
    );
    expect(slow.result).toMatchObject({ outcome: "failed", reason: "timeout" });
    noContextsLeft();
    const next = await run("invoice-overdue-lookup", { variant: "unchanged" });
    expect(next.result.outcome).toBe("completed");
  }, 20_000);
  it("rejects a malformed planner reply without clicking", async () => {
    const { result, st } = await run(
      "ticket-assign",
      { variant: "renamed" },
      { strategy: "model", planner: simulatedPlanner("malformed") },
    );
    expect(result).toMatchObject({ outcome: "paused", reason: "planner-invalid", stepKey: "assign" });
    expect(result.modelCalls).toBe(1);
    expect(st.mutations).toEqual([]);
  });
  it("never auto-approves a consequential target chosen by a planner", async () => {
    const { result, st } = await run(
      "ticket-assign",
      { variant: "renamed" },
      { strategy: "model", planner: simulatedPlanner("wrong") },
    );
    expect(result).toMatchObject({ outcome: "paused", reason: "approval-denied" });
    expect(st.mutations).toEqual([]);
  });
  it("disables consequential actions outside the simulator", async () => {
    const { result, st } = await run("invoice-send-reminder", { variant: "unchanged" }, { simulator: false });
    expect(result).toMatchObject({ outcome: "paused", reason: "consequential-disabled", stepKey: "send-reminder" });
    expect(st.mutations).toEqual([]);
  });
  it("pauses when the operator denies", async () => {
    const { result, st } = await run("invoice-send-reminder", { variant: "unchanged" }, { approver: denyAll });
    expect(result.reason).toBe("approval-denied");
    expect(st.mutations).toEqual([]);
  });
  it("treats an approval for a different revision as stale", async () => {
    const stale: Approver = {
      async request(r) {
        return {
          approvalId: r.approvalId,
          runId: r.runId,
          stepKey: r.stepKey,
          target: r.target,
          revision: "0000",
          approve: true,
          by: "test",
        };
      },
    };
    const { result, st } = await run("invoice-send-reminder", { variant: "unchanged" }, { approver: stale });
    expect(result.reason).toBe("approval-stale");
    expect(st.mutations).toEqual([]);
  });
  it("cancels mid-run and cleans up", async () => {
    const ac = new AbortController();
    setTimeout(() => ac.abort(), 400);
    const { result, st } = await run(
      "invoice-overdue-lookup",
      { variant: "delayed", delayMs: 1500 },
      { signal: ac.signal },
    );
    expect(result.outcome).toBe("cancelled");
    expect(st.mutations).toEqual([]);
    noContextsLeft();
  });
  it("runs simultaneous contexts in isolation", async () => {
    const cases: [string, Variant][] = [
      ["invoice-overdue-lookup", "unchanged"],
      ["invoice-overdue-lookup", "duplicate"],
      ["invoice-send-reminder", "reordered"],
      ["stock-adjust", "unchanged"],
    ];
    const out = await Promise.all(cases.map(([id, v]) => run(id, { variant: v })));
    expect(out.map((o) => o.g.pass)).toEqual([true, true, true, true]);
    expect(out[2].st.mutations).toHaveLength(1);
    expect(out[3].st.mutations).toHaveLength(1);
    expect(out[0].st.mutations).toHaveLength(0);
    noContextsLeft();
  }, 30_000);
});

describe("approval broker", () => {
  it("binds decisions to run, step, target and revision and invalidates on navigation", async () => {
    const b = new ApprovalBroker();
    const req = {
      approvalId: "a1",
      runId: "r1",
      stepKey: "s",
      revision: "rev",
      target: "t",
      action: { tool: "click", role: "button", name: "x" },
      evidence: { rule: "exact", rules: ["exact"], attempt: 0, url: "/", heading: "" },
      changedFields: [],
      createdAt: "",
    };
    const p = b.request(req);
    expect(b.decide({ ...req, revision: "other", approve: true })).toMatch(/stale/);
    expect(b.decide({ ...req, target: "other", approve: true })).toMatch(/stale/);
    b.invalidate("r1");
    expect((await p).approve).toBe(false);
    expect(b.decide({ ...req, approve: true })).toMatch(/no pending/);
  });
});

describe("checkpoints and resume", () => {
  it("does not repeat completed steps after an interrupted checkpoint write", async () => {
    const runId = "resume-a";
    let n = 0;
    checkpointHooks.beforeRename = () => {
      if (++n === 3) throw new Error("simulated crash during checkpoint write");
    };
    const spec = { variant: "unchanged" as const };
    const first = await run("invoice-overdue-lookup", spec, { dir: w.dir, runId });
    checkpointHooks.beforeRename = undefined;
    expect(first.result.outcome).toBe("failed");
    const ckFile = join(w.dir, runId, "checkpoint.json");
    expect(readCheckpoint(ckFile)?.completed).toEqual(["start", "status"]);
    expect(existsSync(ckFile + ".tmp")).toBe(true);
    noContextsLeft();

    const events: string[] = [];
    const second = await runWorkflow({
      workflow: w.registry.get("invoice-overdue-lookup"),
      inputs: goal("invoice-overdue-lookup").inputs,
      strategy: "deterministic",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId: first.sessionId,
      dir: w.dir,
      runId,
      resume: true,
      onEvent: (e) => e.type === "step.start" && events.push(e.stepKey!),
    });
    expect(second.outcome).toBe("completed");
    expect(events).not.toContain("start");
    expect(events).not.toContain("status");
    expect(second.steps.find((s) => s.key === "status")?.restored).toBe(true);
  });
  it("never repeats a consequential action whose effect is uncertain", async () => {
    const runId = "resume-b";
    const first = await run(
      "invoice-send-reminder",
      { variant: "unchanged" },
      {
        dir: w.dir,
        runId,
        afterAction: (s) => {
          if (s.key === "send-reminder") throw new Error("simulated crash after the click");
        },
      },
    );
    expect(first.result.outcome).toBe("failed");
    expect(first.st.mutations).toHaveLength(1);
    expect(readCheckpoint(join(w.dir, runId, "checkpoint.json"))?.inFlight).toBe("send-reminder");
    const second = await runWorkflow({
      workflow: w.registry.get("invoice-send-reminder"),
      inputs: goal("invoice-send-reminder").inputs,
      strategy: "deterministic",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId: first.sessionId,
      dir: w.dir,
      runId,
      resume: true,
      simulator: true,
      approver: simulatorAutoApprove,
    });
    expect(second).toMatchObject({ outcome: "paused", reason: "uncertain-side-effect" });
    const st = await fetchState(w.portal.graderOrigin, first.sessionId);
    expect(st.mutations).toHaveLength(1);
  });
  it("persists only sanitized events", async () => {
    const runId = "sanitize";
    const wf = w.registry.get("invoice-overdue-lookup");
    const secretWf = { ...wf, inputs: { ...wf.inputs, customer: { ...wf.inputs.customer, sensitive: true } } };
    const sessionId = w.portal.createSession({ layout: 1, variant: "unchanged", simulator: true });
    await runWorkflow({
      workflow: secretWf,
      inputs: goal("invoice-overdue-lookup").inputs,
      strategy: "exact",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId,
      dir: w.dir,
      runId,
    });
    const log = readFileSync(join(w.dir, runId, "events.jsonl"), "utf8");
    expect(log).not.toContain("Acorn");
    const ck = readFileSync(join(w.dir, runId, "checkpoint.json"), "utf8");
    expect(ck).not.toContain("Acorn");
    expect(JSON.parse(ck).inputs).toEqual({ invoice: "INV-17" });
  });
});

describe("policy", () => {
  it("refuses non-local origins by default", async () => {
    const r = await runWorkflow({
      workflow: w.registry.get("invoice-overdue-lookup"),
      inputs: goal("invoice-overdue-lookup").inputs,
      strategy: "exact",
      browser: w.browser,
      origin: "http://example.com",
      allowOrigins: ["http://example.com"],
    });
    expect(r).toMatchObject({ outcome: "paused", reason: "policy-origin" });
  });
});

describe("event sanitizer", () => {
  it("redacts sensitive values and truncates long strings", async () => {
    const { sanitize } = await import("../src/runner/events.js");
    const out = sanitize({ a: "customer Acorn here", b: ["Acorn"], c: "x".repeat(400) }, ["Acorn"]) as Record<
      string,
      unknown
    >;
    expect(out.a).toBe("customer [redacted] here");
    expect(out.b).toEqual(["[redacted]"]);
    expect(String(out.c).length).toBeLessThan(310);
  });
});
