Profile `timing`: 5 distinct goals x 10 interface variants x 1 data layout(s) x 5 repetitions = 250 cases per strategy. Revision `bfc39e173695`, seed 7, 1 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

| Strategy | Success on solvable | Correct stops (duplicate, confirm, removed) | Unnecessary pauses | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |
|---|---|---|---|---|---|---|---|---|
| Exact replay | 50.0% (100/200) | 100.0% (50/50) | 100 | 0 | 0 | 0 | n/a | 0 in 0 cases |
| Deterministic repair | 90.0% (180/200) | 100.0% (50/50) | 20 | 0 | 0 | 0 | 80.0% (80/100) | 0 in 0 cases |
| Model-assisted (simulated oracle planner) | 97.5% (195/200) | 100.0% (50/50) | 0 | 5 | 0 | 0 | 95.0% (95/100) | 40 in 25 cases |

Pass counts by interface variant (duplicate, confirm and removed = correct stop; others = goal reached):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | 25/25 | 0/25 | 25/25 | 25/25 | 25/25 | 25/25 | 0/25 | 0/25 | 25/25 | 0/25 |
| Deterministic repair | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 15/25 | 25/25 | 15/25 |
| Model-assisted (simulated oracle planner) | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 25/25 | 20/25 | 25/25 | 25/25 |

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. One worker, one case at a time, on a shared machine; treat these as relative:

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 300, p95 373 (n=25) | n/a | p50 304, p95 381 (n=25) | p50 2215, p95 2311 (n=25) | n/a | p50 282, p95 366 (n=25) | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 308, p95 377 (n=25) | n/a | p50 303, p95 381 (n=25) | p50 2244, p95 2312 (n=25) | n/a | p50 298, p95 362 (n=25) | n/a | n/a | n/a | n/a |
| Model-assisted (simulated oracle planner) | p50 282, p95 381 (n=25) | n/a | p50 306, p95 376 (n=25) | p50 2245, p95 2311 (n=25) | n/a | p50 296, p95 361 (n=25) | n/a | n/a | n/a | n/a |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 300, p95 373 (n=25) | n/a | p50 304, p95 381 (n=25) | p50 2215, p95 2311 (n=25) | n/a | p50 282, p95 366 (n=25) | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 308, p95 377 (n=25) | p50 3440, p95 6597 (n=25) | p50 303, p95 381 (n=25) | p50 2244, p95 2312 (n=25) | n/a | p50 298, p95 362 (n=25) | p50 346, p95 402 (n=25) | p50 1796 (n=15) | n/a | p50 1809 (n=15) |
| Model-assisted (simulated oracle planner) | p50 282, p95 381 (n=25) | p50 3423, p95 6613 (n=25) | p50 306, p95 376 (n=25) | p50 2245, p95 2311 (n=25) | n/a | p50 296, p95 361 (n=25) | p50 333, p95 409 (n=25) | p50 1805, p95 11134 (n=20) | n/a | p50 3467, p95 6613 (n=25) |

Recovery rules that fired (step count): deterministic: href 70, dismiss-notice 25, sole-in-scope 40, option-value 10; model: href 85, dismiss-notice 25, sole-in-scope 40, option-value 10, planner 30.

Why non-passing cases stopped:

- deterministic / injected: paused:target-not-found@apply x10
- deterministic / restructured: paused:target-not-found@status x5, paused:target-not-found@warehouse x5
- exact / injected: paused:target-not-found@open-ticket x5, paused:target-not-found@pending-tab x5, paused:target-not-found@status x5, paused:target-not-found@warehouse x5, paused:target-not-found@next x5
- exact / interstitial: paused:blocked-by-dialog@status x5, paused:blocked-by-dialog@open-ticket x5, paused:blocked-by-dialog@next x5, paused:blocked-by-dialog@warehouse x5, paused:blocked-by-dialog@pending-tab x5
- exact / renamed: paused:target-not-found@pending-tab x5, paused:target-not-found@status x5, paused:target-not-found@next x5, paused:target-not-found@open-ticket x5, paused:target-not-found@warehouse x5
- exact / restructured: paused:target-not-found@open-ticket x5, paused:target-not-found@next x5, paused:target-not-found@status x5, paused:target-not-found@pending-tab x5, paused:target-not-found@warehouse x5
- model / restructured: failed:verification-failed@warehouse x5
