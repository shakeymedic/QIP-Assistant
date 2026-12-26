# EM Evidence | QIP Assistant: functional review

| ID | Finding | Severity | Confidence | Evidence |
|---|---|---|---|---|
| F01 | A slow save can discard the next data point | High | High | Local reproduction |
| F02 | Undoing an offline addition does not remove the stored copy | High | High | Local reproduction |
| F03 | A failed snapshot can delete all earlier restore points | High | High | Local reproduction |
| F04 | Offline list edits can be lost when device storage is full | High | High | Code trace |
| F05 | A spreadsheet preview can add invalid values to another measure | Medium | High | Local reproduction |
| F06 | Phase labels can hide the absence of pre-change data | Medium | High | Local reproduction |
| F07 | The CSV importer reads the exported measure name as the value | Medium | High | Local reproduction |
| F08 | The restore confirmation opens behind Version History | Medium | High | Code trace |
| F09 | The save shortcut reports success after a failed write | Medium | High | Local reproduction |
| F10 | Registration reports success even when the chosen roles were not saved | Medium | High | Local reproduction |
| F11 | An incomplete app update can replace a working offline copy | Medium | Medium | Code trace |
| F12 | CSV import silently truncates notes containing line breaks | Low | High | Local reproduction |
| F13 | Editing a stakeholder on a phone switches List View back to the matrix | Low | High | Code trace |

Reviewed on 26 December 2026 at revision `025585d`. This is a partial functional review, not a security assessment. The first priority is F01: in a single editing session, two accepted points became one without any competing edit from another device.

## Checks performed

- **Unit tests:** 39 passed, none failed or skipped. Ran the three existing files in `tests/unit/` with Node 22.24.0, using `--test --experimental-test-isolation=none` inside a network-isolated environment.
- **Smoke test:** `node scripts/smoke-test.js` returned zero failures and four warnings. It checked 53 service-worker entries. The warnings concerned the unavailable optional esbuild check (Node syntax checks ran), the uncached Tailwind configuration, and duplicate assignment matches for `startOnboarding` and `onload`. These warnings are not counted as defects.
- **Local reproductions:** Ran the relevant repository functions with synthetic data in isolated Node processes. Where needed, I supplied stand-ins for the DOM, storage, authentication and database calls. The results establish the app's behaviour under the stated conditions, not how often those conditions occur in production.
- **Code traces:** Followed the relevant handlers, state transitions, markup and styles without running a browser. Line numbers are repository-relative. Severity reflects impact; confidence reflects the evidence that the specified sequence produces that result.

## Saving and recovery

### F01. A slow save can discard the next data point

**Severity: High. Confidence: High.** `data-entry.js:57–61,163–170`; `app.js:2345–2348,2362–2368,2680–2692,2702–2714,2725–2735`.

**Reproduction:** Add 10 to an empty measure. Hold the first transaction after it has prepared its write, add 20 on the next date, then release the first transaction. Before release the screen model contained `[10, 20]`. After both save promises completed, both the model and the test database contained only `[10]`.

**Why:** The first result replaces any different on-screen list, including a newer local edit. The queued save then reads that overwritten list rather than the second edit. The app even attributes the difference to another device.

**Suggested fix:** Keep an immutable snapshot of each submitted list. When a save finishes, merge changes made since submission into the acknowledged result before updating the screen or starting the next write. Add a delayed-acknowledgement test asserting that both points survive a reload.

### F02. Undoing an offline addition does not remove the stored copy

**Severity: High. Confidence: High.** `app.js:2313–2338,2367,2643–2658,2743–2753,2770–2775,2832–2849,4107–4111`; `tests/e2e/saving.test.mjs:95–109`.

**Reproduction:** Start with an empty, saved measure. Go offline, add 42, undo it and reopen the project before reconnecting. The on-screen count fell to zero, but the stored list still had one point. Restoring the project brought 42 back.

**Why:** Undo returns the list to its last server value, so the change detector omits it. Nothing removes the earlier offline entry. The existing end-to-end test adds the point online and only then goes offline, which is a different sequence.

**Suggested fix:** Reconcile every previously stored section with the current list on each edit, including Undo and Redo. Remove sections that have reverted to their original value, clear an empty entry and test both reopening offline and reconnecting.

### F03. A failed snapshot can delete all earlier restore points

**Severity: High. Confidence: High.** `app.js:1265–1284,2797–2801`.

