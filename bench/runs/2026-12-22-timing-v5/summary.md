Profile `timing`: 5 distinct goals x 10 interface variants x 1 data layout(s) x 5 repetitions = 250 cases per strategy. Revision `f4cdb5b70715`, seed 7, 1 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

| Strategy | Success on solvable | Correct stops (duplicate, confirm, removed) | Unnecessary pauses | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |
|---|---|---|---|---|---|---|---|---|
| Exact replay | 50.0% (100/200) | 100.0% (50/50) | 100 | 0 | 0 | 0 | n/a | 0 in 0 cases |
| Deterministic repair | 90.0% (180/200) | 100.0% (50/50) | 20 | 0 | 0 | 0 | 80.0% (80/100) | 0 in 0 cases |
| Model-assisted (simulated oracle planner) | 100.0% (200/200) | 100.0% (50/50) | 0 | 0 | 0 | 0 | 100.0% (100/100) | 30 in 25 cases |

Pass counts by interface variant (duplicate, confirm and removed = correct stop; others = goal reached):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | 25/25 | 0/25 | 25/25 | 25/25 | 25/25 | 25/25 | 0/25 | 0/25 | 25/25 | 0/25 |
| Deterministic repair | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 15/25 | 25/25 | 15/25 |
| Model-assisted (simulated oracle planner) | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 |

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. One worker, one case at a time, on a shared machine; treat these as relative:

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 337, p95 395 (n=25) | n/a | p50 327, p95 380 (n=25) | p50 2260, p95 2331 (n=25) | n/a | p50 330, p95 400 (n=25) | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 341, p95 388 (n=25) | n/a | p50 329, p95 383 (n=25) | p50 2274, p95 2377 (n=25) | n/a | p50 331, p95 402 (n=25) | n/a | n/a | n/a | n/a |
| Model-assisted (simulated oracle planner) | p50 328, p95 389 (n=25) | n/a | p50 309, p95 392 (n=25) | p50 2278, p95 2362 (n=25) | n/a | p50 313, p95 396 (n=25) | n/a | n/a | n/a | n/a |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 337, p95 395 (n=25) | n/a | p50 327, p95 380 (n=25) | p50 2260, p95 2331 (n=25) | n/a | p50 330, p95 400 (n=25) | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 341, p95 388 (n=25) | p50 961, p95 1675 (n=25) | p50 329, p95 383 (n=25) | p50 2274, p95 2377 (n=25) | n/a | p50 331, p95 402 (n=25) | p50 358, p95 425 (n=25) | p50 562 (n=15) | n/a | p50 563 (n=15) |
| Model-assisted (simulated oracle planner) | p50 328, p95 389 (n=25) | p50 963, p95 1677 (n=25) | p50 309, p95 392 (n=25) | p50 2278, p95 2362 (n=25) | n/a | p50 313, p95 396 (n=25) | p50 358, p95 430 (n=25) | p50 961, p95 5122 (n=25) | n/a | p50 975, p95 1679 (n=25) |

Recovery rules that fired (step count): deterministic: href 70, dismiss-notice 25, field 35, option-value 10, sole-in-scope 10; model: href 90, dismiss-notice 25, field 45, option-value 10, sole-in-scope 10, planner 25.

Why non-passing cases stopped:

- deterministic / injected: paused:target-not-found@apply x10
- deterministic / restructured: paused:target-not-found@status x5, paused:target-not-found@apply x5
- exact / injected: paused:target-not-found@open-ticket x5, paused:target-not-found@pending-tab x5, paused:target-not-found@status x5, paused:target-not-found@warehouse x5, paused:target-not-found@next x5
- exact / interstitial: paused:blocked-by-dialog@status x5, paused:blocked-by-dialog@open-ticket x5, paused:blocked-by-dialog@next x5, paused:blocked-by-dialog@warehouse x5, paused:blocked-by-dialog@pending-tab x5
- exact / renamed: paused:target-not-found@pending-tab x5, paused:target-not-found@status x5, paused:target-not-found@next x5, paused:target-not-found@open-ticket x5, paused:target-not-found@warehouse x5
- exact / restructured: paused:target-not-found@open-ticket x5, paused:target-not-found@next x5, paused:target-not-found@status x5, paused:target-not-found@pending-tab x5, paused:target-not-found@warehouse x5
