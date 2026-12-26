# Security and Privacy Review — QIP Assist (EM Evidence)

Date: 26 December 2026
Scope: Defensive security and privacy review of the QIP Assist repository (`025585d`), covering Firestore security rules, browser-side authentication and role checks, Netlify functions, committed secrets and identifiers, cross-site scripting (XSS), HTTP security headers, and personal data sent to third parties. No application code was modified.

## Executive Summary

No Critical or High vulnerabilities were identified. The repository demonstrates mature defensive engineering for a client-side clinical tool: `firestore.rules` enforces email verification for supervisor and QIP Lead access, prevents trainees from forging supervisor sign-offs, bounds most user-supplied string lengths, and backs the Netlify notification function with server-side Firebase token verification and a Firestore-enforced one-hour rate limit. All existing unit tests (39/39), Firestore emulator rules tests (39/39), and smoke tests (0 failures, 3 warnings) passed.

Eleven findings were identified across Medium (5) and Low (6) severities, centred on Firestore rule edge cases (cross-department profile reads, audit-log spoofing, sign-off withdrawal attribution, and unverified invites/role requests), one unescaped XSS sink in the QI Coach banner, missing Content-Security-Policy execution directives and security headers, incomplete local storage and cache clean-up on shared NHS computers, data minimisation for Google Gemini prompts, and hardcoded admin email addresses in client code.

## Summary of Findings

| ID | Finding | Severity | Location | Confidence |
|---|---|---|---|---|
| F1 | Cross-department user profile reads by any approved QIP Lead | Medium | `firestore.rules:75-78, 235-240` | High |
| F2 | Access-log spoofing and cross-project log injection | Medium | `firestore.rules:417-443`; `app.js:3736-3746, 5082` | High |
| F3 | Cross-site scripting via unescaped fields in the QI Coach banner | Medium | `next-step.js:50, 53`; `renderers.js:361-362` | High |
| F4 | Missing Content-Security-Policy execution directives, headers, and stylesheet SRI | Medium | `netlify.toml:16-24`; `index.html:27, 887-888, 1193, 1568`; `renderers.js:830` | High |
| F5 | Incomplete local data and cache clean-up on sign-out on shared workstations | Medium | `app.js:4298-4307`; `sw.js:224-235`; `privacy.html:64` | High |
| F6 | Supervisor sign-off withdrawal can be attributed to another invited supervisor | Low | `firestore.rules:115-141`; `supervisor.js:198` | High |
| F7 | Unverified accounts can flood invite lists and submit unverified role requests; no Admin UI revoke for approved supervisors | Low | `firestore.rules:303-312, 343-368`; `app.js:5194-5228` | High |
| F8 | Unconstrained `email` field on `qipUsers` profiles allows email spoofing in Admin and QIP Lead views | Low | `firestore.rules:224-230, 241-246`; `app.js:3227, 4855` | High |
| F9 | CSS injection via unvalidated `chartEvents[].color` in the Event Markers modal | Low | `app.js:1229`; `index.html:948` | High |
| F10 | Unnecessary colleague and survey-respondent identifiers sent to Google Gemini | Low | `ai-review.js:159, 420`; `emqiat.js:538-539`; `surveys.js:259` | High |
| F11 | Hardcoded personal/admin email addresses in public client code and rules, and browser-only admin check missing `emailVerified` | Low | `app.js:48, 3007`; `firestore.rules:71`; `tests/rules/rules.test.mjs:12, 294`; `config.js:6`; `netlify/functions/role-request-notify.mjs:18` | High |

## Test Results Run

- Unit tests (`node --test tests/unit/*.test.mjs`): **39 passed, 0 failed** (confidence: High — executed directly in this repository).
- Firestore security rules emulator tests (`npm test` in `tests/rules` using local Firestore emulator and OpenJDK 21): **39 passed, 0 failed** (confidence: High — executed directly against `firestore.rules`).
- Smoke tests (`node scripts/smoke-test.js`): **0 failures, 3 warnings** (warnings: `tailwind.config.js` absent from `sw.js` `STATIC_ASSETS`, duplicate `window.startOnboarding` assignment across `app.js` and `onboarding.js`, duplicate `window.onload` assignment across `next-step.js` and `renderers.js`) (confidence: High — executed directly).

