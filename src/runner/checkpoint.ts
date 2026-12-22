import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { z } from "zod";

export const checkpointSchema = z.object({
  schema: z.literal("agentforge.checkpoint/v1"),
  runId: z.string(),
  workflowId: z.string(),
  version: z.number(),
  strategy: z.string(),
  inputsDigest: z.string(),
  /** Non-sensitive inputs only; sensitive ones must be supplied again on resume. */
  inputs: z.record(z.string(), z.string()),
  sessionId: z.string().optional(),
  completed: z.array(z.string()),
  /** URL after the most recent completed step that changed the page. */
  lastUrl: z.string(),
  /** Steps completed since lastUrl that only changed page-local form state. */
  localSince: z.array(z.string()),
  /** A consequential step that was started but not verified. */
  inFlight: z.string().optional(),
  /** Whether the in-flight step's expectation already held before it acted. If so, it cannot confirm the effect on resume. */
  inFlightPreHeld: z.boolean().optional(),
  updatedAt: z.string(),
});
export type Checkpoint = z.infer<typeof checkpointSchema>;

/** Test hook: called between writing the temp file and renaming it. */
export const checkpointHooks: { beforeRename?: (file: string) => void } = {};

/** Atomic write: temp file + rename. A crash leaves the previous checkpoint intact. */
export function saveCheckpoint(file: string, c: Checkpoint) {
  const tmp = file + ".tmp";
  writeFileSync(tmp, JSON.stringify(checkpointSchema.parse(c)));
  checkpointHooks.beforeRename?.(file);
  renameSync(tmp, file);
}
export function readCheckpoint(file: string): Checkpoint | undefined {
  if (!existsSync(file)) return undefined;
  return checkpointSchema.parse(JSON.parse(readFileSync(file, "utf8")));
}
