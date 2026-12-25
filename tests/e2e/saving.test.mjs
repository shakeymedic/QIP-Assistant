// Saving across projects, sign-out and sign-off (25 Dec 2026 recheck): the app
// in a real browser against the Firebase emulators, on a slow connection.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { FS_SDK, appState, directWrite, mkUser, open, serverCopy, signIn, stamp, start, stop } from './harness.mjs';

const tEmail = `saver.${stamp}@example.org`, sEmail = `signer.${stamp}@example.org`;
let uid, T, S;
const pt = (id, date, value) => ({ id, date, value, grade: '', note: '' });
const measure = (id, name, points) => ({ id, name, unit: '', role: 'outcome', chartData: points, chartSettings: { mode: 'run', showMedian: true, title: '', yAxisLabel: '', showAnnotations: true } });
const project = (title, points) => ({ meta: { title, created: '2026-01-01T09:00:00.000Z', updated: '2026-01-01T09:00:00.000Z' }, checklist: { aim: title }, measures: [measure('m1', 'First', points)], chartData: points });
const path = id => `users/${uid}/projects/${id}`;
const make = async (id, data) => assert.equal(await directWrite(T.page, path(id), data), 'allowed');
const values = async id => (await serverCopy(T.page, path(id))).measures[0].chartData.map(p => p.value);
// Asks the app's own state again and again until it is as expected.
const until = async (page, fn, arg) => {
    for (let i = 0; i < 60; i++) { if (await appState(page, fn, arg)) return; await page.waitForTimeout(250); }
    assert.fail('timed out waiting for ' + fn);
};
const openIt = async (page, id) => {
    await page.evaluate(i => window.openProject(i), id);
    await until(page, (s, i) => s.currentProjectId === i && !!s.projectData, id);
};
// A list save is a read and a write inside a transaction; slow both down.
const slow = (page, ms) => page.route(/documents:(commit|batchGet)/, async r => { await new Promise(k => setTimeout(k, ms)); await r.continue().catch(() => {}); });
const addPoint = (page, date, value) => page.evaluate(async ([d, v]) => {
    const { state } = await import('/state.js');
    state.projectData.chartData.push({ id: 'p' + v, date: d, value: v, grade: '', note: '' });
    window.saveData();
}, [date, value]);
const PAGES = ['dashboard', 'checklist', 'charter', 'team', 'stakeholders', 'tools', 'data', 'pdsa', 'gantt', 'surveys', 'green', 'publish', 'full', 'supervisor'];

before(async () => {
    await start();
    uid = await mkUser(tEmail, 'Tina Saver');
    await mkUser(sEmail, 'Sam Signer');
    T = await open();
    await signIn(T.page, tEmail);
});
after(stop);

test('opening a second project while the first is still saving mixes nothing up', async () => {
    await make('mixA', project('Project A', [pt('a1', '2026-01-01', 11)]));
    await make('mixB', project('Project B', [pt('b1', '2026-02-01', 21)]));
    const X = await open();
    await signIn(X.page, tEmail);
    await openIt(X.page, 'mixA');
    await slow(X.page, 1500);
    await addPoint(X.page, '2026-01-08', 12); // being saved
    await addPoint(X.page, '2026-01-15', 13); // waiting behind it
    await openIt(X.page, 'mixB');
    await X.page.waitForTimeout(9000);
    assert.deepEqual(await appState(X.page, s => s.projectData.measures[0].chartData.map(p => p.value)), [21], 'project B shows its own points');
    assert.deepEqual((await values('mixA')).sort(), [11, 12, 13], 'project A keeps both new points and gets none of B\'s');
    await addPoint(X.page, '2026-02-08', 22);
    await X.page.waitForTimeout(5000);
    assert.deepEqual((await values('mixB')).sort(), [21, 22]);
    await X.ctx.close();
});