---

## Detailed Findings

### F1 — Cross-department user profile reads by any approved QIP Lead

- **Severity:** Medium
- **File and line:** `firestore.rules:75-78, 235-240`
- **Why it is exploitable or risky:** `match /qipUsers/{uid}` grants `allow get: if isOwner(uid) || isMasterAdmin() || isApprovedQIPLead();`. The helper `isApprovedQIPLead()` checks only `emailVerified() && exists(/databases/$(database)/documents/deptQIPLeads/$(request.auth.uid))`. It does not check whether the QIP Lead has a department assigned (`leadDepartment() != ''`) or whether `uid` belongs to a trainee in that department. Although `allow list` is restricted to Master Admins, user UIDs are not secret: they appear in share-link URLs (`?share={projectId}&uid={ownerUid}`), invite document IDs (`{ownerUid}_{projectId}`), and project paths. Any approved QIP Lead can therefore read any other user's `qipUsers/{uid}` profile (`email`, `displayName`, `roles`, `createdAt`, `lastLogin`) across departments and trusts.
- **Suggested fix:** Store the trainee's display name on each project document (e.g. `meta.ownerDisplayName`, keeping it updated when the user saves their profile) so the QIP Lead overview (`app.js:3225, 3246`) does not need to read `qipUsers/{uid}` at all, and restrict `match /qipUsers/{uid}` `allow get` to `isOwner(uid) || isMasterAdmin()`. If profile lookup by QIP Leads must remain, at minimum require `leadDepartment() != ''` and scope profile data to a minimal public sub-document rather than exposing `email`, `lastLogin`, and `roles`.
- **Confidence:** High — directly verified in `firestore.rules:75-82, 235-240` and `app.js:3225, 3246`.

### F2 — Access-log spoofing and cross-project log injection

- **Severity:** Medium
- **File and line:** `firestore.rules:417-443`; `app.js:3736-3746, 5082`
- **Why it is exploitable or risky:** Two rule gaps undermine the integrity of `projectAccessLog`, which serves as the clinician-facing "Who has opened this project" audit trail (`app.js:3739-3746`) and the Master Admin cross-account access audit table (`app.js:5082`):
  1. **Unauthenticated `viewerEmail` spoofing:** For unauthenticated share-link views (`firestore.rules:438-442`), the rules enforce `viewerUid == '(unauthenticated)'`, `viaRole == 'share_link'`, and `action == 'viewed'`, but place no value restriction on `viewerEmail` beyond a 320-character limit (line 443). While the owner's Settings view hides `viewerEmail` when `viewerUid === '(unauthenticated)'` (`app.js:3738`), the Master Admin audit log (`app.js:5082`) displays `escapeHtml(r.viewerEmail || r.viewerUid || '?')`. Any unauthenticated visitor who possesses an active share link can submit a direct Firestore `create` naming an arbitrary email address, framing another clinician or external user in the Master Admin audit trail.
  2. **Unscoped `viaRole` and cross-department log injection:** In `accessLogBacked(d)` (`firestore.rules:417-423`), any `isApprovedQIPLead()` is allowed to create `viewed`/`reviewed` entries for any `ownerUid` and `projectId` — including projects in other departments, hidden projects (`hideFromDeptQIPLead == true`), or non-existent projects. Furthermore, for `viewed` and `reviewed` actions, `viaRole` is not bound to the caller's actual authorisation path: an invited supervisor or any approved QIP Lead can log `viaRole: 'master_admin'` or `'share_link'`, which then appears in the trainee's "Who has opened this project" panel and in the Master Admin log.
