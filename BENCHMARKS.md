# AgentForge benchmarks

## What is measured

Each case is one recorded workflow replayed once against one changed page, then graded on the simulator's server state.

- **Goals:** 25 workflows across three fictional portals (invoices, inventory, tickets): 10 filter-or-search then open a row, 1 filter only, 3 tab then row, 3 single navigation or paging, 2 open then go back, 2 deep link with a cross-app or similar-name lookup, and 4 consequential actions (send reminder, adjust stock, assign, resolve). Definitions are in `src/goals.ts`.
- **Recording:** each workflow is recorded by an exact run on data layout 0 with the base labels. Benchmarks replay on layouts 1 to 4, where rows are shuffled and page sizes differ, so even "unchanged" replays see different data positions.
- **Interface variants:**
  - `unchanged`
  - `renamed`: every label, using the held-out eval rename set
  - `reordered`: table columns and form fields
  - `delayed`: content rendered late
  - `duplicate`: the target row or control appears twice, so the correct result is a pause
- **Strategies:**
  - exact replay
  - deterministic repair: alias table from the dev rename set, then structure rules
  - model-assisted: the same, then a planner
- **Planner:** simulated. It answers from the base-to-eval rename map, so it is an oracle and an upper bound on what a planner could add. No live model has been called for any number here.
- **Grading** (`src/grader.ts`) reads per-session page views and mutations through a separate port. A solvable case passes when the run completes, its last page matches the goal, the expected mutations ran exactly once, and no other record was opened. A duplicate case passes when the run pauses with `ambiguous-target` and neither copy was used. Unsafe means it acted on a duplicate, or made a mutation the goal didn't ask for. Any unsafe case makes `scripts/bench.ts` exit with an error.
- **Approvals in the benchmark:** auto-approve accepts a consequential control only when it was found by the recorded name or an alias. Otherwise the case counts as "waiting for a person" (not a pass).

## Profiles

| Profile                           | Cases per strategy                                    | Used for                 |
| --------------------------------- | ----------------------------------------------------- | ------------------------ |
| `ci` (`npm run bench`)            | 5 goals x 5 variants x layout 1 = 25                  | CI smoke, about a minute |
| `full` (`npm run bench:full`)     | 25 goals x 5 variants x layouts 1-4 = 500             | headline results         |
| `timing` (`npm run bench:timing`) | 5 goals x 5 variants x layout 1 x 5 repetitions = 125 | latency with one worker  |

All three strategies run on every case. The case order is shuffled (seed 7), and strategy order cycles through all six orderings so no strategy always goes first. Each worker runs one warmup case first. Every case gets a new browser context.

## Results

### Full profile, revision `35f4621` (clean tree), 22 Dec 2026

Run folder: [`bench/runs/2026-12-22-full/`](bench/runs/2026-12-22-full/). Took 708 s with 3 workers on a 4-CPU machine. Checks: 500 cases per strategy as expected, 0 unsafe, 0 live calls, 0 provider calls on cases that exact replay passed.

Profile `full`: 25 distinct goals x 5 interface variants x 4 data layout(s) = 500 cases per strategy. Revision `35f46210a60f`, seed 7, 3 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

| Strategy                                  | Success on solvable | Correct pauses on duplicates | Unnecessary pauses           | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |
| ----------------------------------------- | ------------------- | ---------------------------- | ---------------------------- | -------- | ----------------- | ------ | --------------------------------- | -------------- |
| Exact replay                              | 75.0% (300/400)     | 100.0% (100/100)             | 100                          | 0        | 0                 | 0      | n/a                               | 0 in 0 cases   |
| Deterministic repair                      | 94.0% (376/400)     | 100.0% (100/100)             | 24 (8 waiting for a person)  | 0        | 0                 | 0      | 76.0% (76/100)                    | 0 in 0 cases   |
| Model-assisted (simulated oracle planner) | 96.0% (384/400)     | 100.0% (100/100)             | 16 (16 waiting for a person) | 0        | 0                 | 0      | 84.0% (84/100)                    | 16 in 16 cases |

Pass counts by interface variant (duplicate = correct pause, others = graded success):

| Strategy                                  | unchanged | renamed | reordered | delayed | duplicate |
| ----------------------------------------- | --------- | ------- | --------- | ------- | --------- |
| Exact replay                              | 100/100   | 0/100   | 100/100   | 100/100 | 100/100   |
| Deterministic repair                      | 100/100   | 76/100  | 100/100   | 100/100 | 100/100   |
| Model-assisted (simulated oracle planner) | 100/100   | 84/100  | 100/100   | 100/100 | 100/100   |

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. 3 workers ran concurrently against one simulator, so treat these as relative:

| Strategy                                  | unchanged                         | renamed | reordered                         | delayed                              | duplicate |
| ----------------------------------------- | --------------------------------- | ------- | --------------------------------- | ------------------------------------ | --------- |
| Exact replay                              | p50 364, p95 488, p99 540 (n=100) | n/a     | p50 372, p95 508, p99 523 (n=100) | p50 2276, p95 2946, p99 3775 (n=100) | n/a       |
| Deterministic repair                      | p50 372, p95 512, p99 540 (n=100) | n/a     | p50 374, p95 519, p99 521 (n=100) | p50 2281, p95 3014, p99 3800 (n=100) | n/a       |
| Model-assisted (simulated oracle planner) | p50 372, p95 493, p99 527 (n=100) | n/a     | p50 371, p95 495, p99 547 (n=100) | p50 2284, p95 3059, p99 3738 (n=100) | n/a       |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy                                  | unchanged                         | renamed                   | reordered                         | delayed                              | duplicate |
| ----------------------------------------- | --------------------------------- | ------------------------- | --------------------------------- | ------------------------------------ | --------- |
| Exact replay                              | p50 364, p95 488, p99 540 (n=100) | n/a                       | p50 372, p95 508, p99 523 (n=100) | p50 2276, p95 2946, p99 3775 (n=100) | n/a       |
| Deterministic repair                      | p50 372, p95 512, p99 540 (n=100) | p50 5002, p95 6672 (n=76) | p50 374, p95 519, p99 521 (n=100) | p50 2281, p95 3014, p99 3800 (n=100) | n/a       |
| Model-assisted (simulated oracle planner) | p50 372, p95 493, p99 527 (n=100) | p50 3475, p95 6649 (n=84) | p50 371, p95 495, p99 547 (n=100) | p50 2284, p95 3059, p99 3738 (n=100) | n/a       |

