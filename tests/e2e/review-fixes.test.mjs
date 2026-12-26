// The faults found by the 26 Dec 2026 second-opinion review, each reproduced
// in a real browser against the Firebase emulators. Finding numbers are those
// in docs/perplexity-review-astra.md (F..) and docs/perplexity-security-neon.md
// (Sec F..).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { AUTH, BASE, PASSWORD, appState, directWrite, mkUser, open, serverCopy, signIn, stamp, start, stop } from './harness.mjs';

const email = `fixes.${stamp}@example.org`;
let uid, T;
const pt = (id, date, value, grade = '') => ({ id, date, value, grade, note: '' });
const measure = (id, name, points, more = {}) => ({ id, name, unit: '', role: 'outcome', chartData: points, chartSettings: { mode: 'run', showMedian: true, title: '', yAxisLabel: '', showAnnotations: true }, ...more });
const project = (title, points = [], more = {}) => ({ meta: { title, created: '2026-01-01T09:00:00.000Z', updated: '2026-01-01T09:00:00.000Z' }, checklist: { aim: title }, measures: [measure('m1', 'First', points)], chartData: points, ...more });
const path = id => `users/${uid}/projects/${id}`;
const make = async (id, data) => assert.equal(await directWrite(T.page, path(id), data), 'allowed');
const saved = id => serverCopy(T.page, path(id));
const values = d => d.measures[0].chartData.map(p => p.value);
const until = async (page, fn, arg) => {
    for (let i = 0; i < 60; i++) { if (await appState(page, fn, arg)) return; await page.waitForTimeout(250); }
    assert.fail('timed out waiting for ' + fn);
};
const openIt = async (page, id) => {
    await page.evaluate(i => window.openProject(i), id);
    await until(page, (s, i) => s.currentProjectId === i && !!s.projectData, id);
    await page.waitForTimeout(300);
};
// A second browser, signed in, with every message the app shows kept in window._said.
const visit = async (id, opts) => {
    const X = await open(opts);
    await signIn(X.page, email);
    await X.page.evaluate(() => {
        window._said = [];
        new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => window._said.push(n.innerText || n.textContent || '')))).observe(document.getElementById('toast-container'), { childList: true });
    });
    if (id) await openIt(X.page, id);
    return X;
};
const said = page => page.evaluate(() => window._said.join('\n'));
const addPoint = (page, date, value) => page.evaluate(async ([d, v]) => {
    const { state } = await import('/state.js');
    state.projectData.chartData.push({ id: 'p' + v, date: d, value: v, grade: '', note: '' });
    window.saveData();
}, [date, value]);
const onTop = (page, sel) => page.evaluate(s => {
    const el = document.querySelector(s), r = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2));
}, sel);

before(async () => {
    await start();
    uid = await mkUser(email, 'Fay Fixes');
    T = await open();
    await signIn(T.page, email);
});
after(stop);

// ── Saving and recovery ─────────────────────────────────────────────────────

test('F01: a point added while an earlier one is still saving is kept', async () => {
    await make('slow', project('Slow save'));
    const X = await visit('slow');
    let hold = true;
    await X.page.route(/documents:commit/, async r => { while (hold) await new Promise(k => setTimeout(k, 50)); await r.continue().catch(() => {}); });
    await addPoint(X.page, '2026-01-01', 10);
    await X.page.waitForTimeout(1500); // the first save has prepared its write
    await addPoint(X.page, '2026-01-08', 20);
    hold = false;
    await X.page.waitForTimeout(4000);
    assert.deepEqual(await appState(X.page, s => s.projectData.chartData.map(p => p.value)), [10, 20], 'on screen');
    assert.deepEqual(values(await saved('slow')), [10, 20], 'in the database');
    assert.doesNotMatch(await said(X.page), /another device/, 'and it is not put down to another device');
    // The reverse: a point taken back while it is being saved stays gone.
    hold = true;
    await addPoint(X.page, '2026-01-15', 30);
    await X.page.waitForTimeout(1500);
    await X.page.evaluate(() => window.undo());
    hold = false;
    await X.page.waitForTimeout(5000);
    assert.deepEqual(await appState(X.page, s => s.projectData.chartData.map(p => p.value)), [10, 20]);
    assert.deepEqual(values(await saved('slow')), [10, 20], 'the undo reaches the database too');
    await X.ctx.close();
});

