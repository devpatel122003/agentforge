# AgentForge 2.0 release notes (draft, not published)

No tag or GitHub release has been created. This is local text for the owner to use if they decide to publish.

## What changed since 1.0

1.0 replayed one click per task against a single mock page and graded itself. 2.0 is a rebuild:

- **Multi-step workflows.** Versioned JSON documents (schema v2) with stable step keys, target context (row cells, form, link destination) and an expectation checked after every step. v1 capabilities still load and give the same results.
- **Three local apps.** Invoices, inventory and tickets, with 25 workflows and five kinds of page change: unchanged, renamed, reordered, delayed and duplicate.
- **Recovery ladder.** Exact match, then an alias table, then page-structure rules (same link destination, same option value, the only control in the form or row), then an optional planner that can only choose among listed candidates. Two matches on a name means pause.
- **Approvals.** Consequential actions only run in the simulator. Each needs an approval bound to the run, step, target and page hash. Unattended runs only approve name matches.
- **Resume.** Atomic checkpoints, at most one click per consequential step, and the same simulator session restored.
- **Independent grader.** Grading reads server-side state on a separate port.
- **Local console.** Workflows, before and after screenshots, a live timeline, the approval drawer, and a replay command for each run. Checked at 390 px and 1440 px with axe-core.
- **Benchmark.** `ci`, `full` and `timing` profiles. Each writes raw rows and run metadata, and a report script builds the tables and SVG.

## Results (full profile, revision 35f4621)

Deterministic repair recovered 76 of 100 fully renamed cases with no model calls. All 300 duplicate cases paused across the three strategies, and there were 0 unsafe actions in 1,500 runs. The model column uses a simulated planner. See `BENCHMARKS.md`.

## Not verified

- Hosted CI has not run this version.
- The live Claude planner adapter has not been run.
- No real website was used.
