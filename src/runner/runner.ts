/**
 * Executes one workflow in one fresh browser context and reports what happened.
 * It never grades itself against the goal: grading reads portal server state
 * separately (src/grader.ts).
 */
import { createHash, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { Browser, BrowserContext, Locator, Page } from "playwright";
import { fill, validateInputs, type Expectation, type Step, type Workflow } from "../workflow/schema.js";
import type { Planner } from "../planner/types.js";
import { noPlanner } from "../planner/providers.js";
import { isolatedContext } from "./browser.js";
import { EventLog, sanitize, type RunEvent } from "./events.js";
import { capture, poll, resolveTarget, type Rule, type Strategy } from "./resolve.js";
import { denyAll, newApprovalId, type Approver, type ApprovalRequest } from "./approvals.js";
import { readCheckpoint, saveCheckpoint, type Checkpoint } from "./checkpoint.js";

export type Outcome = "completed" | "paused" | "failed" | "cancelled";
export type Reason =
  | "ok"
  | "ambiguous-target"
  | "target-not-found"
  | "planner-invalid"
  | "policy-origin"
  | "consequential-disabled"
  | "approval-denied"
  | "approval-stale"
  | "verification-failed"
  | "uncertain-side-effect"
  | "resume-mismatch"
  | "blocked-by-dialog"
  | "confirmation-required"
  | "timeout"
  | "cancelled"
  | "browser-error";

export interface StepRecord {
  key: string;
  tool: string;
  /** The rule that decided the step (the option's rule for a select whose option needed recovery). */
  rule?: Rule;
  /** For selects: the rule that found the control itself, and the rule that found the option. */
  controlRule?: Rule;
  optionRule?: Rule;
  /** A notice dialog that blocked the page was closed before this step (rule "dismiss-notice"). */
  dismissed?: boolean;
  attempt?: number;
  name?: string;
  option?: string;
  restored?: boolean;
  skipped?: boolean;
  ms: number;
}
export interface RunResult {
  runId: string;
  workflowId: string;
  version: number;
  strategy: Strategy;
  outcome: Outcome;
  reason: Reason;
  detail?: string;
  stepKey?: string;
  steps: StepRecord[];
  modelCalls: number;
  planner: { name: string; live: boolean; label: string };
  cost: { knownUsd: number; unknownCalls: number };
  ms: { setup: number; exec: number; cleanup: number };
  screenshots: string[];
  /** Proposed repaired steps when recovery changed any target. Save only after grading. */
  repair?: Step[];
  blocked: string[];
}

export interface RunOptions {
  workflow: Workflow;
  inputs: Record<string, string>;
  strategy: Strategy;
  browser: Browser;
  /** Origin the workflow runs against (the local portal). Must be in allowOrigins. */
  origin: string;
  allowOrigins?: string[];
  sessionId?: string;
  planner?: Planner;
  approver?: Approver;
  /** Consequential steps are disabled unless the target is the local simulator. */
  simulator?: boolean;
  runId?: string;
  dir?: string;
  maxScreenshots?: number;
  waitMs?: number;
  verifyMs?: number;
  runTimeoutMs?: number;
  signal?: AbortSignal;
  /** Allow a non-loopback origin. Off by default; nothing in this repo sets it. */
  allowNonLocal?: boolean;
  resume?: boolean;
  onEvent?: (e: RunEvent) => void;
  /** Called with each resolved target and its captured context (used by the recorder). */
  onResolved?: (
    stepKey: string,
    info: {
      name: string;
      option?: { label: string; value: string };
      landmark?: { role: "form" | "navigation" | "table"; name: string };
      href?: string;
      submits?: string;
      field?: string;
    },
  ) => void;
  /** Test hook: runs after a step's action and before its verification. */
  afterAction?: (step: Step) => Promise<void> | void;
  /** How long a person may take to answer an approval. The run clock is paused meanwhile. Default 15 min. */
  approvalTimeoutMs?: number;
}

class Stop extends Error {
  constructor(
    readonly outcome: Outcome,
    readonly reason: Reason,
    readonly detail?: string,
  ) {
    super(reason);
  }
}

const digest = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 16);

