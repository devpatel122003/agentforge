# First attempt at cutting the exact wait (regressed)

Timing profile from clean revision 9d9f52f, where recovery strategies stopped waiting for the
recorded name after a fixed 300 ms. `summary.md` is the report generated from that run.

- Renamed, deterministic: p50 942 ms, p95 1653 ms (baseline 3450 / 6646 ms in 2026-12-22-wait-before).
- Delayed, deterministic: 15/25 passed (baseline 25/25). `invoice-next-page` and
  `ticket-pending-queue` paused with target-not-found: a control that renders late looked
  the same as a renamed one. No unsafe actions.

Fixed in the next commit: the wait ends early only when a control with the recorded
destination is already on the page. `raw.jsonl` and `meta.json` for this run were overwritten
by an aborted rerun (its browser was killed and the cases were logged as browser errors), so
only the generated summary is kept. scripts/bench.ts now stops when its browser dies.