test('an update that arrives after a project is closed does not open it again', async () => {
    await make('closed', project('Closed project', [pt('c1', '2026-01-01', 1)]));
    const X = await open();
    await signIn(X.page, tEmail);
    await openIt(X.page, 'closed');
    await slow(X.page, 1500);
    await addPoint(X.page, '2026-01-08', 2);
    await directWrite(T.page, path('closed'), { checklist: { ethics: 'From elsewhere' } }, true);
    await X.page.waitForTimeout(800);
    await X.page.evaluate(() => window.returnToProjects());
    await X.page.waitForTimeout(5000);
    assert.equal(await appState(X.page, s => s.projectData === null), true);
    assert.deepEqual((await values('closed')).sort(), [1, 2]);
    await X.ctx.close();
});

test('signing out straight after a change keeps the change', async () => {
    await make('leave', project('Sign out', [pt('l1', '2026-01-01', 1)]));
    const X = await open();
    await signIn(X.page, tEmail);
    await openIt(X.page, 'leave');
    await slow(X.page, 700);
    await X.page.evaluate(() => window.router('checklist'));
    await addPoint(X.page, '2026-01-08', 2);
    await X.page.fill('#check-outcome', 'Typed just before signing out');
    X.page.on('dialog', d => d.accept().catch(() => {}));
    await X.page.evaluate(() => document.getElementById('logout-btn').click());
    await X.page.waitForTimeout(6000);
    const saved = await serverCopy(T.page, path('leave'));
    assert.equal(saved.checklist.outcome_measure, 'Typed just before signing out');
    assert.deepEqual(saved.measures[0].chartData.map(p => p.value), [1, 2]);
    await X.ctx.close();
});

test('offline, an Undo is not reported as saved', async () => {
    await make('undo', project('Undo offline', [pt('u1', '2026-01-01', 1)]));
    const X = await open();
    await signIn(X.page, tEmail);
    await openIt(X.page, 'undo');
    await addPoint(X.page, '2026-01-08', 2);
    await X.page.waitForTimeout(2500);
    await X.ctx.setOffline(true);
    await X.page.evaluate(() => window.undo());
    await X.page.waitForTimeout(1500);
    assert.equal(await X.page.evaluate(() => window._saveStatusKind), 'offline');
    await X.ctx.setOffline(false);
    await X.page.waitForTimeout(6000);
    assert.deepEqual(await values('undo'), [1], 'the undo is sent on reconnecting');
    await X.ctx.close();
});

test('looking at another measure, or at every page, does not count as a change after sign-off', async () => {
    // An old project: points and team without ids, a charter never carried over.
    const old = (date, value) => ({ date, value, grade: '', note: '' });
    const data = project('Two measures', [old('2026-01-01', 1), old('2026-01-08', 2)]);
    data.measures.push(measure('m2', 'Second', [old('2026-03-01', 9)]));
    data.charter = { team: [{ name: 'Ann Other', role: 'Nurse' }], milestones: ['Start Out', 'Define & Scope', 'Measure & Understand', 'Design & Plan', 'Pilot & Implement', 'Sustain & Share'].map(phase => ({ phase, targetDate: '2026-05-01' })) };
    data.supervisors = [{ email: sEmail, addedAt: '2026-01-01' }];
    await make('signed', data);
    assert.equal(await directWrite(T.page, `supervisorInvites/${sEmail}/invites/${uid}_signed`, { email: sEmail, ownerUid: uid, projectId: 'signed', projectTitle: 'Two measures', traineeName: 'Tina Saver', traineeEmail: tEmail, addedAt: '2026-01-01' }), 'allowed');
    S = await open();
    await signIn(S.page, sEmail);
    await until(S.page, s => (s.supervisorProjects || []).length === 1);
    await S.page.evaluate(() => window.reviewSupervisedProject(0));
    await S.page.waitForSelector('#sup-name');
    await S.page.evaluate(async pages => {
        for (const p of pages) if (document.getElementById('view-' + p)) { window.router(p); await new Promise(r => setTimeout(r, 150)); }
        window.switchMeasure('m2');
        window.router('supervisor');
    }, PAGES);
    await S.page.fill('#sup-name', 'Dr Sam Signer');
    await S.page.evaluate(() => window.signOffProject());
    await S.page.click('#confirm-modal-btn');
    await S.page.waitForFunction(() => /Signed off by/.test(document.getElementById('slo11-signoff')?.innerText || ''), null, { timeout: 15000 });
    const note = page => page.innerText('#slo11-signoff [data-signoff-trust]');
    await openIt(T.page, 'signed');
    await T.page.evaluate(() => window.router('supervisor'));
    assert.match(await note(T.page), /No changes since sign-off/, 'as first opened by the trainee');
    await T.page.evaluate(async pages => {
        for (const p of pages) if (document.getElementById('view-' + p)) { window.router(p); await new Promise(r => setTimeout(r, 150)); }
        window.switchMeasure('m2'); window.router('data'); window.switchMeasure('m1'); window.router('data'); window.switchMeasure('m2');
        window.router('supervisor');
    }, PAGES);
    assert.match(await note(T.page), /No changes since sign-off/, 'after looking at every page and both measures');
    await T.page.evaluate(() => window.saveChecklistField('aim', 'A different aim'));
    await T.page.evaluate(() => window.router('supervisor'));
    assert.match(await note(T.page), /Project changed since sign-off/, 'a real change still shows');
    await S.ctx.close();
});

