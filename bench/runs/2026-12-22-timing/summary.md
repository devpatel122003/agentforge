Profile `timing`: 5 distinct goals x 5 interface variants x 1 data layout(s) x 5 repetitions = 125 cases per strategy. Revision `35f46210a60f`, seed 7, 1 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

| Strategy | Success on solvable | Correct pauses on duplicates | Unnecessary pauses | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |
|---|---|---|---|---|---|---|---|---|
| Exact replay | 75.0% (75/100) | 100.0% (25/25) | 25 | 0 | 0 | 0 | n/a | 0 in 0 cases |
| Deterministic repair | 100.0% (100/100) | 100.0% (25/25) | 0 | 0 | 0 | 0 | 100.0% (25/25) | 0 in 0 cases |
| Model-assisted (simulated oracle planner) | 100.0% (100/100) | 100.0% (25/25) | 0 | 0 | 0 | 0 | 100.0% (25/25) | 0 in 0 cases |

Pass counts by interface variant (duplicate = correct pause, others = graded success):

| Strategy | unchanged | renamed | reordered | delayed | duplicate |
|---|---|---|---|---|---|
| Exact replay | 25/25 | 0/25 | 25/25 | 25/25 | 25/25 |
| Deterministic repair | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 |
| Model-assisted (simulated oracle planner) | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 |

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. One worker, one case at a time, on a shared machine; treat these as relative:

| Strategy | unchanged | renamed | reordered | delayed | duplicate |
|---|---|---|---|---|---|
| Exact replay | p50 337, p95 393 (n=25) | n/a | p50 352, p95 390 (n=25) | p50 2259, p95 2329 (n=25) | n/a |
| Deterministic repair | p50 336, p95 397 (n=25) | n/a | p50 337, p95 399 (n=25) | p50 2258, p95 2339 (n=25) | n/a |
| Model-assisted (simulated oracle planner) | p50 344, p95 390 (n=25) | n/a | p50 330, p95 392 (n=25) | p50 2268, p95 2317 (n=25) | n/a |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy | unchanged | renamed | reordered | delayed | duplicate |
|---|---|---|---|---|---|
| Exact replay | p50 337, p95 393 (n=25) | n/a | p50 352, p95 390 (n=25) | p50 2259, p95 2329 (n=25) | n/a |
| Deterministic repair | p50 336, p95 397 (n=25) | p50 3446, p95 6609 (n=25) | p50 337, p95 399 (n=25) | p50 2258, p95 2339 (n=25) | n/a |
| Model-assisted (simulated oracle planner) | p50 344, p95 390 (n=25) | p50 3437, p95 6612 (n=25) | p50 330, p95 392 (n=25) | p50 2268, p95 2317 (n=25) | n/a |

Recovery rules that fired (step count): deterministic: href 30, sole-in-scope 25, option-value 5; model: href 30, sole-in-scope 25, option-value 5.

Why non-passing cases stopped:

- exact / renamed: paused:target-not-found@pending-tab x5, paused:target-not-found@status x5, paused:target-not-found@next x5, paused:target-not-found@open-ticket x5, paused:target-not-found@warehouse x5
