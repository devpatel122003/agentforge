Repair adoption, revision `ca87167e526f`, layout 1, 25 goals. "Model" uses the simulated planner, not a live model.

| Page change | Strategy | Recovered and passed | Repair saved | Repaired version passes with exact replay | Median run time before (ms) | Median after (ms) | Provider calls before / after | Repaired version on the original page (exact) |
|---|---|---|---|---|---|---|---|---|
| renamed | deterministic | 19/25 | 19 | 19/19 | 5193 | 487 | 0 / 0 | 0/19 |
| moved | deterministic | 25/25 | 7 | 7/7 | 3645 | 2124 | 0 / 0 | 7/7 |
| restructured | model | 19/25 | 19 | 19/19 | 3588 | 478 | 28 / 0 | 0/19 |

Run time is the same repaired cases before and after. A repair only covers the steps that needed recovery; a goal whose recovery passed without changing any step (for example, only a closed notice) has nothing to save.
