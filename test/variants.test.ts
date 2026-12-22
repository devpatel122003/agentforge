/**
 * The harder page changes added after the first benchmark: moved, interstitial, restructured, confirm, removed.
 * Also the early-exit rule for the exact wait: renamed controls are recovered without waiting out the
 * timeout, and late controls are still waited for.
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
  w = await world([
    "invoice-overdue-lookup",
    "invoice-send-reminder",
    "invoice-open-and-return",
    "invoice-next-page",
    "ticket-pending-queue",
    "stock-warehouse-filter",
    "ticket-next-page",
  ]);
}, 90_000);
afterAll(async () => w?.close());

async function run(id: string, variant: Variant, strategy: Strategy, layout = 2) {
  const g = goal(id);
  const d = g.grade.duplicate;
  const sessionId = w.portal.createSession({
    layout,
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

describe("waiting for the recorded name", () => {
  it("still waits for controls that render late (delayed), with recovery strategies too", async () => {
    // Regression: stopping the wait after a fixed settle time paused these two goals.
    for (const id of ["invoice-next-page", "ticket-pending-queue"]) {
      const det = await run(id, "delayed", "deterministic");
      expect(det.result.outcome).toBe("completed");
      expect(det.result.steps.every((s) => !s.rule || s.rule === "exact")).toBe(true);
      expect(det.g.pass).toBe(true);
    }
  }, 60_000);
  it("stops waiting early when a renamed control with the recorded destination is already there", async () => {
    const t0 = Date.now();
    const det = await run("invoice-next-page", "renamed", "deterministic");
    expect(det.result.outcome).toBe("completed");
    expect(det.g.pass).toBe(true);
    // The old behaviour waited the full 1.5 s per renamed step before any rule ran.
    expect(Date.now() - t0).toBeLessThan(1500 * det.result.steps.filter((s) => s.rule && s.rule !== "exact").length);
  }, 60_000);
});

describe("select whose option values were renumbered", () => {
  it("checks the chosen option by its own value, so a correct pick is not reported as a failure", async () => {
    // Regression from the full benchmark at 9b781b9: on restructured pages the warehouse select was
    // found by its form name and "Denver" by its label, but the check compared against the recorded
    // value "denver" while the page now uses "r-denver", so 8 runs ended as failed.
    const det = await run("stock-warehouse-filter", "restructured", "deterministic");
    expect(det.result.outcome).not.toBe("failed");
    const step = det.result.steps.find((s) => s.key === "warehouse");
    expect(step?.rule).toBe("field");
    expect(det.st.mutations).toHaveLength(0);
  }, 60_000);
});

describe("form that lost its name", () => {
  it("stops waiting once a form-level stand-in is on the page, but still waits for late content", async () => {
    // Timing profile at 90bc8f1: on restructured pages the filter form has no name, so each filter
    // step waited 1.5 s for the form and another 1.5 s for the recorded label (about 10 s per run).
    const g = goal("invoice-overdue-lookup");
    const waits = new Map<string, number>();
    const sessionId = w.portal.createSession({ layout: 2, variant: "restructured", simulator: true });
    const result = await runWorkflow({
      workflow: w.registry.get(g.id),
      inputs: g.inputs,
      strategy: "model",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId,
      planner: simulatedPlanner(),
      approver: simulatorAutoApprove,
      simulator: true,
      onEvent: (e) => {
        if (e.type === "span" && e.reason === "browser-wait" && e.stepKey)
          waits.set(e.stepKey, (waits.get(e.stepKey) ?? 0) + Number(e.ms ?? 0));
      },
    });
    expect(result.outcome).toBe("completed");
    expect(grade(g, "restructured", await fetchState(w.portal.graderOrigin, sessionId), result).pass).toBe(true);
    // The customer box keeps name="customer": a stand-in, so no full wait.
    expect(waits.get("customer") ?? 0).toBeLessThan(1500);
    // Late content has no stand-in yet, so delayed pages still complete with exact matches.
    for (const id of [
      "invoice-overdue-lookup",
      "invoice-next-page",
      "ticket-pending-queue",
      "invoice-open-and-return",
    ]) {
      const det = await run(id, "delayed", "deterministic");
      expect(det.result.outcome, id).toBe("completed");
      expect(
        det.result.steps.every((s) => !s.rule || s.rule === "exact"),
        id,
      ).toBe(true);
    }
  }, 120_000);
});

describe("landmark that renders late", () => {
  it("waits for the recorded landmark instead of settling on another one of the same role", async () => {
    // Full benchmark at f726940: on the delayed page the header nav exists before the "Pagination"
    // nav renders, and the landmark wait accepted any navigation landmark, so it ended in a few ms
    // and "Next page" was once found by its link target instead of its name.
    const g = goal("ticket-next-page");
    const waits: number[] = [];
    const sessionId = w.portal.createSession({ layout: 3, variant: "delayed", simulator: true });
    const result = await runWorkflow({
      workflow: w.registry.get(g.id),
      inputs: g.inputs,
      strategy: "deterministic",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId,
      planner: simulatedPlanner(),
      approver: simulatorAutoApprove,
      simulator: true,
      onEvent: (e) => {
        if (e.type === "span" && e.reason === "browser-wait" && e.stepKey === "next") waits.push(Number(e.ms));
      },
    });
    expect(result.outcome).toBe("completed");
    expect(result.steps.find((s) => s.key === "next")?.rule).toBe("exact");
    // The delayed page renders at least 300 ms late; the first wait is the landmark wait.
    expect(waits[0]).toBeGreaterThanOrEqual(250);
  }, 60_000);
});

describe("renamed landmark", () => {
  it("stops waiting for the recorded landmark once a landmark of that role holds a stand-in", async () => {
    // Timing run at b2d1037: a renamed "Filters" form made each filter step wait the 300 ms settle
    // time for the landmark before the stand-in check, about 900 ms on a three-step filter task.
    const g = goal("invoice-overdue-lookup");
    const waits = new Map<string, number>();
    const sessionId = w.portal.createSession({ layout: 2, variant: "renamed", simulator: true });
    const result = await runWorkflow({
      workflow: w.registry.get(g.id),
      inputs: g.inputs,
      strategy: "deterministic",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId,
      planner: simulatedPlanner(),
      approver: simulatorAutoApprove,
      simulator: true,
      onEvent: (e) => {
        if (e.type === "span" && e.reason === "browser-wait" && e.stepKey)
          waits.set(e.stepKey, (waits.get(e.stepKey) ?? 0) + Number(e.ms ?? 0));
      },
    });
    expect(result.outcome).toBe("completed");
    expect(waits.get("status") ?? 0).toBeLessThan(500);
  }, 60_000);
});
