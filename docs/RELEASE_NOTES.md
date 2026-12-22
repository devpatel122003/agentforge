# AgentForge 2.0 release notes (draft, not published)

No tag or GitHub release has been created. This is local text for the owner to use if they decide to publish.

## What changed since 1.0

1.0 replayed one click per task against a single mock page and graded itself. 2.0 is a rebuild:

- **Multi-step workflows.** Versioned JSON documents (schema v2) with stable step keys, target context (row cells, form, link destination) and an expectation checked after every step. v1 capabilities still load and give the same results.
- **Three local apps.** Invoices, inventory and tickets, with 25 workflows and eleven kinds of page change, from renamed labels to moved menus, a blocking notice, an unexpected confirmation, a removed target and decoy controls aimed at a model.
- **Recovery ladder.** Exact match, then open collapsed menus and an alias table, then page-structure rules (same link target, same form field name, same option value, the only control in the form or row), then an optional planner that can only choose among listed candidates. Two matches on a name means pause. Recovery waits for late pages, but stops waiting early once a stand-in control is on the page.
- **Recorder.** `capture` records a workflow from clicks in a visible browser, including the row, form and link context the rules use later. Passwords are never stored.
- **Real application benchmark.** Workflows recorded on Gitea 1.21.11, replayed on later releases and graded through Gitea's REST API.
- **Planners.** Simulated, Gemini (run once) and Claude (written, not run). Page text reaches the planner as untrusted data, and a pick must stay in the recorded part of the app.
- **Docker.** `docker compose up` starts the console.
- **Approvals.** Consequential actions only run in the simulator. Each needs an approval bound to the run, step, target and page hash. Unattended runs only approve name matches.
- **Resume.** Atomic checkpoints, at most one click per consequential step, and the same simulator session restored.
- **Independent grader.** Grading reads server-side state on a separate port (simulator) or through the REST API (Gitea).
- **Local console.** Workflows, before and after screenshots, a live timeline, the approval drawer, and a replay command for each run. Checked at 390 px and 1440 px with axe-core.
- **Benchmark.** `ci`, `full` and `timing` profiles. Each writes raw rows and run metadata, and a report script builds the tables and SVG.

## Results

- Simulator, revision `90bc8f1`: deterministic repair passed 640 of 800 solvable cases with no model calls (exact replay: 372). All three strategies stopped correctly in 216 of 216 cases, and there were 0 unsafe actions in 3,048 runs. The model column uses a simulated planner.
- Gitea: exact replay 0 of 7 on 1.24.7 and 28.5.0, deterministic repair 7 of 7 on every release.
- One live Gemini run: 117 of 154, against 140 for the simulated planner, 0 unsafe.

See `BENCHMARKS.md`.

## Not verified

- The Claude planner adapter has not been run.
- No public website was used.
