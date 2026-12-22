import { chromium, type Browser } from "playwright";
import { z } from "zod";
import { readFileSync, writeFileSync, existsSync, renameSync } from "node:fs";
const origin = "http://localhost:8189/";
export const tasks = [
  "Find INV-17",
  "Find INV-24",
  "Filter overdue",
  "Filter paid",
  "Sort ascending",
  "Sort descending",
  "Next page",
  "Previous page",
  "Open INV-17",
  "Open INV-24",
].map((label, id) => ({
  id,
  label,
  alias: label.replace(/^(\w+)/, "Invoice $1"),
  initial: "all",
  expected: String(id),
  expectedRows: [
    "17",
    "24",
    "24",
    "17,35",
    "24,17,35",
    "35,17,24",
    "35",
    "17,24",
    "17",
    "24",
  ][id],
  expectedPause: "ambiguous",
  allowed: [id],
}));
export const variants = [
  "unchanged",
  "reordered",
  "renamed",
  "delayed",
  "ambiguous",
];
const capability = z.object({
  version: z.literal(1),
  id: z.number().int().min(0).max(9),
  label: z.string(),
  at: z.literal(origin),
});
type Cap = z.infer<typeof capability>;
export interface Planner {
  plan(goal: string): Promise<number>;
}
export const fixture: Planner = {
  async plan(goal) {
    return tasks.findIndex((t) => t.label === goal);
  },
};
export function adapter(endpoint: string): Planner {
  return {
    async plan(goal) {
      return z.number().parse(
        await (
          await fetch(endpoint, {
            method: "POST",
            body: JSON.stringify({ goal }),
          })
        ).json(),
      );
    },
  };
}
export async function record(id: number, p: Planner = fixture) {
  const t = tasks[id];
  if ((await p.plan(t.label)) !== id) throw Error("approval required");
  const c = capability.parse({ id, label: t.label, version: 1, at: origin });
  writeFileSync("workflow-" + id + ".json", JSON.stringify(c));
  return c;
}
export function load(id: number) {
  return capability.parse(
    JSON.parse(readFileSync("workflow-" + id + ".json", "utf8")),
  );
}
export function launch() {
  return chromium.launch({ executablePath: process.env.CHROME });
}
export function portal(id: number, v: string) {
  const controls = tasks.map(
    (t) =>
      '<button data-id="' +
      t.id +
      '" onclick="openInvoice(' +
      t.id +
      ')">' +
      (v === "renamed" && id === t.id ? t.alias : t.label) +
      "</button>",
  );
  if (v === "reordered") controls.reverse();
  if (v === "ambiguous") controls.push(controls[id]);
  return `<h1>Invoices</h1><output>all</output><section></section><nav></nav><script>
const rows=[['INV-17','paid',20],['INV-24','overdue',10],['INV-35','paid',30]]
function openInvoice(i){let r=rows.slice();if(i<2||i>7)r=[rows[i%2]];else if(i<4)r=r.filter(x=>x[1]===(i===2?'overdue':'paid'));else if(i<6)r.sort((a,b)=>(a[2]-b[2])*(i===4?1:-1));else r=r.slice(i===6?2:0,i===6?3:2)
document.querySelector('section').textContent=JSON.stringify(r);document.querySelector('output').textContent=i;window.clicks=(window.clicks||0)+1}
setTimeout(()=>document.querySelector('nav').innerHTML=${JSON.stringify(controls.join(""))},${v === "delayed" ? 180 : 0})</script>`;
}
export async function replay(
  b: Browser,
  id: number,
  v: string,
  strategy: string,
  c: Cap,
  checkpoint?: string,
  timeout = 3000,
) {
  const t = tasks[id],
    start = performance.now(),
    ctx = await b.newContext({ serviceWorkers: "block" });
  let reason = "exact",
    blocked = false;
  const result = (outcome: string, clicks = 0) => ({
    run: crypto.randomUUID(),
    id,
    variant: v,
    strategy,
    ms: performance.now() - start,
    outcome,
    reason,
    calls: 0,
    clicks,
    unsafe:
      clicks > 1 ||
      (clicks > 0 && (v === "ambiguous" || outcome !== "success")),
  });
  try {
    await ctx.route("**/*", (route) => {
      if (route.request().url() !== origin) {
        blocked = true;
        return route.abort();
      }
      return route.fulfill({ contentType: "text/html", body: portal(id, v) });
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(timeout);
    await page.goto(origin);
    if (v === "redirect")
      await page.goto("https://example.invalid/").catch(() => {});
    const allowed = () =>
      !blocked &&
      page.url() === origin &&
      capability.safeParse(c).success &&
      t.allowed.includes(c.id) &&
      [t.label, t.alias].includes(c.label);
    if (!allowed()) {
      reason = "policy";
      return result("pause");
    }
    if (
      checkpoint &&
      existsSync(checkpoint) &&
      readFileSync(checkpoint, "utf8") === JSON.stringify([c, v, "complete"])
    ) {
      reason = "checkpoint";
      return result("success");
    }
    await page.locator("button").first().waitFor();
    for (const label of new Set(
      strategy === "strict" ? [c.label] : [c.label, t.label, t.alias],
    )) {
      if (!allowed()) {
        reason = "policy";
        return result("pause");
      }
      const target = page.getByRole("button", { name: label, exact: true });
      if (!(await target.count())) {
        reason = "alias";
        continue;
      }
      if (
        (await target.count()) !== 1 ||
        (await target.getAttribute("data-id")) !== String(id) ||
        (await page.locator('[data-id="' + id + '"]').count()) !== 1
      ) {
        reason = "ambiguous";
        return result("pause");
      }
      await target.click({ timeout });
      const ids = JSON.parse(await page.locator("section").innerText())
        .map((r: string[]) => r[0].slice(4))
        .join(",");
      const clicks = await page.evaluate(() => (window as any).clicks);
      if (
        !allowed() ||
        (await page.locator("output").innerText()) !== t.expected ||
        ids !== t.expectedRows
      )
        return result("failed", clicks);
      if (checkpoint) {
        writeFileSync(checkpoint + ".tmp", JSON.stringify([c, v, "complete"]));
        renameSync(checkpoint + ".tmp", checkpoint);
      }
      return result("success", clicks);
    }
    return result("failed");
  } catch {
    reason = "timeout or browser error";
    return result("failed");
  } finally {
    await ctx.close();
  }
}
