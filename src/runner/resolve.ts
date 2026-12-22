/**
 * Target resolution: find exactly one element for a recorded step, or say why not.
 *
 * Order (bounded): attempt 0 exact replay, then at most two recovery attempts.
 *   exact:          attempt 0 only
 *   deterministic:  1 = open collapsed menus, alias names; 2 = structural rules (same href, sole control in scope)
 *   model:          1 = open menus, alias + structural; 2 = planner picks from a sanitized candidate list
 *
 * Safety rules:
 * - A match on the recorded identity (exact name, alias name, row context, same
 *   href) that hits more than one element is ambiguity: stop, never pick one.
 * - Nothing is ever selected by visible text alone; every action goes through a
 *   role + accessible-name locator inside a resolved scope, and Playwright's
 *   strict mode refuses to act if that locator matches more than one element.
 * - Planner replies are validated (schema, candidate index, role) and the chosen
 *   element is re-located by role + name and must be unique.
 */
import type { Locator, Page } from "playwright";
import type { Step } from "../workflow/schema.js";
import { fill } from "../workflow/schema.js";
import { aliasesFor } from "../planner/rules.js";
import { planReply, type Planner, type PlanRequest } from "../planner/types.js";
import type { EventLog } from "./events.js";

export type Strategy = "exact" | "deterministic" | "model";
export const strategies: Strategy[] = ["exact", "deterministic", "model"];
export type Rule = "exact" | "reveal" | "alias" | "href" | "field" | "sole-in-scope" | "option-value" | "planner";
type Scope = Page | Locator;

export type Resolution =
  | {
      status: "found";
      locator: Locator;
      name: string;
      rule: Rule;
      attempt: number;
      scope: string;
      option?: { label: string; value: string; rule: Rule; attempt: number };
    }
  | { status: "ambiguous"; rule: string; attempt: number; detail: string }
  | { status: "not-found"; attempt: number; detail: string }
  | { status: "planner-invalid"; attempt: number; detail: string };

export interface ResolveCtx {
  page: Page;
  step: Step;
  inputs: Record<string, string>;
  strategy: Strategy;
  planner: Planner;
  log: EventLog;
  waitMs: number;
  signal?: AbortSignal;
}

export async function poll<T>(
  fn: () => Promise<T | undefined>,
  ms: number,
  signal?: AbortSignal,
): Promise<T | undefined> {
  const end = Date.now() + ms;
  for (;;) {
    if (signal?.aborted) throw new Error("cancelled");
    try {
      const v = await fn();
      if (v !== undefined) return v;
    } catch (e) {
      if (signal?.aborted) throw e;
      // page navigating: retry
    }
    if (Date.now() >= end) return undefined;
    await new Promise((r) => setTimeout(r, 100));
  }
}

/** Open up to 10 collapsed disclosures (<details> menus, aria-expanded="false" buttons) in scope. */
async function openMenus(scope: Scope): Promise<number> {
  const closed = scope.locator('details:not([open]) > summary, button[aria-expanded="false"]');
  const n = Math.min(await closed.count(), 10);
  for (let i = 0; i < n; i++) await closed.first().click();
  return n;
}

/** Candidate names are page text, so they are untrusted: collapse whitespace, drop control characters, cap length. */
export const shortName = (n: string) => {
  // eslint-disable-next-line no-control-regex
  const clean = n
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return clean.length > 80 ? clean.slice(0, 77) + "..." : clean;
};

/** Approximate accessible name, used only to list candidates for a planner. */
const nameFn = (el: Element) => {
  const a = el.getAttribute("aria-label");
  if (a) return a.trim();
  const id = el.getAttribute("id");
  if (id) {
    const l = document.querySelector(`label[for="${CSS.escape(id)}"]`);
    if (l) return (l.textContent ?? "").trim();
  }
  return (el.textContent ?? "").replace(/\s+/g, " ").trim();
};

async function names(scope: Scope, role: string): Promise<string[]> {
  return scope.getByRole(role as never).evaluateAll((els, f) => {
    const fn = new Function("return " + f)() as (e: Element) => string;
    return els.map(fn);
  }, nameFn.toString());
}

