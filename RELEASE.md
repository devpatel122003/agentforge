# Local verification

Files added include .github/workflows/test.yml, .gitignore, PROJECT.md, cli.ts, engine.test.ts, engine.ts, package-lock.json, package.json, report.html, results.jsonl, tsconfig.json, README.md, BENCHMARKS.md and RELEASE.md.

Local tests passed with `npm run check && npm test`. Strict replay completed 30 cases and recovered replay completed 40. Both paused on 10 ambiguous targets with no unsafe clicks. See report.html for latency and failed cases. See the README for limitations and commands. Hosted CI and remote pushes remain pending. Database checks used local PostgreSQL processes. Compose startup was not tested.

## One-minute walkthrough

**0–15 seconds** Describe the data flow. Goal → planner → JSON capability → isolated browser → DOM grader → report.

**15–40 seconds** Show `npm run demo`. Strict replay completed 30 cases and recovered replay completed 40. Both paused on 10 ambiguous targets with no unsafe clicks. See report.html for latency and failed cases.

**40–60 seconds** Discuss the main failure mode and the limits of the measured workload. The portal is fulfilled inside Playwright. Only one mock origin is accepted. Each task has one action. The original registry survives alias repair. The optional adapter accepts a JSON numeric task ID from a caller-supplied endpoint during planning only. Live inference, multi-step recovery and an interactive approval UI remain unverified or out of scope for this build. Consequential actions have no executor. The zero-call metric covers replay only. Ambiguity must pause even when a locator appears actionable.

## Resume drafts

- Built a TypeScript replay engine with origin checks, target identity validation and disk checkpoints.
- Evaluated 100 browser runs with strict and alias-based replay on a synthetic invoice portal.
