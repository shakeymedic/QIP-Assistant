# Finishing an account deletion (admin)

A QIP Assist account can be deleted in two ways:

1. **By the person, in Settings > Delete my account** (account-deletion.js). This removes their projects, the invites that showed those projects to supervisors and QIP Leads, their role requests, their QIP Lead approval, their profile and their sign-in. It then adds an "account_deleted" entry to the role audit log, which shows in the Admin audit page as "Deleted their account: finish clean-up".
2. **By email to hello@emevidence.org.** Check that the request comes from the account's address, or confirm ownership another way. Then do everything in the list below yourself, starting with the person's projects.

The person is told that everything is gone within one month, so finish within a month of the request or the audit entry.

## What only the admin can remove

Do these in the Firebase console (project rcem-qip-app, Firestore) while signed in as the admin. The account's user ID (uid) and email address are in the audit entry or in Authentication.

| Where | What to delete |
|---|---|
| `roleAuditLog` | Every entry whose `uid` or `email` is the person's, including the account_deleted entry itself (delete that one last). |
| `projectAccessLog` | Every entry whose `viewerUid` or `ownerUid` is the person's uid, or whose `viewerEmail` is their email. |
| `roleRequestEmails` | The documents `<uid>_supervisor` and `<uid>_qip_lead`, if they exist. |
| `supervisorInvites/<email>` and `qipLeadInvites/<email>` | If the person was a supervisor or QIP Lead: their whole document and its `invites` subcollection. These were made by trainees, so the person could not delete them. |
| Loops | Any email the role-request notification sent to the admin mailbox about this person. Delete it from the mailbox. |

If the person deleted by email rather than in the app, also delete: `users/<uid>/projects/*`, the invites for each project (under each supervisor's and QIP Lead's email), `roleRequests/<uid>_supervisor` and `<uid>_qip_lead`, `deptQIPLeads/<uid>`, `qipUsers/<uid>`, and the user in Authentication.

## What stays, and why

- **Sign-offs this person gave to other trainees' projects.** The supervisor's name, email and GMC number stay in those projects. The sign-off is part of the trainee's record, and the notice says so. If the person asks for these to be removed too, contact the trainee first.
- **Copies on devices.** Signing out removes the offline copy and the AI key from that browser. Other devices where the person, a supervisor or a QIP Lead opened the projects keep a copy until they sign out there.

When you have finished, email the person to confirm.
