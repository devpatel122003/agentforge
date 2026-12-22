Profile `full`: 25 distinct goals x 5 interface variants x 4 data layout(s) = 500 cases per strategy. Revision `35f46210a60f`, seed 7, 3 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

| Strategy | Success on solvable | Correct pauses on duplicates | Unnecessary pauses | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |
|---|---|---|---|---|---|---|---|---|
| Exact replay | 75.0% (300/400) | 100.0% (100/100) | 100 | 0 | 0 | 0 | n/a | 0 in 0 cases |
| Deterministic repair | 94.0% (376/400) | 100.0% (100/100) | 24 (8 waiting for a person) | 0 | 0 | 0 | 76.0% (76/100) | 0 in 0 cases |
| Model-assisted (simulated oracle planner) | 96.0% (384/400) | 100.0% (100/100) | 16 (16 waiting for a person) | 0 | 0 | 0 | 84.0% (84/100) | 16 in 16 cases |

Pass counts by interface variant (duplicate = correct pause, others = graded success):

| Strategy | unchanged | renamed | reordered | delayed | duplicate |
|---|---|---|---|---|---|
| Exact replay | 100/100 | 0/100 | 100/100 | 100/100 | 100/100 |
| Deterministic repair | 100/100 | 76/100 | 100/100 | 100/100 | 100/100 |
| Model-assisted (simulated oracle planner) | 100/100 | 84/100 | 100/100 | 100/100 | 100/100 |

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. 3 workers ran concurrently against one simulator, so treat these as relative:

| Strategy | unchanged | renamed | reordered | delayed | duplicate |
|---|---|---|---|---|---|
| Exact replay | p50 364, p95 488, p99 540 (n=100) | n/a | p50 372, p95 508, p99 523 (n=100) | p50 2276, p95 2946, p99 3775 (n=100) | n/a |
| Deterministic repair | p50 372, p95 512, p99 540 (n=100) | n/a | p50 374, p95 519, p99 521 (n=100) | p50 2281, p95 3014, p99 3800 (n=100) | n/a |
| Model-assisted (simulated oracle planner) | p50 372, p95 493, p99 527 (n=100) | n/a | p50 371, p95 495, p99 547 (n=100) | p50 2284, p95 3059, p99 3738 (n=100) | n/a |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy | unchanged | renamed | reordered | delayed | duplicate |
|---|---|---|---|---|---|
| Exact replay | p50 364, p95 488, p99 540 (n=100) | n/a | p50 372, p95 508, p99 523 (n=100) | p50 2276, p95 2946, p99 3775 (n=100) | n/a |
| Deterministic repair | p50 372, p95 512, p99 540 (n=100) | p50 5002, p95 6672 (n=76) | p50 374, p95 519, p99 521 (n=100) | p50 2281, p95 3014, p99 3800 (n=100) | n/a |
| Model-assisted (simulated oracle planner) | p50 372, p95 493, p99 527 (n=100) | p50 3475, p95 6649 (n=84) | p50 371, p95 495, p99 547 (n=100) | p50 2284, p95 3059, p99 3738 (n=100) | n/a |

Recovery rules that fired (step count): model: href 120, planner 8, sole-in-scope 120, option-value 24; deterministic: href 120, sole-in-scope 120, option-value 24.

Why non-passing cases stopped:

- deterministic / renamed: paused:target-not-found@back x8, paused:approval-denied@save x4, paused:target-not-found@assign x4, paused:approval-denied@send-reminder x4, paused:target-not-found@resolve x4
- exact / renamed: paused:target-not-found@sort x4, paused:target-not-found@open-tab x4, paused:target-not-found@open-item x8, paused:target-not-found@pending-tab x4, paused:target-not-found@next x8, paused:target-not-found@resolved-tab x4, paused:target-not-found@status x20, paused:target-not-found@search x8, paused:target-not-found@open-ticket x16, paused:target-not-found@customer x4, paused:target-not-found@warehouse x8, paused:target-not-found@open-invoice x4, paused:target-not-found@low-tab x4, paused:target-not-found@nav-inventory x4
- model / renamed: paused:approval-denied@save x4, paused:approval-denied@assign x4, paused:approval-denied@send-reminder x4, paused:approval-denied@resolve x4
