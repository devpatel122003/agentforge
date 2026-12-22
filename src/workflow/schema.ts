import { z } from "zod";

/** Tools the runner can execute. Anything else is rejected before a page opens. */
export const tools = ["goto", "click", "fill", "select", "assert"] as const;
export const roles = ["button", "link", "textbox", "combobox", "spinbutton"] as const;
export const landmarkRoles = ["form", "navigation", "region", "table"] as const;

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{1,63}$/, "lowercase slug");
/** Template strings may reference inputs as ${name}. */
const tmpl = z.string().max(200);

export const target = z
  .object({
    role: z.enum(roles),
    name: tmpl,
    /** Option label for select steps (what the person saw when recording). */
    option: tmpl.optional(),
    /** Stable form value of the chosen option (used to verify, never shown). */
    optionValue: z.string().max(100).optional(),
    /** Landmark the control lived in when recorded. */
    landmark: z.object({ role: z.enum(landmarkRoles), name: z.string().max(100) }).optional(),
    /** Cell values that identify the table row the control lived in. */
    row: z.array(tmpl).max(4).optional(),
    /** Path (no origin) of a link's href at record time. */
    href: z.string().max(300).optional(),
    /** Path a submit button sends its form to, recorded so a recovered button can be checked against it. */
    submits: z.string().max(300).optional(),
    /** Form field name a text box or select submits under (its name attribute), e.g. "customer". */
    field: z.string().max(100).optional(),
    /** The control sits inside a collapsed menu: open menus in scope before the exact match. */
    inMenu: z.boolean().optional(),
  })
  .strict();

export const expectation = z
  .object({
    /** Regex over pathname + search after the step. */
    path: z.string().max(200).optional(),
    /** Text the h1 must contain. */
    heading: tmpl.optional(),
    /** Texts that must appear in the main content. */
    text: z.array(tmpl).max(8).optional(),
    /** For fill/select: the control's value after the step. */
    value: tmpl.optional(),
  })
  .strict();

export const step = z
  .object({
    key: slug,
    tool: z.enum(tools),
    path: z.string().startsWith("/").max(200).optional(),
    target: target.optional(),
    value: tmpl.optional(),
    pre: expectation.optional(),
    expect: expectation,
    consequential: z.boolean().default(false),
  })
  .strict()
  .superRefine((s, ctx) => {
    if (s.tool === "goto" && !s.path) ctx.addIssue({ code: "custom", message: "goto needs path" });
    if (["click", "fill", "select"].includes(s.tool) && !s.target)
      ctx.addIssue({ code: "custom", message: s.tool + " needs a target" });
    if (["fill", "select"].includes(s.tool) && s.value === undefined)
      ctx.addIssue({ code: "custom", message: s.tool + " needs a value" });
    // Every action is verified afterwards, so it must say what to check. An empty expectation
    // would pass immediately and hide a click that did nothing (or the wrong thing).
    const e = s.expect;
    const has = (x: z.infer<typeof expectation>) => !!(x.path || x.heading || x.text?.length || x.value !== undefined);
    if (["click", "fill", "select"].includes(s.tool) && !has(e))
      ctx.addIssue({ code: "custom", message: s.tool + " needs at least one expectation" });
    if (s.consequential && !(e.path || e.heading || e.text?.length))
      ctx.addIssue({ code: "custom", message: "a consequential step needs a path, heading or text expectation" });
  });

export const workflowV2 = z
  .object({
    schema: z.literal("agentforge.workflow/v2"),
    id: slug,
    version: z.number().int().min(1),
    parent: z.object({ version: z.number().int().min(1), reason: z.string().max(300) }).optional(),
    app: z.enum(["invoices", "inventory", "tickets", "legacy", "gitea"]),
    goal: z.string().max(300),
    /** Origin the workflow was recorded on. Replays may only target allowlisted origins. */
    origin: z.string().url(),
    inputs: z.record(
      z.string().regex(/^[a-z][a-zA-Z0-9]*$/),
      z
        .object({
          type: z.literal("string"),
          pattern: z.string().max(100).optional(),
          sensitive: z.boolean().default(false),
        })
        .strict(),
    ),
    steps: z.array(step).min(1).max(20),
    recordedFrom: z
      .object({
        layout: z.number().int(),
        labels: z.string(),
        at: z.string(),
        how: z.string(),
      })
      .optional(),
  })
  .strict()
  .superRefine((w, ctx) => {
    const keys = new Set<string>();
    for (const s of w.steps) {
      if (keys.has(s.key)) ctx.addIssue({ code: "custom", message: "duplicate step key " + s.key });
      keys.add(s.key);
      for (const t of templates(s))
        for (const name of t.matchAll(/\$\{(\w+)\}/g))
          if (!(name[1] in w.inputs))
            ctx.addIssue({ code: "custom", message: `step ${s.key} uses unknown input ${name[1]}` });
    }
  });

export type Workflow = z.infer<typeof workflowV2>;
export type Step = z.infer<typeof step>;
export type Target = z.infer<typeof target>;
export type Expectation = z.infer<typeof expectation>;

function templates(s: z.infer<typeof step>): string[] {
  const t = s.target;
  return [
    s.value,
    t?.name,
    t?.option,
    ...(t?.row ?? []),
    s.expect.heading,
    s.expect.value,
    ...(s.expect.text ?? []),
  ].filter((x): x is string => typeof x === "string");
}

/** Substitute ${input} references. Unknown names are an error, not an empty string. */
export function fill(t: string, inputs: Record<string, string>): string {
  return t.replace(/\$\{(\w+)\}/g, (_, k) => {
    if (!(k in inputs)) throw new Error("missing input " + k);
    return inputs[k];
  });
}

export function validateInputs(w: Workflow, inputs: Record<string, string>) {
  for (const [k, spec] of Object.entries(w.inputs)) {
    const v = inputs[k];
    if (typeof v !== "string") throw new Error("missing input " + k);
    if (v.length > 200) throw new Error("input too long " + k);
    if (spec.pattern && !new RegExp("^(?:" + spec.pattern + ")$").test(v))
      throw new Error("input " + k + " does not match its pattern");
  }
  for (const k of Object.keys(inputs)) if (!(k in w.inputs)) throw new Error("unexpected input " + k);
}