test('"Delete my account" stops, with the sign-in kept, if an invite cannot be removed', async () => {
    const email = `stuck.${stamp}@example.org`, id = await mkUser(email, 'Stu Stuck');
    const X = await open();
    // The app's own invites.js, except that removing an invite is refused.
    await X.page.route('**/invites.js', async r => {
        const body = (await (await r.fetch()).text()).replace("await deleteDoc(", "if (!window._letInvitesGo) throw new Error('refused'); await deleteDoc(");
        await r.fulfill({ contentType: 'application/javascript', body });
    });
    await signIn(X.page, email);
    const data = project('Stuck', []); data.supervisors = [{ email: sEmail }, { email: 'not/an@address' }];
    assert.equal(await directWrite(X.page, `users/${id}/projects/stuck`, data), 'allowed');
    const go = async () => {
        await X.page.evaluate(() => window.deleteMyAccount());
        await X.page.click('#confirm-modal-btn');
        await X.page.fill('#imodal-confirm', 'DELETE');
        await X.page.click('#input-modal-submit');
    };
    const toast = re => X.page.waitForFunction(r => [...document.querySelectorAll('#toast-container > div')].some(t => new RegExp(r).test(t.innerText)), re, { timeout: 20000 });
    await go();
    await toast('Something went wrong part way');
    assert.ok(await serverCopy(X.page, `users/${id}/projects/stuck`), 'the project, which lists the invite, is kept');
    assert.ok(await appState(X.page, s => !!s.currentUser), 'still signed in, so it can be tried again');
    await X.page.evaluate(() => { window._letInvitesGo = true; });
    await go();
    await toast('account has been deleted');
    await X.ctx.close();
});

test('offline, creating a project says why it cannot, keeps the title and makes no duplicate', async () => {
    const X = await open();
    await signIn(X.page, tEmail);
    await X.ctx.setOffline(true);
    await X.page.evaluate(() => window.createNewProject());
    await X.page.fill('#new-project-title', 'Made offline');
    await X.page.click('#new-project-submit');
    assert.match(await X.page.innerText('#toast-container'), /You are offline, so a new project cannot be created yet/);
    assert.equal(await X.page.inputValue('#new-project-title'), 'Made offline');
    await X.ctx.setOffline(false);
    await X.page.click('#new-project-submit');
    await until(X.page, s => s.projectData?.meta?.title === 'Made offline');
    await X.ctx.close();
});
