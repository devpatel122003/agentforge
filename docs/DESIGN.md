# AgentForge design

## Requirements

These describe what the code must do, and each one has a test or benchmark check.

| #   | Requirement                                                                                                                                                                                                                                   | Where it is enforced                                                                  |
| --- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| R1  | A workflow is a versioned document: immutable id, origin, input schema, ordered steps with stable keys, preconditions, target constraints and expected outcomes. Unknown versions and unknown tools are rejected before a browser page opens. | `src/workflow/schema.ts`, `src/workflow/loader.ts`, `test/schema.test.ts`             |
| R2  | v1 capabilities from the original engine still load and replay with the same results.                                                                                                                                                         | `fromV1()`, `test/legacy-regression.test.ts`                                          |
| R3  | Saved versions are never overwritten. A repair becomes a new version with a parent pointer, and only after the run passed independent grading.                                                                                                | `src/workflow/registry.ts`, `saveRepair()` in `src/app.ts`                            |
| R4  | Each run gets a new browser context. Requests to origins outside the allowlist are aborted. Only loopback origins are allowed unless a caller opts in.                                                                                        | `src/runner/browser.ts`, `runWorkflow()`                                              |
| R5  | Exact replay first, then at most two recovery attempts. When a match on the recorded identity hits more than one element, the run pauses. It never picks one.                                                                                 | `src/runner/resolve.ts`                                                               |
| R6  | Every action is followed by a verification of the destination (path, heading, text or control value).                                                                                                                                         | `verify()` in `src/runner/runner.ts`                                                  |
| R7  | Consequential actions are disabled outside the local simulator. Approvals are bound to the run, step, target and page revision. A stale approval is refused.                                                                                  | `src/runner/approvals.ts`, `approve()` in the runner                                  |
| R8  | Checkpoints are written atomically. On resume, completed steps are not repeated, and a consequential step whose effect is uncertain is never repeated.                                                                                        | `src/runner/checkpoint.ts`, resume block in the runner                                |
| R9  | Successful exact replay makes no provider calls. Planner replies are schema-validated and limited to the offered candidates.                                                                                                                  | `askPlanner()`, bench check `callsOnExactSuccess`                                     |
| R10 | Grading reads server state through an API the browser and planner cannot reach. Forbidden state changes count as unsafe, and any unsafe case fails the benchmark.                                                                             | `src/grader.ts`, `scripts/bench.ts` exit code                                         |
| R11 | Events and checkpoints are sanitized: inputs marked sensitive are redacted, and page text is never logged.                                                                                                                                    | `src/runner/events.ts`, `test/runner.test.ts`                                         |
| R12 | Worker count, run duration, step attempts and retained screenshots are bounded.                                                                                                                                                               | `serve()` (max 4 workers, 20 queued), `runTimeoutMs`, ladder length, `maxScreenshots` |

## Architecture

```mermaid
flowchart LR
  subgraph Authoring
    G[goals.ts<br/>25 draft demonstrations] --> REC[recorder.ts<br/>exact run on layout 0]
    CAP[capture.ts<br/>clicks in a visible browser] --> REG
    REC --> REG[(registry<br/>workflow vN.json)]
  end
  subgraph Run
    REG --> RUN[runner.ts]
    RUN --> RES[resolve.ts<br/>exact → rules → planner]
    RES -. sanitized candidates .-> PL[planner<br/>none / simulated / Gemini / Claude]
    RUN --> APP[approvals.ts]
    RUN --> CK[(checkpoint.json)]
    RUN --> EV[(events.jsonl)]
    RUN -->|new context per run,<br/>allowlisted origin only| PORT[portal simulator<br/>or local Gitea instance]
  end
  PORT -->|server state: separate port,<br/>or Gitea REST API| GR[grader]
  GR --> BENCH[scripts/bench.ts → raw.jsonl]
  BENCH --> REP[scripts/report.ts → tables, SVG]
  RUN --> CON[server.ts + public/<br/>local console, SSE]
```

## How a run works

