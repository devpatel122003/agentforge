import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Browser } from "playwright";
import { startPortal, type Portal } from "../src/portal/server.js";
import { launchBrowser } from "../src/runner/browser.js";
import { Registry } from "../src/workflow/registry.js";
import { recordGoal } from "../src/recorder.js";
import { goals } from "../src/goals.js";

export interface World {
  portal: Portal;
  browser: Browser;
  registry: Registry;
  dir: string;
  close(): Promise<void>;
}

export async function world(record: string[] = []): Promise<World> {
  const dir = mkdtempSync(join(tmpdir(), "agentforge-test-"));
  const portal = await startPortal();
  const browser = await launchBrowser();
  const registry = new Registry(join(dir, "registry"));
  for (const id of record)
    await recordGoal(
      goals.find((g) => g.id === id)!,
      { browser, portal, registry },
    );
  return {
    portal,
    browser,
    registry,
    dir,
    async close() {
      await browser.close();
      await portal.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}
export const goal = (id: string) => goals.find((g) => g.id === id)!;
