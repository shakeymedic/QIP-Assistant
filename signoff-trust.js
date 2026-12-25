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
    'sharing', 'reviewRequest', 'activeMeasureId', 'snapshots'
]);
const SKIP_META = new Set(['updated', 'created', 'importedAt', 'owner']);
// Chart view choices (run or SPC, show median...) are display, not content.
// Row ids are bookkeeping: rows from older projects are given one on opening.
const SKIP_ANYWHERE = new Set(['chartSettings', 'id']);
const SKIP_V1 = new Set(['chartSettings']);

// Blank values ('', null, false, [] and {}) count the same as a missing field,
// so filling in empty defaults when a project is opened changes nothing.
const isBlank = (v) => v === undefined || v === null || v === '' || v === false
    || (Array.isArray(v) && v.length === 0)
    || (v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0);

function stable(value, skip) {
    if (Array.isArray(value)) return value.map(v => { const s = stable(v, skip); return isBlank(s) ? null : s; });
    if (value && typeof value === 'object') {
        const out = {};
        Object.keys(value).sort().forEach(k => {
            if (k.startsWith('_') || skip.has(k)) return;
            const v = value[k];
            if (typeof v === 'function') return;
            const s = stable(v, skip);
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

// Version 2 (25 Dec 2026 recheck) leaves out three things that are not edits:
// `chartData`, which is only whichever measure tab is open on this device (so
// looking at a second measure read as "changed since sign-off"); the flat
// `pdsa` list, a copy of the cycles inside the change ideas; and row ids.
export function projectFingerprint(d, version = 2) {
    if (!d || typeof d !== 'object') return '';
    const work = {};
    Object.keys(d).forEach(k => { if (!SKIP_TOP.has(k) || (version === 1 && k === 'snapshots')) work[k] = d[k]; });
    if (version !== 1) {
        if (Array.isArray(d.measures) && d.measures.length) delete work.chartData;
        if (Array.isArray(d.changeIdeas) && d.changeIdeas.length) delete work.pdsa;
    }
    if (work.meta && typeof work.meta === 'object') {
        const meta = {};
        Object.keys(work.meta).forEach(k => { if (!SKIP_META.has(k)) meta[k] = work.meta[k]; });
        work.meta = meta;
    }
    if (version !== 1 && d.fishbone && !(d.fishbone.categories || []).some(c => c && c.causes && c.causes.length)) {
        // Opening the fishbone page fills in the six empty category names.
        work.fishbone = { ...d.fishbone, categories: [] };
    }
    if (version !== 1 && d.charter && typeof d.charter === 'object') {
        // Opening the charter page copies the aim and the problem into it.
        const c = d.checklist || {};
        work.charter = { ...d.charter };
        if (work.charter.aim === c.aim) delete work.charter.aim;
        if (work.charter.rationale === c.problem_desc) delete work.charter.rationale;
    }
    const text = JSON.stringify(stable(work, version === 1 ? SKIP_V1 : SKIP_ANYWHERE));
    return `v${version}:` + cyrb53(text, 1) + cyrb53(text, 2);
}

// true: changed since sign-off; false: unchanged; null: not signed off, or
// signed off before fingerprints were kept (nothing can be said).
export function changedSinceSignOff(d) {
    const a = d && d.assessment;
    if (!a || !a.signedOff || typeof a.signedOffContent !== 'string' || !a.signedOffContent) return null;
    // Version 1 could differ when nothing had been edited, so a match still
    // means "unchanged" but a difference means nothing can be said.
    if (a.signedOffContent.startsWith('v1:')) return a.signedOffContent === projectFingerprint(d, 1) ? false : null;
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