async function findRows(page: Page, cells: string[]): Promise<number[]> {
  const all = await page
    .getByRole("row")
    .evaluateAll((rows) =>
      rows.map((r) => [...r.querySelectorAll("td,th")].map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())),
    );
  return all.flatMap((row, i) => (cells.every((c) => row.includes(c)) ? [i] : []));
}

async function landmarkScope(
  page: Page,
  lm: NonNullable<NonNullable<Step["target"]>["landmark"]>,
  strategy: Strategy,
): Promise<{ scope: Scope; desc: string; resolved: boolean }> {
  const tryName = async (n: string) => {
    const l = page.getByRole(lm.role, { name: n, exact: true });
    return (await l.count()) === 1 ? l : undefined;
  };
  const exact = await tryName(lm.name);
  if (exact) return { scope: exact, desc: `${lm.role} "${lm.name}"`, resolved: true };
  if (strategy !== "exact") {
    for (const a of aliasesFor(lm.name)) {
      const l = await tryName(a);
      if (l) return { scope: l, desc: `${lm.role} "${a}" (alias)`, resolved: true };
    }
    const all = page.getByRole(lm.role);
    if ((await all.count()) === 1) return { scope: all, desc: `only ${lm.role} on page`, resolved: true };
  }
  return { scope: page, desc: "page", resolved: false };
}

export async function resolveTarget(c: ResolveCtx): Promise<Resolution> {
  const t = c.step.target!;
  const name = fill(t.name, c.inputs);
  const { page, log } = c;
  const key = c.step.key;

  // ---- scope
  let scope: Scope = page;
  let scopeDesc = "page";
  let scoped = false;
  if (t.row) {
    const cells = t.row.map((x) => fill(x, c.inputs));
    const rows = await log.span("browser-wait", key, () =>
      poll(
        async () => {
          const r = await findRows(page, cells);
          return r.length ? r : undefined;
        },
        c.waitMs,
        c.signal,
      ),
    );
    if (!rows) return { status: "not-found", attempt: 0, detail: "no table row with " + cells.join(" / ") };
    // Let a render that is still appending rows finish, then count again.
    await page.waitForTimeout(120);
    const again = await findRows(page, cells);
    if (again.length > 1)
      return {
        status: "ambiguous",
        rule: "row-context",
        attempt: 0,
        detail: `${again.length} rows match ${cells.join(" / ")}`,
      };
    if (!again.length) return { status: "not-found", attempt: 0, detail: "row disappeared" };
    // Scope by the row's own cell text, not its position, so a re-render that moves rows
    // cannot redirect the click to a different record. Strict mode rejects >1 match at use.
    let rowLoc = page.getByRole("row");
    for (const cell of cells) rowLoc = rowLoc.filter({ hasText: cell });
    const nRow = await rowLoc.count();
    if (nRow !== 1)
      return nRow
        ? { status: "ambiguous", rule: "row-context", attempt: 0, detail: `${nRow} rows contain ${cells.join(" / ")}` }
        : { status: "not-found", attempt: 0, detail: "row disappeared" };
    scope = rowLoc;
    scopeDesc = "row " + cells.join(" / ");
    scoped = true;
  } else if (t.landmark) {
    // Wait for the recorded landmark (or, for recovery strategies, an alias of its name), not for any
    // landmark of that role: the header nav is there before a late "Pagination" nav renders. Recovery
    // strategies stop waiting early once a landmark of the recorded role holds a stand-in for the
    // target (the landmark was renamed), or, after the settle time, once the page does (a form that
    // lost its name). Stand-ins are checked as in the exact wait below.
    const lm = t.landmark;
    const lmNames = [lm.name, ...(c.strategy === "exact" ? [] : aliasesFor(lm.name))];
    const t0 = Date.now();
    let checked = 0;
    await log.span("browser-wait", key, () =>
      poll(
        async () => {
          for (const n of lmNames) if (await page.getByRole(lm.role, { name: n, exact: true }).count()) return true;
          if (c.strategy === "exact") return undefined;
          // A stand-in inside a landmark of the recorded role is a renamed landmark: no need to wait.
          if (await hasStandIn(page.getByRole(lm.role), t)) return true;
          if (Date.now() - t0 >= Math.min(300, c.waitMs) && Date.now() - checked >= 100) {
            checked = Date.now();
            if (await hasStandIn(page, t)) return true;
          }
          return undefined;
        },
        c.waitMs,
        c.signal,
      ),
    );
    const l = await landmarkScope(page, t.landmark, c.strategy);
    scope = l.scope;
    scopeDesc = l.desc;
    scoped = l.resolved;
  }

  const control = await resolveControl(c, scope, scopeDesc, scoped, name);
  if (control.status !== "found" || c.step.tool !== "select") return control;
  const opt = await resolveOption(c, control.locator);
  if (opt.status !== "found") return opt;
  return { ...control, option: opt.option };
}

