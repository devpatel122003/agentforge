# Full run at f726940 (superseded)

Same pass counts as `2026-12-22-full-v2`, 0 unsafe. One step differed: on the delayed page,
`ticket-next-page` at layout 3 found "Next page" by its link target instead of its name, for both
recovery strategies (graded pass, same destination). Two timing races caused it:

- The landmark wait accepted any navigation landmark, so it ended as soon as the header nav was
  there, before the "Pagination" nav rendered.
- Within one poll, the exact-name count ran before the stand-in check, so a page that rendered
  between the two looked renamed.

Both fixed in the next commit, with a regression test in `test/variants.test.ts`. The timing run
for this revision was stopped and not kept.
