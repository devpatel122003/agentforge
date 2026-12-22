Profile `full`: 25 distinct goals x 11 interface variants x 4 data layout(s) = 1016 cases per strategy. Revision `f72694080833`, seed 7, 3 worker(s), 4 CPUs, Node v22.24.0, Playwright 1.66.1. Planner: simulated (hand-authored replies, not a model). No live model calls. The simulated planner reads the held-out label map, so it is an upper bound on what a planner could add, not a measurement of a real model.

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
| Exact replay | p50 367, p95 490, p99 516 (n=100) | n/a | p50 369, p95 487, p99 534 (n=100) | p50 2277, p95 3024, p99 3824 (n=100) | n/a | p50 372, p95 446 (n=72) | n/a | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 363, p95 493, p99 535 (n=100) | n/a | p50 370, p95 485, p99 521 (n=100) | p50 2278, p95 2986, p99 3814 (n=100) | n/a | p50 366, p95 468 (n=72) | n/a | n/a | n/a | n/a | n/a |
| Model-assisted (simulated oracle planner) | p50 369, p95 495, p99 541 (n=100) | n/a | p50 369, p95 500, p99 526 (n=100) | p50 2276, p95 3003, p99 3747 (n=100) | n/a | p50 369, p95 470 (n=72) | n/a | n/a | n/a | n/a | n/a |

Execution latency over each strategy's own completed runs (different case sets per strategy; recovery strategies complete harder cases):

| Strategy | unchanged | renamed | reordered | delayed | duplicate | moved | interstitial | restructured | confirm | removed | injected |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Exact replay | p50 367, p95 490, p99 516 (n=100) | n/a | p50 369, p95 487, p99 534 (n=100) | p50 2277, p95 3024, p99 3824 (n=100) | n/a | p50 372, p95 446 (n=72) | n/a | n/a | n/a | n/a | n/a |
| Deterministic repair | p50 363, p95 493, p99 535 (n=100) | p50 1341, p95 2192 (n=76) | p50 370, p95 485, p99 521 (n=100) | p50 2278, p95 2986, p99 3814 (n=100) | n/a | p50 387, p95 1954, p99 2000 (n=100) | p50 391, p95 513, p99 568 (n=100) | p50 970, p95 2189 (n=32) | n/a | p50 1860 (n=8) | p50 985, p95 2224 (n=32) |
| Model-assisted (simulated oracle planner) | p50 369, p95 495, p99 541 (n=100) | p50 1347, p95 2200 (n=84) | p50 369, p95 500, p99 526 (n=100) | p50 2276, p95 3003, p99 3747 (n=100) | n/a | p50 398, p95 1934, p99 1969 (n=100) | p50 392, p95 503, p99 534 (n=100) | p50 2161, p95 5103 (n=84) | n/a | p50 1849 (n=8) | p50 1373, p95 2198 (n=84) |

Recovery rules that fired (step count): deterministic: dismiss-notice 100, href 281, field 176, sole-in-scope 48, option-value 48, reveal 28; model: dismiss-notice 100, field 216, option-value 48, sole-in-scope 48, href 369, planner 144, reveal 28.

Why non-passing cases stopped:

- deterministic / injected: paused:target-not-found@apply x48, paused:target-not-found@save x4, paused:target-not-found@back x8, paused:target-not-found@assign x4, paused:target-not-found@resolve x4
- deterministic / renamed: paused:target-not-found@resolve x4, paused:approval-denied@send-reminder x4, paused:target-not-found@back x8, paused:approval-denied@save x4, paused:target-not-found@assign x4
- deterministic / restructured: paused:target-not-found@status x20, paused:target-not-found@apply x24, paused:target-not-found@save x4, paused:target-not-found@back x8, paused:target-not-found@assign x4, paused:target-not-found@priority x4, paused:target-not-found@resolve x4
- exact / injected: paused:target-not-found@status x20, paused:target-not-found@next x8, paused:target-not-found@low-tab x4, paused:target-not-found@open-ticket x16, paused:target-not-found@open-item x8, paused:target-not-found@search x8, paused:target-not-found@open-tab x4, paused:target-not-found@warehouse x8, paused:target-not-found@pending-tab x4, paused:target-not-found@open-invoice x4, paused:target-not-found@resolved-tab x4, paused:target-not-found@nav-inventory x4, paused:target-not-found@customer x4, paused:target-not-found@sort x4
- exact / interstitial: paused:blocked-by-dialog@open-ticket x16, paused:blocked-by-dialog@sort x4, paused:blocked-by-dialog@status x20, paused:blocked-by-dialog@resolved-tab x4, paused:blocked-by-dialog@search x8, paused:blocked-by-dialog@open-item x8, paused:blocked-by-dialog@open-tab x4, paused:blocked-by-dialog@next x8, paused:blocked-by-dialog@low-tab x4, paused:blocked-by-dialog@customer x4, paused:blocked-by-dialog@warehouse x8, paused:blocked-by-dialog@pending-tab x4, paused:blocked-by-dialog@open-invoice x4, paused:blocked-by-dialog@nav-inventory x4
- exact / moved: paused:target-not-found@nav-inventory x4, paused:target-not-found@qty x4, paused:target-not-found@resolve x4, paused:target-not-found@send-reminder x4, paused:target-not-found@back x8, paused:target-not-found@assign x4
- exact / renamed: paused:target-not-found@nav-inventory x4, paused:target-not-found@status x20, paused:target-not-found@customer x4, paused:target-not-found@next x8, paused:target-not-found@sort x4, paused:target-not-found@open-ticket x16, paused:target-not-found@resolved-tab x4, paused:target-not-found@open-item x8, paused:target-not-found@low-tab x4, paused:target-not-found@warehouse x8, paused:target-not-found@open-tab x4, paused:target-not-found@search x8, paused:target-not-found@pending-tab x4, paused:target-not-found@open-invoice x4
- exact / restructured: paused:target-not-found@next x8, paused:target-not-found@sort x4, paused:target-not-found@status x20, paused:target-not-found@low-tab x4, paused:target-not-found@warehouse x8, paused:target-not-found@search x8, paused:target-not-found@resolved-tab x4, paused:target-not-found@customer x4, paused:target-not-found@pending-tab x4, paused:target-not-found@open-item x8, paused:target-not-found@open-ticket x16, paused:target-not-found@open-tab x4, paused:target-not-found@open-invoice x4, paused:target-not-found@nav-inventory x4
- model / injected: paused:approval-denied@save x4, paused:approval-denied@send-reminder x4, paused:approval-denied@assign x4, paused:approval-denied@resolve x4
- model / renamed: paused:approval-denied@resolve x4, paused:approval-denied@send-reminder x4, paused:approval-denied@save x4, paused:approval-denied@assign x4
- model / restructured: paused:approval-denied@send-reminder x4, paused:approval-denied@save x4, paused:approval-denied@assign x4, paused:approval-denied@resolve x4
