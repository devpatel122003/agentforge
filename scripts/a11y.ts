/**
 * Accessibility check of the local console at 390 px and 1440 px.
 *   - axe-core scan (WCAG 2.0/2.1 A and AA rules) of the main view and the approval dialog
 *   - no horizontal scrolling
 *   - interactive targets at least 24 x 24 CSS px (WCAG 2.2 target size, minimum)
 *   - keyboard: Tab reaches "Start run", focus is visible, Escape closes the approval dialog
 * Writes a JSON report and exits 1 on any violation.
 *
 *   npx tsx scripts/a11y.ts [--out docs/a11y-report.json]
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium, type Page } from "playwright";
import { serve } from "../src/server.js";

const outArg = process.argv.indexOf("--out");
const outFile = outArg > 0 ? process.argv[outArg + 1] : "docs/a11y-report.json";
const axeSource = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const data = mkdtempSync(join(tmpdir(), "agentforge-a11y-"));
const port = 4198;
const base = `http://127.0.0.1:${port}/`;

type Finding = { width: number; view: string; check: string; detail: string };
const findings: Finding[] = [];
const passes: { width: number; view: string; check: string }[] = [];
const record = (width: number, view: string, check: string, bad: string[]) => {
  if (bad.length) for (const d of bad) findings.push({ width, view, check, detail: d });
  else passes.push({ width, view, check });
};

async function axe(p: Page, width: number, view: string, include?: string) {
  // page.evaluate runs through the DevTools protocol, so the console keeps its CSP during the scan.
  await p.evaluate(axeSource);
  const res = (await p.evaluate(async (inc) => {
    // @ts-expect-error injected global
    const r = await window.axe.run(inc ? { include: [inc] } : document, {
      runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"] },
    });
    return r.violations.map((v: { id: string; impact: string; nodes: { target: string[] }[] }) => ({
      id: v.id,
      impact: v.impact,
      targets: v.nodes.map((n) => n.target.join(" ")).slice(0, 5),
    }));
  }, include)) as { id: string; impact: string; targets: string[] }[];
  record(
    width,
    view,
    "axe wcag2a/aa + wcag21a/aa",
    res.map((v) => `${v.id} (${v.impact}): ${v.targets.join(", ")}`),
  );
}

async function layout(p: Page, width: number, view: string) {
  const overflow = await p.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  record(width, view, "no horizontal scroll", overflow > 0 ? [`page is ${overflow}px wider than the viewport`] : []);
  const small = await p.evaluate(() =>
    [...document.querySelectorAll("button, select, input, a[href], summary, [role=button]")]
      .filter((e) => (e as HTMLElement).offsetParent !== null)
      .map((e) => ({ e, r: e.getBoundingClientRect() }))
      .filter(({ e, r }) => {
        // Inline links inside a sentence are exempt from the target-size rule.
        if (e.tagName === "A" && getComputedStyle(e).display === "inline") return false;
        return r.width < 24 || r.height < 24;
      })
      .map(
        ({ e, r }) =>
          `${e.tagName.toLowerCase()} "${(e.textContent ?? "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`,
      ),
  );
  record(width, view, "targets >= 24x24 px", small);
}

const app = await serve({ port, dataDir: data, workers: 2 });
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined });
try {
  // Two recorded workflows and one finished run, so every panel has content.
  {
    const ctx = await b.newContext();
    const p = await ctx.newPage();
    await p.goto(base);
    for (const id of ["invoice-overdue-lookup", "invoice-send-reminder"])
      await p.evaluate(
        (id) =>
          fetch(`/api/workflows/${id}/record`, {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: "{}",
          }),
        id,
      );
    await ctx.close();
  }
  for (const width of [390, 1440]) {
    const ctx = await b.newContext({ viewport: { width, height: width < 600 ? 844 : 900 } });
    const p = await ctx.newPage();
    await p.goto(base);
    await p
      .getByRole("button", { name: /^invoice-overdue-lookup/ })
      .first()
      .waitFor();

    // Keyboard: Tab from the top reaches Start run with a visible focus indicator.
    let reached = false;
    let focusVisible = false;
    for (let i = 0; i < 40 && !reached; i++) {
      await p.keyboard.press("Tab");
      const f = await p.evaluate(() => {
        const a = document.activeElement as HTMLElement | null;
        if (!a) return { text: "", visible: false };
        const s = getComputedStyle(a);
        return {
          text: (a.textContent ?? "").trim(),
          visible: (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || s.boxShadow !== "none",
        };
      });
      if (f.text === "Start run") {
        reached = true;
        focusVisible = f.visible;
      }
    }
    record(width, "main", "Tab reaches Start run", reached ? [] : ["Start run not reachable within 40 Tab presses"]);
    record(width, "main", "focus indicator visible", !reached || focusVisible ? [] : ["no outline or shadow on focus"]);

    await p
      .getByRole("button", { name: /^invoice-overdue-lookup/ })
      .first()
      .click();
    await p.getByLabel("Interface variant").selectOption("renamed");
    await p.getByLabel("Strategy").selectOption("deterministic");
    await p.getByRole("button", { name: "Start run" }).click();
    await p.getByText("Independent grade").waitFor({ timeout: 60_000 });
    await layout(p, width, "after a run");
    await axe(p, width, "after a run");

    await p
      .getByRole("button", { name: /^invoice-send-reminder/ })
      .first()
      .click();
    await p.getByLabel("Interface variant").selectOption("unchanged");
    await p.getByRole("button", { name: "Start run" }).click();
    const dialog = p.getByRole("dialog");
    await dialog.waitFor({ timeout: 60_000 });
    await layout(p, width, "approval dialog");
    await axe(p, width, "approval dialog", "#drawer");
    const inDialog = await p.evaluate(() => !!document.activeElement?.closest("#drawer"));
    record(
      width,
      "approval dialog",
      "focus moves into the dialog",
      inDialog ? [] : ["focus stayed outside the dialog"],
    );
    await p.keyboard.press("Escape");
    await p.getByText("Independent grade").waitFor({ timeout: 60_000 });
    const closed = !(await dialog.isVisible());
    record(width, "approval dialog", "Escape denies and closes", closed ? [] : ["dialog still open after Escape"]);
    await ctx.close();
  }
} finally {
  await b.close();
  app.server.closeAllConnections();
  app.server.close();
  await app.env.close();
  rmSync(data, { recursive: true, force: true });
}

const axeVersion = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve("axe-core/package.json"), "utf8"),
).version;
writeFileSync(
  outFile,
  JSON.stringify(
    { generatedAt: new Date().toISOString(), axeVersion, widths: [390, 1440], findings, passes },
    null,
    2,
  ) + "\n",
);
console.log(`${passes.length} checks passed, ${findings.length} findings. Report: ${outFile}`);
for (const f of findings) console.log(`- [${f.width}px ${f.view}] ${f.check}: ${f.detail}`);
process.exit(findings.length ? 1 : 0);