/** A control in scope with the recorded destination, whatever its name. Read-only. */
async function hasStandIn(scope: Scope, t: NonNullable<Step["target"]>, pageWide = false): Promise<boolean> {
  // Page-wide, a link with the recorded target proves little: the nav bar can link to the same page
  // while the recorded "Back" link is still rendering. Form evidence (field name, submit path,
  // option value) is specific to the form, so it still counts.
  const { submits, optionValue, field } = t;
  const href = pageWide ? undefined : t.href;
  if (!href && !submits && !optionValue && !field) return false;
  return scope
    .locator("a[href], button, input, select, textarea")
    .evaluateAll(
      (els, w) =>
        els.some((el) => {
          const path = (u: string) => {
            const x = new URL(u, location.href);
            return x.origin === location.origin ? x.pathname : x.href;
          };
          if (w.href && el instanceof HTMLAnchorElement) {
            const x = new URL(el.href, location.href);
            return (x.origin === location.origin ? x.pathname + x.search : x.href) === w.href;
          }
          if (w.submits && (el instanceof HTMLButtonElement || el instanceof HTMLInputElement) && el.form)
            return el.type === "submit" && path(el.formAction || el.form.action) === w.submits;
          if (w.optionValue && el instanceof HTMLSelectElement)
            return [...el.options].some((o) => o.value === w.optionValue);
          if (
            w.field &&
            ((el instanceof HTMLInputElement && !["submit", "button", "reset", "hidden"].includes(el.type)) ||
              el instanceof HTMLSelectElement ||
              el instanceof HTMLTextAreaElement)
          )
            return el.getAttribute("name") === w.field;
          return false;
        }),
      { href, submits, optionValue, field },
    )
    .catch(() => false);
}