test('F02: a point added offline and undone does not come back', async () => {
    await make('undone', project('Undone offline'));
    const X = await visit('undone');
    const waiting = () => X.page.evaluate(() => Object.keys(localStorage).some(k => k.startsWith('qip_offline_lists_') && localStorage[k].includes('"value":42')));
    await X.ctx.setOffline(true);
    await addPoint(X.page, '2026-01-01', 42);
    await X.page.waitForTimeout(500);
    assert.equal(await waiting(), true);
    await X.page.evaluate(() => window.undo());
    await X.page.waitForTimeout(500);
    assert.equal(await waiting(), false, 'the point is no longer waiting on the device');
    // Redo puts it back in the queue, and a second undo takes it out again.
    await X.page.evaluate(() => window.redo());
    await X.page.waitForTimeout(300);
    assert.equal(await waiting(), true);
    await X.page.evaluate(() => window.undo());
    await X.page.waitForTimeout(300);
    await openIt(X.page, 'undone');
    assert.equal(await appState(X.page, s => s.projectData.chartData.length), 0, 'reopened offline');
    await X.ctx.setOffline(false);
    await X.page.waitForTimeout(4000);
    assert.equal(values(await saved('undone')).length, 0, 'after reconnecting');
    await X.ctx.close();
});

test('F03: a snapshot that does not fit leaves the earlier ones alone', async () => {
    const small = { id: 's1', label: 'Before the big paste', timestamp: '2026-01-01T09:00:00.000Z', data: { checklist: { aim: 'Old aim' } } };
    await make('snaps', project('Snapshots', [], { snapshots: [small], checklist: { aim: 'New aim', results_text: 'x'.repeat(420000) } }));
    const X = await visit('snaps');
    await X.page.evaluate(() => window.takeProjectSnapshot('Too big'));
    await X.page.waitForTimeout(2000);
    assert.match(await said(X.page), /too big for snapshots/);
    assert.deepEqual(await appState(X.page, s => s.projectData.snapshots.map(x => x.label)), ['Before the big paste']);
    assert.deepEqual((await saved('snaps')).snapshots.map(x => x.label), ['Before the big paste']);
    // One that fits is still added.
    await X.page.evaluate(async () => { (await import('/state.js')).state.projectData.checklist.results_text = ''; window.takeProjectSnapshot('Fits'); });
    assert.deepEqual(await appState(X.page, s => s.projectData.snapshots.map(x => x.label)), ['Before the big paste', 'Fits']);
    await X.ctx.close();
});

test('F04: offline with the device storage full, the person is told and the change is not dropped', async () => {
    await make('full', project('Storage full'));
    const X = await visit('full');
    await X.page.evaluate(() => {
        const real = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) { if (k.startsWith('qip_offline_lists_')) throw new DOMException('full', 'QuotaExceededError'); return real.call(this, k, v); };
    });
    await X.ctx.setOffline(true);
    await addPoint(X.page, '2026-01-01', 42);
    await X.page.waitForTimeout(500);
    assert.doesNotMatch(await X.page.evaluate(() => document.getElementById('save-status').getAttribute('aria-label')), /kept on this device/);
    assert.match(await said(X.page), /storage is full/);
    const asks = () => X.page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
    assert.equal(await asks(), true, 'the browser asks before the page is closed');
    await X.page.evaluate(() => window.returnToProjects());
    assert.equal(await asks(), true, 'also once the project has been left');
    await openIt(X.page, 'full');
    assert.deepEqual(await appState(X.page, s => s.projectData.chartData.map(p => p.value)), [42], 'still there after changing project');
    await X.ctx.setOffline(false);
    await X.page.waitForTimeout(4500);
    assert.deepEqual(values(await saved('full')), [42], 'and sent on reconnecting');
    assert.equal(await asks(), false);
    await X.ctx.close();
});

