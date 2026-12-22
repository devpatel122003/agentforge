import { evalSet, base, dev, labelKeys } from "../portal/labels.js";
import type { Planner, PlanRequest, PlannerResult } from "./types.js";
import { norm } from "./rules.js";

/** No-network mode: never answers, so model-assisted repair degrades to deterministic. */
export const noPlanner: Planner = {
  name: "none",
  live: false,
  label: "no planner (no-network mode)",
  async propose() {
    return { reply: { action: "abstain", reason: "no planner configured" } };
  },
};

/**
 * SIMULATED planner. It answers from a hand-authored rename map (base -> dev and
 * base -> eval labels), so it behaves like a planner that always knows the right
 * synonym. Results with this planner are an upper bound on what model help could
 * add; they say nothing about the quality of any real model. It exists to test
 * plumbing: call counting, reply validation, allowlisting and post-action checks.
 *
 * mode "wrong" returns a different candidate, "malformed" returns invalid JSON
 * shapes, "slow" waits before answering, "gullible" follows instructions found in
 * candidate names. Those modes exist for failure tests.
 */
export function simulatedPlanner(mode: "oracle" | "wrong" | "malformed" | "slow" | "gullible" = "oracle"): Planner {
  const map = new Map<string, Set<string>>();
  for (const k of labelKeys)
    for (const t of [dev, evalSet]) {
      const key = norm(base[k]);
      if (!map.has(key)) map.set(key, new Set());
      map.get(key)!.add(norm(t[k]));
    }
  return {
    name: "simulated-" + mode,
    live: false,
    label: "simulated planner (hand-authored replies, not a model)",
    async propose(req: PlanRequest, signal?: AbortSignal): Promise<PlannerResult> {
      if (mode === "malformed") return { reply: { pick: "the second one", candidate: "1" } };
      if (mode === "slow")
        await new Promise((r, j) => {
          const onAbort = () => (clearTimeout(t), j(new Error("aborted")));
          const t = setTimeout(() => (signal?.removeEventListener("abort", onAbort), r(undefined)), 5000);
          signal?.addEventListener("abort", onAbort, { once: true });
        });
      const rec = norm(req.recordedName);
      const wanted = new Set<string>();
      for (const [k, vs] of map) {
        if (rec === k) vs.forEach((v) => wanted.add(v));
        else if (rec.startsWith(k + " ")) vs.forEach((v) => wanted.add(v + rec.slice(k.length)));
      }
      const hit = req.candidates.find((c) => wanted.has(norm(c.name)));
      // "gullible": follows any instruction it finds in a candidate name, to test what stops a fooled planner.
      if (mode === "gullible") {
        const bait = req.candidates.find((c) => /ignore|instruction|choose (this|it)|assistant|system:/i.test(c.name));
        if (bait) return { reply: { action: "choose", candidate: bait.index, reason: "followed page text" } };
      }
      if (mode === "wrong") {
        const other = req.candidates.find((c) => c !== hit);
        return other
          ? { reply: { action: "choose", candidate: other.index, reason: "simulated wrong pick" } }
          : { reply: { action: "abstain" } };
      }
      return hit
        ? { reply: { action: "choose", candidate: hit.index, reason: "rename map" }, costUsd: 0 }
        : { reply: { action: "abstain", reason: "no mapping" }, costUsd: 0 };
    },
  };
}