**Reproduction:** Use a project containing one small older snapshot and enough new checklist content that a fresh snapshot would exceed the 800 KiB budget. A synthetic project of 422,195 bytes before the attempt triggered the size error. The subsequent save received zero snapshots, not the previous one.

**Why:** The function removes old snapshots from the live array until only the new one remains. If it still does not fit, the function removes it too and saves the emptied history.

**Suggested fix:** Check whether the new snapshot fits on its own before pruning anything. Build a proposed history separately, apply the size and count limits there, and leave the original untouched if the new snapshot cannot be stored.

### F04. Offline list edits can be lost when device storage is full

**Severity: High. Confidence: High.** `app.js:307–319,1958–1962,2060–2064,2333–2339,2643–2654,2743–2749`; `index.html:55–57`.

**Why:** Offline saves exclude changed lists from the Firestore write. If the local storage write throws, the app silently sets the same pending flag as for a successful write. It still tells the user that changes are stored locally. Leaving the project clears the in-memory copy and flag; reopening can restore only the older stored data, if any. The unload check also excludes outstanding writes while offline.

**Suggested fix:** Return a storage result and distinguish “only in memory” from “saved on this device”. If storage fails, keep a recoverable copy by project, warn before switching or closing and offer a backup. Test a failed storage write with and without an older stored entry.

### F08. The restore confirmation opens behind Version History

**Severity: Medium. Confidence: High.** `app.js:1286–1295,1313,1321–1327,1348–1352`; `index.html:1751–1766`; `utils.js:177–203`; `modal-a11y.js:21–28,125–147`.

**Reproduction by inspection:** Open Version History and choose Restore. The history overlay is appended to the end of the body at the same stacking level, 9999, as the pre-existing confirmation overlay. The confirmation is merely unhidden. History stays in front, intercepts taps and wins the keyboard handler's tie-break. Closing History exposes the pending confirmation.

**Suggested fix:** Suspend History before opening the confirmation and restore it on cancellation, or give the active confirmation its own higher layer. Verify that tapping Restore immediately exposes Confirm and Cancel and moves keyboard focus there.

### F09. The save shortcut reports success after a failed write

**Severity: Medium. Confidence: High.** `app.js:2006–2015,2026–2039,2048–2054,2409–2413,4489–4498`.

**Reproduction:** Change a project field, make the database write reject and invoke Ctrl+S or Cmd+S. The captured notifications were `error` followed by `success`. The save catches the rejection without returning a failure result, so the shortcut still announces “Project Saved”. It also does not commit a still-focused change-based input before saving.

**Suggested fix:** Commit the active field first. Return an explicit result for confirmed, locally pending and failed writes, and announce success only for a confirmed save of the current edits. Test both a rejected write and the shortcut immediately after typing.

## Measurements, charts and spreadsheets

### F05. A spreadsheet preview can add invalid values to another measure

**Severity: Medium. Confidence: High.** `data-entry.js:113–126,245–265,303–311`; `measures.js:40–50,67–79`; `renderers.js:1204–1212`; `index.html:1007–1018`.

**Reproduction:** Preview a row dated 1 January 2026 with value 150 on a measure in minutes. Switch to a percentage measure without editing the paste box and press Add. The percentage series received 150, although its own range check rejects that value.

**Why:** The preview stores only the rows. Switching tabs changes the destination but neither invalidates the preview nor repeats unit conversion, range checks or duplicate detection.

**Suggested fix:** Bind the preview to its project, measure, measurement type and input text. On a change, regenerate it against the destination and require confirmation of the new preview before adding anything.

### F06. Phase labels can hide the absence of pre-change data

**Severity: Medium. Confidence: High.** `project-metrics.js:113–149`; `charts.js:880–909,1040–1044`; `data-entry.js:174–185`; `qi-constants.js:10–11`.

**Reproduction:** Start the first PDSA cycle on 1 January 2026 and enter ten points dated 2 to 11 January, each labelled Baseline. The result counted all ten as baseline, set `weak` to false and omitted the post-change warning. Removing only the labels produced the warning that all points were collected after the first cycle started.

**Why:** The phase branch filters out later points only if at least one earlier point exists. The run chart uses the returned values for its median. The entry notice can therefore say a point was excluded when it was actually counted.

**Suggested fix:** Check for zero pre-change observations before selecting a phase. Label any fallback as post-change throughout the chart and entry notice, and do not present those points as a pre-change reference for control limits. Test the same dates with and without labels.

### F07. The CSV importer reads the exported measure name as the value

**Severity: Medium. Confidence: High.** `export-center.js:19–43`; `project-metrics.js:214–225,253–278`; `data-entry.js:225–236,257–265,303–311`.

