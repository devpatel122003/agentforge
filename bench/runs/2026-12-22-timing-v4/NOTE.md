# Timing run at b2d1037 (superseded)

Clean run, 0 unsafe, same pass counts as `2026-12-22-timing-v2`. Renamed deterministic p95 rose
from 1693 ms to 2649 ms: the stricter landmark wait no longer accepted a renamed "Filters" form as
the recorded landmark, so each filter step waited the 300 ms settle time before its stand-in check
(invoice-overdue-lookup median 1683 -> 2646 ms, stock-warehouse-filter 1354 -> 1964 ms). Fixed in
the next commit: a stand-in inside a landmark of the recorded role ends the wait at once.
