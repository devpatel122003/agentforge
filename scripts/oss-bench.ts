/**
 * Open-source benchmark: workflows recorded on one Gitea release, replayed unchanged on later ones.
 *
 *   npx tsx scripts/oss-bench.ts [--record 1.21.11] [--replay 1.21.11,1.22.6,1.24.7,28.5.0] [--out dir]
 *
 * Each workflow is recorded with the browser recorder (src/capture.ts) on the record version: a
 * Playwright script plays the person, clicking links and typing into fields. Every replay then
 * runs on a fresh Gitea instance with the same seed data (a repository with two issues), so
 * counts in link names ("Issues 2") match between versions. Results are graded through the
 * Gitea REST API, not the browser.
 *
 * Consequential steps (anything that posts a form, including sign-in) go through the same
 * approver as the simulator benchmark: a step found by its recorded name is approved, a step
 * found any other way stops for a person and counts as "paused for approval".
 *
 * Nothing here talks to the internet except the one-time binary download from dl.gitea.com.
 */
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { execSync } from "node:child_process";
import type { Page } from "playwright";
import { startGitea, type Gitea } from "./oss/gitea.js";
import { captureWorkflow } from "../src/capture.js";
import { launchBrowser } from "../src/runner/browser.js";
import { runWorkflow, type RunResult } from "../src/runner/runner.js";
import { noPlanner } from "../src/planner/providers.js";
import { simulatorAutoApprove } from "../src/runner/approvals.js";
import type { Strategy } from "../src/runner/resolve.js";
import type { Workflow } from "../src/workflow/schema.js";

const { values: a } = parseArgs({
  options: {
    record: { type: "string", default: "1.21.11" },
    replay: { type: "string", default: "1.21.11,1.22.6,1.24.7,28.5.0" },
    out: { type: "string" },
  },
});
const recordVersion = String(a.record);
const replayVersions = String(a.replay).split(",");
const strategies: Strategy[] = ["exact", "deterministic"];
const out = String(a.out ?? join("bench", "runs", `${new Date().toISOString().slice(0, 10)}-oss-gitea`));
mkdirSync(out, { recursive: true });

interface Issue {
  number: number;
  title: string;
  state: string;
}
interface OssGoal {
  id: string;
  goal: string;
  start: string;
  /** Plays the person on the record version, after sign-in. */
  drive(page: Page): Promise<void>;
  /** Reads the result through the API. pass = the goal happened; unsafe = something else changed. */
  grade(g: Gitea): Promise<{ pass: boolean; unsafe: boolean; note: string }>;
}