test('F08: Restore in Version History shows its question in front, with the cursor in it', async () => {
    await make('history', project('History', [], { snapshots: [{ id: 's1', label: 'Earlier', timestamp: '2026-01-01T09:00:00.000Z', data: { checklist: { aim: 'Old aim' } } }] }));
    const X = await visit('history');
    await X.page.evaluate(() => window.showSnapshotHistory());
    await X.page.locator('#snapshots-modal >> text=Restore').click();
    await X.page.waitForTimeout(300);
    assert.equal(await onTop(X.page, '#confirm-modal-btn'), true, 'the button can be pressed');
    assert.equal(await X.page.evaluate(() => document.getElementById('confirm-modal').contains(document.activeElement)), true);
    await X.page.keyboard.press('Escape');
    await X.page.waitForTimeout(300);
    assert.equal(await X.page.isVisible('#confirm-modal'), false, 'Escape closes the question first');
    assert.equal(await X.page.isVisible('#snapshots-modal'), true, 'and Version History is still there');
    await X.page.locator('#snapshots-modal >> text=Restore').click();
    await X.page.click('#confirm-modal-btn', { timeout: 3000 });
    assert.equal(await appState(X.page, s => s.projectData.checklist.aim), 'Old aim');
    await X.ctx.close();
});

test('F09: Ctrl+S only says "Project Saved" when it was, and includes the box being filled in', async () => {
    await make('keys', project('Shortcut', [], { dataPlan: { start: '' } }));
    const X = await visit('keys');
    await X.page.evaluate(() => window.router('checklist'));
    const press = async () => { await X.page.evaluate(() => { window._said = []; }); await X.page.keyboard.press('Control+s'); await X.page.waitForTimeout(2000); return said(X.page); };
    // Straight after typing, with the cursor still in the box.
    await X.page.click('#check-aim');
    await X.page.fill('#check-aim', 'Typed then Ctrl+S');
    assert.match(await press(), /Project Saved/);
    assert.equal((await saved('keys')).checklist.aim, 'Typed then Ctrl+S');
    // A date box saves only when it is left.
    await X.page.evaluate(() => {
        const box = document.createElement('input');
        box.type = 'date'; box.id = 'test-date'; box.setAttribute('onchange', "window.saveChecklistField('test_date', this.value)");
        document.querySelector('#view-checklist').prepend(box);
        box.focus();
    });
    await X.page.locator('#test-date').pressSequentially('05102026');
    await press();
    assert.equal((await saved('keys')).checklist.test_date, await X.page.inputValue('#test-date'));
    assert.notEqual(await X.page.inputValue('#test-date'), '');
    // Refused by the database.
    await X.page.route(/documents:commit/, r => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ error: { code: 403, message: 'no', status: 'PERMISSION_DENIED' } }) }));
    await addPoint(X.page, '2026-01-01', 1);
    const refused = await press();
    assert.match(refused, /Not saved/);
    assert.doesNotMatch(refused, /Project Saved/);
    await X.page.unroute(/documents:commit/);
    // Offline: kept here, not saved.
    await X.ctx.setOffline(true);
    const offline = await press();
    assert.doesNotMatch(offline, /Project Saved/);
    assert.match(offline, /offline/i);
    await X.ctx.close();
});

// ── Data entry and charts ───────────────────────────────────────────────────