**Reproduction:** Import the app's own column order, `Measure,Unit,Date,Value,Phase/Grade,Note`, with a row `4 hours,min,2026-01-02,45,Baseline,test`. The parser returned 4 instead of 45 with no errors. With the name `Wait` it rejected the row.

**Why:** The first header matching the value pattern wins. “Measure” matches before “Value”, and the number parser accepts a number followed by a unit. The submit handler also has only one destination for a file that may contain several measures.

**Suggested fix:** Prefer an exact Value header and treat Measure and Unit as separate fields. For a multi-measure export, require an explicit destination mapping or reject the file with instructions to select one measure. Add a round-trip test using both textual and number-led names.

### F12. CSV import silently truncates notes containing line breaks

**Severity: Low. Confidence: High.** `project-metrics.js:228–241,246–251,270–283`; `data-entry.js:229–236,289–295`.

**Reproduction:** Import two rows, with the first Note containing the quoted text “first line” and “second line” separated by a real newline within the same cell. Both measurements were returned but the first note contained only “first line”. The importer reported zero errors.

**Suggested fix:** Split records only on newlines outside quoted cells, carrying quote state across lines. If multiline notes are unsupported, reject the affected record explicitly instead of quietly dropping its continuation.

## Registration, offline startup and phone navigation

### F10. Registration reports success even when the chosen roles were not saved

**Severity: Medium. Confidence: High.** `app.js:4684–4702,4737–4756,4771–4792`.

**Reproduction:** Let the local Google sign-up stand-in succeed, then reject the profile write. The app still called the role-added logging function, refreshed the role navigation and displayed success. The email registration path uses the same helper.

**Why:** The helper catches the failed write and continues as if it succeeded. A sign-in account may exist even though its selected roles were never stored. A repeat registration also supplies a new creation timestamp on a merged profile.

**Suggested fix:** Report account creation separately from profile completion. Preserve the choices for a profile-only retry, record additions only after a successful write and set the creation date only for a new profile.

### F11. An incomplete app update can replace a working offline copy

**Severity: Medium. Confidence: Medium.** `sw.js:10–24,108–147,150–170,251–275`; `index.html:2063`.

**Why:** Consider an update where the new HTML downloads but the request for `app.js` fails. The installation catches individual errors, waits for settled results and activates anyway. Activation deletes the older version's cache. If the device goes offline before the missing module is fetched again, the worker has no stored entry point to serve and falls back to the unavailable network. The code path is clear; the browser's independent HTTP cache may mask it.

**Suggested fix:** Require a complete set of startup files before activating an update. Keep optional downloads best-effort and retain the last working version if a required file fails. Test an interrupted update followed by an offline cold start with the browser HTTP cache empty.

### F13. Editing a stakeholder on a phone switches List View back to the matrix

**Severity: Low. Confidence: High.** `renderers.js:2313–2315,2337–2339,2527–2532,2549–2557,2563–2584`.

**Reproduction by inspection:** At a width below 640 CSS pixels, open Stakeholders, choose Matrix View and then List View. Edit a stakeholder and save, or remove one. The redraw selects the matrix again, even though the user explicitly returned to the list.

**Why:** Matrix View sets `_stakeMatrixChosen` to true. The list button redraws the list without clearing that flag, and the next edit calls the renderer that consults it. This defeats the phone layout intended to avoid overlapping cards.

**Suggested fix:** Store the current view on both transitions and use screen width only to choose the initial default. Test a 360-pixel viewport through matrix, list, edit, save and remove.

## Areas not checked

- **Security and privacy:** No vulnerability assessment, Firebase or Firestore access-control review, Realtime Database rules review, XSS or injection testing, or privacy-leak assessment. No security assurance is implied.
- **Live services:** No real sign-in, account creation, verification email, password reset, database write, external API call or deployment check. Registration results used local stand-ins only.
- **Integration suites:** The browser and Firebase emulator suites were not run. Their dependencies were not installed locally and no packages were downloaded. The optional esbuild syntax pass did not run.
- **Payments:** No checkout or billing implementation was identified in the application or Android files inspected. No payment flow or external billing configuration was tested.
- **Android and offline runtime:** No physical handset, Android wrapper, browser rendering, soft keyboard, actual storage exhaustion, service-worker upgrade or real multi-device synchronisation test. Phone findings are from source inspection.
- **Wider functionality:** No exhaustive review of every learning module, AI workflow, survey, report format, supervisor workflow or the clinical validity of the educational material.