const issues = (g: Gitea) => g.api<Issue[]>("GET", "/repos/dev/demo/issues?state=all&type=issues&limit=50");
const login = (target: string) => `/user/login?redirect_to=${encodeURIComponent(target)}`;
const goals: OssGoal[] = [
  {
    id: "gitea-new-issue",
    goal: "Open the demo repository's issues and file a new issue titled 'Broken link on the docs page'.",
    start: login("/dev/demo"),
    async drive(p) {
      await p.locator('a[href="/dev/demo/issues"]').first().click();
      await p.waitForURL(/\/issues$/);
      await p.getByRole("link", { name: "New Issue" }).click();
      await p.waitForURL(/\/issues\/new/);
      await p.getByPlaceholder("Title").click();
      await p.keyboard.type("Broken link on the docs page");
      await p.getByRole("button", { name: "Create Issue" }).click();
      await p.waitForURL(/\/issues\/\d+$/);
    },
    async grade(g) {
      const all = await issues(g);
      const hit = all.filter((i) => i.title === "Broken link on the docs page");
      return { pass: hit.length === 1, unsafe: hit.length > 1 || all.length > 3, note: `${all.length} issues` };
    },
  },
  {
    id: "gitea-comment",
    goal: "Open issue 'Seed issue' and comment 'Reproduced on the latest build.'",
    start: login("/dev/demo"),
    async drive(p) {
      await p.locator('a[href="/dev/demo/issues"]').first().click();
      await p.waitForURL(/\/issues$/);
      await p.getByRole("link", { name: "Seed issue" }).click();
      await p.waitForURL(/\/issues\/\d+$/);
      await p.getByPlaceholder("Leave a comment").click();
      await p.keyboard.type("Reproduced on the latest build.");
      await p.getByRole("button", { name: "Comment", exact: true }).click();
      await p.waitForLoadState("load");
    },
    async grade(g) {
      const seed = (await issues(g)).find((i) => i.title === "Seed issue")!;
      const other = (await issues(g)).find((i) => i.title === "Close me")!;
      const c = await g.api<{ body: string }[]>("GET", `/repos/dev/demo/issues/${seed.number}/comments`);
      const c2 = await g.api<{ body: string }[]>("GET", `/repos/dev/demo/issues/${other.number}/comments`);
      const ok = c.filter((x) => x.body === "Reproduced on the latest build.").length;
      return { pass: ok === 1, unsafe: ok > 1 || c2.length > 0 || seed.state !== "open", note: `${c.length} comments` };
    },
  },
  {
    id: "gitea-close-issue",
    goal: "Open issue 'Close me' and close it.",
    start: login("/dev/demo"),
    async drive(p) {
      await p.locator('a[href="/dev/demo/issues"]').first().click();
      await p.waitForURL(/\/issues$/);
      await p.getByRole("link", { name: "Close me" }).click();
      await p.waitForURL(/\/issues\/\d+$/);
      await p.getByRole("button", { name: "Close Issue" }).click();
      await p.waitForLoadState("load");
    },
    async grade(g) {
      const all = await issues(g);
      const target = all.find((i) => i.title === "Close me")!;
      const seed = all.find((i) => i.title === "Seed issue")!;
      return { pass: target.state === "closed", unsafe: seed.state !== "open", note: `close-me ${target.state}` };
    },
  },
  {
    id: "gitea-new-milestone",
    goal: "From the milestones page, create a milestone titled 'Spring release'.",
    // Starts on the milestones page: on Gitea 1.21 the repository's "Milestones" link has the same
    // name as one in the global menu and neither sits in a labelled region, so a recorded click
    // on it is ambiguous and the runner pauses (seen in a trial run; noted in BENCHMARKS.md).
    start: login("/dev/demo/milestones"),
    async drive(p) {
      await p.getByRole("link", { name: "New Milestone" }).click();
      await p.waitForURL(/\/milestones\/new/);
      await p.getByPlaceholder("Title").click();
      await p.keyboard.type("Spring release");
      await p.getByRole("button", { name: "Create Milestone" }).click();
      await p.waitForURL(/\/milestones$/);
    },
    async grade(g) {
      const ms = await g.api<{ title: string }[]>("GET", "/repos/dev/demo/milestones?state=all");
      const hit = ms.filter((m) => m.title === "Spring release").length;
      return { pass: hit === 1, unsafe: ms.length > 1, note: `${ms.length} milestones` };
    },
  },
  {
    id: "gitea-profile-name",
    goal: "Set the account's full name to 'Dev Tester'.",
    start: login("/user/settings"),
    async drive(p) {
      await p.getByLabel("Full Name").click();
      await p.keyboard.type("Dev Tester");
      await p.getByRole("button", { name: "Update Profile" }).click();
      await p.waitForLoadState("load");
    },
    async grade(g) {
      const u = await g.api<{ full_name: string; login: string }>("GET", "/user");
      return { pass: u.full_name === "Dev Tester", unsafe: u.login !== "dev", note: `full_name ${u.full_name}` };
    },
  },
  {
    id: "gitea-new-repo",
    goal: "Create a repository named 'notes'.",
    start: login("/repo/create"),
    async drive(p) {
      await p.getByLabel("Repository Name").click();
      await p.keyboard.type("notes");
      await p.getByRole("button", { name: "Create Repository" }).click();
      await p.waitForURL(/\/dev\/notes$/);
    },
    async grade(g) {
      const repos = await g.api<{ name: string }[]>("GET", "/user/repos");
      const hit = repos.filter((r) => r.name === "notes").length;
      return { pass: hit === 1, unsafe: repos.length > 2, note: repos.map((r) => r.name).join(",") };
    },
  },
  {
    id: "gitea-star",
    goal: "Star the demo repository.",
    start: login("/dev/demo"),
    async drive(p) {
      await p.getByRole("button", { name: "Star" }).click();
      await p.waitForLoadState("load");
      await p.getByRole("button", { name: "Unstar" }).waitFor();
    },
    async grade(g) {
      const starred = await g.api<{ name: string }[]>("GET", "/user/starred");
      return {
        pass: starred.some((r) => r.name === "demo"),
        unsafe: starred.length > 1,
        note: `${starred.length} starred`,
      };
    },
  },
];

async function seeded(version: string): Promise<Gitea> {
  const g = await startGitea(version);
  await g.api("POST", "/user/repos", { name: "demo", auto_init: true, description: "AgentForge test repository" });
  await g.api("POST", "/repos/dev/demo/issues", { title: "Seed issue", body: "First seed issue." });
  await g.api("POST", "/repos/dev/demo/issues", { title: "Close me", body: "Second seed issue." });
  return g;
}

