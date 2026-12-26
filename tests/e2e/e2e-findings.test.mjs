// The faults found by the 26 Dec 2026 exploratory end-to-end run, each
// reproduced in a real browser against the Firebase emulators. Finding numbers
// are those in docs/perplexity-e2e-findings.md. E04, E06 and E07 (reading
// pasted columns) are in tests/unit/import-and-baseline.test.mjs.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { BASE, appState, directWrite, mkUser, open, serverCopy, signIn, stamp, start, stop } from './harness.mjs';

const email = `found.${stamp}@example.org`;
let uid, T;
const measure = points => ({ id: 'm1', name: 'Wait', unit: 'min', role: 'outcome', chartData: points, chartSettings: { mode: 'run', showMedian: true, title: '', yAxisLabel: '', showAnnotations: true } });
const project = (title, points = [], more = {}) => ({ meta: { title, created: '2026-01-01T09:00:00.000Z', updated: '2026-01-01T09:00:00.000Z' }, checklist: { aim: title }, measures: [measure(points)], chartData: points, ...more });
const path = id => `users/${uid}/projects/${id}`;
const make = async (id, data) => assert.equal(await directWrite(T.page, path(id), data), 'allowed');
const saved = id => serverCopy(T.page, path(id));
const until = async (page, fn, arg) => {
    for (let i = 0; i < 60; i++) { if (await appState(page, fn, arg)) return; await page.waitForTimeout(250); }
    assert.fail('timed out waiting for ' + fn);
};
const openIt = async (page, id) => {
    await page.evaluate(i => window.openProject(i), id);
    await until(page, (s, i) => s.currentProjectId === i && !!s.projectData, id);
    await page.waitForTimeout(300);
};
// Every message the app shows is kept in window._said.
const listen = page => page.evaluate(() => {
    window._said = [];
    new MutationObserver(list => list.forEach(m => m.addedNodes.forEach(n => window._said.push(n.innerText || n.textContent || '')))).observe(document.getElementById('toast-container'), { childList: true });
});
const said = page => page.evaluate(() => window._said.join('\n'));
const visit = async id => {
    const X = await open();
    await signIn(X.page, email);
    await listen(X.page);
    await openIt(X.page, id);
    return X;
};
const today = page => page.evaluate(async () => (await import('/project-metrics.js')).todayLocalIso());

before(async () => {
    await start();
    uid = await mkUser(email, 'Finn Found');
    T = await open();
    await signIn(T.page, email);
});
after(stop);

test('E01: an unfinished data point does not follow the person into another project', async () => {
    await make('draftA', project('Draft A', [{ id: 'a1', date: '2026-01-01', value: 5, grade: 'Baseline', note: '' }]));
    await make('draftB', project('Draft B'));
    const X = await visit('draftA');
    const box = id => X.page.inputValue('#' + id);
    // Filled in, never added: the dashboard's quick add, one point, and a paste.
    await X.page.fill('#quick-add-date', '2026-02-03');
    await X.page.fill('#quick-add-value', '56');
    await X.page.selectOption('#quick-add-phase', 'PDSA 2');
    await X.page.evaluate(() => window.router('data'));
    await X.page.fill('#chart-date', '2026-02-02');
    await X.page.fill('#chart-value', '57');
    await X.page.fill('#chart-grade', 'A phase');
    await X.page.fill('#chart-note', 'Project A only');
    await X.page.click('#entry-tab-paste');
    await X.page.fill('#paste-data', '2026-02-02,58');
    assert.match(await X.page.innerText('#paste-preview'), /Ready to add 1 point/);
    // Looking at another page of the same project keeps it.
    await X.page.evaluate(() => { window.router('checklist'); window.router('data'); });
    assert.deepEqual([await box('chart-value'), await box('chart-note'), await box('paste-data')], ['57', 'Project A only', '2026-02-02,58']);

    await X.page.evaluate(() => window.returnToProjects());
    await openIt(X.page, 'draftB');
    assert.equal(await box('quick-add-value'), '', 'the dashboard box is empty');
    assert.equal(await box('quick-add-phase'), 'Baseline');
    assert.notEqual(await box('quick-add-date'), '2026-02-03');
    await X.page.evaluate(() => window.router('data'));
    assert.deepEqual([await box('chart-date'), await box('chart-value'), await box('chart-grade'), await box('chart-note'), await box('paste-data')], [await today(X.page), '', '', '', ''], 'the Data page starts afresh');
    assert.equal(await X.page.innerText('#paste-preview'), '');
    assert.equal(await X.page.isDisabled('#paste-submit'), true);
    await X.page.click('#entry-tab-single');
    await X.page.locator('#entry-panel-single button', { hasText: 'Add point' }).click();
    await X.page.evaluate(() => { window.submitPastedData(); window.quickAddDataPoint(); });
    await X.page.waitForTimeout(2500);
    assert.deepEqual((await saved('draftB')).measures[0].chartData, [], 'nothing from A is saved in B');
    assert.deepEqual((await saved('draftA')).measures[0].chartData.map(p => p.value), [5]);
    await X.ctx.close();
});

