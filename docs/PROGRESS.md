# Progress against the AgentForge brief

Branch `claude/practical-lamport-e32m27`, baseline `9a9e63e`. Pushed to the branch with a draft pull request at the owner's request; nothing merged, released or deployed. Status: done, partial, or not done (with the reason).

## Stage 0: baseline

- [x] Checked the branch, working tree, CI and docs. Ran the v1 checks before editing: `npm run check` passed. `npm test` passed once `CHROME` pointed at an installed Chromium. `npm run bench -- 7 2 both` reproduced strict 30, recovered 40, 10 pauses, 0 unsafe.
- [x] Characterization tests: `test/legacy-engine.test.ts` (original) and `test/legacy-regression.test.ts` (v1 numbers, plus v1 workflows on the v2 runner).
- [x] Design note: `docs/DESIGN.md` (requirements R1 to R12, architecture diagram, the grader decision and the rejected alternative).

## Stage 1: separate planning, execution and grading

- [x] Versioned workflow schema v2 and a v1 loader (`src/workflow/`).
- [x] record, replay, inspect, resume and repair commands (`src/cli.ts`).
- [x] Local server: list workflows, start a run, stream events, cancel, approvals (`src/server.ts`).
- [x] Event log, a new browser context per run, bounds on time, attempts, workers and screenshots.

## Stage 2: a real multi-step demo

- [x] Three local apps and the five-step INV-17 Acorn lookup (`npm run demo`).
- [x] Renamed, reordered, delayed and duplicate variants. Targets use semantic roles, verification runs after every action, exact replay comes first then at most two recoveries, and no nearest-text selection.
- [x] Fixture (simulated) planner and a no-network mode. Origin allowlist.
- [x] Real provider run: one live run with Gemini (`src/planner/gemini.ts`, free tier) on 154 cases, with token counts and an injection probe per call (`bench/runs/2026-12-22-live-gemini/`).
- [~] Claude adapter: `src/planner/anthropic.ts` is written and type-checked but has never been run, because it needs a paid API key. Next action: `npx tsx scripts/live-planner.ts --planner anthropic --live` with a key.

## Stage 3: console and approvals

- [x] Three-panel console with an approval drawer. Approvals are bound to run, step, target (with row and option) and page revision, and stale ones are refused.
- [x] Consequential actions are disabled outside the simulator. Checkpoints are atomic, and resume checks state.
- [x] Repairs are saved only after grading passes. The console shows before and after screenshots, known vs unknown cost, call counts, a replay command and trace spans.

## Stage 4: evaluation

- [x] 25 goals x 11 variants x 4 layouts = 1,016 cases per strategy (`npm run bench:full`). The first run used 5 variants; six harder ones were added afterwards (moved, interstitial, restructured, confirm, removed, injected).
- [x] Held-out labels: dev vs eval rename sets, with a test that the rules never read eval.
- [x] Exact vs deterministic vs model-assisted (simulated). The grader is separate and reads server state through its own API.
- [x] Failure tests: ambiguous rows, stale approval, delayed DOM, missing record, timeout, interrupted checkpoint write, changed destination, malformed planner reply, cancellation, simultaneous contexts (`test/runner.test.ts`). Also resume in a different session and the approval wait vs the run timeout (`test/review-fixes.test.ts`).

## Stage 5: showcase

- [x] Real screenshots from the running app (`scripts/capture.ts`, `docs/img/`) and the demo script (`docs/demo.md`).
- [ ] Video recording: not committed. Next action: `npx tsx scripts/capture.ts --video`, then review the webm before adding it.

## Stage 6: reproducible evidence

- [x] CI, full and timing profiles. Run metadata (revision, dirty flag, hardware, versions, command), raw JSONL, and a report script.
- [x] Timing protocol: 5 repetitions with one worker.
- [x] CI workflow rewritten: least-privilege permissions, timeouts, format, types, tests, demo, benchmark and accessibility steps.
- [x] Hosted CI run: the "test" workflow passes on the pull request.
- [x] No badges added.

## Stage 7: README and supporting material

- [x] README: demo, screenshot, a defensible result linked to data, quick start from the default branch, Mermaid diagram, limitations.
- [x] Accessibility at 390 px and 1440 px: `npm run a11y` (axe-core plus target size, overflow, keyboard and dialog checks). Report in `docs/a11y-report.json`.
- [x] Local-only drafts: `docs/repo-metadata.md` (description, topics, social preview), `docs/RELEASE_NOTES.md`, `docs/ARTICLE.md`. None were applied or published.
- [ ] Interview notes: removed from the repository at the owner's request.
- [x] Fresh-checkout verification: see `RELEASE.md`.

## Follow-up gaps (after the first review)

- [x] Harder page changes: six new variants, each with tests (`test/variants.test.ts`).
- [x] Prompt injection: the `injected` variant, page text passed to the planner as data, and planner picks limited to the recorded link area and submit target.
- [x] Real application: Gitea 1.21.11 to 28.5.0, recorded by clicking and graded through its REST API (`scripts/oss-bench.ts`).
- [x] Recorder from real clicks: `src/cli.ts capture` (`src/capture.ts`, `test/capture.test.ts`).
- [x] Wait before recovery: stops early only when a stand-in control is on the page; before and after timing runs in `BENCHMARKS.md`.
- [x] Repair adoption: `scripts/repair-adoption.ts`, results in `bench/runs/2026-12-22-repair/`.
- [x] Docker: `Dockerfile` and `compose.yaml`. Built and run in this container; see `RELEASE.md` for the caveat.

## Out of scope for this session

- The other five portfolio repositories (RelayQ, FlashKV, RecallDB, VisionEdge, RouteX): not started. Only this repository was available.
- Portfolio and profile site: deferred. Its brief runs after all six engineering reviews.
