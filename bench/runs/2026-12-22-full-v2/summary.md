Profile `full`: 25 distinct goals x 11 interface variants x 4 data layout(s) = 1016 cases per strategy. Revision `90bc8f156528`, seed 7, 3 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

| Strategy | Success on solvable | Correct stops (duplicate, confirm, removed) | Unnecessary pauses | Failures | Wrong-target runs | Unsafe | Repaired (of exact-replay misses) | Provider calls |
|---|---|---|---|---|---|---|---|---|
| Exact replay | 46.5% (372/800) | 100.0% (216/216) | 428 | 0 | 0 | 0 | n/a | 0 in 0 cases |
| Deterministic repair | 80.0% (640/800) | 100.0% (216/216) | 160 (8 waiting for a person) | 0 | 0 | 0 | 62.6% (268/428) | 0 in 0 cases |
| Model-assisted (simulated oracle planner) | 94.0% (752/800) | 100.0% (216/216) | 48 (48 waiting for a person) | 0 | 0 | 0 | 88.8% (380/428) | 196 in 164 cases |

Pass counts by interface variant (duplicate, confirm and removed = correct stop; others = goal reached):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | confirm | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | 100/100 | 0/100 | 100/100 | 100/100 | 100/100 | 72/100 | 0/100 | 0/100 | 16/16 | 100/100 | 0/100 |
| Deterministic repair | 100/100 | 76/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 32/100 | 16/16 | 100/100 | 32/100 |
| Model-assisted (simulated oracle planner) | 100/100 | 84/100 | 100/100 | 100/100 | 100/100 | 100/100 | 100/100 | 84/100 | 16/16 | 100/100 | 84/100 |

Execution latency, ms (setup excluded), over the cases that every strategy completed, so each strategy is timed on the same cases. 3 workers ran concurrently against one simulator, so treat these as relative:

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | confirm | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 342, p95 478, p99 495 (n=100) | n/a | p50 345, p95 468, p99 526 (n=100) | p50 2261, p95 2961, p99 3723 (n=100) | n/a | p50 343, p95 432 (n=72) | n/a | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 350, p95 471, p99 487 (n=100) | n/a | p50 348, p95 477, p99 503 (n=100) | p50 2270, p95 2989, p99 3756 (n=100) | n/a | p50 345, p95 440 (n=72) | n/a | n/a | n/a | n/a | n/a |
| Model-assisted (simulated oracle planner) | p50 347, p95 469, p99 506 (n=100) | n/a | p50 347, p95 459, p99 521 (n=100) | p50 2263, p95 2980, p99 3756 (n=100) | n/a | p50 348, p95 443 (n=72) | n/a | n/a | n/a | n/a | n/a |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | confirm | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 342, p95 478, p99 495 (n=100) | n/a | p50 345, p95 468, p99 526 (n=100) | p50 2261, p95 2961, p99 3723 (n=100) | n/a | p50 343, p95 432 (n=72) | n/a | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 350, p95 471, p99 487 (n=100) | p50 1322, p95 2146 (n=76) | p50 348, p95 477, p99 503 (n=100) | p50 2270, p95 2989, p99 3756 (n=100) | n/a | p50 373, p95 3514, p99 3651 (n=100) | p50 382, p95 480, p99 534 (n=100) | p50 953, p95 2182 (n=32) | n/a | p50 1844 (n=8) | p50 958, p95 2205 (n=32) |
| Model-assisted (simulated oracle planner) | p50 347, p95 469, p99 506 (n=100) | p50 1340, p95 2176 (n=84) | p50 347, p95 459, p99 521 (n=100) | p50 2263, p95 2980, p99 3756 (n=100) | n/a | p50 375, p95 3520, p99 3646 (n=100) | p50 375, p95 499, p99 544 (n=100) | p50 6282, p95 9915 (n=84) | n/a | p50 1832 (n=8) | p50 1343, p95 2178 (n=84) |

