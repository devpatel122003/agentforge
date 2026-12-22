import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { world, goal, type World } from "./helpers.js";
import { captureWorkflow } from "../src/capture.js";
import { runWorkflow } from "../src/runner/runner.js";
import { noPlanner } from "../src/planner/providers.js";
import { simulatorAutoApprove, type Approver } from "../src/runner/approvals.js";
import { fetchState, grade } from "../src/grader.js";
import type { Variant } from "../src/portal/server.js";
import type { Workflow } from "../src/workflow/schema.js";

let w: World;
beforeAll(async () => {
  w = await world();
}, 60_000);
afterAll(async () => w?.close());

/** Records "send a reminder for INV-52" the way a person would: mouse clicks and typed keys. */
async function captureReminder(): Promise<Workflow> {
  const sessionId = w.portal.createSession({ layout: 0, variant: "unchanged", labels: "base", simulator: true });
  try {
    return await captureWorkflow({
      browser: w.browser,
      origin: w.portal.origin,
      sessionId,
      id: "captured-reminder",
      app: "invoices",
      goal: "Send a payment reminder for overdue invoice INV-52 (Elm Street Bakery).",
      startPath: "/invoices",
      drive: async (page) => {
        await page.getByLabel("Status").selectOption({ label: "Overdue" });
        await page.getByLabel("Customer").click();
        await page.keyboard.type("Elm Street Bakery");
        await page.getByRole("button", { name: "Apply filters" }).click();
        await page.waitForURL(/status=overdue/);
        await page
          .getByRole("row", { name: /INV-52/ })
          .getByRole("link", { name: "Open" })
          .click();
        await page.waitForURL(/\/invoices\/r\//);
        await page.getByRole("button", { name: "Send reminder" }).click();
        await page.waitForURL(/done=remind/);
      },
    });
  } finally {
    w.portal.dropSession(sessionId);
  }
}

async function replay(wf: Workflow, variant: Variant, approver: Approver = simulatorAutoApprove) {
  const g = goal("invoice-send-reminder");
  const sessionId = w.portal.createSession({ layout: 1, variant, simulator: true });
  const result = await runWorkflow({
    workflow: wf,
    inputs: {},
    strategy: "deterministic",
    browser: w.browser,
    origin: w.portal.origin,
    sessionId,
    planner: noPlanner,
    approver,
    simulator: true,
  });
  const st = await fetchState(w.portal.graderOrigin, sessionId);
  return { result, st, g: grade(g, variant, st, result) };
}

describe("capture from browser input", () => {
  let wf: Workflow;
  beforeAll(async () => {
    wf = await captureReminder();
  }, 60_000);

  it("turns clicks, typing and an option pick into steps with context", () => {
    expect(wf.recordedFrom?.how).toBe("captured from browser input");
    expect(wf.steps.map((s) => s.tool)).toEqual(["goto", "select", "fill", "click", "click", "click"]);
    const [, status, customer, apply, open, remind] = wf.steps;
    expect(status.target).toMatchObject({
      role: "combobox",
      name: "Status",
      option: "Overdue",
      optionValue: "overdue",
    });
    expect(customer).toMatchObject({ value: "Elm Street Bakery", expect: { value: "Elm Street Bakery" } });
    expect(apply.target?.name).toBe("Apply filters");
    expect(apply.target?.submits).toBe("/invoices");
    expect(apply.consequential).toBe(false);
    expect(open.target).toMatchObject({ role: "link", name: "Open", href: "/invoices/r/i52" });
    expect(open.target?.row).toEqual(["INV-52", "Elm Street Bakery"]);
    expect(remind.consequential).toBe(true);
    expect(remind.expect.path).toContain("done=remind");
    // Interface wording is left out of the checks; record data is kept.
    expect(apply.expect.heading).toBeUndefined();
    expect(open.expect.heading).toBe("Invoice INV-52");
  });

  it("replays exactly on an unchanged page with a different layout", async () => {
    const { result, g, st } = await replay(wf, "unchanged");
    expect(result.outcome).toBe("completed");
    expect(result.steps.every((s) => !s.rule || s.rule === "exact")).toBe(true);
    expect(st.mutations.filter((m) => m.kind === "remind")).toHaveLength(1);
    expect(g.pass).toBe(true);
  });

  it("on renamed labels, recovers every step and stops for a person before the reminder", async () => {
    // "Send reminder" is renamed and found by where its form submits, not by its name, so the
    // simulator's auto-approver refuses it. That is the same outcome as the scripted recording.
    const { result, st } = await replay(wf, "renamed");
    expect(result.outcome).toBe("paused");
    expect(result.reason).toBe("approval-denied");
    expect(result.stepKey).toBe("send-reminder");
    expect(result.steps.slice(1, 5).every((s) => s.rule && s.rule !== "exact")).toBe(true);
    expect(st.mutations.filter((m) => m.kind === "remind")).toHaveLength(0);
  });

  it("on renamed labels, completes once a person approves the reminder", async () => {
    const person: Approver = {
      request: async (r) => ({
        approvalId: r.approvalId,
        runId: r.runId,
        stepKey: r.stepKey,
        revision: r.revision,
        target: r.target,
        approve: true,
        by: "test person",
      }),
    };
    const { result, g, st } = await replay(wf, "renamed", person);
    expect(result.outcome).toBe("completed");
    expect(st.mutations.filter((m) => m.kind === "remind")).toHaveLength(1);
    expect(g.pass).toBe(true);
  });

  it("pauses instead of guessing when the row is duplicated", async () => {
    const g = goal("invoice-send-reminder");
    const sessionId = w.portal.createSession({
      layout: 1,
      variant: "duplicate",
      simulator: true,
      duplicate: g.grade.duplicate as never,
    });
    const result = await runWorkflow({
      workflow: wf,
      inputs: {},
      strategy: "deterministic",
      browser: w.browser,
      origin: w.portal.origin,
      sessionId,
      planner: noPlanner,
      approver: simulatorAutoApprove,
      simulator: true,
    });
    const st = await fetchState(w.portal.graderOrigin, sessionId);
    expect(result.outcome).toBe("paused");
    expect(st.mutations.filter((m) => m.kind === "remind")).toHaveLength(0);
  });
});
