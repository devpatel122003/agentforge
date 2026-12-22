import { it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { aliasesFor } from "../src/planner/rules.js";
import { evalSet, base, labelKeys } from "../src/portal/labels.js";

it("deterministic rules never read the held-out eval label set", () => {
  const src = readFileSync("src/planner/rules.ts", "utf8");
  expect(src).not.toMatch(/evalSet|labels\(|"eval"/);
});
it("no held-out rename is reachable through the alias table", () => {
  for (const k of labelKeys) {
    if (base[k] === evalSet[k]) continue;
    expect(aliasesFor(base[k])).not.toContain(evalSet[k]);
  }
});
it("aliases cover dev renames, including prefixed names", () => {
  expect(aliasesFor("Apply filters")).toContain("Filter");
  expect(aliasesFor("View invoice INV-17")).toContain("Open invoice INV-17");
});
