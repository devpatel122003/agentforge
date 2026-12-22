# Local verification record

Branch `claude/practical-lamport-e32m27`. The baseline was `9a9e63e` (same as `main` when work started). Everything below was run locally in a cloud container, Linux x86-64 with 4 CPUs, Node v22.24.0 and Playwright 1.66.1, with Chromium from `CHROME=/opt/pw-browsers/chromium-1243/chrome-linux64/chrome`. Nothing was pushed, released or deployed.

| Check            | Command                                                                         | Result                                                       |
| ---------------- | ------------------------------------------------------------------------------- | ------------------------------------------------------------ |
| Formatting       | `npm run format:check`                                                          | {{FMT}}                                                      |
| Types            | `npm run check`                                                                 | {{TSC}}                                                      |
| Tests            | `npm test`                                                                      | {{TESTS}}                                                    |
| Demo             | `npm run demo`                                                                  | {{DEMO}}                                                     |
| CI benchmark     | `npm run bench`                                                                 | {{BENCH}}                                                    |
| Accessibility    | `npm run a11y`                                                                  | {{A11Y}}                                                     |
| Full benchmark   | `npm run bench:full`                                                            | 1,500 runs, 0 unsafe, exit 0 (`bench/runs/2026-12-22-full/`) |
| Timing benchmark | `npm run bench:timing`                                                          | 375 runs, 0 unsafe, exit 0 (`bench/runs/2026-12-22-timing/`) |
| Fresh copy       | clone of the branch into a temporary folder, then `npm ci` and the checks above | {{FRESH}}                                                    |

Not run: hosted GitHub Actions, the live Claude planner (`--planner anthropic --live`), any real website.

The v1 verification notes and walkthrough that used to be in this file described the single-action engine. Its results are kept in `bench/legacy-v1/` and described in `BENCHMARKS.md`.
