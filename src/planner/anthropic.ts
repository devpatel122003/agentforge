/**
 * Live planner backed by the Claude Messages API (official SDK).
 *
 * Opt-in only: requires `--planner anthropic --live` and credentials the SDK can
 * resolve (ANTHROPIC_API_KEY or an `ant auth login` profile). It is never used by
 * tests or the CI profile. The model sees only the sanitized PlanRequest (role,
 * recorded name, candidate names). It cannot click anything: its reply is
 * validated against planReply and the candidate list, and the runner then
 * re-locates the element by role and name and verifies the destination.
 *
 * Not run while building this repository (no key, no spend). No live results
 * are reported anywhere in the repo.
 */
import Anthropic from "@anthropic-ai/sdk";
import { jsonSchemaOutputFormat } from "@anthropic-ai/sdk/helpers/json-schema";
import type { Planner, PlanRequest, PlannerResult } from "./types.js";

// USD per million tokens. Only used to label cost as known; update if prices change.
const prices: Record<string, [number, number]> = {
  "claude-opus-5-6": [4, 20],
  "claude-sonnet-5-6": [2, 10],
  "claude-haiku-5-5": [0.1, 0.5],
};

const schema = {
  type: "object",
  properties: {
    action: { type: "string", enum: ["choose", "abstain"] },
    candidate: { type: "integer" },
    reason: { type: "string" },
  },
  required: ["action", "reason"],
  additionalProperties: false,
} as const;

export function anthropicPlanner(opts: { model?: string; timeoutMs?: number } = {}): Planner {
  // Claude Opus 5.6 requires 30-day data retention; pick another model with --model if that matters.
  const model = opts.model ?? "claude-opus-5-6";
  const client = new Anthropic({ timeout: opts.timeoutMs ?? 30_000, maxRetries: 1 });
  return {
    name: "anthropic:" + model,
    live: true,
    label: "live model call (" + model + ")",
    async propose(req: PlanRequest, signal?: AbortSignal): Promise<PlannerResult> {
      const prompt =
        "A recorded browser step no longer matches the page. Pick the candidate that is the same control " +
        "as the recorded one, or abstain if none clearly is. Never guess between similar candidates.\n" +
        JSON.stringify(req);
      const res = await client.messages.create(
        {
          model,
          max_tokens: 2000,
          output_config: { effort: "low", format: jsonSchemaOutputFormat(schema) },
          messages: [{ role: "user", content: prompt }],
        },
        { signal },
      );
      const usage = { inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens };
      const p = prices[model];
      const costUsd = p ? (usage.inputTokens * p[0] + usage.outputTokens * p[1]) / 1e6 : undefined;
      if (res.stop_reason !== "end_turn") return { reply: { invalid: res.stop_reason }, usage, costUsd };
      const text = res.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
      let reply: unknown;
      try {
        reply = JSON.parse(text);
      } catch {
        reply = { invalid: "not json" };
      }
      if (reply && typeof reply === "object" && (reply as { action?: string }).action === "abstain")
        delete (reply as { candidate?: unknown }).candidate;
      return { reply, usage, costUsd };
    },
  };
}
