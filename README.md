# AgentForge

Strict replay completed 30 cases and recovered replay completed 40. Both paused on 10 ambiguous targets with no unsafe clicks. See report.html for latency and failed cases.

```text
Goal → planner → JSON capability → isolated browser → DOM grader → report
```

## Run the demo

Use Node 24 and Chromium. From this folder in Bash, run the following commands in order. 
 
```bash
npm ci && npx playwright install --with-deps chromium
npm run demo
```

Run `npx tsx cli.ts discover` to list the ten read-only goals. Record with `npx tsx cli.ts record 0`, then run `npx tsx cli.ts replay 0` twice. The second run sees a completion checkpoint and skips the click. Delete checkpoint-0 for a fresh run. Use CHROME to select an installed Chromium binary. The demo writes report.html and results.jsonl in the current directory. The benchmark accepts seed, concurrency (1 or 2) and strict, recover or both.

The portal is fulfilled inside Playwright. Only one mock origin is accepted. Each task has one action. The original registry survives alias repair. The optional adapter accepts a JSON numeric task ID from a caller-supplied endpoint during planning only. Live inference, multi-step recovery and an interactive approval UI remain unverified or out of scope for this build. Consequential actions have no executor. The zero-call metric covers replay only. Ambiguity must pause even when a locator appears actionable.

## Verification

Use a separate disposable database for destructive tests and benchmarks where applicable. From the same environment run

```bash
npm run check && npm test
npm run bench -- 7 2 both
```

Stop the server with Ctrl+C if running. Use a disposable working copy for generated state.

See [measurements](BENCHMARKS.md), [specification](PROJECT.md) and [release notes](RELEASE.md). The specification records the requested scope. Unchecked items there are requirements, not verification records.