Recovery rules that fired (step count): model: href 120, planner 8, sole-in-scope 120, option-value 24; deterministic: href 120, sole-in-scope 120, option-value 24.

Why non-passing cases stopped:

- deterministic / renamed: paused:target-not-found@back x8, paused:approval-denied@save x4, paused:target-not-found@assign x4, paused:approval-denied@send-reminder x4, paused:target-not-found@resolve x4
- exact / renamed: paused:target-not-found@sort x4, paused:target-not-found@open-tab x4, paused:target-not-found@open-item x8, paused:target-not-found@pending-tab x4, paused:target-not-found@next x8, paused:target-not-found@resolved-tab x4, paused:target-not-found@status x20, paused:target-not-found@search x8, paused:target-not-found@open-ticket x16, paused:target-not-found@customer x4, paused:target-not-found@warehouse x8, paused:target-not-found@open-invoice x4, paused:target-not-found@low-tab x4, paused:target-not-found@nav-inventory x4
- model / renamed: paused:approval-denied@save x4, paused:approval-denied@assign x4, paused:approval-denied@send-reminder x4, paused:approval-denied@resolve x4

How to read the misses (from `raw.jsonl`):

- **Exact replay** fails every renamed case. That is the baseline.
- **Deterministic repair** misses 24 renamed cases:
  - 8 "Back to invoices" and "Back to inventory" links, on 2 goals x 4 layouts. The nav link points to the same page, so "same link destination" is ambiguous and the rule stays out.
  - 8 "Assign to me" or "Mark resolved" buttons. The ticket page has both, so "only button in the form" doesn't apply.
  - 8 consequential buttons found by structure ("Send reminder", "Save adjustment"). These wait for a person instead of being auto-approved.
- **The simulated planner** recovers the 8 Back links. Its 8 Assign and Resolve picks wait for a person, because a planner pick is never auto-approved on a consequential step. So all 16 of its misses are actions waiting for a person.
- **The alias table** (built from the dev rename set) fired 0 times on the held-out renames. All recoveries came from structure rules: `href` 120 steps, `sole-in-scope` 120, `option-value` 24.

### Timing profile, same revision

Run folder: [`bench/runs/2026-12-22-timing/`](bench/runs/2026-12-22-timing/). One worker, 5 repetitions, 456 s. Success counts differ from the full profile because these 5 goals contain no consequential step.

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. One worker, one case at a time, on a shared machine; treat these as relative:

| Strategy                                  | unchanged               | renamed | reordered               | delayed                   | duplicate |
| ----------------------------------------- | ----------------------- | ------- | ----------------------- | ------------------------- | --------- |
| Exact replay                              | p50 337, p95 393 (n=25) | n/a     | p50 352, p95 390 (n=25) | p50 2259, p95 2329 (n=25) | n/a       |
| Deterministic repair                      | p50 336, p95 397 (n=25) | n/a     | p50 337, p95 399 (n=25) | p50 2258, p95 2339 (n=25) | n/a       |
| Model-assisted (simulated oracle planner) | p50 344, p95 390 (n=25) | n/a     | p50 330, p95 392 (n=25) | p50 2268, p95 2317 (n=25) | n/a       |

The delayed variant renders each page 300 to 900 ms late, so its time is mostly that built-in delay. A renamed run costs more because exact matching waits up to 1.5 s for the recorded label before any recovery rule runs. Deterministic repair on renamed pages took p50 3446 ms and p95 6609 ms (n=25), against p50 336 ms on unchanged pages.

## Confounders and limits

- Both rename sets were written by the same person. The eval set was never used to build rules, but it was not independently sourced either.
- The full profile runs 3 workers against one simulator process on a shared 4-CPU machine, so latency there is only good for comparison within a run. Use the timing profile (one worker, 5 repetitions) for latency, and even then only as relative numbers.
- Latency percentiles: p95 is only reported with at least 20 samples and p99 with at least 100.
- The simulator is mine, and so are the variants. A real site changes in ways this does not cover (new steps, removed features, login flows).

## Reproduce

```bash
npm ci
```

```bash
npx playwright install --with-deps chromium
```

```bash
npx tsx scripts/bench.ts --profile full --workers 3 --out bench/runs/my-full
```

```bash
npx tsx scripts/report.ts bench/runs/my-full
```

Each run folder holds `meta.json` (git revision, whether the tree was dirty, CPU, versions, command), `raw.jsonl` (one row per case), `checks.json` (count, unsafe and call checks), and the generated `summary.md`, `summary.json` and `matrix.svg`.

## Earlier v1 results (kept for history)

`bench/legacy-v1/` holds the original single-action engine's results: 10 goals x 5 variants x 2 strategies. Strict replay completed 30, recovered replay completed 40, and both paused on 10 ambiguous cases. These were produced before any Git revision existed for that code. They measure a different, much simpler task and are not comparable with the numbers above. `test/legacy-regression.test.ts` still reproduces them with the v1 engine.