async function resolveControl(
  c: ResolveCtx,
  scope: Scope,
  scopeDesc: string,
  scoped: boolean,
  name: string,
): Promise<Resolution> {
  const t = c.step.target!;
  const key = c.step.key;
  const role = t.role;
  const byName = (n: string) => scope.getByRole(role, { name: n, exact: true });
  const found = (locator: Locator, n: string, rule: Rule, attempt: number): Resolution => ({
    status: "found",
    locator,
    name: n,
    rule,
    attempt,
    scope: scopeDesc,
  });

  // ---- attempt 0: exact replay (waits for delayed rendering, bounded)
  // Recovery strategies stop waiting for the recorded name early only when the page already shows
  // a stand-in: a control with the recorded destination (same link target, same form submit path,
  // same option value, same form field name) under another name. That is what a rename looks like. A control that is
  // just late has no stand-in yet, so the full wait applies, as it does for exact replay. Without a recorded
  // scope the check is page-wide and ignores link targets (see hasStandIn).
  if (t.inMenu) await openMenus(scope);
  const exact = byName(name);
  const settleMs = Math.min(300, c.waitMs);
  const t0 = Date.now();
  let checkedStandIn = 0;
  const n0 =
    (await c.log.span("browser-wait", key, () =>
      poll(
        async () => {
          const n = await exact.count();
          if (n) return n;
          if (c.strategy !== "exact" && Date.now() - t0 >= settleMs && Date.now() - checkedStandIn >= 100) {
            checkedStandIn = Date.now();
            // Count the name again: the page may have rendered between the count above and this check.
            if (await hasStandIn(scope, t, !scoped)) return await exact.count();
          }
          return undefined;
        },
        c.waitMs,
        c.signal,
      ),
    )) ?? 0;
  if (n0 === 1) return found(exact, name, "exact", 0);
  if (n0 > 1)
    return { status: "ambiguous", rule: "exact", attempt: 0, detail: `${n0} ${role}s named "${name}" in ${scopeDesc}` };
  c.log.emit({ type: "attempt", stepKey: key, attempt: 0, rule: "exact", outcome: "no-match" });
  if (c.strategy === "exact") return { status: "not-found", attempt: 0, detail: `no ${role} named "${name}"` };

  type Try = () => Promise<Resolution | "inconclusive">;
  // Open collapsed disclosures (<details> menus, aria-expanded="false" buttons) in scope, then look
  // for the recorded name again. Opening a disclosure only changes what is shown, never server state.
  // A match found this way is still a match on the recorded name.
  const reveal: Try = async () => {
    const n = await openMenus(scope);
    if (!n) return "inconclusive";
    c.log.emit({
      type: "attempt",
      stepKey: key,
      rule: "reveal",
      outcome: "opened",
      data: { disclosures: n },
    });
    const l = byName(name);
    const k = await l.count();
    if (k === 1) return found(l, name, "reveal", 0);
    if (k > 1)
      return {
        status: "ambiguous",
        rule: "reveal",
        attempt: 0,
        detail: `${k} ${role}s named "${name}" after opening menus`,
      };
    return "inconclusive";
  };
  const alias: Try = async () => {
    // Check every alias, not just the first that matches: two aliases that point at two
    // different controls are ambiguous.
    const hits: { l: Locator; a: string }[] = [];
    for (const a of aliasesFor(name)) {
      const l = byName(a);
      const n = await l.count();
      if (n > 1) return { status: "ambiguous", rule: "alias", attempt: 0, detail: `${n} matches for alias "${a}"` };
      if (n === 1) hits.push({ l, a });
    }
    if (!hits.length) return "inconclusive";
    const first = await hits[0].l.elementHandle();
    for (const h of hits.slice(1)) {
      const same = await h.l.evaluate((el, f) => el === f, first);
      if (!same)
        return {
          status: "ambiguous",
          rule: "alias",
          attempt: 0,
          detail: `aliases "${hits[0].a}" and "${h.a}" match different ${role}s`,
        };
    }
    await first?.dispose();
    return found(hits[0].l, hits[0].a, "alias", 0);
  };
  const href: Try = async () => {
    if (role !== "link" || !t.href) return "inconclusive";
    const want = t.href;
    const all = scope.getByRole("link");
    const hrefs = await all.evaluateAll((els) =>
      els.map((e) => {
        const u = new URL((e as HTMLAnchorElement).href, location.href);
        return u.origin === location.origin ? u.pathname + u.search : u.href;
      }),
    );
    const idx = hrefs.flatMap((h, i) => (h === want ? [i] : []));
    // Several links to the same place is a weak signal, not the recorded identity: inconclusive.
    if (idx.length === 1) {
      const n = (await names(scope, "link"))[idx[0]];
      const l = byName(n);
      if ((await l.count()) === 1) return found(l, n, "href", 0);
    }
    return "inconclusive";
  };
  // A text box or select that submits under the recorded form field name (its name attribute) is
  // the same field whatever its label says now: that name is what the server receives. Only a
  // single match counts.
  const field: Try = async () => {
    if (!t.field || !["textbox", "combobox", "spinbutton"].includes(role)) return "inconclusive";
    const all = scope.getByRole(role);
    const fields = await all.evaluateAll((els) => els.map((e) => e.getAttribute("name")));
    const idx = fields.flatMap((f, i) => (f === t.field ? [i] : []));
    if (idx.length !== 1) return "inconclusive";
    const n = (await names(scope, role))[idx[0]];
    return found(all.nth(idx[0]), n, "field", 0);
  };
  // A button found by structure or by a planner must submit to the same place as the recorded one.
  const sameSubmit = async (l: Locator) => {
    if (role !== "button" || !t.submits) return true;
    return (await capture(l)).submits === t.submits;
  };
  const sole: Try = async () => {
    if (!scoped) return "inconclusive";
    const all = scope.getByRole(role);
    if ((await all.count()) !== 1) return "inconclusive";
    const n = (await names(scope, role))[0];
    const l = byName(n);
    if ((await l.count()) !== 1 || !(await sameSubmit(l))) return "inconclusive";
    return found(l, n, "sole-in-scope", 0);
  };
  const planner: Try = async () => {
    const full = (await names(scope, role)).slice(0, 30);
    // The planner sees shortened, cleaned names; the runner re-locates by the full name.
    const cands = full.map((n, index) => ({ index, role, name: shortName(n) }));
    if (!cands.length) return "inconclusive";
    const req: PlanRequest = {
      tool: c.step.tool as PlanRequest["tool"],
      role,
      recordedName: name,
      choosing: "control",
      scope: scopeDesc,
      candidates: cands,
    };
    const choice = await askPlanner(c, req);
    if (typeof choice !== "number") return choice;
    const l = byName(full[choice]);
    const n = await l.count();
    if (n !== 1)
      return {
        status: "ambiguous",
        rule: "planner",
        attempt: 0,
        detail: `planner choice "${cands[choice].name}" matches ${n}`,
      };
    // A planner-chosen link must stay in the same part of the app as the recorded one. A link that
    // jumps elsewhere (a decoy, or a confused pick) is refused before anything is clicked.
    if (role === "link" && t.href) {
      const dest = await l.evaluate((e) => new URL((e as HTMLAnchorElement).href, location.href).pathname);
      const area = (x: string) => x.split("/")[1] ?? "";
      if (area(dest) !== area(t.href.split("?")[0]))
        return {
          status: "planner-invalid",
          attempt: 0,
          detail: `planner chose a link to /${area(dest)}, the recorded link went to /${area(t.href)}`,
        };
    }
    if (!(await sameSubmit(l)))
      return {
        status: "planner-invalid",
        attempt: 0,
        detail: "planner chose a button that submits somewhere other than the recorded one",
      };
    return found(l, full[choice], "planner", 0);
  };

  const ladder: [string, Try[]][] =
    c.strategy === "deterministic"
      ? [
          ["reveal+alias", [reveal, alias]],
          ["structural", [href, field, sole]],
        ]
      : [
          ["reveal+alias+structural", [reveal, alias, href, field, sole]],
          ["planner", [planner]],
        ];
  for (let i = 0; i < ladder.length; i++) {
    const attempt = i + 1;
    const r = await c.log.span("recovery", key, async () => {
      for (const tr of ladder[i][1]) {
        const out = await tr();
        if (out !== "inconclusive") return out;
      }
      return "inconclusive" as const;
    });
    if (r !== "inconclusive") {
      const res = { ...r, attempt } as Resolution;
      c.log.emit({
        type: "attempt",
        stepKey: key,
        attempt,
        rule: res.status === "found" ? res.rule : "rule" in res ? res.rule : ladder[i][0],
        outcome: res.status,
        reason: res.status === "found" ? `"${name}" -> "${res.name}"` : "detail" in res ? res.detail : undefined,
      });
      return res;
    }
    c.log.emit({ type: "attempt", stepKey: key, attempt, rule: ladder[i][0], outcome: "no-match" });
  }
  return { status: "not-found", attempt: ladder.length, detail: `no ${role} matching "${name}" after recovery` };
}

