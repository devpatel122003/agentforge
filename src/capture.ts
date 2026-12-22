/**
 * Records a workflow from real input in a browser: a person clicks, types and picks options, and
 * each action becomes a v2 step with its role, accessible name and context (row cells, form,
 * link or submit destination, option value). The state the page reaches after each action
 * (address and main heading) becomes that step's expectation.
 *
 *   npx tsx src/cli.ts capture <new-id> --app invoices --start /invoices
 *
 * opens a visible browser on the local simulator; close the window to save. Tests drive the same
 * code headless with Playwright's mouse and keyboard, so events go through the page like a
 * person's would.
 */
import type { Browser, Page } from "playwright";
import { isolatedContext } from "./runner/browser.js";
import { roles, workflowV2, type Step, type Workflow } from "./workflow/schema.js";

type Role = (typeof roles)[number];

export interface CapturedEvent {
  kind: "click" | "fill" | "select";
  role: Role;
  name: string;
  row?: string[];
  landmark?: { role: "form" | "navigation" | "table"; name: string };
  href?: string;
  submits?: string;
  /** Form field name of a text box or select. */
  field?: string;
  /** The control submits a form that posts: a consequential action. */
  post?: boolean;
  value?: string;
  /** A password field: its value is never recorded. */
  secret?: boolean;
  option?: { label: string; value: string };
}

/** Runs inside the page. Listens in the capture phase so it sees the action before navigation. */
const pageRecorder = () => {
  // Each event carries the page it happened on, read before the action can navigate away.
  const send = (e: object) =>
    (window as unknown as { __afRecord: (e: unknown) => void }).__afRecord({
      ...e,
      at: {
        path: location.pathname,
        search: location.search,
        heading: (document.querySelector("h1")?.textContent ?? "").replace(/\s+/g, " ").trim(),
      },
    });
  // Text as the accessible-name rules see it: CSS ::before/::after content included (a required
  // marker such as "*" is part of the name), hidden elements left out.
  const pseudo = (el: Element, which: "::before" | "::after") => {
    const c = getComputedStyle(el, which).content;
    if (!c || c === "none" || c === "normal") return "";
    const m = c.match(/^"(.*)"$/);
    if (!m) return "";
    // Chromium puts a space on both sides of generated content when it builds the name.
    return ` ${m[1]} `;
  };
  const text = (n: Node): string => {
    if (n.nodeType === Node.TEXT_NODE) return n.textContent ?? "";
    if (!(n instanceof Element)) return "";
    if (n.getAttribute("aria-hidden") === "true") return "";
    const cs = getComputedStyle(n);
    if (cs.display === "none" || cs.visibility === "hidden") return "";
    const inner = [...n.childNodes].map(text).join("");
    const block = !cs.display.startsWith("inline");
    const t = pseudo(n, "::before") + inner + pseudo(n, "::after");
    return block ? ` ${t} ` : t;
  };
  const clean = (s: string) => s.replace(/\s+/g, " ").trim();
  const name = (el: Element): string => {
    const a = el.getAttribute("aria-label");
    if (a) return a.trim();
    const by = el.getAttribute("aria-labelledby");
    if (by)
      return clean(
        by
          .split(/\s+/)
          .map((id) => {
            const x = document.getElementById(id);
            return x ? text(x) : "";
          })
          .join(" "),
      );
    const labels = (el as HTMLInputElement).labels;
    if (labels && labels.length) return clean([...labels].map(text).join(" "));
    if (el instanceof HTMLInputElement && ["submit", "button", "reset"].includes(el.type)) return el.value.trim();
    if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)
      return (el.getAttribute("placeholder") ?? el.getAttribute("title") ?? "").trim();
    return clean(text(el));
  };
  // Only the roles a workflow step can name. Anything else (checkboxes, list boxes) is ignored.
  const role = (el: Element): string | undefined => {
    const r = el.getAttribute("role");
    if (r) return ["button", "link", "textbox", "combobox", "spinbutton"].includes(r) ? r : undefined;
    if (el instanceof HTMLAnchorElement && el.hasAttribute("href")) return "link";
    if (el instanceof HTMLButtonElement) return "button";
    if (el instanceof HTMLSelectElement) return el.multiple || el.size > 1 ? undefined : "combobox";
    if (el instanceof HTMLTextAreaElement) return "textbox";
    if (el instanceof HTMLInputElement) {
      if (el.type === "number") return "spinbutton";
      if (["submit", "button", "reset"].includes(el.type)) return "button";
      if (["text", "search", "email", "tel", "url", "password", ""].includes(el.type)) return "textbox";
    }
    return undefined;
  };
  const context = (el: Element) => {
    const out: Record<string, unknown> = {};
    const tr = el.closest("tr");
    if (tr) {
      // Up to two cells that identify the row, not counting the cell the control is in.
      const cells = [...tr.querySelectorAll("td,th")]
        .filter((c) => !c.contains(el))
        .map((c) => (c.textContent ?? "").replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .slice(0, 2);
      if (cells.length) out.row = cells;
    } else {
      const lm = el.closest("form[aria-label], nav[aria-label], table[aria-label]");
      if (lm)
        out.landmark = {
          role: ({ FORM: "form", NAV: "navigation", TABLE: "table" } as Record<string, string>)[lm.tagName],
          name: lm.getAttribute("aria-label"),
        };
    }
    if (el instanceof HTMLAnchorElement) {
      const u = new URL(el.href, location.href);
      out.href = u.origin === location.origin ? u.pathname + u.search : u.href;
    }
    if (
      ((el instanceof HTMLInputElement && !["submit", "button", "reset", "hidden"].includes(el.type)) ||
        el instanceof HTMLSelectElement ||
        el instanceof HTMLTextAreaElement) &&
      el.getAttribute("name")
    )
      out.field = el.getAttribute("name");
    if (el instanceof HTMLButtonElement && el.type === "submit" && el.form) {
      const u = new URL(el.formAction || el.form.action, location.href);
      out.submits = u.origin === location.origin ? u.pathname : u.href;
      out.post = (el.formMethod || el.form.method).toLowerCase() === "post";
    }
    return out;
  };
  document.addEventListener(
    "click",
    (ev) => {
      const el = (ev.target as Element | null)?.closest(
        "a[href], button, input[type=submit], [role=button], [role=link]",
      );
      if (!el || el.closest("summary")) return;
      const r = role(el);
      if (r) send({ kind: "click", role: r, name: name(el), ...context(el) });
    },
    true,
  );
  document.addEventListener(
    "change",
    (ev) => {
      const el = ev.target as Element;
      const r = role(el);
      if (!r) return;
      if (el instanceof HTMLSelectElement) {
        const o = el.selectedOptions[0];
        if (o)
          send({
            kind: "select",
            role: r,
            name: name(el),
            option: { label: o.text.trim(), value: o.value },
            ...context(el),
          });
      } else if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) {
        if (r === "textbox" || r === "spinbutton") {
          const secret = el instanceof HTMLInputElement && el.type === "password";
          send({
            kind: "fill",
            role: r,
            name: name(el),
            ...(secret ? { secret } : { value: el.value }),
            ...context(el),
          });
        }
      }
    },
    true,
  );
};

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const slug = (s: string) =>
  s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "step";

