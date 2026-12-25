import test from 'node:test';
import assert from 'node:assert/strict';
import { projectFingerprint, changedSinceSignOff, signerWasApproved, signOffTrustNotes } from '../../signoff-trust.js';

const project = () => ({
    meta: { title: 'Sepsis QIP', updated: '2026-12-01T10:00:00Z', created: '2026-10-01' },
    checklist: { aim: 'Raise screening to 90%', ethics: '' },
    pdsa: [{ id: 'c1', plan: 'Poster' }],
    chartSettings: { mode: 'run' },
    supervisors: [{ email: 'sup@nhs.net' }],
    activeMeasureId: 'measure_default',
    assessment: { signedOff: false }
});

test('the fingerprint ignores bookkeeping, settings, chart view and blank defaults', () => {
    const a = project();
    const b = project();
    b.meta.updated = '2027-01-01T00:00:00Z';
    b.chartSettings.mode = 'spc';
    b.supervisors.push({ email: 'other@nhs.net' });
    b.activeMeasureId = 'm2';
    b.assessment = { signedOff: true, supervisorComments: 'Good' };
    b.surveys = []; b.fivewhys = { problem: '' }; delete b.checklist.ethics;
    b._localOnly = 'x';
    assert.equal(projectFingerprint(a), projectFingerprint(b));
});

test('the fingerprint changes when the work changes', () => {
    const a = project();
    const b = project(); b.checklist.aim = 'Raise screening to 95%';
    const c = project(); c.pdsa.push({ id: 'c2', plan: 'Email' });
    const d = project(); d.meta.title = 'Renamed';
    [b, c, d].forEach(x => assert.notEqual(projectFingerprint(a), projectFingerprint(x)));
});

test('changed since sign-off, unchanged, or nothing recorded', () => {
    const d = project();
    assert.equal(changedSinceSignOff(d), null); // not signed off
    d.assessment = { signedOff: true, signedOffBy: 'Dr S' };
    assert.equal(changedSinceSignOff(d), null); // signed off before fingerprints
    d.assessment.signedOffContent = projectFingerprint(d);
    assert.equal(changedSinceSignOff(d), false);
    d.assessment.supervisorComments = 'More comments later';
    assert.equal(changedSinceSignOff(d), false);
    d.checklist.aim = 'Edited after sign-off';
    assert.equal(changedSinceSignOff(d), true);
});

test('notes say who signed, whether they were approved, and whether it changed', () => {
    assert.equal(signerWasApproved({ signedOff: true }), null);
    assert.equal(signerWasApproved({ signedOff: false, signedOffByApproved: true }), null);
    const d = project();
    d.assessment = { signedOff: true, signedOffBy: 'Dr S', signedOffByEmail: 'sup@nhs.net', signedOffByApproved: false };
    d.assessment.signedOffContent = projectFingerprint(d);
    assert.deepEqual(signOffTrustNotes(d), ['Signed in as sup@nhs.net', 'Not an approved Clinical Supervisor in QIP Assist', 'No changes since sign-off']);
    d.assessment.signedOffByApproved = true;
    d.pdsa = [];
    assert.deepEqual(signOffTrustNotes(d), ['Signed in as sup@nhs.net', 'Approved Clinical Supervisor in QIP Assist', 'Project changed since sign-off']);
    assert.deepEqual(signOffTrustNotes(project()), []);
});