async function askPlanner(c: ResolveCtx, req: PlanRequest): Promise<number | Resolution | "inconclusive"> {
  c.log.modelCalls++;
  let out;
  try {
    out = await c.log.span("planning", c.step.key, () => c.planner.propose(req, c.signal));
  } catch (e) {
    if (c.signal?.aborted) throw e;
    return {
      status: "planner-invalid",
      attempt: 0,
      detail: "planner error: " + String((e as Error).message).slice(0, 120),
    };
  }
  c.log.emit({
    type: "attempt",
    stepKey: c.step.key,
    rule: "planner",
    outcome: "reply",
    data: { planner: c.planner.name, live: c.planner.live, usage: out.usage, costUsd: out.costUsd },
  });
  const parsed = planReply.safeParse(out.reply);
  if (!parsed.success)
    return { status: "planner-invalid", attempt: 0, detail: "planner reply failed schema validation" };
  if (parsed.data.action === "abstain") return "inconclusive";
  const i = parsed.data.candidate;
  if (!req.candidates[i] || req.candidates[i].role !== req.role)
    return { status: "planner-invalid", attempt: 0, detail: "planner chose a candidate outside the allowlist" };
  return i;
}

async function resolveOption(
  c: ResolveCtx,
  select: Locator,
): Promise<
  | { status: "found"; option: NonNullable<Extract<Resolution, { status: "found" }>["option"]> }
  | Exclude<Resolution, { status: "found" }>