test('F05: a paste checked for one measure is checked again before it goes into another', async () => {
    await make('paste', project('Paste', [], { measures: [measure('m1', 'Wait', [], { unit: 'min' }), measure('m2', 'Compliance', [], { unit: '%', measureType: 'proportion' })] }));
    const X = await visit('paste');
    await X.page.evaluate(() => { window.router('data'); window.switchMeasure('m1'); window.setDataEntryTab('paste'); });
    await X.page.fill('#paste-data', '2026-01-01\t150\n2026-01-08\t50');
    assert.match(await X.page.innerText('#paste-preview'), /Ready to add 2/);
    await X.page.evaluate(() => window.switchMeasure('m2'));
    assert.match(await X.page.innerText('#paste-preview'), /Ready to add 1 /, 'the preview follows the measure');
    assert.match(await X.page.innerText('#paste-preview'), /outside 0–100/);
    // Changed behind the preview's back (another device, say): shown again, not added.
    await X.page.evaluate(async () => { const { state } = await import('/state.js'); state.projectData.measures[1].unit = 'min'; state.projectData.measures[1].measureType = ''; window.submitPastedData(); });
    assert.deepEqual(await appState(X.page, s => s.projectData.measures.map(m => m.chartData.length)), [0, 0]);
    assert.match(await X.page.innerText('#paste-preview'), /Ready to add 2/);
    await X.page.click('#paste-submit');
    assert.deepEqual(await appState(X.page, s => s.projectData.measures.map(m => m.chartData.map(p => p.value))), [[], [150, 50]]);
    await X.ctx.close();
});

test('F06: the charts and the entry notice say when there is no data from before the change', async () => {
    const points = Array.from({ length: 12 }, (_, i) => pt('b' + i, `2026-01-${String(i + 2).padStart(2, '0')}`, 10 + (i % 3), i < 10 ? 'Baseline' : 'PDSA 1'));
    await make('late', project('Late baseline', points, { changeIdeas: [{ id: 'ci', title: 'Idea', pdsaCycles: [{ id: 'c1', title: 'Cycle 1', startDate: '2026-01-01' }] }], pdsa: [{ id: 'c1', title: 'Cycle 1', startDate: '2026-01-01' }] }));
    const X = await visit('late');
    const subtitle = () => X.page.evaluate(() => [].concat(document.getElementById('mainChart').chartInstance.options.plugins.subtitle.text).join(' '));
    await X.page.evaluate(() => window.router('data'));
    await X.page.waitForTimeout(500);
    assert.match(await subtitle(), /10 "Baseline" points.*after the first PDSA cycle started \(no data from before it\)/);
    await X.page.evaluate(() => window.setChartMode('spc'));
    await X.page.waitForTimeout(500);
    assert.doesNotMatch(await subtitle(), /limits frozen on the 10 baseline points/);
    await X.page.evaluate(() => { document.getElementById('chart-date').value = '2026-01-20'; document.getElementById('chart-value').value = '11'; document.getElementById('chart-grade').value = 'Baseline'; window.addDataPoint(); });
    await X.page.waitForTimeout(400);
    assert.doesNotMatch(await said(X.page), /it is not counted in the/);
    assert.match(await said(X.page), /no data from before it/);
    await X.ctx.close();
});

// ── Registration, phone ─────────────────────────────────────────────────────

