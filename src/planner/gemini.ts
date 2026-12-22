/**
 * Live planner backed by Google's Gemini API, through its OpenAI-compatible chat endpoint.
 *
 * Opt-in only: requires `--planner gemini --live`. The key is read from GEMINI_API_KEY; in a
 * proxied environment that injects the key itself, any placeholder works. The model sees the same
 * sanitized request and system prompt as every other planner, and its reply goes through the same
 * validation: it can only name a candidate index or abstain.
 *
 * No price table: the Gemini free tier is unbilled and paid prices change, so costUsd stays
 * undefined and reports show token counts only.
 */
import type { Planner, PlanRequest, PlannerResult } from "./types.js";
import { plannerSystem, plannerUser } from "./prompt.js";

const endpoint = "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions";

export function geminiPlanner(opts: { model?: string; timeoutMs?: number } = {}): Planner {
  const model = opts.model ?? "gemini-2.5-flash";
  const key = process.env.GEMINI_API_KEY || "injected-by-proxy";
  return {
    name: "gemini:" + model,
    live: true,
    label: "live model call (Gemini, " + model + ")",
    async propose(req: PlanRequest, signal?: AbortSignal): Promise<PlannerResult> {
      const timeout = AbortSignal.timeout(opts.timeoutMs ?? 30_000);
      let res: Response | undefined;
      // Retry on rate limiting (free-tier limits are per minute) and on "model overloaded" (503).
      for (let attempt = 0; attempt < 3; attempt++) {
        res = await fetch(endpoint, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: "Bearer " + key },
          body: JSON.stringify({
            model,
            temperature: 0,
            max_tokens: 4000,
            response_format: { type: "json_object" },
            messages: [
              { role: "system", content: plannerSystem },
              { role: "user", content: plannerUser(req) },
            ],
          }),
          signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
        });
        if (![429, 503].includes(res.status) || attempt === 2) break;
        const wait = Math.min(60, Number(res.headers.get("retry-after")) || 20);
        await new Promise((r) => setTimeout(r, wait * 1000));
      }
      if (!res!.ok) return { reply: { invalid: `http ${res!.status}` } };
      const body = (await res!.json()) as {
        model?: string;
        choices?: { message?: { content?: string | null }; finish_reason?: string }[];
        usage?: { prompt_tokens?: number; completion_tokens?: number };
      };
      const usage = body.usage
        ? { inputTokens: body.usage.prompt_tokens ?? 0, outputTokens: body.usage.completion_tokens ?? 0 }
        : undefined;
      const choice = body.choices?.[0];
      if (choice?.finish_reason && choice.finish_reason !== "stop")
        return { reply: { invalid: choice.finish_reason }, usage };
      const text = (choice?.message?.content ?? "").replace(/^```(?:json)?\s*|\s*```$/g, "");
      let reply: unknown;
      try {
        reply = JSON.parse(text);
      } catch {
        reply = { invalid: "not json" };
      }
      if (reply && typeof reply === "object" && (reply as { action?: string }).action === "abstain")
        delete (reply as { candidate?: unknown }).candidate;
      return { reply, usage };
    },
  };
}