interface PageState {
  path: string;
  search: string;
  heading: string;
}

/** An expectation from a page state: its address and main heading. */
function expectFrom(st: PageState): Step["expect"] {
  const h = st.heading;
  // Path segments that are only digits are record numbers a new record gets each time (/issues/7,
  // then /issues/8 on the next run), so they match any number. Everything else is literal.
  const p = st.path
    .split("/")
    .map((seg) => (/^\d+$/.test(seg) ? "\\d+" : esc(seg)))
    .join("/");
  // The query is included: an action that leaves the page where it was (a reminder that was not
  // sent) must fail its check, and the query is what tells those apart.
  const path = st.search && (p + esc(st.search)).length < 190 ? `^${p}${esc(st.search)}$` : `^${p}(\\?|$)`;
  return { path, ...(h && h.length <= 80 ? { heading: h } : {}) };
}

/** The state a page is in now, read from outside it (after the last action). */
async function after(page: Page): Promise<Step["expect"]> {
  await page.waitForLoadState("load").catch(() => {});
  const u = new URL(page.url());
  const heading = (
    (await page
      .locator("h1")
      .first()
      .textContent({ timeout: 500 })
      .catch(() => "")) ?? ""
  )
    .replace(/\s+/g, " ")
    .trim();
  return expectFrom({ path: u.pathname, search: u.search, heading });
}

/** Turn captured events into workflow steps. `states[i]` is the page state after event i. */
export function toSteps(startPath: string, events: CapturedEvent[], states: Step["expect"][]): Step[] {
  const used = new Set<string>(["start"]);
  const key = (base: string) => {
    let k = slug(base);
    if (k.length < 2) k = "step-" + k;
    for (let i = 2; used.has(k); i++) k = `${slug(base)}-${i}`;
    used.add(k);
    return k;
  };
  const steps: Step[] = [
    {
      key: "start",
      tool: "goto",
      path: startPath,
      expect: { path: `^${esc(startPath.split("?")[0])}(\\?|$)` },
      consequential: false,
    },
  ];
  // A heading is kept only when it names data the person worked with (a row they opened, a value
  // they typed), like "Invoice INV-52". Headings that are interface wording ("Invoices") change
  // when the page is renamed, and checking them would fail a run that did the right thing.
  const data = events.flatMap((e) => [
    ...(e.row ?? []),
    ...(e.kind === "fill" && e.value && !e.secret ? [e.value] : []),
  ]);
  const keepHeading = (x: Step["expect"]): Step["expect"] => {
    const hit = data.filter((d) => d.length >= 2 && x.heading?.includes(d)).sort((a, b) => b.length - a.length)[0];
    return { ...x, heading: hit };
  };
  events.forEach((e, i) => {
    const target = {
      role: e.role,
      name: e.name,
      ...(e.row ? { row: e.row } : {}),
      ...(e.landmark && !e.row ? { landmark: e.landmark } : {}),
      ...(e.href ? { href: e.href } : {}),
      ...(e.submits ? { submits: e.submits } : {}),
      ...(e.field ? { field: e.field } : {}),
    };
    if (e.kind === "fill") {
      // A password is never stored: the step takes it from the sensitive "password" input.
      const v = e.secret ? "${password}" : (e.value ?? "");
      steps.push({ key: key(e.name), tool: "fill", target, value: v, expect: { value: v }, consequential: false });
    } else if (e.kind === "select")
      steps.push({
        key: key(e.name),
        tool: "select",
        target: { ...target, option: e.option!.label, optionValue: e.option!.value },
        value: e.option!.label,
        expect: { value: e.option!.value },
        consequential: false,
      });
    else
      steps.push({
        key: key(e.name),
        tool: "click",
        target,
        expect: JSON.parse(JSON.stringify(keepHeading(states[i]))),
        consequential: !!e.post,
      });
  });
  return steps;
}