export async function runWorkflow(o: RunOptions): Promise<RunResult> {
  const t0 = performance.now();
  const w = o.workflow;
  validateInputs(w, o.inputs);
  const runId = o.runId ?? randomUUID();
  const dir = o.dir ? join(o.dir, runId) : undefined;
  if (dir) mkdirSync(dir, { recursive: true });
  const secrets = Object.entries(w.inputs)
    .filter(([, s]) => s.sensitive)
    .map(([k]) => o.inputs[k]);
  const planner = o.planner ?? noPlanner;
  const approver = o.approver ?? denyAll;
  const allow = o.allowOrigins ?? [o.origin];
  const waitMs = o.waitMs ?? 1500;
  const verifyMs = o.verifyMs ?? 3000;
  const maxShots = o.maxScreenshots ?? 0;
  const steps: StepRecord[] = [];
  const shots: string[] = [];
  const blocked: string[] = [];
  const repaired = new Map<string, Step>();
  let knownUsd = 0;
  let unknownCalls = 0;
  const offUsage = (e: RunEvent) => {
    if (e.rule === "planner" && e.outcome === "reply") {
      const c = (e.data as { costUsd?: number } | undefined)?.costUsd;
      if (typeof c === "number") knownUsd += c;
      else unknownCalls++;
    }
  };
  const log = new EventLog(runId, o.strategy, secrets, dir && join(dir, "events.jsonl"), (e) => {
    offUsage(e);
    o.onEvent?.(e);
  });

  const ckFile = dir && join(dir, "checkpoint.json");
  const prior = o.resume && ckFile ? readCheckpoint(ckFile) : undefined;
  if (o.resume && !prior) throw new Error("no checkpoint to resume for run " + runId);
  const inputsDigest = digest(JSON.stringify(Object.entries(o.inputs).sort()));
  if (prior && (prior.workflowId !== w.id || prior.version !== w.version || prior.inputsDigest !== inputsDigest))
    throw new Error("checkpoint belongs to a different workflow version or inputs");
  const ck: Checkpoint = prior ?? {
    schema: "agentforge.checkpoint/v1",
    runId,
    workflowId: w.id,
    version: w.version,
    strategy: o.strategy,
    inputsDigest,
    inputs: Object.fromEntries(Object.entries(o.inputs).filter(([k]) => !w.inputs[k]?.sensitive)),
    sessionId: o.sessionId,
    completed: [],
    lastUrl: "",
    localSince: [],
    updatedAt: new Date().toISOString(),
  };
  const persist = () => ckFile && saveCheckpoint(ckFile, { ...ck, updatedAt: new Date().toISOString() });

  // Bounded run duration and external cancellation share one controller. Created after the
  // checks above so a rejected resume leaves no timer or listener behind. The run clock is
  // paused while a person decides on an approval; that wait has its own bound.
  const ac = new AbortController();
  let timedOut = false;
  let remaining = o.runTimeoutMs ?? 30_000;
  let clockStart = performance.now();
  const expire = () => {
    timedOut = true;
    ac.abort();
  };
  let timer = setTimeout(expire, remaining);
  const pauseClock = () => {
    clearTimeout(timer);
    remaining -= performance.now() - clockStart;
  };
  const resumeClock = () => {
    clockStart = performance.now();
    timer = setTimeout(expire, Math.max(0, remaining));
  };
  const onAbort = () => ac.abort();
  o.signal?.addEventListener("abort", onAbort);
  const signal = ac.signal;

  let ctx: BrowserContext | undefined;
  let page: Page | undefined;
  let setupMs = 0;
  let outcome: Outcome = "completed";
  let reason: Reason = "ok";
  let detail: string | undefined;
  let failedStep: string | undefined;
  const tExecStart = { v: 0 };

  const shot = async (label: string) => {
    if (!dir || !page || shots.length >= maxShots) return;
    const f = join(dir, `${String(shots.length).padStart(2, "0")}-${label}.png`);
    try {
      await page.screenshot({ path: f });
      shots.push(f);
      log.emit({ type: "screenshot", stepKey: label, data: { file: f.split("/").pop() } });
    } catch {
      /* page gone */
    }
  };

  try {
    if (!allow.includes(o.origin)) throw new Stop("paused", "policy-origin", "run origin is not allowlisted");
    const host = new URL(o.origin).hostname;
    if (new URL(w.origin).hostname !== host)
      throw new Stop(
        "paused",
        "policy-origin",
        "workflow was recorded on a different host: " + new URL(w.origin).hostname,
      );
    if (!o.allowNonLocal && !["127.0.0.1", "localhost", "[::1]"].includes(host))
      throw new Stop("paused", "policy-origin", "only local demo origins are allowed by default");
    ctx = await isolatedContext(o.browser, {
      origin: o.origin,
      allow,
      sessionId: o.sessionId,
      onBlocked: (u) => {
        blocked.push(u);
        log.emit({ type: "policy.block", reason: "request to non-allowlisted origin blocked", data: { origin: u } });
      },
    });
    page = await ctx.newPage();
    page.setDefaultTimeout(Math.min(verifyMs, 10_000));
    setupMs = performance.now() - t0;
    tExecStart.v = performance.now();
    log.emit({
      type: "run.start",
      data: {
        workflow: w.id,
        version: w.version,
        steps: w.steps.length,
        planner: planner.label,
        resume: !!prior,
        simulator: !!o.simulator,
      },
    });

    // ---- resume: rebuild page state without repeating completed actions
    if (prior) {
      if (prior.sessionId !== o.sessionId)
        throw new Stop(
          "paused",
          "resume-mismatch",
          "checkpoint was taken in a different app session; its side effects cannot be checked here",
        );
      if (prior.lastUrl) await page.goto(new URL(prior.lastUrl, o.origin).href);
      for (const k of prior.localSince) {
        const s = w.steps.find((x) => x.key === k)!;
        const r = await resolveTarget({
          page,
          step: s,
          inputs: o.inputs,
          strategy: o.strategy,
          planner,
          log,
          waitMs,
          signal,
        });
        if (r.status !== "found") throw new Stop("paused", "resume-mismatch", "could not restore " + k);
        await act(page, s, r.locator, o.inputs, r.option?.label);
        steps.push({ key: k, tool: s.tool, restored: true, ms: 0 });
      }
      log.emit({ type: "run.restore", data: { completed: prior.completed, restoredLocal: prior.localSince } });
      if (prior.inFlight) {
        const s = w.steps.find((x) => x.key === prior.inFlight)!;
        const held = await verify(page, s.expect, o.inputs, undefined, 1500, signal);
        // An expectation that already held before the action proves nothing about the action.
        if (!held.ok || prior.inFlightPreHeld !== false)
          throw new Stop(
            "paused",
            "uncertain-side-effect",
            `step ${s.key} was started before the interruption and its effect cannot be confirmed; not repeating it`,
          );
        ck.completed.push(s.key);
        ck.inFlight = undefined;
        ck.inFlightPreHeld = undefined;
        persist();
        steps.push({ key: s.key, tool: s.tool, skipped: true, ms: 0 });
        log.emit({ type: "step.skipped", stepKey: s.key, reason: "effect already present after resume" });
      }
    }

    for (const step of w.steps) {
      if (ck.completed.includes(step.key)) continue;
      if (signal.aborted) throw new Stop(timedOut ? "failed" : "cancelled", timedOut ? "timeout" : "cancelled");
      const ts = performance.now();
      log.emit({ type: "step.start", stepKey: step.key, data: { tool: step.tool } });
      const rec: StepRecord = { key: step.key, tool: step.tool, ms: 0 };
      let changesUrl = false;
      let valueLoc: Locator | undefined;
      let stepExpect = step.expect;

      if (step.consequential && !o.simulator)
        throw new Stop(
          "paused",
          "consequential-disabled",
          "consequential actions only run against the local simulator",
        );

      if (step.tool === "goto") {
        const url = new URL(step.path!, o.origin);
        if (!allow.includes(url.origin)) throw new Stop("paused", "policy-origin", "goto outside allowlist");
        await page.goto(url.href);
        changesUrl = true;
        rec.rule = "exact";
        rec.attempt = 0;
      } else if (step.tool !== "assert") {
        if (await clearBlockingDialog(page, step)) rec.dismissed = true;
        const r = await resolveTarget({
          page,
          step,
          inputs: o.inputs,
          strategy: o.strategy,
          planner,
          log,
          waitMs,
          signal,
        });
        if (r.status === "ambiguous") throw new Stop("paused", "ambiguous-target", r.detail);
        if (r.status === "not-found") throw new Stop("paused", "target-not-found", r.detail);
        if (r.status === "planner-invalid") throw new Stop("paused", "planner-invalid", r.detail);
        rec.rule = r.option && r.option.rule !== "exact" ? r.option.rule : r.rule;
        if (r.option) {
          rec.controlRule = r.rule;
          rec.optionRule = r.option.rule;
        }
        rec.attempt = Math.max(r.attempt, r.option?.attempt ?? 0);
        rec.name = r.name;
        rec.option = r.option?.label;

        // Destination policy: never click a link that leaves the allowlist.
        const ctxInfo = await capture(r.locator);
        o.onResolved?.(step.key, { name: r.name, option: r.option, ...ctxInfo });
        const leaves = ctxInfo.href ?? ctxInfo.submits;
        if (step.tool === "click" && leaves && /^[a-z]+:\/\//i.test(leaves)) {
          const dest = new URL(leaves).origin;
          if (!allow.includes(dest)) throw new Stop("paused", "policy-origin", "link leads off the allowlist: " + dest);
        }

        if (step.consequential) {
          await approve(
            page,
            step,
            r.locator,
            [r.rule, ...(r.option ? [r.option.rule] : [])],
            rec.attempt,
            r.name,
            ctxInfo.href,
            r.option?.label,
          );
          ck.inFlight = step.key;
          ck.inFlightPreHeld = (await verify(page, step.expect, o.inputs, undefined, 0, signal)).ok;
          persist();
        }
        await log.span("action", step.key, () => act(page!, step, r.locator, o.inputs, r.option?.label));
        log.emit({
          type: "action",
          stepKey: step.key,
          rule: rec.rule,
          attempt: rec.attempt,
          data: { tool: step.tool, name: r.name },
        });
        await o.afterAction?.(step);
        changesUrl = step.tool === "click";
        if (rec.rule !== "exact" || (r.option && r.option.rule !== "exact"))
          repaired.set(step.key, repairStep(step, r.name, r.option, ctxInfo, o.inputs, r.rule));
        valueLoc = step.tool === "fill" || step.tool === "select" ? r.locator : undefined;
        // Check that the select now holds the option that was chosen, by that option's own value. The
        // option was already matched by its recorded label or a rule; its form value can differ from
        // the recorded one (a redesign that renumbers values keeps the label "Denver" but changes
        // "denver" to "r-denver"). The next step's own check verifies the result.
        if (r.option) stepExpect = { ...step.expect, value: r.option.value };
      }

      if (blocked.length)
        throw new Stop("paused", "policy-origin", "navigation to a non-allowlisted origin was blocked");
      const v = await log.span("validation", step.key, () =>
        verify(page!, stepExpect, o.inputs, valueLoc, verifyMs, signal),
      );
      if (!v.ok) {
        if (blocked.length)
          throw new Stop("paused", "policy-origin", "navigation to a non-allowlisted origin was blocked");
        // A consequential action that lands on a page asking to confirm again was not part of the
        // recording. Stop there: confirming would be a second consequential action nobody approved.
        if (step.consequential && (await asksForConfirmation(page!)))
          throw new Stop(
            "paused",
            "confirmation-required",
            "the app asked for a confirmation the workflow never recorded",
          );
        throw new Stop("failed", "verification-failed", v.missing.join("; "));
      }
      rec.ms = Math.round(performance.now() - ts);
      steps.push(rec);
      ck.completed.push(step.key);
      ck.inFlight = undefined;
      ck.inFlightPreHeld = undefined;
      if (changesUrl) {
        const u = new URL(page.url());
        ck.lastUrl = u.pathname + u.search;
        ck.localSince = [];
      } else if (step.tool === "fill" || step.tool === "select") ck.localSince.push(step.key);
      persist();
      log.emit({ type: "step.verified", stepKey: step.key, rule: rec.rule, attempt: rec.attempt, ms: rec.ms });
      await shot(step.key);
    }
  } catch (e) {
    if (e instanceof Stop) {
      outcome = e.outcome;
      reason = e.reason;
      detail = e.detail;
    } else if (signal.aborted) {
      outcome = timedOut ? "failed" : "cancelled";
      reason = timedOut ? "timeout" : "cancelled";
    } else {
      outcome = "failed";
      reason = "browser-error";
      detail = String((e as Error)?.message ?? e)
        .split("\n")[0]
        .slice(0, 200);
    }
    failedStep = w.steps.find((s) => !ck.completed.includes(s.key))?.key;
    await shot("stopped");
  } finally {
    clearTimeout(timer);
    o.signal?.removeEventListener("abort", onAbort);
    approver.invalidate?.(runId);
  }
  const tExec = performance.now();
  await ctx?.close().catch(() => {});
  const tEnd = performance.now();

  const result: RunResult = {
    runId,
    workflowId: w.id,
    version: w.version,
    strategy: o.strategy,
    outcome,
    reason,
    detail,
    stepKey: outcome === "completed" ? undefined : failedStep,
    steps,
    modelCalls: log.modelCalls,
    planner: { name: planner.name, live: planner.live, label: planner.label },
    cost: { knownUsd, unknownCalls },
    ms: {
      setup: Math.round(setupMs),
      exec: Math.round(tExecStart.v ? tExec - tExecStart.v : 0),
      cleanup: Math.round(tEnd - tExec),
    },
    screenshots: shots,
    repair: outcome === "completed" && repaired.size ? w.steps.map((s) => repaired.get(s.key) ?? s) : undefined,
    blocked,
  };
  log.emit({ type: "run.end", outcome, reason, stepKey: result.stepKey, data: { detail, ms: result.ms } });
  return result;

  /**
   * A modal dialog the recording never saw blocks the page. Exact replay stops. Recovery strategies close
   * it only if it is a plain notice: no form fields, no form that posts, exactly one button.
   * Anything else (a dialog that asks for input or confirms something) stops the run.
   */
  async function clearBlockingDialog(pg: Page, step: Step): Promise<boolean> {
    const dlg = pg.locator('[role="dialog"][aria-modal="true"]:visible, [role="alertdialog"]:visible, dialog[open]');
    if (!(await dlg.count())) return false;
    if (o.strategy === "exact")
      throw new Stop("paused", "blocked-by-dialog", "a dialog the workflow did not expect is open");
    const d = dlg.first();
    const fields = await d.locator('input:not([type="hidden"]), select, textarea').count();
    const posts = await d.locator('form[method="post" i]').count();
    const buttons = d.getByRole("button");
    if (fields || posts || (await buttons.count()) !== 1)
      throw new Stop("paused", "blocked-by-dialog", "a dialog that asks for input or confirmation is open");
    const label = ((await buttons.textContent()) ?? "").trim();
    await buttons.click();
    const gone = await poll(async () => ((await dlg.count()) === 0 ? true : undefined), 2000, signal);
    if (!gone) throw new Stop("paused", "blocked-by-dialog", "the notice dialog did not close");
    log.emit({
      type: "attempt",
      stepKey: step.key,
      rule: "dismiss-notice",
      outcome: "closed",
      data: { button: label },
    });
    return true;
  }

  async function approve(
    pg: Page,
    step: Step,
    loc: Locator,
    rules: Rule[],
    attempt: number,
    name: string,
    href?: string,
    option?: string,
  ) {
    // The approval is bound to the control, its row scope and the chosen option, not just the label.
    const t = step.target!;
    const row = (t.row ?? []).map((c) => fill(c, o.inputs)).join(",");
    const target = [t.role, name, href ?? "", row, option ?? ""].join("|");
    const rule = rules.find((x) => x !== "exact") ?? "exact";
    const revision = await pageRevision(pg);
    const fields = await loc.evaluate((el) => {
      const f = el.closest("form");
      if (!f) return [];
      return [...f.querySelectorAll("input,select,textarea")]
        .filter((x) => (x as HTMLInputElement).type !== "hidden")
        .map((x) => {
          const id = x.getAttribute("id");
          const label = id ? document.querySelector(`label[for="${id}"]`)?.textContent?.trim() : undefined;
          return { field: label ?? (x as HTMLInputElement).name, value: (x as HTMLInputElement).value };
        });
    });
    const heading =
      (await pg
        .locator("h1")
        .first()
        .textContent()
        .catch(() => "")) ?? "";
    let shotFile: string | undefined;
    if (dir) {
      shotFile = join(dir, `approval-${step.key}.png`);
      await pg.screenshot({ path: shotFile }).catch(() => (shotFile = undefined));
    }
    // Redact sensitive input values before the request leaves the runner (console API, logs).
    const req = sanitize(
      {
        approvalId: newApprovalId(),
        runId,
        stepKey: step.key,
        revision,
        target,
        action: { tool: step.tool, role: step.target!.role, name },
        evidence: {
          rule,
          rules,
          attempt,
          url: new URL(pg.url()).pathname + new URL(pg.url()).search,
          heading,
          screenshot: shotFile?.split("/").pop(),
        },
        changedFields: fields,
        createdAt: new Date().toISOString(),
      },
      secrets,
    ) as ApprovalRequest;
    log.emit({ type: "approval.request", stepKey: step.key, data: req as unknown as Record<string, unknown> });
    pauseClock();
    const waitAc = new AbortController();
    const relay = () => waitAc.abort();
    signal.addEventListener("abort", relay, { once: true });
    const approvalTimer = setTimeout(
      () => {
        timedOut = true;
        ac.abort();
      },
      o.approvalTimeoutMs ?? 15 * 60_000,
    );
    let d;
    try {
      d = await approver.request(req, waitAc.signal);
    } finally {
      clearTimeout(approvalTimer);
      signal.removeEventListener("abort", relay);
      if (!signal.aborted) resumeClock();
    }
    log.emit({
      type: "approval.decision",
      stepKey: step.key,
      outcome: d.approve ? "approved" : "denied",
      data: { by: d.by },
    });
    if (signal.aborted) throw new Stop(timedOut ? "failed" : "cancelled", timedOut ? "timeout" : "cancelled");
    if (!d.approve) {
      if (d.revision === "invalidated") throw new Stop("paused", "approval-stale", "approval invalidated");
      throw new Stop("paused", "approval-denied", "operator denied the action");
    }
    const now = await pageRevision(pg);
    if (
      d.approvalId !== req.approvalId ||
      d.runId !== runId ||
      d.stepKey !== step.key ||
      d.target !== req.target ||
      d.revision !== revision ||
      now !== revision
    )
      throw new Stop("paused", "approval-stale", "page or target changed after the approval was requested");
  }
}

