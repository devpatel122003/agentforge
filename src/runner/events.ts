import { appendFileSync } from "node:fs";

export type EventType =
  | "run.start"
  | "run.restore"
  | "step.start"
  | "attempt"
  | "action"
  | "approval.request"
  | "approval.decision"
  | "step.verified"
  | "step.skipped"
  | "span"
  | "policy.block"
  | "screenshot"
  | "run.end";

export interface RunEvent {
  runId: string;
  seq: number;
  ts: string;
  type: EventType;
  strategy: string;
  stepKey?: string;
  attempt?: number;
  outcome?: string;
  reason?: string;
  rule?: string;
  modelCalls: number;
  ms?: number;
  data?: Record<string, unknown>;
}

/**
 * Sequenced, sanitized event log. Values of inputs marked sensitive are replaced
 * before anything is written or streamed; long strings are truncated. Raw page
 * text is never logged, only short labels and reasons.
 */
export class EventLog {
  seq = 0;
  modelCalls = 0;
  readonly events: RunEvent[] = [];
  constructor(
    readonly runId: string,
    readonly strategy: string,
    private secrets: string[],
    private file?: string,
    private listener?: (e: RunEvent) => void,
  ) {}
  emit(e: Omit<RunEvent, "runId" | "seq" | "ts" | "strategy" | "modelCalls">): RunEvent {
    const ev = sanitize(
      {
        runId: this.runId,
        seq: ++this.seq,
        ts: new Date().toISOString(),
        strategy: this.strategy,
        modelCalls: this.modelCalls,
        ...e,
      },
      this.secrets,
    ) as RunEvent;
    this.events.push(ev);
    if (this.file) appendFileSync(this.file, JSON.stringify(ev) + "\n");
    this.listener?.(ev);
    return ev;
  }
  async span<T>(name: string, stepKey: string | undefined, fn: () => Promise<T>): Promise<T> {
    const t = performance.now();
    try {
      return await fn();
    } finally {
      this.emit({ type: "span", stepKey, reason: name, ms: Math.round(performance.now() - t) });
    }
  }
}

export function sanitize(v: unknown, secrets: string[]): unknown {
  if (typeof v === "string") {
    let s = v;
    for (const x of secrets) if (x) s = s.split(x).join("[redacted]");
    return s.length > 300 ? s.slice(0, 300) + "…" : s;
  }
  if (Array.isArray(v)) return v.map((x) => sanitize(x, secrets));
  if (v && typeof v === "object")
    return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x, secrets)]));
  return v;
}
