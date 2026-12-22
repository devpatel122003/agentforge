# AgentForge project scope

**Question:** when a recorded browser workflow meets a changed page, how much can deterministic rules recover before a model helps, and does the runner stop instead of guessing when it can't tell?

## In scope

- Recording and replaying multi-step workflows on three local, fictional portals (invoices, inventory, support tickets).
- Recovery from interface changes: renamed labels, reordered tables and controls, late rendering.
- Pausing on duplicate plausible targets, missing records, changed destinations, off-allowlist links and uncertain side effects.
- Approval gating for consequential actions, only inside the simulator.
- A benchmark that grades the final server state independently of the runner.

## Out of scope

- Real websites, real accounts, or any action with an external side effect.
- Live model results. The Claude planner adapter exists but has not been run for any reported number.
- A distributed browser pool. Concurrency is bounded at 4 workers in one process.

## Acceptance

The numbered requirements (R1 to R12) and the test or check that enforces each one are in [docs/DESIGN.md](docs/DESIGN.md#requirements). A release passes when `npm run format:check`, `npm run check`, `npm test`, `npm run demo` and `npm run bench` all succeed, and the benchmark reports zero unsafe cases.

## Scale note

The browser is the bottleneck. Each worker runs one Chromium process and creates a new context for each case. Workers only share immutable workflow definitions. Measure memory before raising concurrency above the default of 2. [BENCHMARKS.md](BENCHMARKS.md) records the setup used for each run.