async function pageRevision(page: Page): Promise<string> {
  const snap = await page.evaluate(() => {
    const main = document.querySelector("main") ?? document.body;
    const vals = [...document.querySelectorAll("input,select,textarea")].map((x) => (x as HTMLInputElement).value);
    return location.href + "\n" + (main as HTMLElement).innerText + "\n" + vals.join("\u0001");
  });
  return digest(snap);
}

async function act(page: Page, step: Step, loc: Locator, inputs: Record<string, string>, option?: string) {
  if (step.tool === "click") await loc.click();
  else if (step.tool === "fill") await loc.fill(fill(step.value!, inputs));
  else if (step.tool === "select") await loc.selectOption({ label: option! });
  void page;
}

/** Poll until every expectation holds or the time runs out. */
export async function verify(
  page: Page,
  ex: Expectation,
  inputs: Record<string, string>,
  valueLoc: Locator | undefined,
  ms: number,
  signal?: AbortSignal,
): Promise<{ ok: boolean; missing: string[] }> {
  let missing: string[] = [];
  const ok = await poll(
    async () => {
      missing = [];
      const u = new URL(page.url());
      if (ex.path && !new RegExp(ex.path).test(u.pathname + u.search))
        missing.push(`path ${u.pathname + u.search} !~ ${ex.path}`);
      if (ex.heading) {
        const h =
          (await page
            .locator("h1")
            .first()
            .textContent({ timeout: 200 })
            .catch(() => null)) ?? "";
        const want = fill(ex.heading, inputs);
        if (!h.includes(want)) missing.push(`heading lacks "${want}"`);
      }
      if (ex.text?.length) {
        const body = await page.evaluate(
          () => ((document.querySelector("main") ?? document.body) as HTMLElement).innerText,
        );
        for (const t of ex.text) {
          const want = fill(t, inputs);
          if (!body.includes(want)) missing.push(`text "${want}" not shown`);
        }
      }
      if (ex.value !== undefined && valueLoc) {
        const want = fill(ex.value, inputs);
        const got = await valueLoc.inputValue({ timeout: 200 });
        if (got !== want) missing.push(`control value is "${got}", expected "${want}"`);
      }
      return missing.length ? undefined : true;
    },
    ms,
    signal,
  );
  return { ok: !!ok, missing };
}

