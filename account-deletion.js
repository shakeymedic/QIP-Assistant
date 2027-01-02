// "Delete my account" in Settings (25 Dec 2026 review, B8 / D11).
//
// Deletes, from the signed-in person's own account, everything the database
// rules let them delete themselves:
//   - every project of theirs, and the invites that showed each project to
//     its supervisors and QIP Leads;
//   - their requests for the supervisor or QIP Lead role;
//   - their approval as a Departmental QIP Lead, if any;
//   - their profile;
//   - their sign-in (Firebase Authentication).
// It then logs an "account_deleted" entry, so the administrator can remove the
// records only they can delete (the audit trail, the role-request email
// timestamps and the copies emailed through Loops). See
// docs/account-deletion-runbook.md.
import { collection, getDocs, deleteDoc, doc } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js";
import { deleteUser } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import { auth, db } from "./config.js";
import { state } from "./state.js";
import { showToast, showConfirmDialog, showInputModal } from "./utils.js";
import { SUPERVISOR_INVITES, LEAD_INVITES, deleteInvite } from "./invites.js";
import { logRoleAuditEvent } from "./audit-log.js";

// Firebase only deletes a sign-in that was used recently. Checking first means
// nothing is deleted unless the whole deletion can finish.
const RECENT_MS = 4 * 60 * 1000;
export function signedInRecently(user, now = Date.now()) {
    const t = Date.parse(user?.metadata?.lastSignInTime || '');
    return Number.isFinite(t) && now - t < RECENT_MS;
}

const emailsOf = (list) => (Array.isArray(list) ? list : [])
    .map(x => (typeof x === 'string' ? x : x && x.email) || '')
    .filter(e => e && !String(e).includes('/')); // no invite can exist for an address with a slash in it

async function deleteEverything(user) {
    const uid = user.uid;
    const failed = [];
    const tryDelete = async (label, fn) => { try { await fn(); } catch (e) { console.warn('[Delete account]', label, e); failed.push(label); } };

    const projects = await getDocs(collection(db, 'users', uid, 'projects'));
    for (const p of projects.docs) {
        const d = p.data() || {};
        for (const email of emailsOf(d.supervisors)) if (!(await deleteInvite(db, SUPERVISOR_INVITES, email, uid, p.id))) failed.push('an invite');
        for (const email of emailsOf(d.qipLeads)) if (!(await deleteInvite(db, LEAD_INVITES, email, uid, p.id))) failed.push('an invite');
        if (failed.length) return failed; // keep the project: its lists say which invites are left
        await tryDelete('a project', () => deleteDoc(p.ref));
    }
    // Something of theirs is still there: stop while they can still sign in and
    // try again, rather than leave it behind with nobody able to remove it.
    if (failed.length) return failed;
    for (const role of ['supervisor', 'qip_lead']) {
        await tryDelete('a role request', () => deleteDoc(doc(db, 'roleRequests', `${uid}_${role}`)));
    }
    await tryDelete('QIP Lead approval', () => deleteDoc(doc(db, 'deptQIPLeads', uid)));
    // Logged before the profile and sign-in go, while the account can still write it.
    await logRoleAuditEvent(db, { uid, email: user.email || '', displayName: user.displayName || '', role: 'account', action: 'account_deleted', source: 'settings' });
    await tryDelete('profile', () => deleteDoc(doc(db, 'qipUsers', uid)));
    return failed;
}

async function runDeletion() {
    const user = auth && auth.currentUser;
    if (!user || !db) { showToast('You need to be signed in to delete your account.', 'error'); return; }
    if (navigator.onLine === false) { showToast('You are offline. Connect to the internet, then try again.', 'error'); return; }
    if (!signedInRecently(user)) {
        showToast('For your safety, please sign out and sign in again, then delete your account straight away.', 'warning');
        return;
    }
    showToast('Deleting your account…', 'info');
    let failed;
    try {
        // The open project is closed first, or its own deletion would be
        // announced as "deleted on another device".
        if (state.projectData || state.currentProjectId) window.returnToProjects();
        failed = await deleteEverything(user);
        if (failed.length) throw new Error('Not removed: ' + failed.join(', '));
        await deleteUser(user);
    } catch (e) {
        console.warn('[Delete account]', e);
        const msg = e && e.code === 'auth/requires-recent-login'
            ? 'Your projects were deleted, but the sign-in could not be removed. Please sign out, sign in again and press Delete my account once more.'
            : 'Something went wrong part way through. Please try again, or email hello@emevidence.org and we will finish it for you.';
        showToast(msg, 'error');
        return;
    }
    try { localStorage.clear(); } catch (e) { /* storage blocked */ }
    try {
        const { terminate, clearIndexedDbPersistence } = await import("https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js");
        await terminate(db); await clearIndexedDbPersistence(db);
    } catch (e) {
        // Another tab may be open: tried again, with a warning, after the reload (app.js clearLeftoverCopy).
        try { sessionStorage.setItem('qip_offline_copy_left', '1'); } catch (err) { /* storage blocked */ }
    }
    state.currentUser = null; state.currentProjectId = null; state.projectData = null;
    showToast('Your account has been deleted.', 'success');
    setTimeout(() => window.location.reload(), 1500);
}

window.deleteMyAccount = () => {
    if (state.isDemoMode || !auth || !auth.currentUser) { showToast('There is no account to delete in practice mode.', 'info'); return; }
    showConfirmDialog(
        'This deletes your QIP Assist account: every one of your projects, your sign-in and your profile. It cannot be undone. Export anything you want to keep first. Supervisors and QIP Leads will no longer see your projects.',
        () => showInputModal('Delete my account', [
            { id: 'confirm', label: 'Type DELETE to confirm', required: true, placeholder: 'DELETE' }
        ], ({ confirm }) => {
            if (confirm !== 'DELETE') { showToast('Not deleted: type DELETE in capitals to confirm.', 'info'); return; }
            runDeletion();
        }, 'Delete my account'),
        'Continue',
        'Delete my account'
    );
};
