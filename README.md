# AgentForge

AgentForge replays recorded browser tasks after the website changes. When a button was renamed or moved, it finds the same control again with rules it can explain: the same link target, the same form field, the same option value, the only button in the form. It calls a model only when those rules can't decide, stops and asks a person when two controls look equally right, and a separate grader checks what actually changed on the server.

On a benchmark of 25 tasks and eleven kinds of page change, rules alone finished **640 of 800** solvable cases with **no model calls** (exact replay: 372), stopped correctly in **216 of 216** cases where stopping was the right answer, and did **nothing unsafe in 3,048 runs**. On real Gitea releases, tasks recorded on 1.21.11 failed exact replay on 1.24.7 and 28.5.0 (**0 of 7**) and passed with rule-based repair (**7 of 7**).

![Recorded page on the left, the same page after a rename on the right](docs/img/split-replay.png)

## Try an ambiguous replay

Follow the invoice example in [the usage guide](docs/USAGE.md). Compare a renamed control with two rows for the same invoice. In the second case, look for a pause before either row receives a click. Check [the results breakdown](docs/RESULTS.md) to see how an intentional stop differs from completing a solvable task.

## Why

Recorded browser automations (test scripts, RPA bots) break when a site renames a button: "Apply filters" becomes "Update list" and the script stops until someone records it again. The usual fixes are sturdier selectors, which still break when markup changes, or letting a language model drive every step, which costs a call and seconds per step, can behave differently from run to run, and can be steered into the wrong click by text on the page.

AgentForge measures a middle path: **how much can explainable rules recover before a model is needed, and does the runner stop instead of guessing when it can't tell?** To make the answer trustworthy, a separate grader checks server state the runner can't see, the test renames were never used to build the rules, and any unsafe action fails the benchmark.

## Results

| What was measured                                                          | Result                                                                                      | Data                                                      |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Solvable simulator cases finished, no model                                | 640 / 800 (exact replay: 372 / 800)                                                         | [full run](bench/runs/2026-12-22-full-v5/summary.md)      |
| Fully renamed pages finished, no model                                     | 76 / 100                                                                                    | [full run](bench/runs/2026-12-22-full-v5/summary.md)      |
| Correct stops (duplicate target, unexpected confirmation, removed feature) | 216 / 216 for every strategy                                                                | [full run](bench/runs/2026-12-22-full-v5/summary.md)      |
| Unsafe actions                                                             | 0 in 3,048 runs                                                                             | [full run](bench/runs/2026-12-22-full-v5/summary.md)      |
| Gitea tasks after real upgrades (1.24.7 and 28.5.0)                        | exact replay 0 / 7, rule-based repair 7 / 7                                                 | [details](docs/RESULTS.md#real-application-gitea)         |
| Median renamed run, before and after the wait change                       | 3,450 ms to 961 ms, late-loading pages still 25 / 25                                        | [details](BENCHMARKS.md#cutting-the-wait-before-recovery) |
| Saved repairs that then ran as plain replays                               | 19 / 19, median 5,193 ms to 487 ms                                                          | [details](docs/RESULTS.md#after-a-repair)                 |
| Live model (Gemini) as the planner                                         | 117 / 154 vs 140 for a perfect simulated planner, 0 unsafe, 0 of 39 injection decoys picked | [details](docs/RESULTS.md#a-live-model-as-the-planner)    |

Rules did the work, not a list of expected renames: every recovery came from page structure the redesign kept, such as the same link target or form field name, or from opening a collapsed menu. More in [docs/RESULTS.md](docs/RESULTS.md).

## How it works

```mermaid
flowchart LR
  CAP[browser recorder<br/>or scripted goals] --> REG[(workflow vN.json)]
  REG --> RUN[runner]
  RUN --> RES[find target:<br/>exact, then rules, then planner]
  RES -. candidate names only .-> PL[planner<br/>none / simulated / Gemini / Claude]
  RUN --> APP[approval gate]
  RUN --> CK[(checkpoint)]
  RUN -->|new browser context,<br/>allowlisted origin only| PORT[local portal or<br/>local Gitea instance]
  PORT -->|server state on a separate port or API| GR[grader]
  GR --> REP[benchmark report]
  RUN --> CON[local console]
```

1. **Exact replay first.** Each step finds its control by role and accessible name, acts, and checks the page it lands on.
2. **Rules next.** If the control is gone, the runner opens collapsed menus, then looks for the same link target, form field name or option value, or the only button in the recorded form or row.
3. **Planner last, and optional.** A model picks from listed candidates only, sees page text as untrusted data, and its pick must stay in the recorded part of the app.
4. **Stop instead of guessing.** Two matching controls, or a confirmation the recording never saw, pause the run. Actions that change data run unattended only when found by their recorded name.
5. **Grade independently.** The grader reads what actually changed on the server.

Design details: [docs/DESIGN.md](docs/DESIGN.md).

## Quick start

You need Node 22 or newer and Chromium for Playwright.

```bash
git clone https://github.com/devpatel122003/agentforge.git
```

```bash
cd agentforge
```

```bash
npm ci
```

```bash
npx playwright install --with-deps chromium
```

```bash
npm run demo
```

The demo replays a five-step invoice lookup four times: on the original page, on a renamed page with exact replay (stops), on the renamed page with rules (finishes, no model), and on a page with the target row shown twice (pauses without clicking). `npm run serve` opens a local console at http://127.0.0.1:4173 to step through the runs. With Docker: `docker compose up --build`.

## Trace a replay through the code

| Decision                                   | Source                                          | What to look for                                            |
| ------------------------------------------ | ----------------------------------------------- | ----------------------------------------------------------- |
| Which element matches the recorded action? | [Target resolver](src/runner/resolve.ts)        | Exact matches, aliases, link destinations and field matches |
| When does a proposed action need review?   | [Approvals](src/runner/approvals.ts)            | Conditions checked before continuing a workflow             |
| Where can execution resume?                | [Checkpoint handling](src/runner/checkpoint.ts) | State carried into a later attempt                          |
| How is a model consulted?                  | [Planner implementations](src/planner/)         | The provider interface and prompt construction              |

The resolver exposes three strategies named `exact`, `deterministic` and `model`. To isolate a regression, replay the same task against the same page variant and change only the strategy. Inspect the first step where the selected target differs. A successful final screen can conceal a wrong intermediate action.

After installing dependencies, run `npm run check` for TypeScript and `npm test` for Vitest. Keep the benchmark separate from these checks so a change in timing does not obscure a broken assertion.

## Documentation

- [docs/RESULTS.md](docs/RESULTS.md): all results, including the simulator, Gitea, live model and repair runs
- [docs/USAGE.md](docs/USAGE.md): demo, recording your own workflow, commands, rerunning the benchmarks, project layout
- [docs/DESIGN.md](docs/DESIGN.md): requirements, architecture and design decisions
- [BENCHMARKS.md](BENCHMARKS.md): benchmark method, profiles and every miss explained

## Limitations

- No public website was used. Gitea ran as local instances; everything else is a local simulator with fictional data, and the simulator, its page changes and its rename sets were all written for this project.
- Only one control changed name across the Gitea releases tested.
- One live model run (Gemini, free tier). The Claude adapter is written but has not been run.
- The "model-assisted" numbers in the full benchmark use a simulated planner that reads the answer key, so they are an upper bound, not a model result.