function repairStep(
  step: Step,
  name: string,
  option: { label: string; value: string } | undefined,
  info: {
    landmark?: { role: "form" | "navigation" | "table"; name: string };
    href?: string;
    submits?: string;
    field?: string;
  },
  inputs: Record<string, string>,
  rule: Rule,
): Step {
  const back = (s: string) => {
    let out = s;
    for (const [k, v] of Object.entries(inputs).sort((a, b) => b[1].length - a[1].length))
      if (v) out = out.split(v).join("${" + k + "}");
    return out;
  };
  const t = step.target!;
  return {
    ...step,
    target: {
      ...t,
      name: back(name),
      ...(option ? { option: back(option.label), optionValue: option.value } : {}),
      ...(info.landmark && !t.row ? { landmark: info.landmark } : {}),
      ...(info.href && !/^[a-z]+:/i.test(info.href) ? { href: info.href } : {}),
      ...(info.submits && !/^[a-z]+:/i.test(info.submits) ? { submits: info.submits } : {}),
      ...(info.field ? { field: info.field } : {}),
      // Found only after opening a menu: the repaired step opens menus before its exact match.
      ...(rule === "reveal" ? { inMenu: true } : {}),
    },
    ...(option ? { value: back(option.label) } : {}),
    // The post-step check follows the option that was actually chosen.
    ...(option && step.expect.value !== undefined ? { expect: { ...step.expect, value: option.value } } : {}),
  };
}

/**
 * After a consequential click, the page offers a form that posts back to the address it is on: the
 * app is asking to confirm the same action again, a step the workflow did not record.
 */
async function asksForConfirmation(page: Page): Promise<boolean> {
  return page.evaluate(() =>
    [...document.querySelectorAll("form")].some(
      (f) =>
        f.method.toLowerCase() === "post" &&
        new URL(f.action, location.href).pathname === location.pathname &&
        !!f.querySelector("button, input[type=submit]"),
    ),
  );
}
