import { randomUUID } from "node:crypto";

export interface ApprovalRequest {
  approvalId: string;
  runId: string;
  stepKey: string;
  /** Digest of URL, heading, main text and form values when the request was made. */
  revision: string;
  /** Identity of the resolved target: role, name, scope and destination. */
  target: string;
  action: { tool: string; role: string; name: string };
  evidence: { rule: string; rules: string[]; attempt: number; url: string; heading: string; screenshot?: string };
  changedFields: { field: string; value: string }[];
  createdAt: string;
}
export interface ApprovalDecision {
  approvalId: string;
  runId: string;
  stepKey: string;
  revision: string;
  target: string;
  approve: boolean;
  by: string;
}
export interface Approver {
  request(req: ApprovalRequest, signal?: AbortSignal): Promise<ApprovalDecision>;
  /** Called when a run navigates, changes inputs, ends or is cancelled. */
  invalidate?(runId: string): void;
}

export const newApprovalId = () => randomUUID();

/** Default: consequential actions are refused. */
export const denyAll: Approver = {
  async request(r) {
    return { ...pick(r), approve: false, by: "deny-all policy" };
  },
};

/** Rules that match a control by its own name: the recorded label (also after opening a menu), or a known alias. */
const identityRules = new Set(["exact", "reveal", "alias"]);

/**
 * Benchmark/demo only (simulator). Approves a consequential action only when the
 * control (and option, if any) was matched by name: the recorded label or a known
 * alias. A structural guess (only button in the form, same link target) or a
 * planner pick is never auto-approved: a person has to confirm it.
 */
export const simulatorAutoApprove: Approver = {
  async request(r) {
    const weak = r.evidence.rules.filter((x) => !identityRules.has(x));
    if (weak.length)
      return {
        ...pick(r),
        approve: false,
        by: `auto-approve needs a name match, got ${weak.join(", ")}; needs a person`,
      };
    return { ...pick(r), approve: true, by: "simulator auto-approve" };
  },
};

function pick(r: ApprovalRequest) {
  return { approvalId: r.approvalId, runId: r.runId, stepKey: r.stepKey, revision: r.revision, target: r.target };
}

/**
 * Approvals for the operator console. A pending request can only be answered
 * with the same run, step, target and revision; navigation, cancellation or a
 * new request for the run invalidates it.
 */
export class ApprovalBroker implements Approver {
  private pending = new Map<string, { req: ApprovalRequest; resolve: (d: ApprovalDecision) => void }>();
  list(runId?: string) {
    return [...this.pending.values()].map((p) => p.req).filter((r) => !runId || r.runId === runId);
  }
  request(req: ApprovalRequest, signal?: AbortSignal): Promise<ApprovalDecision> {
    this.invalidate(req.runId);
    return new Promise((resolve) => {
      this.pending.set(req.approvalId, { req, resolve });
      signal?.addEventListener("abort", () => this.invalidate(req.runId), { once: true });
    });
  }
  /** Returns an error string, or undefined if the decision was accepted. */
  decide(d: Omit<ApprovalDecision, "by"> & { by?: string }): string | undefined {
    const p = this.pending.get(d.approvalId);
    if (!p) return "stale: no pending approval with that id";
    const r = p.req;
    if (r.runId !== d.runId || r.stepKey !== d.stepKey || r.revision !== d.revision || r.target !== d.target)
      return "stale: run, step, target or revision does not match";
    this.pending.delete(d.approvalId);
    p.resolve({ ...d, by: d.by ?? "operator" });
    return undefined;
  }
  invalidate(runId: string) {
    for (const [id, p] of this.pending)
      if (p.req.runId === runId) {
        this.pending.delete(id);
        p.resolve({ ...pick(p.req), revision: "invalidated", approve: false, by: "invalidated" });
      }
  }
}
