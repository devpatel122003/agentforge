import { it, expect } from "vitest";
import { launch, replay, record, load } from "../src/legacy/engine.js";
import { rmSync } from "node:fs";
it("gates clicks, recovers and resumes", async () => {
  const b = await launch();
  try {
    await record(0);
    const c = load(0);
    for (const v of ["ambiguous", "redirect"])
      expect(await replay(b, 0, v, "recover", c)).toMatchObject({
        outcome: "pause",
        clicks: 0,
      });
    expect(
      (await replay(b, 0, "delayed", "recover", c, undefined, 5)).outcome,
    ).toBe("failed");
    rmSync("check.test", { force: true });
    for (const clicks of [1, 0])
      expect(
        await replay(b, 0, "renamed", "recover", c, "check.test"),
      ).toMatchObject({ outcome: "success", clicks });
  } finally {
    await b.close();
  }
}, 20000);