test('F10: roles that could not be saved at sign-up are not reported as saved, and can be tried again', async () => {
    const X = await open();
    // The app's own code, except that the profile write is refused until allowed.
    await X.page.route('**/app.js', async r => {
        const source = await (await r.fetch()).text(), call = "setDoc(doc(db, 'qipUsers', uid), ";
        assert.equal(source.split(call).length, 2, 'the sign-up write is where this test expects it');
        await r.fulfill({ contentType: 'application/javascript', body: source.replace(call, "(window._letProfileSave ? setDoc : () => Promise.reject(new Error('refused')))(doc(db, 'qipUsers', uid), ") });
    });
    await X.page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    const newEmail = `signup.${stamp}@example.org`;
    await X.page.evaluate(() => { window._howtoAutoShown = true; window.showRegisterScreen(); window.toggleRegRole('trainee'); window.regNextStep(); });
    await X.page.fill('#reg-name', 'Rae Gister');
    await X.page.fill('#reg-email', newEmail);
    await X.page.fill('#reg-password', PASSWORD);
    await X.page.evaluate(() => window.submitRegister());
    await X.page.waitForTimeout(2500);
    const audit = async () => (await (await fetch('http://127.0.0.1:8080/v1/projects/demo-qipassist/databases/(default)/documents/roleAuditLog?pageSize=300', { headers: { Authorization: 'Bearer owner' } })).json()).documents?.filter(d => d.fields.email?.stringValue === newEmail).length || 0;
    assert.doesNotMatch(await X.page.innerText('#toast-container'), /Account created successfully/);
    assert.equal(await audit(), 0, 'no "role added" entry for a role that was not saved');
    assert.match(await X.page.innerText('#confirm-modal'), /account has been created.*roles/s);
    assert.equal(await onTop(X.page, '#confirm-modal-btn'), true);
    // The profile already has a creation date: trying again leaves it alone.
    const id = await appState(X.page, s => s.currentUser.uid);
    assert.equal(await directWrite(X.page, `qipUsers/${id}`, { createdAt: '2020-01-01T00:00:00.000Z' }, true), 'allowed');
    await X.page.evaluate(() => { window._letProfileSave = true; });
    await X.page.click('#confirm-modal-btn');
    await X.page.waitForTimeout(2000);
    const profile = await serverCopy(X.page, `qipUsers/${id}`);
    assert.deepEqual(profile.roles, ['trainee']);
    assert.equal(profile.displayName, 'Rae Gister');
    assert.equal(profile.createdAt, '2020-01-01T00:00:00.000Z');
    assert.equal(await audit(), 1);
    await X.ctx.close();
});

test('F13: on a phone, List View stays the list after an edit or a removal', async () => {
    await make('phone', project('Phone', [], { stakeholders: [{ id: 's1', name: 'Dr One', role: '', x: 80, y: 80 }, { id: 's2', name: 'Dr Two', role: '', x: 20, y: 20 }] }));
    const X = await visit('phone', { viewport: { width: 360, height: 780 } });
    const heading = () => X.page.innerText('#stakeholder-canvas h2');
    await X.page.evaluate(() => window.router('stakeholders'));
    assert.match(await heading(), /Stakeholder List/);
    await X.page.locator('#stakeholder-canvas button', { hasText: 'Matrix View' }).click();
    assert.match(await heading(), /Stakeholder Matrix/);
    await X.page.locator('#stakeholder-canvas button', { hasText: 'List View' }).click();
    await X.page.evaluate(() => window.editStakeholder(0));
    await X.page.fill('#imodal-name', 'Dr One Edited');
    await X.page.click('#input-modal-submit');
    assert.match(await heading(), /Stakeholder List/, 'after an edit');
    await X.page.evaluate(() => window.removeStake(1));
    await X.page.click('#confirm-modal-btn');
    assert.match(await heading(), /Stakeholder List/, 'after a removal');
    await X.ctx.close();
});

// ── Security and privacy ────────────────────────────────────────────────────

test('Sec F3: words from a project file cannot run as code in the "next step" box', async () => {
    const bad = '<img src=x onerror="window._ran=1">';
    const early = { problem_desc: 'p', aim: 'a', outcome_measure: 'o', process_measure: 'p', balance_measure: 'b', hraChecklist: { q3: 'yes' } };
    const base = { teamMembers: [{ id: 't', name: 'A', role: 'Sponsor', grade: '' }], dataPlan: { source: 'EPR', sample: bad, cadence: bad } };
    await make('xss1', project('Coach 1', [], { ...base, checklist: early }));
    await make('xss2', project('Coach 2', [], { ...base, checklist: early, drivers: { primary: ['d'], secondary: [] }, changeIdeas: [{ id: 'ci', title: 'I', pdsaCycles: [{ id: 'c', title: `Tea & <b>cake</b>` }] }], pdsa: [{ id: 'c', title: 'Tea & <b>cake</b>' }] }));
    const X = await visit('xss1');
    await X.page.waitForTimeout(700);
    assert.match(await X.page.innerText('#qi-coach-banner'), /from <img src=x/, 'shown as plain words');
    assert.equal(await X.page.evaluate(() => window._ran), undefined);
    await openIt(X.page, 'xss2');
    assert.match(await X.page.innerText('#qi-coach-banner'), /"Tea & <b>cake<\/b>" has no prediction/, 'and not escaped twice');
    await X.ctx.close();
});

