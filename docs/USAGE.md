# Using AgentForge

Setup is in the [README](../README.md#quick-start).

## The demo: one invoice lookup, four times

The task is the one a person would do by hand: on the invoices page, filter to overdue, type the customer "Acorn", apply, open INV-17, and check that the line items show. That is five steps on a local portal with made-up data.

```bash
npm run demo
```

| Run | Page                   | Strategy             | What happens                                                                                                                                                                                             |
| --- | ---------------------- | -------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | unchanged              | exact replay         | completes, 0 model calls                                                                                                                                                                                 |
| 2   | every label renamed    | exact replay         | stops at the first step: "Status" is now "State"                                                                                                                                                         |
| 3   | every label renamed    | deterministic repair | completes with no model: the option has the same form value, the customer box has the same field name, the Apply button is the only button in the filter form, the INV-17 link points to the same record |
| 4   | INV-17 row shown twice | deterministic repair | pauses before clicking either row; the grader confirms neither was opened                                                                                                                                |

Each run's screenshots and events go to `data/runs/<run>/`. To step through them in the local console:

```bash
npm run serve
```

Then open http://127.0.0.1:4173. The console only listens on 127.0.0.1.

![Console with workflows, before and after screenshots, and the event timeline](img/console-desktop.png)

## Record your own workflow

```bash
npx tsx src/cli.ts capture my-lookup --app invoices --start /invoices --goal "Open INV-17 for Acorn"
```

A browser window opens on the local simulator. Do the task, then close the window. Each click, typed value and option choice becomes a step, along with the row, form field or link target it belongs to. What the page showed after each action (its address, plus record data such as "INV-52" in the heading) becomes that step's check. Passwords are never stored: a password step reads a sensitive `password` input at replay time.

```bash
npx tsx src/cli.ts replay my-lookup --variant renamed --strategy deterministic
```

Other commands:

```bash
npx tsx src/cli.ts goals
```

```bash
npx tsx src/cli.ts replay invoice-overdue-lookup --variant restructured --strategy model --planner simulated
```

`replay` also takes `--layout 0-4`, `--strategy exact|deterministic|model`, `--planner none|simulated|gemini|anthropic` (the last two need `--live` and an API key) and `--approve simulator|deny`. `inspect`, `resume` and `repair` take a run id. `npm run legacy` runs the original single-step engine.

## Reproduce the benchmarks

```bash
npm run format:check && npm run check && npm test && npm run bench
```

That is what CI runs. `npm run bench` is the small profile (52 cases per strategy, about 2 minutes on a 4-CPU machine).

```bash
npm run bench:full
```

```bash
npm run bench:timing
```

The full profile runs 1,016 cases per strategy (22 minutes with 3 workers on a 4-CPU machine); the timing profile measures latency with one worker and 5 repetitions. Each run writes its git revision, hardware, versions, raw results and a generated report to `bench/runs/`.

```bash
npx tsx scripts/oss-bench.ts
```

```bash
npx tsx scripts/repair-adoption.ts
```

The Gitea benchmark downloads four Gitea releases once into `~/.cache/agentforge/gitea`. `npx tsx scripts/live-planner.ts --planner gemini --live` runs the live planner evaluation and needs `GEMINI_API_KEY`. To clean up generated state, delete the `data` folder.

## Project layout

| Path                                | What it holds                                                                                                  |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `src/workflow/`                     | versioned workflow schema, loader for the original format, and a registry that never overwrites a version      |
| `src/runner/`                       | runner, target resolution and recovery rules, approvals, checkpoints, event log, browser isolation             |
| `src/planner/`                      | planner prompt and adapters (simulated, Gemini, Claude), alias table                                           |
| `src/portal/`                       | the local simulator: three apps, eleven page changes, held-out rename sets                                     |
| `src/capture.ts`, `src/recorder.ts` | recording from real clicks, and from scripted demonstrations                                                   |
| `src/grader.ts`                     | independent grading from server state                                                                          |
| `src/server.ts`, `public/`          | local console                                                                                                  |
| `scripts/`                          | benchmarks, report generator, Gitea benchmark, live planner run, accessibility check                           |
| `bench/runs/`                       | every benchmark run used in this README, with raw results and metadata                                         |
| `test/`                             | 66 tests, including regression tests for the defects found by benchmark runs and by an independent code review |
