/**
 * Captures the README/demo images from the real app (no mock-ups):
 *   docs/img/split-replay.png   recorded page vs renamed page, side by side
 *   docs/img/console-desktop.png, docs/img/console-phone.png, docs/img/approval.png
 * Optional: --video writes a webm walkthrough of the console to docs/img/ (not committed by default).
 *
 *   npx tsx scripts/capture.ts [--video]
 */
import { mkdirSync, rmSync, mkdtempSync, readdirSync, renameSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { serve } from "../src/server.js";
import { startPortal } from "../src/portal/server.js";

const out = "docs/img";
mkdirSync(out, { recursive: true });
const video = process.argv.includes("--video");
const data = mkdtempSync(join(tmpdir(), "agentforge-capture-"));
const port = 4199;
const exe = process.env.CHROME || undefined;

// 1. Split view of the portal itself: what was recorded vs the renamed variant.
{
  const portal = await startPortal();
  const b = await chromium.launch({ executablePath: exe });
  const shots: string[] = [];
  for (const [variant, file] of [
    ["unchanged", "left"],
    ["renamed", "right"],
  ] as const) {
    const sid = portal.createSession({ layout: 1, variant });
    const ctx = await b.newContext({ viewport: { width: 720, height: 560 }, deviceScaleFactor: 2 });
    await ctx.addCookies([{ name: "af_session", value: sid, url: portal.origin }]);
    const p = await ctx.newPage();
    await p.goto(portal.origin + "/invoices?status=overdue&customer=Acorn");
    const f = join(data, file + ".png");
    await p.screenshot({ path: f });
    shots.push(f);
    await ctx.close();
  }
  const ctx = await b.newContext({ viewport: { width: 1460, height: 640 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  const { readFileSync } = await import("node:fs");
  const img = (f: string) => "data:image/png;base64," + readFileSync(f).toString("base64");
  await p.setContent(`<body style="margin:0;font:15px system-ui;display:grid;grid-template-columns:1fr 1fr;gap:20px;padding:10px;background:#fff">
    <figure style="margin:0"><figcaption style="margin-bottom:6px"><b>Recorded</b>: base labels ("Status", "Overdue", "Apply filters", "Open")</figcaption><img src="${img(shots[0])}" style="width:100%;border:1px solid #999"></figure>
    <figure style="margin:0"><figcaption style="margin-bottom:6px"><b>Replay target</b>: held-out renames ("State", "Late", "Update list", "Inspect")</figcaption><img src="${img(shots[1])}" style="width:100%;border:1px solid #999"></figure></body>`);
  await p.screenshot({ path: join(out, "split-replay.png"), fullPage: true });
  await b.close();
  await portal.close();
}

// 2. The console, driven like a person would.
const app = await serve({ port, dataDir: data, workers: 2 });
const b = await chromium.launch({ executablePath: exe });
try {
  const ctx = await b.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 2,
    ...(video ? { recordVideo: { dir: data, size: { width: 1440, height: 900 } } } : {}),
  });
  const p = await ctx.newPage();
  const base = `http://127.0.0.1:${port}/`;
  await p.goto(base);
  const post = (path: string, body: unknown) =>
    p.evaluate(
      async ([path, body]) => {
        const r = await fetch(path as string, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(body),
        });
        return r.json();
      },
      [path, body] as const,
    );
  for (const id of ["invoice-overdue-lookup", "invoice-send-reminder"]) await post(`/api/workflows/${id}/record`, {});
  await p.reload();
  // a recovered run
  await p.getByRole("button", { name: /^invoice-overdue-lookup/ }).click();
  await p.getByLabel("Interface variant").selectOption("renamed");
  await p.getByLabel("Strategy").selectOption("deterministic");
  await p.getByRole("button", { name: "Start run" }).click();
  await p.getByText("Independent grade").waitFor({ timeout: 60_000 });
  await p.waitForTimeout(500);
  await p.getByLabel("Step").selectOption("open-invoice");
  await p.screenshot({ path: join(out, "console-desktop.png") });

  // an approval request for a consequential action
  await p.getByRole("button", { name: /^invoice-send-reminder/ }).click();
  await p.getByLabel("Interface variant").selectOption("unchanged");
  await p.getByRole("button", { name: "Start run" }).click();
  await p.getByRole("dialog").waitFor({ timeout: 60_000 });
  await p.waitForTimeout(300);
  await p.screenshot({ path: join(out, "approval.png") });
  await p.getByRole("button", { name: "Deny" }).click();
  await p.getByText("Independent grade").waitFor({ timeout: 60_000 });
  await ctx.close();

  // phone width
  const phone = await b.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  const pp = await phone.newPage();
  await pp.goto(base);
  await pp
    .getByRole("button", { name: /^invoice-overdue-lookup/ })
    .first()
    .waitFor();
  await pp.screenshot({ path: join(out, "console-phone.png"), fullPage: false });
  await phone.close();
  if (video) {
    const webm = readdirSync(data).find((f) => f.endsWith(".webm"));
    if (webm) renameSync(join(data, webm), join(out, "console-walkthrough.webm"));
  }
} finally {
  await b.close();
  app.server.closeAllConnections();
  app.server.close();
  await app.env.close();
  rmSync(data, { recursive: true, force: true });
}
console.log("wrote images to " + out);