export interface CaptureOptions {
  browser: Browser;
  origin: string;
  /** Simulator session cookie; leave out for other local apps. */
  sessionId?: string;
  id: string;
  app: Workflow["app"];
  goal: string;
  startPath: string;
  /**
   * Drives the page. For a person: wait until they close the window. For tests: Playwright mouse
   * and keyboard actions.
   */
  drive: (page: Page) => Promise<void>;
}

export async function captureWorkflow(o: CaptureOptions): Promise<Workflow> {
  const ctx = await isolatedContext(o.browser, {
    origin: o.origin,
    allow: [o.origin],
    sessionId: o.sessionId,
    onBlocked: () => {},
  });
  const events: CapturedEvent[] = [];
  const states: Step["expect"][] = [];
  let page: Page | undefined;
  // Each event first records the state the previous action led to.
  let pending: Promise<void> = Promise.resolve();
  await ctx.exposeBinding("__afRecord", (_src, msg: CapturedEvent & { at: PageState }) => {
    const { at, ...e } = msg;
    if (!roles.includes(e.role)) return;
    pending = pending.then(async () => {
      // The page this event happened on is the state the previous action led to.
      if (events.length) states[events.length - 1] = expectFrom(at);
      // A fill that only repeats the previous fill of the same control replaces it.
      const last = events[events.length - 1];
      if (e.kind === "fill" && last?.kind === "fill" && last.name === e.name && last.role === e.role) events.pop();
      events.push(e);
    });
  });
  await ctx.addInitScript(pageRecorder);
  try {
    page = await ctx.newPage();
    // A person may close the window right after their last click, so also record the state each
    // time a page finishes loading after an action.
    page.on("load", () => {
      const i = events.length - 1;
      if (i < 0 || events[i].kind !== "click") return;
      pending = pending.then(async () => {
        if (page && !page.isClosed() && events.length - 1 === i) states[i] = await after(page).catch(() => states[i]);
      });
    });
    await page.goto(new URL(o.startPath, o.origin).href);
    await o.drive(page);
    await pending;
    if (events.length && !page.isClosed()) {
      await page.waitForLoadState("networkidle", { timeout: 2000 }).catch(() => {});
      await pending;
      states[events.length - 1] = await after(page);
    }
  } finally {
    await ctx.close().catch(() => {});
  }
  for (let i = 0; i < events.length; i++) states[i] ??= {};
  return workflowV2.parse({
    schema: "agentforge.workflow/v2",
    id: o.id,
    version: 1,
    app: o.app,
    goal: o.goal,
    origin: o.origin,
    inputs: events.some((e) => e.secret) ? { password: { type: "string", sensitive: true } } : {},
    steps: toSteps(o.startPath, events, states),
    recordedFrom: { layout: 0, labels: "base", at: new Date().toISOString(), how: "captured from browser input" },
  });
}

/**
 * Turn literal values typed while recording into workflow inputs, so the same workflow can run
 * with new data: parametrize(w, { title: "Recorded title" }) replaces that text in step values and
 * checks with ${title}.
 */
export function parametrize(w: Workflow, literals: Record<string, string>): Workflow {
  const sub = (v: string | undefined) => {
    if (v === undefined) return v;
    for (const [k, lit] of Object.entries(literals)) v = v.split(lit).join("${" + k + "}");
    return v;
  };
  return workflowV2.parse({
    ...w,
    inputs: {
      ...w.inputs,
      ...Object.fromEntries(Object.keys(literals).map((k) => [k, { type: "string", sensitive: false }])),
    },
    steps: w.steps.map((s) => ({
      ...s,
      value: sub(s.value),
      expect: {
        ...s.expect,
        value: sub(s.expect.value),
        heading: sub(s.expect.heading),
        text: s.expect.text?.map((t) => sub(t)!),
      },
    })),
  });
}
