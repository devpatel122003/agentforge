/**
 * Deterministic repair rules. No network, no model.
 *
 * The alias table is derived from the `dev` label set only. It must never read
 * the held-out `eval` set (test/holdout.test.ts checks this file's source).
 */
import { base, dev, labelKeys } from "../portal/labels.js";

export const norm = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}+]+/gu, " ")
    .trim();

const table = new Map<string, Set<string>>();
for (const k of labelKeys) {
  if (base[k] === dev[k]) continue;
  const key = norm(base[k]);
  if (!table.has(key)) table.set(key, new Set());
  table.get(key)!.add(dev[k]);
}

/**
 * Alternative accessible names for a recorded name: exact alias entries, then
 * prefix aliases ("View invoice INV-17" -> "Open invoice INV-17"), then the
 * v1 engine's alias rule ("Find INV-17" -> "Invoice Find INV-17").
 */
export function aliasesFor(name: string): string[] {
  const out = new Set<string>();
  for (const a of table.get(norm(name)) ?? []) out.add(a);
  for (const [k, vs] of table)
    if (norm(name).startsWith(k + " "))
      for (const v of vs) out.add(v + " " + name.trim().split(/\s+/).slice(k.split(" ").length).join(" "));
  out.add(name.replace(/^(\w+)/, "Invoice $1"));
  out.delete(name);
  return [...out];
}

export const aliasCount = () => table.size;
