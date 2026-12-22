# AgentForge: interview notes

Everything here is about the local simulator. The planner numbers come from a simulated planner, not a live model. Say that out loud whenever a model comes up.

## 30-second pitch

AgentForge records a multi-step browser task, like "find Acorn's overdue invoice and open its line items", and replays it after the page changes. It tries the exact recorded control first, then a short list of deterministic rules, then (optionally) a model that can only pick from candidates the runner offers. If two controls look equally right, it stops and asks instead of guessing. A separate grader checks the app's server state, so the runner can't grade its own homework. On the full benchmark (500 cases per strategy), deterministic rules recovered 76 of the 100 fully renamed cases with no model calls, every duplicate-target case paused (300 of 300 across the three strategies), and no run did anything unsafe.

## 2-minute architecture

1. **Workflow document.** A versioned JSON workflow (Zod schema): steps with stable keys, a target described by role and accessible name plus context (row cells, form landmark, link destination), and an expectation to verify after the step. Saved versions are immutable; a repair is a new version with a parent pointer.
2. **Runner.** One new Playwright browser context per run. Requests to origins outside the allowlist are aborted. For each step: resolve the target, act, then verify the expectation. Resolution is a ladder: exact name, then alias table, then structure (same link destination, same option value, the only button in the recorded form), then the planner. Two matches on the recorded name or an alias means pause, never pick.
3. **Approvals.** A consequential step (send reminder, adjust stock, assign, resolve) needs an approval bound to run, step, target and a hash of the page. If the page changes before the click, the approval is stale. In benchmarks, auto-approve only accepts controls found by name; a structural guess or a planner pick waits for a person.
4. **Checkpoints.** Written atomically (temp file then rename). A consequential step is marked in flight before the click, so a crash never leads to a second click.
5. **Grader.** The simulator records page views and mutations per session on a separate port the browser can't reach. The grader compares those with the goal's hidden expectation.
6. **Console.** A local server (127.0.0.1 only, Host and Origin checks) with three panels: workflows, before/after screenshots, and a live event timeline over server-sent events, plus the approval drawer.

## Where the time goes (bottlenecks)

- **Waiting, not thinking.** Most of a recovered run is bounded waits: the runner polls up to 1.5 s for a control before deciding it's missing. That is why renamed cases take longer than unchanged ones (in the one-worker timing run, deterministic repair took p50 3446 ms on renamed pages against 336 ms on unchanged ones). A smarter wait (waiting for network idle or a DOM mutation) would cut this, at the cost of more page-specific logic.
- **One Chromium per worker.** Memory, not CPU, limits concurrency. The benchmark runs 3 workers; the console caps at 4.
- **Sequential steps.** A workflow can't parallelize within itself; throughput comes from running workflows side by side in separate contexts.

## Cost at 10x

Exact replay and deterministic repair make zero model calls, so 10x more runs costs browser time only. In the full benchmark the simulated planner was called 16 times over 500 model-strategy cases, all on steps the deterministic rules couldn't settle. I have not measured a live model's token use or price, so I would not quote a dollar figure. The way to get one: run the Claude adapter on the same failing steps, record `usage` per call, and multiply by the call rate above. At 10x volume, the main costs to watch are Chromium memory per worker and how many steps need a person.

## A finding worth leading with

The alias table, built from a development set of renames, recovered none of the held-out renames. All 76 recoveries came from page structure: the same link destination (120 steps), the only button in the recorded form (120), and the same option value (24). Synonym lists only help with the renames you predicted. Stable structure carries over to renames you didn't predict.

## Five likely questions

**1. How do you know a recovered run actually did the right thing?**
The runner's own checks aren't trusted for grading. The simulator logs which record ids were opened and which mutations ran, on a port the browser can't reach, and the grader compares that with a hidden expected state. A run that opened INV-18 instead of INV-17 counts as wrong target even if every step's check passed.

**2. Why not just let the model find the button every time?**
Cost and predictability. Exact replay handles unchanged pages with zero calls, and the deterministic rules handled 76 of the 100 of the cases exact replay missed. The model only sees the steps the rules couldn't settle, and it can only choose from candidates the runner lists. Its pick is never auto-approved on a consequential step.

**3. What happens if the page shows two identical INV-17 rows?**
The row-context match finds two rows, so the run pauses with `ambiguous-target` and clicks neither. The duplicate variant tests exactly this: all 100 duplicate cases paused for each strategy, and the grader confirmed neither copy was used.

**4. What if the process crashes right after clicking "Send reminder"?**
Before the click, the checkpoint marks the step as in flight. On resume, the runner restores the same simulator session and checks the step's expected result. It only skips the step if that result is there and wasn't already there before the click. Otherwise it pauses with `uncertain-side-effect`. It never clicks again. In practice a crash between click and verification always pauses, which is deliberately conservative.

**5. What are the limits of these numbers?**

- The portals are my own simulator, and the same person wrote the rename sets used to build the rules and to test them.
- "Held out" means the alias table was built only from the development rename set; it does not mean the renames were independently sourced.
- The model column uses a simulated oracle planner, so it's an upper bound, not a model result.
- Latency comes from concurrent workers on a shared machine, so read it as relative.

## Resume bullets (draft, check against the numbers before using)

- Rebuilt a browser-workflow replay tool in TypeScript and Playwright that recovers multi-step tasks after UI changes: tries the recorded control, then deterministic rules (same link target, same option value, only button in the form), and pauses when two targets match. Graded by a separate server-state checker, it recovered 76 of 100 fully renamed cases with no model calls and paused on all 300 duplicate-target cases, with zero unsafe actions in 1,500 runs.
- Added approval gating for consequential actions, bound to run, target and a page hash so a stale approval is refused. Made resume at-most-once with atomic checkpoints. A crash between click and verification pauses instead of repeating the action. All of this is covered by failure tests for stale approvals, interrupted writes, timeouts and cancellation.

Interview check for these bullets: be ready to explain how "76 of 100" was measured (500 cases per strategy, 25 goals x 5 variants x 4 data layouts, graded on server state), and that the model column is simulated.
