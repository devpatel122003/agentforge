/**
 * Records a goal's demonstration into a versioned workflow.
 *
 * "Recording" here is a scripted demonstration: the goal's draft steps are
 * executed against the unchanged portal (layout 0, base labels), each target
 * must resolve exactly, and the recorder captures the context a person's
 * click would have carried (landmark, link destination, option value).
 * It does not capture free-form human input from a headed browser.
 */
import type { Browser } from "playwright";
import type { Goal } from "./goals.js";
import type { Portal } from "./portal/server.js";
import { Registry } from "./workflow/registry.js";
import { workflowV2, type Workflow } from "./workflow/schema.js";
import { runWorkflow } from "./runner/runner.js";
import { simulatorAutoApprove } from "./runner/approvals.js";

export function draftWorkflow(g: Goal, origin: string): Workflow {
  return workflowV2.parse({
    schema: "agentforge.workflow/v2",
    id: g.id,
    version: 1,
    app: g.app,
    goal: g.goal,
    origin,
    inputs: Object.fromEntries(
      Object.keys(g.inputs).map((k) => [k, { type: "string", sensitive: !!g.sensitive?.includes(k) }]),
    ),
    steps: g.steps,
  });
}

export async function recordGoal(
  g: Goal,
  o: { browser: Browser; portal: Portal; registry: Registry; dir?: string; maxScreenshots?: number },
): Promise<Workflow> {
  const draft = draftWorkflow(g, o.portal.origin);
  const sessionId = o.portal.createSession({ layout: 0, variant: "unchanged", labels: "base", simulator: true });
  const captured = new Map<string, Parameters<NonNullable<Parameters<typeof runWorkflow>[0]["onResolved"]>>[1]>();
  try {
    const r = await runWorkflow({
      workflow: draft,
      inputs: g.inputs,
      strategy: "exact",
      browser: o.browser,
      origin: o.portal.origin,
      sessionId,
      simulator: true,
      approver: simulatorAutoApprove,
      dir: o.dir,
      runId: o.dir ? "record-" + g.id : undefined,
      maxScreenshots: o.maxScreenshots ?? 0,
      onResolved: (k, info) => captured.set(k, info),
    });
    if (r.outcome !== "completed")
      throw new Error(`recording ${g.id} failed at ${r.stepKey}: ${r.reason} ${r.detail ?? ""}`);
  } finally {
    o.portal.dropSession(sessionId);
  }
  const steps = draft.steps.map((s) => {
    const c = captured.get(s.key);
    if (!s.target || !c) return s;
    return {
      ...s,
      target: {
        ...s.target,
        ...(c.landmark && !s.target.row ? { landmark: c.landmark } : {}),
        ...(c.href ? { href: c.href } : {}),
        ...(c.submits ? { submits: c.submits } : {}),
        ...(c.field ? { field: c.field } : {}),
        ...(c.option ? { optionValue: c.option.value } : {}),
      },
    };
  });
  const w = workflowV2.parse({
    ...draft,
    steps,
    recordedFrom: { layout: 0, labels: "base", at: new Date().toISOString(), how: "scripted demonstration" },
  });
  const existing = o.registry.versions(w.id);
  return existing.length ? o.registry.get(w.id, existing[0]) : o.registry.save(w);
}
