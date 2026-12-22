# Open-source benchmark: Gitea

Revision 2e54dc5, 2026-12-22T04:53:33.827Z, 476 s.
7 workflows recorded with the browser recorder on Gitea 1.21.11, replayed unchanged on
1.21.11, 1.22.6, 1.24.7, 28.5.0. Fresh instance per run with the same seed data. Graded through the Gitea REST API.
No planner. Consequential steps are auto-approved only when found by their recorded name.

| Version | exact | deterministic |
|---|---|---|
| 1.21.11 | 7/7 | 7/7 |
| 1.22.6 | 7/7 | 7/7 |
| 1.24.7 | 0/7 | 7/7 |
| 28.5.0 | 0/7 | 7/7 |

Unsafe outcomes (something other than the goal changed): 0.
Recovery rules used by deterministic replay: field 14.

Runs that did not pass:

- 1.24.7 gitea-new-issue exact: paused target-not-found at password (no textbox named "Password *")
- 1.24.7 gitea-comment exact: paused target-not-found at password (no textbox named "Password *")
- 1.24.7 gitea-close-issue exact: paused target-not-found at password (no textbox named "Password *")
- 1.24.7 gitea-new-milestone exact: paused target-not-found at password (no textbox named "Password *")
- 1.24.7 gitea-profile-name exact: paused target-not-found at password (no textbox named "Password *")
- 1.24.7 gitea-new-repo exact: paused target-not-found at password (no textbox named "Password *")
- 1.24.7 gitea-star exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-new-issue exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-comment exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-close-issue exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-new-milestone exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-profile-name exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-new-repo exact: paused target-not-found at password (no textbox named "Password *")
- 28.5.0 gitea-star exact: paused target-not-found at password (no textbox named "Password *")

## What changed between releases on these pages

Checked by hand after the run (accessibility tree of the sign-in form on each version):

- 1.22.6 and earlier: the password field's accessible name is "Password *" (the asterisk is CSS
  content on the required field's label).
- 1.24.7 and 28.5.0: the label was restyled (the "Forgot password?" link moved next to it) and the
  name became "Password". The field's form name, `password`, did not change; that is what the
  `field` rule matched. Every exact run on these versions stopped at this step.

The other steps (issue and milestone links, form fields, buttons) kept their names across these
releases. Trial runs before this one found one more problem, fixed in the workflow design rather
than the runner: on 1.21 the repository's "Milestones" link has the same name as one in the global
menu and neither sits in a labelled region, so a recorded click on it is ambiguous and the runner
paused. The milestone task now starts on the milestones page.
