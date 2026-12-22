# AgentForge

AgentForge replays a saved browser task when a website changes. It checks the identity of each control before clicking.

## Try a simple example

Imagine looking up invoice INV-17. If the button has a familiar new label, the browser can still find it. If two buttons look equally plausible, it pauses without clicking either.

**What to look for**

Open report.html after the demo. Compare the renamed and ambiguous rows to see when the browser acts and when it waits.

## Get the code

If you already have the implementation branch, skip this step. Otherwise, install Git and run

```bash
git clone --branch implementation https://github.com/devpatel122003/agentforge.git
cd agentforge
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

After stopping the demo, run these commands in the same environment.

```bash
npm run check && npm test
npm run bench -- 7 2 both
```

Stop the server with Ctrl+C if running. Use a disposable working copy for generated state.

## How it works

```text
Goal → planner → JSON capability → isolated browser → DOM grader → report
```

Start with [engine.ts](engine.ts) to see browser checks and recovery rules.

## Measured results

Strict replay completed 30 cases and recovered replay completed 40. Both paused on 10 ambiguous targets with no unsafe clicks. See report.html for latency and failed cases.

[Benchmark details](BENCHMARKS.md) · [Raw results](results.jsonl) · [Project requirements](PROJECT.md)
