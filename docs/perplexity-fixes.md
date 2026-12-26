# Fixes for the Perplexity review findings

Date: 26 December 2026. Starting point: `cd75c97` (app code as reviewed at `025585d`). This session did not commit, publish or deploy anything. While the final tests ran, the Claude session that owns this branch committed the fixes locally as `257c211`; the test results in this report were added after that commit.

Sources: `perplexity-review-astra.md` (13 functional findings, F01 to F13) and `perplexity-security-neon.md` (11 security findings, written here as Sec F1 to Sec F11).

## Two things to know first

1. **The database rules must be published separately.** `firestore.rules` has changed (Sec F1, F2, F6, F8). Merging or deploying the site does not publish it. Paste the whole file into Firebase console, Firestore Database, Rules, then Publish. Until then those four fixes are not live. It is safe to publish the rules first: all 37 existing browser tests passed with the original app on the new rules. The new app on the old rules was not tested.
2. **No clinical content was changed.** One statistical display did change (F06): see "Please check" below.

## Summary

| Result | Findings |
|---|---|
| Fixed | F01 to F13; Sec F2, F3, F5, F6, F8, F9 |
| Partly fixed, rest needs an owner decision | Sec F1, F4, F11 |
| Needs an owner decision, no change made | Sec F7, F10 |
| Not real | None. Two details inside findings were not faults: see Sec F5 and Sec F7 |

"Confidence" is how sure I am that the fault was real and that the change fixes it.

## Functional findings

Browser tests are in `tests/e2e/review-fixes.test.mjs` and are named after the finding.

| ID | Severity | Result | What changed | Files | Test | Confidence |
|---|---|---|---|---|---|---|
| F01 | High | Fixed | When a save finishes, anything changed since it was sent is kept on top of the saved list, and sent if no other save is waiting. No false "another device" message. | `app.js` | Browser: F01 (added and undone during a slow save) | High |
| F02 | High | Fixed | Each save removes stored offline lists that are back to what the database holds. | `app.js` | Browser: F02 (undo, redo, reopen offline, reconnect) | High |
| F03 | High | Fixed | The new history is worked out on a copy. If the snapshot does not fit, the earlier ones are untouched. | `app.js` | Browser: F03 | High |
| F04 | High | Fixed | If the device cannot store an offline change, it is kept in memory for each project. The person is told to keep the page open or save a backup, and the browser asks before closing. | `app.js` | Browser: F04 (leave, reopen, reconnect) | High. Storage was made to fail by the test, not filled for real |
| F05 | Medium | Fixed | The paste preview belongs to one project and measure. It is redone when the measure changes, and nothing is added unless it matches what was shown. | `data-entry.js` | Browser: F05 | High |
| F06 | Medium | Fixed | Labelled points that all fall after the first PDSA cycle are now marked as such and as weak, in the chart subtitle and entry message. SPC limits are no longer frozen on them. | `project-metrics.js`, `charts.js`, `data-entry.js` | Unit: `import-and-baseline.test.mjs`. Browser: F06 | High |
| F07 | Medium | Fixed | A column headed exactly "Value" wins over "Measure". A file holding several measures is refused, with instructions. | `project-metrics.js` | Unit: `import-and-baseline.test.mjs` | High |
| F08 | Medium | Fixed | The confirmation box sits one layer above other pop-ups. | `index.html` | Browser: F08 (press, focus, Escape) | High |
| F09 | Medium | Fixed | Ctrl+S or Cmd+S first commits the box being filled in, and says "Project Saved" only after a confirmed save. Offline, refused and demo cases say what happened. | `app.js` | Browser: F09 | High |
| F10 | Medium | Fixed | If the roles cannot be saved at sign-up, the person is told and can try again. Role additions are logged only after a successful save. The first creation date is kept. | `app.js` | Browser: F10 (email sign-up) | High for email. Medium for Google: same code, but the Google window was not tested |
| F11 | Medium | Fixed | An update is not installed if a page, code or style file is missing, so the working version stays. Libraries that cannot be fetched are carried over from the old version. | `sw.js` | Unit: `service-worker.test.mjs` | High for the logic. Medium for real phones: tested with stand-in caches |
| F12 | Low | Fixed | Line breaks inside a quoted cell stay in the note. A stray quote mark does not swallow later rows. | `project-metrics.js` | Unit: `import-and-baseline.test.mjs` | High |
| F13 | Low | Fixed | Choosing List View is remembered after an edit or removal. | `renderers.js` | Browser: F13 (360 pixels wide) | High |

## Security findings

Rules tests are in `tests/rules/rules.test.mjs`, under "26 Dec 2026 second-opinion review".

