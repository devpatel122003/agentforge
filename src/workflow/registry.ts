import { mkdirSync, readdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { loadWorkflow } from "./loader.js";
import { workflowV2, type Step, type Workflow } from "./schema.js";

/**
 * File-based workflow registry. Each version is written once (`wx` flag) and
 * never modified: a repair always becomes a new version with a parent pointer,
 * so earlier capability versions stay available for replay and audit.
 */
export class Registry {
  constructor(
    readonly dir: string,
    readonly legacyOrigin?: string,
  ) {
    mkdirSync(dir, { recursive: true });
  }
  private file(id: string, v: number) {
    if (!/^[a-z0-9][a-z0-9-]{1,63}$/.test(id)) throw new Error("bad workflow id");
    return join(this.dir, id, `v${v}.json`);
  }
  save(w: Workflow): Workflow {
    const parsed = workflowV2.parse(w);
    mkdirSync(join(this.dir, parsed.id), { recursive: true });
    writeFileSync(this.file(parsed.id, parsed.version), JSON.stringify(parsed, null, 2) + "\n", {
      flag: "wx",
    });
    return parsed;
  }
  versions(id: string): number[] {
    const d = join(this.dir, id);
    if (!existsSync(d)) return [];
    return readdirSync(d)
      .map((f) => /^v(\d+)\.json$/.exec(f)?.[1])
      .filter((x): x is string => !!x)
      .map(Number)
      .sort((a, b) => a - b);
  }
  get(id: string, version?: number): Workflow {
    const vs = this.versions(id);
    const v = version ?? vs[vs.length - 1];
    if (v === undefined || !vs.includes(v)) throw new Error(`unknown workflow ${id}@${version ?? "latest"}`);
    return loadWorkflow(JSON.parse(readFileSync(this.file(id, v), "utf8")), this.legacyOrigin);
  }
  list(): { id: string; versions: number[]; goal: string; app: string }[] {
    return readdirSync(this.dir, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => {
        const versions = this.versions(d.name);
        if (!versions.length) return undefined;
        const w = this.get(d.name);
        return { id: d.name, versions, goal: w.goal, app: w.app };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .sort((a, b) => a.id.localeCompare(b.id));
  }
  /** Save a graded repair as the next version. The base version is untouched. */
  saveRepair(base: Workflow, steps: Step[], reason: string): Workflow {
    const latest = Math.max(...this.versions(base.id), base.version);
    return this.save({
      ...base,
      version: latest + 1,
      parent: { version: base.version, reason },
      steps,
    });
  }
}