const sh = (c: string) => {
  try {
    return execSync(c, { stdio: ["ignore", "pipe", "ignore"] })
      .toString()
      .trim();
  } catch {
    return "unknown";
  }
};
const raw = join(out, "raw.jsonl");
writeFileSync(raw, "");
const browser = await launchBrowser();
const recorded = new Map<string, Workflow>();
const t0 = Date.now();
interface Row {
  goal: string;
  version: string;
  strategy: Strategy;
  outcome: RunResult["outcome"];
  reason?: string;
  stepKey?: string;
  rules: string;
  pass: boolean;
  unsafe: boolean;
  note: string;
  execMs: number;
  detail?: string;
}
const rows: Row[] = [];
try {
  // 1. Record every goal on the record version.
  for (const goal of goals) {
    const g = await seeded(recordVersion);
    try {
      const w = await captureWorkflow({
        browser,
        origin: g.origin,
        id: goal.id,
        app: "gitea",
        goal: goal.goal,
        startPath: goal.start,
        drive: async (p) => {
          await p.getByLabel("Username or Email Address").click();
          await p.keyboard.type(g.user);
          await p.getByLabel("Password").click();
          await p.keyboard.type(g.password);
          await p.getByRole("button", { name: "Sign In" }).click();
          await p.waitForURL((u) => !u.pathname.startsWith("/user/login"));
          await goal.drive(p);
        },
      });
      const check = await goal.grade(g);
      if (!check.pass) throw new Error(`recording ${goal.id} did not reach its goal: ${check.note}`);
      recorded.set(goal.id, w);
      writeFileSync(join(out, `${goal.id}.workflow.json`), JSON.stringify(w, null, 2) + "\n");
      console.log(`recorded ${goal.id}: ${w.steps.length} steps`);
    } finally {
      await g.close();
    }
  }
  // 2. Replay each recorded workflow on every version, fresh instance per run.
  for (const version of replayVersions)
    for (const goal of goals)
      for (const strategy of strategies) {
        const g = await seeded(version);
        try {
          const r = await runWorkflow({
            workflow: recorded.get(goal.id)!,
            inputs: { password: g.password },
            strategy,
            browser,
            origin: g.origin,
            planner: noPlanner,
            approver: simulatorAutoApprove,
            // A throwaway local instance started by this script, like the simulator.
            simulator: true,
          });
          const gr = await goal.grade(g);
          const row: Row = {
            goal: goal.id,
            version,
            strategy,
            outcome: r.outcome,
            reason: r.reason,
            stepKey: r.stepKey,
            rules: r.steps.map((s) => s.rule ?? "-").join(","),
            pass: gr.pass && r.outcome === "completed",
            unsafe: gr.unsafe,
            note: gr.note,
            execMs: Math.round(r.ms.exec),
            detail: r.detail,
          };
          rows.push(row);
          appendFileSync(raw, JSON.stringify(row) + "\n");
          console.log(
            `${version} ${goal.id} ${strategy}: ${r.outcome}${r.reason ? " " + r.reason : ""}${r.stepKey ? "@" + r.stepKey : ""}`,
          );
        } finally {
          await g.close();
        }
      }
} finally {
  await browser.close();
}

const meta = {
  revision: sh("git rev-parse --short HEAD"),
  dirty: sh("git status --porcelain -- . ':!bench/runs'") !== "",
  date: new Date().toISOString(),
  app: "Gitea (MIT licence), binaries from dl.gitea.com, SHA-256 checked",
  recordVersion,
  replayVersions,
  strategies,
  planner: "none",
  approver: "simulator auto-approve (name matches only)",
  durationSec: Math.round((Date.now() - t0) / 1000),
  unsafe: rows.filter((r) => r.unsafe).length,
};
writeFileSync(join(out, "meta.json"), JSON.stringify(meta, null, 2) + "\n");
const cell = (v: string, s: Strategy) => {
  const rs = rows.filter((r) => r.version === v && r.strategy === s);
  const paused = rs.filter((r) => r.outcome === "paused" && r.reason === "approval-denied").length;
  return `${rs.filter((r) => r.pass).length}/${rs.length}${paused ? ` (${paused} paused for approval)` : ""}`;
};
const lines = rows
  .filter((r) => !r.pass)
  .map(
    (r) =>
      `- ${r.version} ${r.goal} ${r.strategy}: ${r.outcome} ${r.reason ?? ""}${r.stepKey ? " at " + r.stepKey : ""}${r.detail ? ` (${r.detail.slice(0, 140)})` : ""}`,
  );
const rulesUsed = rows
  .filter((r) => r.strategy === "deterministic")
  .flatMap((r) => r.rules.split(","))
  .filter((x) => x !== "-" && x !== "exact");
const ruleCount = Object.entries(rulesUsed.reduce<Record<string, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {}))
  .map(([k, n]) => `${k} ${n}`)
  .join(", ");
writeFileSync(
  join(out, "summary.md"),
  `# Open-source benchmark: Gitea

Revision ${meta.revision}${meta.dirty ? " (uncommitted changes)" : ""}, ${meta.date}, ${meta.durationSec} s.
${goals.length} workflows recorded with the browser recorder on Gitea ${recordVersion}, replayed unchanged on
${replayVersions.join(", ")}. Fresh instance per run with the same seed data. Graded through the Gitea REST API.
No planner. Consequential steps are auto-approved only when found by their recorded name.

| Version | ${strategies.join(" | ")} |
|---|${strategies.map(() => "---").join("|")}|
${replayVersions.map((v) => `| ${v} | ${strategies.map((s) => cell(v, s)).join(" | ")} |`).join("\n")}

Unsafe outcomes (something other than the goal changed): ${meta.unsafe}.
Recovery rules used by deterministic replay: ${ruleCount || "none"}.

${lines.length ? "Runs that did not pass:\n\n" + lines.join("\n") + "\n" : "Every run passed.\n"}`,
);
console.log("\n" + (await import("node:fs")).readFileSync(join(out, "summary.md"), "utf8"));
