import { chromium, type Browser, type BrowserContext } from "playwright";

/** Launch Chromium. Set CHROME to use an already-installed binary. */
export function launchBrowser(o: { headed?: boolean } = {}): Promise<Browser> {
  return chromium.launch({ executablePath: process.env.CHROME || undefined, headless: !o.headed });
}

/**
 * A fresh context per run: no shared cookies, storage or cache between runs.
 * Every request to an origin outside `allow` is aborted and reported, which
 * also keeps the grader API (a different port) out of the page's reach.
 */
export async function isolatedContext(
  browser: Browser,
  o: { origin: string; allow: string[]; sessionId?: string; onBlocked: (url: string) => void },
): Promise<BrowserContext> {
  const ctx = await browser.newContext({
    serviceWorkers: "block",
    viewport: { width: 1100, height: 760 },
    reducedMotion: "reduce",
  });
  await ctx.route("**/*", (route) => {
    const url = route.request().url();
    let origin = "";
    try {
      origin = new URL(url).origin;
    } catch {
      /* treat as blocked */
    }
    if (o.allow.includes(origin)) return route.continue();
    o.onBlocked(origin || "invalid");
    return route.abort("blockedbyclient");
  });
  if (o.sessionId) await ctx.addCookies([{ name: "af_session", value: o.sessionId, url: o.origin }]);
  return ctx;
}