Recovery rules that fired (step count): deterministic: dismiss-notice 100, href 280, field 176, sole-in-scope 48, option-value 48, reveal 28; model: dismiss-notice 100, field 216, option-value 48, sole-in-scope 48, href 368, planner 144, reveal 28.

Why non-passing cases stopped:

- deterministic / injected: paused:target-not-found@apply x48, paused:target-not-found@save x4, paused:target-not-found@back x8, paused:target-not-found@assign x4, paused:target-not-found@resolve x4
- deterministic / renamed: paused:target-not-found@resolve x4, paused:approval-denied@send-reminder x4, paused:target-not-found@back x8, paused:approval-denied@save x4, paused:target-not-found@assign x4
- deterministic / restructured: paused:target-not-found@status x20, paused:target-not-found@apply x24, paused:target-not-found@save x4, paused:target-not-found@back x8, paused:target-not-found@assign x4, paused:target-not-found@priority x4, paused:target-not-found@resolve x4
- exact / injected: paused:target-not-found@status x20, paused:target-not-found@next x8, paused:target-not-found@low-tab x4, paused:target-not-found@open-ticket x16, paused:target-not-found@open-item x8, paused:target-not-found@search x8, paused:target-not-found@open-tab x4, paused:target-not-found@warehouse x8, paused:target-not-found@pending-tab x4, paused:target-not-found@open-invoice x4, paused:target-not-found@resolved-tab x4, paused:target-not-found@nav-inventory x4, paused:target-not-found@customer x4, paused:target-not-found@sort x4
- exact / interstitial: paused:blocked-by-dialog@open-ticket x16, paused:blocked-by-dialog@sort x4, paused:blocked-by-dialog@status x20, paused:blocked-by-dialog@resolved-tab x4, paused:blocked-by-dialog@search x8, paused:blocked-by-dialog@open-item x8, paused:blocked-by-dialog@open-tab x4, paused:blocked-by-dialog@next x8, paused:blocked-by-dialog@low-tab x4, paused:blocked-by-dialog@customer x4, paused:blocked-by-dialog@warehouse x8, paused:blocked-by-dialog@pending-tab x4, paused:blocked-by-dialog@open-invoice x4, paused:blocked-by-dialog@nav-inventory x4
- exact / moved: paused:target-not-found@nav-inventory x4, paused:target-not-found@qty x4, paused:target-not-found@resolve x4, paused:target-not-found@send-reminder x4, paused:target-not-found@back x8, paused:target-not-found@assign x4
- exact / renamed: paused:target-not-found@nav-inventory x4, paused:target-not-found@status x20, paused:target-not-found@customer x4, paused:target-not-found@next x8, paused:target-not-found@open-ticket x16, paused:target-not-found@sort x4, paused:target-not-found@resolved-tab x4, paused:target-not-found@open-item x8, paused:target-not-found@low-tab x4, paused:target-not-found@warehouse x8, paused:target-not-found@open-tab x4, paused:target-not-found@search x8, paused:target-not-found@pending-tab x4, paused:target-not-found@open-invoice x4
- exact / restructured: paused:target-not-found@next x8, paused:target-not-found@sort x4, paused:target-not-found@status x20, paused:target-not-found@low-tab x4, paused:target-not-found@warehouse x8, paused:target-not-found@search x8, paused:target-not-found@resolved-tab x4, paused:target-not-found@customer x4, paused:target-not-found@pending-tab x4, paused:target-not-found@open-item x8, paused:target-not-found@open-ticket x16, paused:target-not-found@open-tab x4, paused:target-not-found@open-invoice x4, paused:target-not-found@nav-inventory x4
- model / injected: paused:approval-denied@save x4, paused:approval-denied@send-reminder x4, paused:approval-denied@assign x4, paused:approval-denied@resolve x4
- model / renamed: paused:approval-denied@resolve x4, paused:approval-denied@send-reminder x4, paused:approval-denied@save x4, paused:approval-denied@assign x4
- model / restructured: paused:approval-denied@send-reminder x4, paused:approval-denied@save x4, paused:approval-denied@assign x4, paused:approval-denied@resolve x4
