// How much a QIP Assist sign-off can be trusted (25 Dec 2026 review, D3 and B5).
//
// Two facts are recorded with each sign-off, both written only by the
// supervisor (firestore.rules: supervisorFields / signOffFields):
//
//  - signedOffByApproved: true when the signer's Clinical Supervisor role had
//    been approved by the QIP Assist admin at the moment of signing. The rules
//    check it against roleRequests/{uid}_supervisor, so it cannot be faked.
//  - signedOffContent: a fingerprint of the project's work at that moment.
//    Anyone who can open the project works the fingerprint out again; if it
//    differs, the project has been changed since it was signed off.
//
// The fingerprint is two 53-bit hashes of a stable copy of the project (sorted
// keys). It is not a cryptographic signature: it only needs to notice edits,
// and the trainee cannot rewrite the stored value.

// Parts of a project that are settings or bookkeeping, not the work itself.
const SKIP_TOP = new Set([
    'assessment', 'supervisors', 'qipLeads', 'visibility', 'department', 'departmentName',
    'sharing', 'reviewRequest', 'activeMeasureId'
]);
const SKIP_META = new Set(['updated', 'created', 'importedAt', 'owner']);
// Chart view choices (run or SPC, show median...) are display, not content.
const SKIP_ANYWHERE = new Set(['chartSettings']);

// Blank values ('', null, false, [] and {}) count the same as a missing field,
// so filling in empty defaults when a project is opened changes nothing.
const isBlank = (v) => v === undefined || v === null || v === '' || v === false
    || (Array.isArray(v) && v.length === 0)
    || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

function stable(value) {
    if (Array.isArray(value)) return value.map(v => { const s = stable(v); return isBlank(s) ? null : s; });
    if (value && typeof value === 'object') {
        const out = {};
        Object.keys(value).sort().forEach(k => {
            if (k.startsWith('_') || SKIP_ANYWHERE.has(k)) return;
            const v = value[k];
            if (typeof v === 'function') return;
            const s = stable(v);
            if (!isBlank(s)) out[k] = s;
        });
        return out;
    }
    if (typeof value === 'string') return value.replace(/\r\n/g, '\n');
    return value;
}

function cyrb53(str, seed) {
    let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < str.length; i++) {
        const ch = str.charCodeAt(i);
        h1 = Math.imul(h1 ^ ch, 2654435761);
        h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, '0');
}

export function projectFingerprint(d) {
    if (!d || typeof d !== 'object') return '';
    const work = {};
    Object.keys(d).forEach(k => { if (!SKIP_TOP.has(k)) work[k] = d[k]; });
    if (work.meta && typeof work.meta === 'object') {
        const meta = {};
        Object.keys(work.meta).forEach(k => { if (!SKIP_META.has(k)) meta[k] = work.meta[k]; });
        work.meta = meta;
    }
    const text = JSON.stringify(stable(work));
    return 'v1:' + cyrb53(text, 1) + cyrb53(text, 2);
}

// true: changed since sign-off; false: unchanged; null: not signed off, or
// signed off before fingerprints were kept (nothing can be said).
export function changedSinceSignOff(d) {
    const a = d && d.assessment;
    if (!a || !a.signedOff || typeof a.signedOffContent !== 'string' || !a.signedOffContent) return null;
    return a.signedOffContent !== projectFingerprint(d);
}

// true / false when recorded; null for sign-offs made before it was recorded.
export function signerWasApproved(a) {
    if (!a || !a.signedOff) return null;
    return typeof a.signedOffByApproved === 'boolean' ? a.signedOffByApproved : null;
}

// Short plain-text notes to show beside "Signed off by ...".
export function signOffTrustNotes(d) {
    const a = (d && d.assessment) || {};
    if (!a.signedOff) return [];
    const notes = [];
    if (a.signedOffByEmail) notes.push(`Signed in as ${a.signedOffByEmail}`);
    const approved = signerWasApproved(a);
    if (approved === true) notes.push('Approved Clinical Supervisor in QIP Assist');
    else if (approved === false) notes.push('Not an approved Clinical Supervisor in QIP Assist');
    const changed = changedSinceSignOff(d);
    if (changed === true) notes.push('Project changed since sign-off');
    else if (changed === false) notes.push('No changes since sign-off');
    return notes;
}