- **Suggested fix:**
  - In `firestore.rules:438-442`, add `&& request.resource.data.get('viewerEmail', '') in ['', '(unauthenticated)']`.
  - In `accessLogBacked(d)` (`firestore.rules:417-423`), bind each `viaRole` to its matching authorisation check:
    - `d.viaRole == 'master_admin' && isMasterAdmin()`
    - `d.viaRole == 'supervisor' && supInvitedFor(d)`
    - `d.viaRole == 'qip_lead' && (leadInvitedFor(d) || projectInLeadDepartment(d.ownerUid, d.projectId))` (where `projectInLeadDepartment` verifies `isApprovedQIPLead()`, `leadDepartment() != ''`, `proj.department == leadDepartment()`, and `proj.visibility.hideFromDeptQIPLead == false`)
    - `d.viaRole == 'share_link' && projectSharedByLink(d.ownerUid, d.projectId)`
- **Confidence:** High — directly verified in `firestore.rules:417-449` and `app.js:3736-3746, 5082`.

### F3 — Cross-site scripting via unescaped fields in the QI Coach banner

- **Severity:** Medium
- **File and line:** `next-step.js:50, 53`; `renderers.js:361-362`
- **Why it is exploitable or risky:** `renderQICoachBanner()` (`renderers.js:361-362`) writes `${ns.title}` and `${ns.text}` directly into `banner.innerHTML` without calling `escapeHtml()`. Although `next-step.js:57` and `next-step.js:67` manually escape `latestCycle.title`, two earlier branches interpolate user-controlled fields unescaped:
  - `next-step.js:50` interpolates `plan.cadence` and `plan.sample` raw.
  - `next-step.js:53` interpolates `d.measures[0].unit` raw via `withUnit(...)`.
  Because `renderers.js:331` returns early when `state.isReadOnly || state.isSupervisorViewing`, this does not execute when a supervisor, QIP Lead, Master Admin, or share-link visitor views another trainee's project. However, it executes in the project owner's authenticated session if entered directly or if a clinician imports a crafted `.json` project backup file from a colleague or external source (`app.js:1587` `importProjectFromFile`). Combined with the absence of a `script-src` CSP (see F4), an `<img src=x onerror=...>` payload in `dataPlan.sample`, `dataPlan.cadence`, or `measures[0].unit` executes arbitrary JavaScript on the app's origin with full access to `localStorage` (including the user's Gemini API key `rcem_qip_ai_key`), Firebase Auth credentials in IndexedDB, and all Firestore projects belonging to that account.
- **Suggested fix:** Escape at the DOM sink in `renderers.js:361-362` using `${escapeHtml(ns.title)}` and `${escapeHtml(ns.text)}`, and remove the redundant `escapeHtml(...)` calls inside `next-step.js:57` and `67` so `nextStep()` always returns plain text without double-escaping.
- **Confidence:** High — directly traced from `dataPlan.sample` / `dataPlan.cadence` / `measures[0].unit` through `nextStep(d)` into `banner.innerHTML`.

### F4 — Missing Content-Security-Policy execution directives, headers, and stylesheet SRI

- **Severity:** Medium
- **File and line:** `netlify.toml:16-24`; `index.html:27, 887-888, 1193, 1568`; `renderers.js:830`
- **Why it is exploitable or risky:**
  1. **No script/connect/object CSP:** `netlify.toml:23` sets `Content-Security-Policy = "frame-ancestors 'self' https://emevidence.org https://www.emevidence.org"`. Because no `default-src`, `script-src`, `object-src`, `base-uri`, `form-action`, or `connect-src` directives are present, the browser permits inline script execution, arbitrary external script loading, and outbound data exfiltration to any domain if any XSS or CSS injection occurs (such as F3 or F9).
  2. **Missing HSTS and `Permissions-Policy` in repo config:** `netlify.toml` does not set `Strict-Transport-Security` or `Permissions-Policy` (e.g. disabling camera, microphone, geolocation, and payment APIs).
  3. **Missing SRI on CDN stylesheet:** While `index.html:24-28` and `export-libs.js:9-22` include Subresource Integrity (`integrity`) hashes on all seven third-party `<script>` tags, `index.html:27` loads `driver.css` from `cdn.jsdelivr.net` without `integrity` or `crossorigin="anonymous"`. In addition, native ES module imports from `www.gstatic.com` (`config.js:1-3`, `app.js:2-3`, etc.) do not use SRI.
  4. **Missing `noopener` on `window.open`:** `renderers.js:830` opens an external URL with `window.open('https://www.hra-decisiontools.org.uk/research/', '_blank')` without `'noopener,noreferrer'` (and `index.html:887, 888, 1193, 1568` omit `rel="noopener noreferrer"` on `target="_blank"` anchors; modern browsers default anchor tags to `noopener`, whereas `window.open` without features still grants `window.opener` access).
