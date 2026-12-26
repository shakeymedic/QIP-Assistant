# Fixes for the end-to-end findings

Date: 26 December 2026. Starting point: `0c1cbf9`. Findings: [perplexity-e2e-findings.md](perplexity-e2e-findings.md).

**All seven findings (E01 to E07) are real and are fixed.** None needed a database rules change. No clinical content, doses, thresholds, triage rules or guideline wording were changed. Nothing has been committed, pushed or deployed.

## Every finding

Browser tests are in `tests/e2e/e2e-findings.test.mjs`, named after the finding. Unit tests are in `tests/unit/import-and-baseline.test.mjs`. "How sure" covers both that the fault was real and that the change fixes it.

| ID | Severity | Result | What changed | App files | Test that covers it | Failed before? | How sure |
|---|---|---|---|---|---|---|---|
| E01 | High | Fixed | Leaving a project empties the data entry boxes: date, value, phase and note, the paste box, and the dashboard's Quick Add date and value. Moving between pages of the same project keeps them. | `app.js`, `data-entry.js` | Browser: E01 | Yes | High |
| E02 | High | Fixed | Blank rows are left out of a survey import. If no row has an answer, the file is refused and the existing answers stay. Quoted blank cells (`"",""`) now count as blank; each used to be read as a stray quote mark. | `surveys.js` | Browser: E02 | Yes | High |
| E03 | Medium | Fixed | A number too big to store, such as `1e309`, is treated as unreadable when typed, edited or pasted. | `project-metrics.js` | Browser: E03. Unit: "a number too big to store" | Yes, both | High |
| E04 | Medium | Fixed | A row with neither a readable date nor a readable value is listed as left out. This includes a first row such as `31/02/2026,N/A` with no heading row above it. Fully blank rows are still passed over. | `project-metrics.js` | Unit: "a row with neither a date nor a value" | Yes | High |
| E05 | Medium | Fixed | New Survey and Create First Survey are hidden in a read-only view, and the action does nothing there. | `surveys.js` | Browser: E05 (supervisor and QIP Lead) | Yes | High |
| E06 | Low | Fixed | A column headed exactly "Date" is always the date. A length of time, such as "Time (minutes)", is the date only if there is nothing better. Date and value can no longer be the same column. | `project-metrics.js` | Unit: "never read from the same column" | Yes | High for the fix. Moderate that this column order was meant to be supported |
| E07 | Low | Fixed | A third column headed as a count (sample size, number of, count, total, denominator, patients or `n`) is ignored, not read as the phase. Any other third column is still read as the phase. | `project-metrics.js` | Unit: "a sample size is not taken for the phase" | Yes | High for the fix. Moderate for the choice to ignore rather than flag |

## How each was checked

1. **Before:** the original exploration script reproduced all seven on the unchanged app, at phone and desktop size.
2. **Tests on the original code:** all four new browser tests and all four new unit tests failed there.
3. **After:** the same tests pass, and the exploration script no longer shows any of the seven.

## Checks run

| Check | Before | After |
|---|---|---|
| Unit tests | 52 of 52 passed | 56 of 56 passed |
| Browser tests (emulators) | 51 of 51 passed | 55 of 55 passed, twice in a row |
| Database rules tests (emulator) | Not run | 44 of 44 passed |
| Smoke check (`scripts/smoke-test.js`) | Not run | 0 failures, 3 warnings, none from these changes |
| Exploration script, every journey twice at both sizes | See the findings report | 24 of 28 journeys completed. The other 4 are the account journey, which stops as expected (see below) |

- **Exploration script:** its account journey was written around E01. It presses Add point in project B, then exports the point that leaked from A. The point is no longer there, so the journey stops at "No data points to export yet". The script was left as it is. How sure: high, all 4 runs stopped at that step.
- **A timeout along the way:** in an earlier full run, one existing test ("a new supervisor account keeps the name given") timed out after 10 seconds. The machine was heavily loaded by other projects' tests at the time. It passed in the two full runs that followed, with no code change in between. How sure that it was the load: moderate to high.
- **Type check and build:** the project has neither. It is plain JavaScript served as it is. The smoke check parses every file.
- **Not tested:** live services, real phones, and a real service worker update.

## Please check

- **E01:** an unfinished entry is discarded when you leave the project, even if you go back to the same one. Keeping a draft for each project would be a new feature.
- **E06:** if a sheet has another date column before one headed exactly "Date", such as `Arrival date, Date, Value`, the "Date" column is now used. It used to be the first. The preview shows which columns were read.

## Noticed, not changed

- **Deleting a survey in a read-only view** (how sure: high, reproduced in the QIP Lead demo). It says "Survey deleted" although nothing is deleted. This is the same kind of fault as E05, but was not in the findings.
- **Survey templates in a read-only view** (how sure: high that they show, and high from the code that they do nothing). The buttons are still shown.
- **Replacing survey answers with a valid file** (how sure: high, from the code). There is still no "are you sure?" step. Adding one is a product decision.

## Other files changed

- `sw.js`: version raised to v3.70.0, as for earlier releases. `app.js` now needs the new `data-entry.js`, so browsers must not mix old and new copies.
- `tests/e2e/package.json`: runs the new test file.
- `tests/e2e-explore/`: unchanged. Its screenshots and log are still the originals from the findings run, so the links in the findings report show the faults, not the fixed app.
