import { z } from "zod";
import { workflowV2, type Workflow } from "./schema.js";
import { tasks as legacyTasks } from "../legacy/engine.js";

/** The v1 capability format written by the original engine (src/legacy/engine.ts). */
export const capabilityV1 = z
  .object({
    version: z.literal(1),
    id: z.number().int().min(0).max(9),
    label: z.string(),
    at: z.literal("http://localhost:8189/"),
  })
  .strict();

const legacyRows: [string, string, number][] = [
  ["INV-17", "paid", 20],
  ["INV-24", "overdue", 10],
  ["INV-35", "paid", 30],
];

/**
 * Load any supported workflow document. Unknown versions and invalid tools are
 * rejected here, before a browser page is opened.
 *
 * @param legacyOrigin where the legacy portal is served now (v1 files only)
 */
export function loadWorkflow(doc: unknown, legacyOrigin?: string): Workflow {
  if (typeof doc !== "object" || doc === null) throw new Error("workflow must be an object");
  const d = doc as Record<string, unknown>;
  if (d.schema === "agentforge.workflow/v2") return workflowV2.parse(doc);
  if (d.schema === undefined && d.version === 1) {
    if (!legacyOrigin) throw new Error("v1 workflow needs a legacy origin");
    return fromV1(capabilityV1.parse(doc), legacyOrigin);
  }
  throw new Error("unsupported workflow version: " + String(d.schema ?? d.version ?? "none"));
}

/** Convert a v1 one-click capability into an equivalent single-step v2 workflow. */
export function fromV1(c: z.infer<typeof capabilityV1>, legacyOrigin: string): Workflow {
  const t = legacyTasks[c.id];
  if (t.label !== c.label && t.alias !== c.label) throw new Error("v1 label does not belong to task " + c.id);
  const ids = t.expectedRows.split(",");
  const rows = ids.map((n) => legacyRows.find((r) => r[0] === "INV-" + n)!);
  return workflowV2.parse({
    schema: "agentforge.workflow/v2",
    id: "legacy-" + c.id,
    version: 1,
    app: "legacy",
    goal: c.label,
    origin: legacyOrigin,
    inputs: {},
    steps: [
      { key: "open", tool: "goto", path: "/", expect: {} },
      {
        key: "click-" + c.id,
        tool: "click",
        target: { role: "button", name: c.label },
        expect: { text: [JSON.stringify(rows)] },
      },
    ],
    recordedFrom: { layout: 0, labels: "base", at: c.at, how: "converted from v1 capability" },
  });
}
