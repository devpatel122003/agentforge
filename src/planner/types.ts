import { z } from "zod";

/** What a planner is shown. Only sanitized, page-visible information. */
export interface PlanRequest {
  tool: "click" | "fill" | "select";
  role: string;
  /** Accessible name (or option label) recorded at demonstration time. */
  recordedName: string;
  /** What is being chosen: a control, or an option inside a select. */
  choosing: "control" | "option";
  scope: string;
  candidates: { index: number; role: string; name: string }[];
}

/** The only replies a planner may give. Anything else is rejected. */
export const planReply = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("choose"),
      candidate: z.number().int().min(0),
      reason: z.string().max(300).optional(),
    })
    .strict(),
  z.object({ action: z.literal("abstain"), reason: z.string().max(300).optional() }).strict(),
]);
export type PlanReply = z.infer<typeof planReply>;

export interface PlannerResult {
  reply: unknown;
  usage?: { inputTokens: number; outputTokens: number };
  /** USD if the price is known for this provider, otherwise undefined. */
  costUsd?: number;
}
export interface Planner {
  name: string;
  /** true only for providers that make network calls to a real model. */
  live: boolean;
  /** Human-readable label shown in reports next to any result from this planner. */
  label: string;
  propose(req: PlanRequest, signal?: AbortSignal): Promise<PlannerResult>;
}