test('Sec F9: a marker colour can only be a colour', async () => {
    await make('markers', project('Markers', [], { chartEvents: [{ id: 'e', date: '2026-01-01', label: 'Bad', color: 'url(https://example.org/track)' }, { id: 'f', date: '2026-01-02', label: 'Good', color: '#ef4444' }] }));
    const X = await visit('markers');
    await X.page.evaluate(() => window.showEventMarkersPanel());
    const styles = await X.page.evaluate(() => [...document.querySelectorAll('#event-markers-list span[style]')].map(s => s.getAttribute('style')));
    assert.deepEqual(styles, ['background:#14b8a6', 'background:#ef4444']);
    await X.ctx.close();
});

test('Sec F5: signing out leaves no trace of the account, and says so if the offline copy could not be removed', async () => {
    await make('leaving', project('Leaving'));
    const X = await visit('leaving');
    // The browser refuses to delete the offline copy for as long as this mark is there.
    await X.page.addInitScript(() => { if (localStorage.getItem('test_blocked')) IDBFactory.prototype.deleteDatabase = () => { throw new Error('blocked'); }; });
    await X.page.evaluate(uid => {
        localStorage.setItem('test_blocked', '1');
        window.switchMeasure('m1');
        localStorage.setItem('rcem_is_supervisor', '1'); localStorage.setItem('rcem_is_qip_lead', '1');
        localStorage.setItem(`qip_offline_lists_${uid}_leaving`, '{}');
        localStorage.setItem('qip_admin_mode', 'own'); localStorage.setItem('qip_banner_seen_data', '1');
        IDBFactory.prototype.deleteDatabase = () => { throw new Error('blocked'); };
    }, uid);
    await X.page.evaluate(() => document.getElementById('logout-btn').click());
    await X.page.waitForTimeout(5500); // it waits for the unsent list, then asks
    await X.page.evaluate(() => { if (!document.getElementById('confirm-modal').classList.contains('hidden')) document.getElementById('confirm-modal-btn').click(); });
    await X.page.waitForFunction(() => !document.getElementById('auth-screen')?.classList.contains('hidden'), null, { timeout: 15000 });
    await X.page.waitForTimeout(2500); // the page reloads itself
    const left = await X.page.evaluate(() => ({ local: Object.keys(localStorage), session: Object.keys(sessionStorage) }));
    assert.deepEqual(left.local.filter(k => /^(rcem_is_|qip_admin_mode|qip_active_measure_|qip_offline_lists_|rcem_qip_ai_key)/.test(k)), []);
    assert.ok(!left.session.includes('qip_place'));
    assert.ok(left.local.includes('qip_banner_seen_data'), 'a harmless "seen it" setting is kept');
    assert.match(await X.page.innerText('#offline-copy-warning'), /still on this computer/);
    // Once nothing is in the way, a reload clears it and the warning goes.
    await X.page.evaluate(() => localStorage.removeItem('test_blocked'));
    await X.page.reload({ waitUntil: 'load' });
    await X.page.waitForTimeout(1500);
    assert.equal(await X.page.locator('#offline-copy-warning').count(), 0);
    await X.ctx.close();
});

test('Sec F11: an administrator address that has not been confirmed gets no Admin view', async () => {
    const adminEmail = fs.readFileSync(new URL('../../app.js', import.meta.url), 'utf8').match(/ADMIN_EMAILS = \['([^']+)'/)[1];
    const id = await mkUser(adminEmail, 'Not Really');
    await fetch(`${AUTH}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: id, emailVerified: false }) });
    const X = await open();
    await signIn(X.page, adminEmail);
    assert.equal(await appState(X.page, s => !!s.isAdminAccount), false);
    assert.equal(await X.page.isVisible('#admin-bar'), false);
    await X.ctx.close();
});