- **Suggested fix:**
  - Add `Strict-Transport-Security = "max-age=31536000; includeSubDomains"` and `Permissions-Policy = "camera=(), microphone=(), geolocation=(), payment=()"` to `netlify.toml`.
  - Add baseline CSP directives to `netlify.toml:23` (`default-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; img-src 'self' data: blob:; font-src 'self' https://fonts.gstatic.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net; connect-src 'self' https://*.googleapis.com https://*.firebaseio.com https://firestore.googleapis.com https://identitytoolkit.googleapis.com https://securetoken.googleapis.com https://generativelanguage.googleapis.com; frame-ancestors 'self' https://emevidence.org https://www.emevidence.org`). Because the UI relies heavily on inline `onclick=`/`onchange=` attributes, `script-src` will initially require `'unsafe-inline'` alongside explicit CDN hosts until handlers are migrated to event listeners, after which `'unsafe-inline'` can be removed.
  - Add an `integrity="sha384-..."` hash and `crossorigin="anonymous"` to `driver.css` (`index.html:27`), consider an import map with `integrity` (or self-hosting) for Firebase modules, and pass `'noopener,noreferrer'` to `window.open` in `renderers.js:830` and `rel="noopener noreferrer"` on external `target="_blank"` links.
- **Confidence:** High — directly verified in `netlify.toml`, `index.html`, `export-libs.js`, and `renderers.js`.

### F5 — Incomplete local data and cache clean-up on sign-out on shared workstations