| ID | Severity | Result | What changed | Files | Test | Confidence |
|---|---|---|---|---|---|---|
| Sec F1 | Medium | Partly fixed | An approved QIP Lead with no department can no longer read profiles. A lead with a department still can read any profile if they know its ID: see decision 1. | `firestore.rules` | Rules: "a QIP Lead with no department set..." | High |
| Sec F2 | Medium | Fixed | A visitor who is not signed in cannot enter an email address in the access log. Each role in an entry must be one the person holds for that project. | `firestore.rules` | Rules: two tests on the access log | High |
| Sec F3 | Medium | Fixed | The "next step" box escapes its words where they are shown. | `renderers.js`, `next-step.js` | Browser: Sec F3 | High |
| Sec F4 | Medium | Partly fixed | Added HSTS, Permissions-Policy, `object-src`, `base-uri` and `form-action`; a fingerprint on `driver.css`; `noopener` on outside links. Limits on which scripts may run are not added: see decision 2. | `netlify.toml`, `index.html`, `renderers.js` | Unit: `site-security.test.mjs`. The browser tests now send these headers too | High |
| Sec F5 | Medium | Fixed | Sign-out also clears role, admin-mode, open-measure and last-page records. If the offline copy cannot be deleted, the sign-in page says so and tries again on each reload. Share-link addresses are no longer stored. | `app.js`, `account-deletion.js`, `sw.js` | Browser: Sec F5. Unit: `service-worker.test.mjs` | High for the clean-up. Medium that a second tab is the usual cause: I did not reproduce that part |
| Sec F6 | Low | Fixed | A withdrawn sign-off can only name the person withdrawing it, or no one. | `firestore.rules` | Rules: "withdrawing a sign-off..." | High |
| Sec F7 | Low | Needs owner decision | No change: see decision 3. The point about account IDs inside a pattern is not a fault, as Firebase IDs are letters and digits. | None | None | High |
| Sec F8 | Low | Fixed | A profile can only carry the account's own email address. An older address may stay until the next sign-in. | `firestore.rules` | Rules: "a profile can only carry..." | High |
| Sec F9 | Low | Fixed | Marker colours must be colour codes, as the chart already required. | `app.js` | Browser: Sec F9 | High |
| Sec F10 | Low | Needs owner decision | No change: see decision 4. | None | None | High that the data is sent |
| Sec F11 | Low | Partly fixed | The Admin view now needs a confirmed email address. The addresses are still in the public code: see decision 5. | `app.js` | Browser: Sec F11 | High |

One difference from the security report's advice on Sec F2: people with their own access may still log a `share_link` view while the link is off. They can open a share address in that state, and the stricter rule would have dropped those views from the log.

## Please check

- **F06, SPC limits.** Where every baseline point is dated after the first PDSA cycle, control limits now come from all points, not only the first group. Some existing charts will look different. The run-chart median is worked out as before.

## Decisions for the owner

1. **Profiles and QIP Leads (Sec F1).** To close this fully, store the trainee's name on each project and stop leads reading profiles. Existing projects would need the name added, or leads would see "User (...)" for them.
2. **Limiting scripts (Sec F4).** A full Content-Security-Policy could block Google sign-in if one address is missed, and that cannot be tested without the live site. I suggest trying it in report-only mode first.
3. **Unconfirmed accounts (Sec F7).**
   - Should people have to confirm their email before inviting supervisors or asking for a role? An existing test deliberately allows invites from unconfirmed accounts.
   - Should the admin page have a Revoke button for approved supervisors? The rules already allow it.
4. **Names sent to Gemini (Sec F10).** Should AI prompts leave out team and stakeholder names, leadership notes and identifying survey columns? The privacy notice says names and survey answers are sent, so its wording would change too. Many stakeholder "names" are groups, so removing them all would weaken the answers.
5. **Admin addresses in public code (Sec F11).** Moving to an admin mark on the account needs a change in the Firebase console first. Also check there that the web API key is limited to your sites.

## Also noticed, not changed

These were not in the reports.

- **Undoing typed text while offline** (confidence: high, reproduced). Type in a text box offline, undo it, then reconnect: the screen shows the old text but the database gets the undone text. It is a relative of F02 and worth fixing next.
- **Privacy notice wording** (confidence: high, from the code). It says unsent offline edits stay on the device after sign-out. The app asks, then removes them.

## Test and build results

| Suite | Before | After |
|---|---|---|
| Unit tests | 39 of 39 passed | 52 of 52 passed |
| Database rules (emulator) | 39 of 39 passed | 44 of 44 passed |
| Browser tests (emulator) | 37 of 37 passed | 51 of 51 passed |
| Smoke check | 0 failures, 3 warnings | 0 failures, the same 3 warnings |

- **Fails before, passes after:** the final new tests were also run on the original code. All 14 browser tests and 10 unit tests failed there, as did all 5 rules tests against the original rules. The other 3 new unit tests guard behaviour that already worked.
- **Build:** the site has no build step; Netlify publishes the files as they are. The Android app was not built, as nothing in `android/` changed.
- **Not tested:** live services, the Google sign-in window, real phones, and a real service worker update.

## Other files changed

- `sw.js`: version raised to v3.69.0, so browsers fetch the new files.
- `tests/e2e/package.json`: runs the new test file.
- `tests/e2e/harness.mjs`: sends the headers from `netlify.toml`.
