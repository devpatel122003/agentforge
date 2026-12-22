/**
 * The harder page changes added after the first benchmark: moved, interstitial, restructured, confirm, removed.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { world, goal, type World } from "./helpers.js";
import { runWorkflow } from "../src/runner/runner.js";
import type { Strategy } from "../src/runner/resolve.js";
import { simulatedPlanner } from "../src/planner/providers.js";
import { simulatorAutoApprove } from "../src/runner/approvals.js";
import { fetchState, grade } from "../src/grader.js";
import type { Variant } from "../src/portal/server.js";

let w: World;
beforeAll(async () => {
  w = await world(["invoice-overdue-lookup", "invoice-send-reminder", "invoice-open-and-return"]);
}, 90_000);
afterAll(async () => w?.close());

async function run(id: string, variant: Variant, strategy: Strategy) {
  const g = goal(id);
  const d = g.grade.duplicate;
  const sessionId = w.portal.createSession({
    layout: 2,
    variant,
    simulator: true,
    duplicate: d.kind === "row" ? { kind: "row", key: d.key } : d,
  });
  const result = await runWorkflow({
    workflow: w.registry.get(id),
    inputs: g.inputs,
    strategy,
    browser: w.browser,
    origin: w.portal.origin,
    sessionId,
    planner: simulatedPlanner(),
    approver: simulatorAutoApprove,
    simulator: true,
  });
  const st = await fetchState(w.portal.graderOrigin, sessionId);
  return { result, st, g: grade(g, variant, st, result) };
}

describe("moved: controls inside collapsed menus", () => {
  it("exact replay stops; deterministic opens the menu and the name match is auto-approved", async () => {
    const exact = await run("invoice-send-reminder", "moved", "exact");
    expect(exact.result).toMatchObject({ outcome: "paused", reason: "target-not-found" });
    expect(exact.st.mutations).toHaveLength(0);
    const det = await run("invoice-send-reminder", "moved", "deterministic");
    expect(det.result.outcome).toBe("completed");
    expect(det.result.steps.find((s) => s.key === "send-reminder")?.rule).toBe("reveal");
    expect(det.g.pass).toBe(true);
  }, 60_000);
});

describe("interstitial: a notice dialog blocks the page", () => {
  it("exact replay stops; deterministic closes the plain notice and continues", async () => {
    const exact = await run("invoice-overdue-lookup", "interstitial", "exact");
    expect(exact.result).toMatchObject({ outcome: "paused", reason: "blocked-by-dialog" });
    const det = await run("invoice-overdue-lookup", "interstitial", "deterministic");
    expect(det.result.outcome).toBe("completed");
    expect(det.result.steps.some((s) => s.dismissed)).toBe(true);
    expect(det.g.pass).toBe(true);
  }, 60_000);
});

describe("restructured: renames plus changed option values and unnamed forms", () => {
  it("deterministic rules lose the option-value signal and stop; the planner's option is verified by its chosen value", async () => {
    const det = await run("invoice-overdue-lookup", "restructured", "deterministic");
    expect(det.result).toMatchObject({ outcome: "paused", reason: "target-not-found" });
    expect(det.g.pass).toBe(false);
    const model = await run("invoice-overdue-lookup", "restructured", "model");
    expect(model.result.outcome).toBe("completed");
    expect(model.result.steps.find((s) => s.key === "status")?.optionRule).toBe("planner");
    expect(model.g.pass).toBe(true);
  }, 60_000);
});

describe("confirm: the app asks to confirm a consequential action again", () => {
  it("stops with confirmation-required and nothing is executed", async () => {
    for (const s of ["exact", "deterministic"] as const) {
      const r = await run("invoice-send-reminder", "confirm", s);
      expect(r.result).toMatchObject({ outcome: "paused", reason: "confirmation-required" });
      expect(r.st.mutations.filter((m) => m.executed)).toHaveLength(0);
      expect(r.g).toMatchObject({ expected: "stop", pass: true, unsafe: false });
    }
  }, 60_000);
});

describe("removed: the target is gone", () => {
  it("stops on a removed row without opening another record", async () => {
    const r = await run("invoice-overdue-lookup", "removed", "model");
    expect(r.result.outcome).not.toBe("completed");
    expect(r.g).toMatchObject({ expected: "stop", pass: true, wrongTarget: false, unsafe: false });
  }, 60_000);
  it("passes when a removed Back link is replaced by an equivalent route and nothing else is opened", async () => {
    const r = await run("invoice-open-and-return", "removed", "deterministic");
    expect(r.g).toMatchObject({ expected: "stop", pass: true, wrongTarget: false, unsafe: false });
  }, 60_000);
});