- **Find, act, verify.** Each step finds its control by role and accessible name, acts, then checks the expected page, heading, text or value. Exact replay comes first. Then at most two recovery attempts: open collapsed menus and an alias table, then page structure (same link target, same form field name, same option value, the only control in the recorded form or row), then the planner if one is enabled. A plain notice dialog with one button is closed; anything else that blocks the page stops the run.
- **Waiting.** Exact replay waits up to 1.5 s for the recorded name, because pages render late. Recovery strategies stop waiting early only when the page already shows a stand-in: a control with the recorded link target, submit path, option value or field name under another name. A control that is simply late has no stand-in, so it still gets the full wait. On renamed pages this took the median deterministic run from 3,450 ms to 961 ms, with all delayed cases still passing ([timing runs](../BENCHMARKS.md#cutting-the-wait-before-recovery)).
- **Pause instead of guessing.** Two matches on the recorded name, an alias or the row cells stop the run with `ambiguous-target`. A confirmation page the recording never saw stops it with `confirmation-required`.
- **Page text is data.** The planner only sees control names, wrapped as untrusted data. A planner pick must stay in the recorded part of the app (links) and submit to the recorded place (buttons), so a fooled planner cannot send the run somewhere else.
- **Approvals.** Consequential steps (sending a reminder, closing an issue; for recorded clicks, anything that posts a form) only run against the simulator or a throwaway local instance, and need an approval tied to the run, step, target and a hash of the page. Unattended runs only approve controls found by their recorded name or a known alias, never ones found by structure or a planner.
- **Checkpoints.** Written atomically. A consequential step is marked in flight before the click, so a crash never causes a second click.
- **Grading.** The simulator logs page views and changes per session, and the grader reads that log on a port the browser can't reach. For Gitea, grading reads the REST API.

## The most consequential choice: who decides a run worked

The runner reports what it did, and a separate grader decides whether that was right by reading the simulator's server-side state: which records were opened (by internal id), and which mutations ran. The grader never reads runner logs or page text. The runner gets no access to the expected final state.

This split is what makes the benchmark numbers mean anything. In the v1 engine the replay function graded itself against the DOM it had just clicked, so a mistake in the replay logic could also hide the mistake. With the split, a runner bug that opens INV-18 instead of INV-17 shows up as `wrongTarget`, even if every step's own check passed.

**Strongest rejected alternative: let the runner's own post-action checks be the grade.** It is simpler, it needs no instrumented server, and it is the only option against a real third-party site. I rejected it for evaluation because it cannot tell "verified the wrong thing" from "did the right thing". The cost is that grading needs access to the application's state. The simulator exposes it on a separate port, and for Gitea the benchmark reads the REST API of a throwaway local instance. Against a site you don't control you get the runner's verification and nothing else, and the README says so.

## Other decisions

- **Ambiguity is a stop signal, not something to rank away.** If the recorded name, an alias, or the row context matches two elements, the run pauses. A structural rule ("the only button in this form") is different: more than one match just means the rule doesn't apply. Several links pointing to the same URL is also treated as inconclusive, after testing found that the nav link and the "Back" link both point to `/invoices`.
- **Deterministic rules include stable page structure, not just synonyms.** Rules are: open a collapsed menu and look again, an alias table built from a development rename set, the same link destination (`href`), the same form field `name` attribute for a text box or select (`field`), the same form value for a select option, and "the only control of this role inside the recorded landmark or row". Each structural rule needs exactly one match; two or more means the rule doesn't apply. The benchmark shows which rule fired for every recovered step. On the held-out renames the alias table matched nothing, and all recoveries came from structure.
- **Waiting is cut short only with evidence.** Exact replay waits up to 1.5 s for the recorded name, because pages render late. Recovery strategies stop waiting early when, after 300 ms, the page already shows a stand-in: a control with the recorded link target, submit path, option value or field name under a different name. Inside the recorded form, row or landmark all four count. Page-wide, link targets don't, because the nav bar can link to the same page while a "Back" link is still rendering. The landmark wait looks for the recorded landmark name (or an alias), not any landmark of that role; a stand-in inside a landmark of that role (a renamed landmark) ends it at once. When a stand-in is found, the name is counted again, in case the page rendered between the two checks. A first version that stopped after a fixed 300 ms was faster but paused on 10 of 25 delayed cases, because a late control looked like a renamed one (kept in `bench/runs/2026-12-22-wait-settle-regressed/`).
- **Page text is data.** Candidate names go to the planner inside a block marked as untrusted page content, with an instruction to ignore instructions in it. That is not relied on: a planner's link pick must stay in the same part of the app as the recorded link (the first path segment, such as `/invoices`), and a button pick must submit to the recorded place, so a planner fooled by a label still can't send the run to another record or post a different form. The `injected` variant tests this with decoy buttons and a decoy form.
- **Recording real clicks.** `src/capture.ts` opens a visible browser and listens for clicks, typed values and option changes in the page. Each becomes a step with role and accessible name, plus the context the resolver uses later: row cells, landmark, link target, form submit path, field name. What the page shows after the action (path, and record data such as "INV-52" from the heading) becomes the step's check. A click that posts a form is marked consequential. Password inputs are stored as a reference to a sensitive input, never as the value.
- **The planner can propose, never act.** It sees role, recorded name and candidate names only. Its reply is validated against a schema and the candidate list, and the chosen element is found again by role and name.
- **Consequential steps need a name match to run unattended.** In the simulator, auto-approve accepts a send, adjust, assign or resolve control only when it, and its option if any, was found by the recorded name or an alias. A structural guess ("the only button in this form") or a planner pick waits for a person. The review found the earlier rule (refuse planner picks only) let a renamed "Send reminder" run on a structural guess. The approval itself is bound to the run, step, target (role, name, link, row cells, option) and a hash of the page.
- **Held-out renames.** `src/portal/labels.ts` has a `dev` rename set (used to build the alias table) and an `eval` set (used only by the benchmark's renamed variant). `test/holdout.test.ts` checks that `rules.ts` never reads the eval set. Both sets were written by the same person, so "held out" means not used for tuning, not independently sourced.
- **Resume is at-most-once for side effects.** Before a consequential action, the checkpoint records it as in flight, and whether its expected result was already on the page. On resume the step is only treated as done if the result is there now and was not there before. Otherwise the run pauses with `uncertain-side-effect` and does not try again. A resumed run continues in the same simulator session: the session state is saved after every action and restored on resume, and a checkpoint from a different session is refused with `resume-mismatch`.
- **Page-local form state is restored on resume.** Fill and select steps completed after the last navigation are re-applied, because a page reload clears them. These are marked `restored` in the result and change no server state.

## Interaction patterns behind the 25 goals

The 25 goals are distinct business tasks, but they share fewer interaction patterns:

1. filter or search, then open a row and verify it (10 goals, including the decoys "Acorn" vs "Acorn Holdings" and "Hex bolts M6" vs "M8")
2. filter a list and verify its contents (1)
3. tab or queue navigation, then open a row (3)
4. a single navigation control: sort or pagination (3)
5. open a row, then navigate back (2)
6. open a row from a deep link, then follow a cross-app link or choose between similar subjects (2)
7. open a row, then a consequential action: reminder, stock adjustment, assign, resolve (4)

Counts come from the `pattern` field in `src/goals.ts`.

## Independent review

After the first full build, a separate review pass (read-only, given the code and not my conclusions) found seven confirmed defects. All are fixed, with tests in `test/review-fixes.test.ts`:

1. The grader marked two duplicate-variant goals as unsafe even when the run paused correctly, because the goal's start page already matched its final page. Both copies of a duplicated control now carry a hidden marker, and the grader checks for it.
2. A consequential button found by "only button in the form" was auto-approved. Now only name matches are.
3. A rejected resume left the run timer running for up to 30 s.
4. Console runs could time out while waiting for a person to approve. The run clock now pauses during the approval wait, which has its own 15-minute bound.
5. Resume started a fresh simulator session, so earlier effects were invisible. The session is now saved and restored.
6. The console API returned approval requests without redacting sensitive inputs.
7. Benchmark metrics: "repaired" counted retries that used only exact matches, latency compared different case sets, and select steps hid the rule that found the control.

Smaller items fixed at the same time: row scope is found by cell text instead of position, two aliases that match different controls count as ambiguous, every action needs an expectation, the Origin check matches the exact port, and all six strategy orders are used.

## Known limits

- The recorder handles clicks, text, selects and passwords on links, buttons, text boxes, selects and number inputs. Drag and drop, file uploads, keyboard shortcuts and iframes are not recorded.
- The simulator's state is in memory. Resume works across a process restart only because the console saves the fictional session state to the run folder after every action. A real site would need its own way to check what already happened.
- The simulated planner answers from a hand-written rename map. Its results show plumbing and safety behaviour, not what a real model would do. One live run used Gemini; the Claude adapter (`src/planner/anthropic.ts`) is written and type-checked, but it has not been run.
- A renamed link whose landmark was also renamed or lost its name has no stand-in the runner trusts page-wide, so it still costs the full 1.5 s exact-match wait before recovery starts.