> {
  const t = c.step.target!;
  const label = fill(t.option ?? c.step.value ?? "", c.inputs);
  const opts = await select.evaluate((s) =>
    [...(s as HTMLSelectElement).options].map((o) => ({ label: o.text.trim(), value: o.value })),
  );
  const byLabel = (l: string) => opts.filter((o) => o.label === l);
  const ok = (o: { label: string; value: string }, rule: Rule, attempt: number) =>
    ({ status: "found", option: { ...o, rule, attempt } }) as const;
  const amb = (rule: string, attempt: number, n: number) =>
    ({ status: "ambiguous", rule, attempt, detail: `${n} options match` }) as const;

  const e = byLabel(label);
  if (e.length === 1) return ok(e[0], "exact", 0);
  if (e.length > 1) return amb("exact", 0, e.length);
  if (c.strategy === "exact") return { status: "not-found", attempt: 0, detail: `no option "${label}"` };

  const alias = () => {
    for (const a of aliasesFor(label)) {
      const m = byLabel(a);
      if (m.length === 1) return ok(m[0], "alias", 1);
      if (m.length > 1) return amb("alias", 1, m.length);
    }
  };
  const byValue = () => {
    if (!t.optionValue) return;
    const m = opts.filter((o) => o.value === t.optionValue);
    if (m.length === 1) return ok(m[0], "option-value", 2);
  };
  if (c.strategy === "deterministic") {
    const r = alias() ?? byValue();
    if (r) return r;
    return { status: "not-found", attempt: 2, detail: `no option matching "${label}"` };
  }
  const r = alias() ?? byValue();
  if (r) return r.status === "found" ? ok(r.option, r.option.rule, 1) : { ...r, attempt: 1 };
  const choice = await askPlanner(c, {
    tool: "select",
    role: "option",
    recordedName: label,
    choosing: "option",
    scope: "select options",
    candidates: opts.map((o, index) => ({ index, role: "option", name: shortName(o.label) })),
  });
  if (typeof choice === "number") return ok(opts[choice], "planner", 2);
  if (choice === "inconclusive") return { status: "not-found", attempt: 2, detail: `no option matching "${label}"` };
  return choice as Exclude<Resolution, { status: "found" }>;
}

/** Context captured from a resolved element: its landmark and link destination. */
export async function capture(l: Locator): Promise<{
  landmark?: { role: "form" | "navigation" | "table"; name: string };
  href?: string;
  submits?: string;
  field?: string;
}> {
  return l.evaluate((el) => {
    const lm = el.closest("form[aria-label], nav[aria-label], table[aria-label]");
    const role = lm
      ? ({ FORM: "form", NAV: "navigation", TABLE: "table" } as const)[lm.tagName as "FORM" | "NAV" | "TABLE"]
      : undefined;
    let href: string | undefined;
    if (el instanceof HTMLAnchorElement) {
      const u = new URL(el.href, location.href);
      href = u.origin === location.origin ? u.pathname + u.search : u.href;
    }
    // Where a submit button sends its form (formaction wins over the form's action). Path only.
    let submits: string | undefined;
    if (el instanceof HTMLButtonElement && el.type === "submit" && el.form) {
      const u = new URL(el.formAction || el.form.action, location.href);
      submits = u.origin === location.origin ? u.pathname : u.href;
    }
    // The name a text box or select submits its value under: stable across label changes.
    const field =
      el instanceof HTMLInputElement || el instanceof HTMLSelectElement || el instanceof HTMLTextAreaElement
        ? el.getAttribute("name") || undefined
        : undefined;
    return {
      ...(lm && role ? { landmark: { role, name: lm.getAttribute("aria-label")! } } : {}),
      ...(href ? { href } : {}),
      ...(submits ? { submits } : {}),
      ...(field ? { field } : {}),
    };
  });
}