test('E02: a survey file with only blank rows leaves the answers already there', async () => {
    const answers = [{ Question: 'Yes', Comment: 'Example, one' }, { Question: 'No', Comment: 'Example' }];
    await make('survey', project('Survey', [], { surveys: [{ id: 's1', title: 'Staff', questions: ['Question', 'Comment'], responses: answers, summary: '' }] }));
    const X = await visit('survey');
    await X.page.evaluate(() => window.router('surveys'));
    const upload = async text => {
        await X.page.evaluate(() => { window._said = []; });
        await X.page.locator('#view-surveys input[type=file]').first().setInputFiles({ name: 'sample.csv', mimeType: 'text/csv', buffer: Buffer.from(text) });
        await X.page.waitForFunction(() => window._said.length > 0);
        await X.page.waitForTimeout(2000);
        return said(X.page);
    };
    for (const blank of ['Question,Comment\n,\n,\n,', 'Question,Comment\r\n , \r\n"",""\r\n']) {
        const message = await upload(blank);
        assert.doesNotMatch(message, /Imported/);
        assert.match(message, /at least one data row/);
        assert.deepEqual(await appState(X.page, s => s.projectData.surveys[0].responses), answers, 'on screen');
        assert.deepEqual((await saved('survey')).surveys[0].responses, answers, 'in the database');
    }
    // Blank rows among real ones are left out; a part-filled row is kept, and so are quotes.
    assert.match(await upload('Question,Comment\n,\nMaybe,""\n,\n,"Said ""only a comment"", twice"\n,'), /Imported 2 responses/);
    assert.deepEqual((await saved('survey')).surveys[0].responses, [{ Question: 'Maybe', Comment: '' }, { Question: '', Comment: 'Said "only a comment", twice' }]);
    await X.ctx.close();
});

test('E03: a number too big to store is refused wherever it is typed or pasted', async () => {
    await make('huge', project('Huge', [{ id: 'h1', date: '2026-01-01', value: 5, grade: '', note: '' }]));
    const X = await visit('huge');
    const points = () => appState(X.page, s => s.projectData.chartData.map(p => p.value));
    await X.page.evaluate(() => window.router('data'));
    await X.page.fill('#chart-date', '2026-06-10');
    await X.page.fill('#chart-value', '1e309');
    await X.page.locator('#entry-panel-single button', { hasText: 'Add point' }).click();
    assert.deepEqual(await points(), [5], 'one point');
    assert.match(await said(X.page), /Please enter a number for the value/);
    assert.equal(await X.page.inputValue('#chart-value'), '1e309', 'left there to correct');
    await X.page.click('#entry-tab-paste');
    await X.page.fill('#paste-data', 'Date,Value\n05/05/2026,1e309');
    assert.match(await X.page.innerText('#paste-preview'), /Nothing new to add yet[\s\S]*Line 2: couldn't read the value "1e309"/);
    assert.equal(await X.page.isDisabled('#paste-submit'), true);
    // Changing a point that is already there.
    await X.page.evaluate(() => window.editDataPoint('h1'));
    await X.page.fill('#data-history .edit-value', '1e309');
    await X.page.click('#data-history [data-action="save"]');
    assert.deepEqual(await points(), [5], 'an edit');
    await X.ctx.close();
});

test('E05: a read-only review does not offer New Survey or claim to have added one', async () => {
    const X = await open();
    await X.page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await X.page.evaluate(() => { window._howtoAutoShown = true; });
    await X.page.waitForFunction(() => typeof document.querySelector('#demo-auth-btn').onclick === 'function');
    await X.page.click('#demo-auth-btn');
    await listen(X.page);
    const button = X.page.locator('#view-surveys [onclick^="window.addSurvey("]');
    const count = () => X.page.locator('#view-surveys [aria-label="Survey title"]').count();
    for (const [home, view] of [['supervisor', 'viewSupervisedProjectReadOnly'], ['lead', 'viewLeadProject']]) {
        await X.page.click(`#sidebar-${home}-home`);
        await X.page.locator(`[onclick^="window.${view}("]`).first().click();
        await X.page.waitForSelector('#readonly-indicator', { state: 'visible' });
        await X.page.evaluate(() => { window._said = []; window.router('surveys'); });
        assert.ok(await button.count() > 0);
        for (const b of await button.all()) assert.equal(await b.isVisible(), false, `${home}: the button is not offered`);
        const before = await count();
        await X.page.evaluate(() => window.addSurvey());
        assert.equal(await count(), before);
        assert.doesNotMatch(await said(X.page), /New survey added/, home);
        await X.page.click('#readonly-indicator-exit');
    }
    // In the person's own project it is there and works.
    await make('own', project('Own'));
    const Y = await visit('own');
    await Y.page.evaluate(() => window.router('surveys'));
    await Y.page.locator('#view-surveys button', { hasText: 'New Survey' }).click();
    assert.match(await said(Y.page), /New survey added/);
    assert.equal(await appState(Y.page, s => s.projectData.surveys.length), 1);
    await Y.ctx.close();
    await X.ctx.close();
});
