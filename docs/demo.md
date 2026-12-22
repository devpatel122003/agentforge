# Demo script (about 75 seconds)

A recording of this was not committed. The images in `docs/img/` are real captures made by `scripts/capture.ts`. To record video, use the steps at the bottom.

## Script

| Time         | Screen                                                                            | Say                                                                                                                                                                                                                                                       |
| ------------ | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 0:00 to 0:10 | `docs/img/split-replay.png`: recorded page on the left, renamed page on the right | "I recorded this lookup on the left. The right is the same page after a redesign: every label I clicked has a new name."                                                                                                                                  |
| 0:10 to 0:25 | Terminal: `npm run demo`, first two rows                                          | "Exact replay works on the unchanged page and makes zero model calls. On the renamed page it stops at the first step it can't find, the Status filter."                                                                                                   |
| 0:25 to 0:40 | Third row, then the console timeline for that run                                 | "Deterministic repair finishes the same five steps with no model. The timeline shows which rule found each control: same option value, same form field name, only button in the filter form, same link target."                                           |
| 0:40 to 0:52 | Fourth row (duplicate variant)                                                    | "Here the table has two identical INV-17 rows for Acorn. The runner pauses without clicking either one, and the grader confirms neither record was opened."                                                                                               |
| 0:52 to 1:05 | `docs/img/approval.png`                                                           | "Consequential actions need an approval bound to this run, this button and this page revision. If the page changes, the approval is void."                                                                                                                |
| 1:05 to 1:15 | README results table and `matrix.svg`                                             | "Across 1,016 cases per strategy and eleven kinds of change, rules alone finished 640 of 800 solvable cases, against 372 for exact replay, with no model calls and nothing unsafe. Actions that change data and weren't found by name wait for a person." |

The numbers in the last line come from `bench/runs/2026-12-22-full-v2/`. If you rerun the benchmark, update them from the new summary.

## Reproduce the captures

```bash
npm ci
npx playwright install chromium
npx tsx scripts/capture.ts
```

Add `--video` to also write `docs/img/console-walkthrough.webm` (a Playwright screen recording of the console flow). Set `CHROME=/path/to/chromium` if Playwright's own browser is not installed.

## Record the terminal part

```bash
asciinema rec docs/demo.cast -c "npm run demo"
```

asciinema is not a project dependency. Any screen recorder works.