- **Severity:** Medium
- **File and line:** `app.js:4298-4307`; `sw.js:224-235`; `measures.js:77`; `app.js:682, 3017-3018`; `privacy.html:64`
- **Why it is exploitable or risky:** `privacy.html:64` states: "Signing out removes the offline copy and the AI key from that browser... On a shared computer, always sign out when you finish." On shared NHS Emergency Department computers, three gaps break that assurance:
  1. **Silent failure clearing IndexedDB offline projects:** `app.js:4304-4305` wraps `terminate(db); clearIndexedDbPersistence(db)` in a `try/catch` that logs only to `console.warn` and still displays `"Signed out successfully"` (`app.js:4307`). If the clinician has a second QIP Assist tab open, Firebase refuses to delete the IndexedDB persistence database, silently leaving cached copies of every opened project (including trainees' projects opened by a supervisor or QIP Lead) on the shared workstation.
  2. **Residual `localStorage` and `sessionStorage` metadata:** Sign-out clears only `rcem_qip_ai_key` and `qip_offline_lists_{uid}_*`, leaving `rcem_is_supervisor`, `rcem_is_qip_lead`, `qip_admin_mode`, `qip_active_measure_<projectId>` (`measures.js:77`, leaking project IDs), and `sessionStorage` `qip_last_place` (`app.js:682`, containing `{ uid, pid, view }`). Moreover, `app.js:3017-3018` reads `rcem_is_supervisor` and `rcem_is_qip_lead` before Firestore responds, briefly exposing the prior user's role chrome to the next clinician who signs in on that machine.
  3. **Service Worker caches full share-link URLs:** `sw.js:224-235` stores every `navigate` response in `STATIC_CACHE` keyed by the full `request` URL, including query parameters such as `?share={projectId}&uid={ownerUid}`. Sign-out does not clear Service Worker caches, leaving visited share-link URLs (and therefore owner UIDs and project IDs) inspectable in Cache Storage on shared devices.
- **Suggested fix:**
  - On sign-out (`app.js:4301-4307`), remove all QIP Assist keys from `localStorage` and `sessionStorage` (including `rcem_is_supervisor`, `rcem_is_qip_lead`, `qip_admin_mode`, `qip_last_place`, and all `qip_active_measure_*` keys).
  - If `clearIndexedDbPersistence(db)` throws, display a prominent persistent warning toast/banner instructing the user to close all other QIP Assist tabs and clear site data rather than reporting a clean sign-out.
  - In `sw.js:228-233`, cache navigation responses under the query-stripped pathname (`new URL(request.url).pathname`) or `/index.html` instead of `request`, so `?share=...&uid=...` URLs are never persisted in Cache Storage.
- **Confidence:** High — directly verified in `app.js`, `measures.js`, `sw.js`, and `privacy.html`.

### F6 — Supervisor sign-off withdrawal can be attributed to another invited supervisor

- **Severity:** Low
- **File and line:** `firestore.rules:115-141`; `supervisor.js:198`
- **Why it is exploitable or risky:** In `signOffNamesTheSigner()` (`firestore.rules:122-123, 136-140`), when a supervisor withdraws a sign-off (`signedOff == false`), the rules require `signedOffBy`, `signedOffGmc`, `signedOffByApproved`, and `signedOffContent` to be cleared, but permit `signedOffByUid` and `signedOffByEmail` to remain equal to `oldUid` and `oldEmail` instead of requiring `request.auth.uid` and `request.auth.token.email`. If a project has two invited supervisors, Supervisor B can send a direct Firestore update that revokes Supervisor A's sign-off while preserving Supervisor A's UID and email and updating `signedOffDate`. `supervisor.js:198` then displays `"Sign-off withdrawn by [Supervisor A's email] on [date]"`, misattributing the clinical governance action. (The normal browser UI in `supervisor.js:285` sets the current user's UID and email, so exploitation requires bypassing the browser UI.)
- **Suggested fix:** In the revocation branch (`firestore.rules:136-140`), require `after.get('signedOffByUid', '') == request.auth.uid && after.get('signedOffByEmail', '') == request.auth.token.email` (or `''` if clearing attribution entirely, never `oldUid`/`oldEmail` when `signedOff` transitions to `false`).
- **Confidence:** High — directly verified in `firestore.rules:115-141` and `supervisor.js:198, 285`.

### F7 — Unverified accounts can flood invite lists and submit unverified role requests; no Admin UI revoke for approved supervisors

- **Severity:** Low
- **File and line:** `firestore.rules:303-312, 343-368`; `app.js:3253, 5194-5228`
- **Why it is exploitable or risky:**
  1. **Unverified invite flooding:** `isValidInvite()` (`firestore.rules:355-356`) only requires `emailVerified()` when `traineeEmail` is non-empty (`d.get('traineeEmail', '') == '' || ...`). Any newly created, unverified account can create arbitrary documents under `supervisorInvites/{victimEmail}/invites/{attackerUid}_{id}` and `qipLeadInvites/{victimEmail}/invites/{attackerUid}_{id}` with arbitrary `projectTitle` (up to 300 characters) and `traineeName` (up to 200 characters). Because `enrichInvitedProjects()` (`app.js:3253`) retains unreadable projects as `_unavailable: true` cards, an unverified account can inject spam or misleading cards into any clinician's Supervisor or QIP Lead overview. (Separately, `firestore.rules:367` uses regex `inviteId.matches('^' + request.auth.uid + '_.+')`; while standard Firebase UIDs are alphanumeric, a plain prefix check avoids interpolating UIDs into regex.)
  2. **Unverified `roleRequests` in the Master Admin queue:** While `netlify/functions/role-request-notify.mjs:67` correctly blocks notification emails for unverified accounts, `firestore.rules:303` allows unverified accounts (which can be registered via email/password with any unclaimed email address, such as a real consultant's NHS email) to write pending `roleRequests/{uid}_supervisor` or `_qip_lead` documents. The Master Admin queue (`app.js:5194-5215`) displays that email address with no email-verification indicator.
  3. **No Admin UI revoke button for approved supervisors:** `app.js:5224-5226` renders a `Revoke` button only for `qip_lead` approvals, not for `supervisor` approvals, even though `firestore.rules:146-149` grants approved supervisors the `"Approved Clinical Supervisor in QIP Assist"` sign-off trust badge (`signedOffByApproved: true`) and `firestore.rules:315-320` already supports admin revocation.
- **Suggested fix:** Require `emailVerified()` in `firestore.rules:303` (for user `roleRequests` create/update) and `firestore.rules:362` (for invite create/update), replace the regex in `firestore.rules:367` with a prefix comparison (`inviteId.size() > request.auth.uid.size() + 1 && inviteId[0:request.auth.uid.size() + 1] == request.auth.uid + '_'`), and add a `Revoke` button for approved supervisors in `app.js:5224-5226`.
- **Confidence:** High — directly verified in `firestore.rules`, `app.js`, and `tests/rules/rules.test.mjs:540` (which explicitly confirms unverified accounts can currently create invites with `traineeEmail: ''`).

### F8 — Unconstrained `email` field on `qipUsers` profiles allows email spoofing in Admin and QIP Lead views

- **Severity:** Low
- **File and line:** `firestore.rules:224-230, 241-246`; `app.js:3227, 4855`
- **Why it is exploitable or risky:** Unlike `roleRequests` (`firestore.rules:308`), `roleAuditLog` (`firestore.rules:393`), and `projectAccessLog` (`firestore.rules:432`), `isValidProfile()` (`firestore.rules:224-230`) does not require `email` to match `request.auth.token.email`. Any signed-in user can update `qipUsers/{theirUid}.email` to another clinician's email address via a direct Firestore write. This does not grant unauthorised data access (authorisation uses `request.auth.token.email`), but `app.js:4855` (Master Admin Dashboard) and `app.js:3227` (QIP Lead overview fallback when `displayName` is blank) render `qipUsers.email` as the project owner's email address, allowing impersonation in administrative views.
- **Suggested fix:** In `isValidProfile(data)` (`firestore.rules:224-230`), require `(!('email' in data) || data.email == '' || (emailVerified() && data.email == request.auth.token.email) || (!emailVerified() && data.email == request.auth.token.get('email', '')))`, or simply `(!('email' in data) || data.email in ['', request.auth.token.get('email', '')])`.
- **Confidence:** High — directly verified in `firestore.rules:224-246` and `app.js:3227, 4855`.

### F9 — CSS injection via unvalidated `chartEvents[].color` in the Event Markers modal

- **Severity:** Low
- **File and line:** `app.js:1229`; `index.html:948`
- **Why it is exploitable or risky:** In `charts.js:706`, `ev.color` is properly validated with `/^#[0-9a-f]{3,8}$/i` before being inserted into an inline `style` attribute. However, `app.js:1229` inserts `style="background:${escapeHtml(String(ev.color || "#14b8a6"))}"` without validating the colour format. Because `index.html:948` does not hide the Event Markers button in read-only mode (only the inner "Add New Marker" form is hidden via `readonly-hide` at `app.js:1205`), supervisors, QIP Leads, Master Admins, and share-link viewers can open this modal on another user's project. While `escapeHtml` prevents breaking out of the `style="..."` attribute into HTML/JS, the lack of a `style-src`/`img-src` CSP allows a crafted `color` value such as `url(https://attacker.example/track)` to inject arbitrary CSS declarations and trigger an outbound network request (leaking the reviewer's IP address and timing of access) when the modal is opened.
- **Suggested fix:** Validate `ev.color` against `/^#[0-9a-f]{3,8}$/i` in `app.js:1229` (falling back to `#14b8a6`), matching `charts.js:706`.
- **Confidence:** High — directly verified in `app.js:1205, 1229`, `charts.js:706`, and `index.html:948`.

### F10 — Unnecessary colleague and survey-respondent identifiers sent to Google Gemini

- **Severity:** Low
- **File and line:** `ai-review.js:159, 420`; `emqiat.js:527, 538-539`; `surveys.js:259`; `privacy.html:66-68`
- **Why it is exploitable or risky:** `privacy.html:66-68` transparently discloses that optional AI features send project text directly from the browser to Google's Gemini API under the user's own API key, including team members' names, roles, and grades and up to 100 survey responses. Under UK GDPR data minimisation (Article 5(1)(c)), however, three AI prompt builders transmit more colleague or respondent personal data than needed for QI feedback:
  1. `emqiat.js:527` carefully strips `teamMembers` names (sending only roles and grades), yet `emqiat.js:538` immediately sends `stakeholders` **names** alongside roles, and `emqiat.js:539` sends `leadershipLogs` free-text notes (whose UI placeholder in `renderers.js:1556` encourages naming consultants).
  2. `ai-review.js:159` and `420` send `teamMembers` full names and `leadershipLogs` notes when roles and grades alone would suffice for RCEM QIAT review.
  3. `surveys.js:259` sends up to 100 raw survey response objects (`JSON.stringify(sv.responses.slice(0, 100))`) from imported CSV files without filtering out common identifier columns (such as `Email Address`, `Name`, `Respondent`, or `Phone`) routinely included in Google Forms or Microsoft Forms CSV exports.
- **Suggested fix:** Omit `name` from `teamMembers` and `stakeholders` in `ai-review.js:159, 420` and `emqiat.js:538` (consistent with `emqiat.js:527`), strip or warn before sending columns matching common personal-identifier headers (`email`, `name`, `phone`, `gmc`, `nhs`) in `surveys.js:259`, and update `privacy.html:67` if leadership logs or stakeholder details remain in prompts.
- **Confidence:** High — directly verified across all `callAI(...)` call sites in `ai.js`, `ai-review.js`, `app.js`, `emqiat.js`, and `surveys.js`.

### F11 — Hardcoded personal/admin email addresses in public client code and rules, and browser-only admin check missing `emailVerified`

- **Severity:** Low
- **File and line:** `app.js:48, 3007`; `firestore.rules:71`; `tests/rules/rules.test.mjs:12, 294`; `config.js:6`; `netlify/functions/role-request-notify.mjs:18`; `netlify.toml:11`
- **Why it is exploitable or risky:**
  1. **Public exposure of admin/personal email addresses:** Two personal/admin email addresses are hardcoded in `app.js:48` (served publicly to every browser), `firestore.rules:71`, and `tests/rules/rules.test.mjs:12, 294` (notably contradicting the comment at `app.js:4848` stating no personal emails are kept in the public file). Publishing Master Admin email addresses in client code increases targeted phishing and credential-stuffing exposure against the highest-privilege accounts.
  2. **Browser-only `isAdminAccount` check omits `emailVerified`:** `app.js:3007` sets `state.isAdminAccount` using `ADMIN_EMAILS.includes(user.email.toLowerCase())` without verifying `user.emailVerified`. Because `firestore.rules:71` properly enforces `emailVerified()`, this does **not** bypass server-side access controls, but it exposes the Admin Dashboard chrome in the browser before Firestore rejects the queries.
  3. **Firebase Web API key (informational check):** No private secrets (such as `LOOPS_API_KEY`, service-account keys, or Android signing keystores) were found in the repository. The Firebase Web API key appears in `config.js:6`, `netlify.toml:11`, and `netlify/functions/role-request-notify.mjs:18`. While Firebase Web API keys are public client identifiers by design, repository inspection cannot confirm whether Google Cloud API key restrictions (allowed HTTP referrers and restricted API list) are enabled; without restrictions, third parties could invoke other enabled GCP APIs on the project.
- **Suggested fix:** Migrate Master Admin authorisation from hardcoded email arrays to Firebase Auth custom claims (e.g. `request.auth.token.admin == true`) or an admin-only `admins/{uid}` Firestore collection managed via the Firebase Console/Admin SDK, removing personal email addresses from `app.js`, `firestore.rules`, and test files. Check `user.emailVerified` in `app.js:3007`. Read the Firebase Web API key from an environment variable in `role-request-notify.mjs:18` and verify API key referrer/API restrictions in Google Cloud Console.
- **Confidence:** High for the repository findings; Medium for GCP API key restriction risk (live GCP console settings were not inspected).

---

## Notable Controls Verified as Sound

- **Netlify function (`netlify/functions/role-request-notify.mjs`):** Enforces `POST`-only requests, validates `role` using `Object.hasOwn(ROLE_NAMES, role)`, verifies the Firebase ID token server-side via Identity Toolkit, requires `account.emailVerified === true`, reads the requester's `roleRequests` document using their own bearer token, verifies freshness against Firestore's server-set `updateTime`, and enforces a one-hour per-user rate limit via `roleRequestEmails/{uid}_{role}` with `request.time`. (Confidence: High.)
- **Project access isolation (`firestore.rules:164-221`):** Projects are private to their owner by default (`sharing.linkOff` defaults to `true`), supervisors can only update the 10 allow-listed fields inside `assessment` and cannot modify clinical project content, trainees cannot forge or alter supervisor sign-off fields (`ownerLeavesSignOffAlone` and `notSignedOffAtCreation`), and approved QIP Leads are restricted to their assigned department and non-hidden projects (`leadSeesInDepartment`). (Confidence: High.)
- **CSV formula injection protection:** `export-center.js:10-17` and `qip-lead.js` neutralise spreadsheet formula prefixes (`=`, `+`, `-`, `@`, tab, CR) on CSV export. (Confidence: High.)
- **Third-party script integrity:** All four third-party `<script>` tags in `index.html:24-28` and all three lazy-loaded export libraries in `export-libs.js:9-22` enforce SHA-384 Subresource Integrity. (Confidence: High.)

---

## Areas Not Checked

1. **Live Firebase, Google Cloud, Netlify, and Loops configuration:** In line with the session rules, no live production services were contacted. Consequently, the following could not be verified:
   - Whether the deployed Firestore rules in `rcem-qip-app` match `firestore.rules` in this repository.
   - Whether **Firebase Storage** (referenced by `storageBucket` in `config.js:9`) or **Firebase Realtime Database** are disabled or locked down (`allow read, write: if false;`) in the Firebase console (no `storage.rules` or `database.rules.json` exists in this repository, and neither SDK is imported by the app).
   - Whether Google Cloud API key restrictions (HTTP referrers and allowed APIs) and Firebase Auth protections (email enumeration protection, MFA on Master Admin accounts, password policy, authorised OAuth domains) are enabled.
   - Whether Netlify host-level headers (such as HSTS), environment variables (`LOOPS_API_KEY`, `LOOPS_ROLE_REQUEST_EMAIL_ID`, `ROLE_REQUEST_NOTIFY_TO`), or Loops transactional email template HTML-escaping are configured securely.
2. **Playwright end-to-end tests (`tests/e2e/`):** Not executed because Playwright dependencies and Chromium binaries are not installed in this environment.
3. **Full Git commit history:** The local repository is a shallow clone with 1 commit (`025585d`), so earlier commits were not inspected for historically committed secrets or personal data.
4. **Third-party library vulnerability scanning and runtime browser pentesting:** Bundled/CDN library versions (`lucide@1.59.0`, `chart.js@4.5.1`, `driver.js@1.0.1`, `pptxgenjs@3.12.0`, `html2pdf.js@0.10.1`, `html2canvas@1.4.1`, `firebase@10.13.0`) were not audited against live CVE databases, and no dynamic penetration testing was run against a live browser instance.
5. **Android Trusted Web Activity build (`android/`):** Inspected `AndroidManifest.xml`, `.github/workflows/android.yml`, and `.well-known/assetlinks.json` (which looks standard for a TWA, noting `android:allowBackup="true"` on the wrapper shell does not hold web data, as Chrome manages TWA storage); did not compile or run the Gradle Android build or audit Gradle dependencies.
