# How much browser recovery can deterministic rules handle before a model helps?

_Draft, not published. All numbers come from `bench/runs/2026-12-22-full/` (revision `35f4621`). The "model" here is a simulated planner, not a live model._

## The setup

I recorded 25 multi-step tasks on three small local web apps: invoices, inventory and a ticket queue. All the data is made up. One task, for example: filter invoices to overdue, type "Acorn", apply, open INV-17, and check the line items. Then I replayed each task against four kinds of page change: every label renamed, columns and fields reordered, content rendered late, and the target duplicated. I ran each against four different data layouts. That is 500 cases per strategy.

Three strategies ran on every case:

1. **Exact replay.** Find each control by its recorded role and name. Stop if it isn't there.
2. **Deterministic repair.** After exact replay fails, try an alias table, then rules based on page structure.
3. **Model-assisted.** The same, then ask a planner to choose among the candidate controls on the page.

A separate grader checks the app's server log: which records were opened and which changes ran. The replay code never sees the expected answer.

## What happened

|                      | Solvable cases passed | Renamed cases passed | Duplicate cases paused | Unsafe |
| -------------------- | --------------------- | -------------------- | ---------------------- | ------ |
| Exact replay         | 300 / 400             | 0 / 100              | 100 / 100              | 0      |
| Deterministic repair | 376 / 400             | 76 / 100             | 100 / 100              | 0      |
| Simulated planner    | 384 / 400             | 84 / 100             | 100 / 100              | 0      |

Reordering and late rendering never mattered. Exact replay already passed all of those cases, because it finds controls by role and accessible name rather than position, and it waits (up to a limit) for content to appear. Renaming was the only change that needed recovery.

## The alias table did nothing

I expected the alias table to do most of the work. It maps old labels to likely new ones ("Apply filters" to "Filter"), and I built it from a development set of renames. The benchmark uses a separate, held-out set, where "Apply filters" became "Update list". On those, the alias table matched **zero** steps.

All 76 deterministic recoveries came from three structural rules:

- **Same link destination** (120 steps): the "INV-17" link was renamed, but it still points at the same record.
- **Only control in the recorded form or row** (120 steps): the filter form has exactly one button, whatever it's called.
- **Same option value** (24 steps): "Overdue" became "Late", but the `<option value="overdue">` didn't change.

Synonym lists only cover the renames you predicted. Structure that the page didn't change carries over to renames you didn't predict. One caveat: I wrote both rename sets myself. A real redesign might rename things in ways that break structure too.

## Where the rules stopped, and why that was right

Deterministic repair failed 24 renamed cases. They split into three groups of 8:

- **"Back to invoices" links.** The nav bar also links to `/invoices`, so "same destination" matches two links. The rule treats that as no signal at all rather than picking one.
- **"Assign to me" and "Mark resolved".** The ticket page has two action buttons, so "the only button" doesn't apply.
- **"Send reminder" and "Save adjustment".** Structure found them, but these actions change data. In the benchmark, an action like that only runs unattended if the control was found by its name. Otherwise it waits for a person. An earlier version auto-approved these structural matches. An independent review caught it.

The simulated planner recovered the 8 Back links. It also picked the right Assign and Resolve buttons, but those picks wait for a person too. So every case it didn't finish is an action waiting for approval, not a wrong click.

## What the model column does and doesn't show

The planner here is simulated: it answers from the same held-out rename map the benchmark uses. That makes it an upper bound. It shows what a perfect planner could add on top of the rules: 8 more completed cases and 8 more correct proposals for a person to confirm. It took 16 calls across 500 cases, all on steps the rules couldn't settle. It does not show what a real model would get right, how long it would take, or what it would cost. The Claude adapter is written but hasn't been run.

## Takeaways

- Before reaching for a model, find the structure the page kept: link targets, form values, the one button in a form.
- Treat "two things match" as a stop, not a tie to break.
- Grade on server state, not on the replay's own checks. Otherwise a bug in the replay can hide itself.
- Keep consequential actions behind a name match or a person, even when a structural guess looks safe.

## Limits

- The apps, the data, the page changes and both rename sets were all written by one person.
- The results come from 25 tasks on three small apps, not real websites.
- Latency figures come from a shared machine and are only comparable within the run (see `BENCHMARKS.md`).
