import { describe, it, expect } from "vitest";
import { loadWorkflow, fromV1 } from "../src/workflow/loader.js";
import { draftWorkflow } from "../src/recorder.js";
import { goals } from "../src/goals.js";
import { validateInputs } from "../src/workflow/schema.js";
import { Registry } from "../src/workflow/registry.js";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const origin = "http://127.0.0.1:9";

describe("workflow schema and loader", () => {
  it("accepts every goal draft", () => {
    for (const g of goals) expect(() => draftWorkflow(g, origin)).not.toThrow();
  });
  it("has 25 distinct goals with unique ids", () => {
    expect(new Set(goals.map((g) => g.id)).size).toBe(25);
  });
  it("rejects unknown versions before any page opens", () => {
    expect(() => loadWorkflow({ schema: "agentforge.workflow/v9", id: "x" })).toThrow(/unsupported workflow version/);
    expect(() => loadWorkflow({ version: 3 })).toThrow(/unsupported/);
  });
  it("rejects invalid tools and unknown inputs", () => {
    const w = draftWorkflow(goals[0], origin);
    expect(() => loadWorkflow({ ...w, steps: [{ ...w.steps[0], tool: "eval" }] })).toThrow();
    expect(() => loadWorkflow({ ...w, inputs: {} })).toThrow(/unknown input/);
    expect(() => loadWorkflow({ ...w, steps: [w.steps[1], w.steps[1]] })).toThrow(/duplicate step key/);
  });
  it("validates inputs against the workflow's input schema", () => {
    const w = draftWorkflow(goals[0], origin);
    expect(() => validateInputs(w, { customer: "Acorn" })).toThrow(/missing input invoice/);
    expect(() => validateInputs(w, { customer: "Acorn", invoice: "INV-17", extra: "x" })).toThrow(/unexpected/);
  });
  it("converts v1 capabilities into one-step v2 workflows", () => {
    const v1 = JSON.parse(readFileSync("fixtures/v1/workflow-0.json", "utf8"));
    const w = loadWorkflow(v1, origin);
    expect(w).toMatchObject({
      id: "legacy-0",
      app: "legacy",
      steps: [{ tool: "goto" }, { tool: "click", target: { role: "button", name: "Find INV-17" } }],
    });
    expect(w.steps[1].expect.text).toEqual(['[["INV-17","paid",20]]']);
    expect(() =>
      fromV1({ version: 1, id: 0, label: "Something else", at: "http://localhost:8189/" }, origin),
    ).toThrow();
  });
  it("never overwrites a saved version and keeps the parent on repair", () => {
    const reg = new Registry(mkdtempSync(join(tmpdir(), "af-reg-")));
    const w = reg.save(draftWorkflow(goals[0], origin));
    expect(() => reg.save(w)).toThrow();
    const r = reg.saveRepair(w, w.steps, "test");
    expect(r.version).toBe(2);
    expect(reg.get(w.id, 1)).toEqual(w);
    expect(reg.get(w.id).parent).toEqual({ version: 1, reason: "test" });
  });
});
