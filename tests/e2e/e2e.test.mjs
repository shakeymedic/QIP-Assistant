// The app in a real browser against the Firebase emulators (never the live
// database): a trainee makes a project, a supervisor reviews and signs it off,
// a signed-out visitor opens the share link, access is removed, and a project
// deleted on another device closes with a message. Run by the "Browser tests"
// check on every pull request, or locally with:  npm test  (in tests/e2e).
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const PORT = 5173, BASE = `http://127.0.0.1:${PORT}`;
const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
const FS_SDK = 'https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js';
const PASSWORD = 'Test-only-' + Math.random().toString(36).slice(2);

// config.js is swapped for one that points at the emulators.
const EMU_CONFIG = `
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js";
import { getAuth, connectAuthEmulator } from "https://www.gstatic.com/firebasejs/10.13.0/firebase-auth.js";
import { initializeFirestore, connectFirestoreEmulator, memoryLocalCache } from "${FS_SDK}";
const app = initializeApp({ apiKey: "fake-key", authDomain: "demo-qipassist.firebaseapp.com", projectId: "demo-qipassist" });
const auth = getAuth(app); connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
const db = initializeFirestore(app, { localCache: memoryLocalCache() }); connectFirestoreEmulator(db, "127.0.0.1", 8080);
export function getFirebaseStatus() { return { app: true, auth: true, db: true, config: { projectId: 'demo-qipassist', authDomain: 'x' } }; }
export { auth, db };
window.__db = db;
`;
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png' };

let server, browser;
const stamp = Date.now().toString(36);
const tEmail = `trainee.${stamp}@example.org`, sEmail = `supervisor.${stamp}@example.org`;
let tUid, T, S, pid;

async function mkUser(email, displayName) {
    const post = (p, body, headers = {}) => fetch(`${AUTH}/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(r => r.json());
    const j = await post('accounts:signUp?key=fake-key', { email, password: PASSWORD, displayName, returnSecureToken: true });
    assert.ok(j.localId, 'test account created in the Auth emulator');
    await post('accounts:update', { localId: j.localId, emailVerified: true }, { Authorization: 'Bearer owner' });
    return j.localId;
}

async function open(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block', ...opts });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('page error: ' + e.message));
    await page.route('**/config.js', r => r.fulfill({ contentType: 'application/javascript', body: EMU_CONFIG }));
    return { ctx, page, errors };
}
const appState = (page, fn, arg) => page.evaluate(async ([src, a]) => (new Function('s', 'a', 'return (' + src + ')(s, a)'))((await import('/state.js')).state, a), [fn.toString(), arg]);
const lastToast = page => page.evaluate(() => [...document.querySelectorAll('#toast-container > div')].map(t => t.innerText.trim()).pop() || '');
const visibleView = page => page.evaluate(() => document.querySelector('.view-section:not(.hidden)')?.id || '');

async function signIn(page, email) {
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await page.evaluate(() => { window._howtoAutoShown = true; }); // the first-visit guide can open late and cover the page
    await page.fill('#email', email);
    await page.fill('#password', PASSWORD);
    await page.click('#auth-form button[type="submit"]');
    await page.waitForFunction(async () => !!(await import('/state.js')).state.currentUser, null, { timeout: 20000 });
    await page.waitForTimeout(1500);
    await page.evaluate(() => window.closeHowTo && window.closeHowTo());
}
// A write straight to the database, as a hand-made request would make it.
const directWrite = (page, docPath, data, merge) => page.evaluate(async ([sdk, p, d, m]) => {
    const f = await import(sdk);
    try { await f.setDoc(f.doc(window.__db, p), d, m ? { merge: true } : undefined); return 'allowed'; } catch (e) { return e.code; }
}, [FS_SDK, docPath, data, merge]);
const serverCopy = (page, docPath) => page.evaluate(async ([sdk, p]) => {
    const f = await import(sdk); const s = await f.getDocFromServer(f.doc(window.__db, p)); return s.exists() ? s.data() : null;
}, [FS_SDK, docPath]);

before(async () => {
    server = http.createServer((req, res) => {
        const rel = decodeURIComponent(new URL(req.url, BASE).pathname).replace(/^\/+/, '') || 'index.html';
        const file = path.join(ROOT, rel);
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    await new Promise(r => server.listen(PORT, '127.0.0.1', r));
    browser = await chromium.launch();
    tUid = await mkUser(tEmail, 'Tina Trainee');
    await mkUser(sEmail, 'Sam Supervisor');
});
after(async () => { await browser?.close(); server?.close(); });

test('a new account is asked to name a project, and is not shown a guide that leads nowhere', async () => {
    const N = await open();
    const email = `new.${stamp}@example.org`;
    await mkUser(email, 'Nadia New');
    await N.page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await N.page.fill('#email', email);
    await N.page.fill('#password', PASSWORD);
    await N.page.click('#auth-form button[type="submit"]');
    await N.page.waitForSelector('text=Name your first project', { timeout: 20000 });
    await N.page.waitForTimeout(2500);
    assert.equal(await N.page.isVisible('#howto-modal'), false);
    await N.page.click('text=Read the eight steps first');
    assert.equal(await visibleView(N.page), 'view-intro', 'the first-QIP page opens without a project');
    await N.page.evaluate(() => window.howtoNav('checklist'));
    assert.equal(await N.page.isVisible('#new-project-modal'), true, 'a guide card offers to create one');
    await N.page.fill('#new-project-title', 'Pain scores');
    await N.page.click('#new-project-submit');
    await N.page.waitForSelector('#onboarding-modal:not(.hidden)', { timeout: 20000 });
    for (let i = 0; i < 6; i++) await N.page.click('#btn-onboarding-next');
    assert.match(await lastToast(N.page), /Nothing filled in yet/);
    await N.page.evaluate(async () => { (await import('/state.js')).state.projectData.checklist.problem_desc = 'Pain is not scored'; window.router('dashboard'); });
    await N.page.click('text=Or carry on with the set-up wizard');
    assert.match(await N.page.innerText('#onboarding-content'), /Sponsor and registration/, 'carries on at the first gap');
    await N.page.evaluate(() => window.closeOnboarding());
    await N.page.evaluate(() => window.router('checklist'));
    assert.equal(await N.page.isVisible('#check-learning'), false, 'later sections start folded');
    await N.page.evaluate(() => window.goToField('checklist', 'check-learning'));
    await N.page.waitForTimeout(400);
    assert.equal(await N.page.isVisible('#check-learning'), true, 'and open when needed');
    await N.page.evaluate(() => { window.router('tools'); window.addDriver('primary'); });
    await N.page.waitForTimeout(300);
    await N.page.keyboard.type('Pain not scored');
    await N.page.keyboard.press('Tab');
    assert.deepEqual(await appState(N.page, s => s.projectData.drivers.primary), ['Pain not scored']);
    assert.deepEqual(N.errors, []);
    await N.ctx.close();
});

test('a trainee creates a project and what they type is saved', async () => {
    T = await open();
    await signIn(T.page, tEmail);
    await T.page.evaluate(() => window.createNewProject());
    await T.page.fill('#new-project-title', 'Browser test sepsis project');
    await T.page.click('#new-project-submit');
    await T.page.waitForFunction(async () => !!(await import('/state.js')).state.projectData, null, { timeout: 20000 });
    await T.page.waitForTimeout(1500);
    await T.page.keyboard.press('Escape');
    pid = await appState(T.page, s => s.currentProjectId);
    assert.ok(pid, 'the new project has an id');
    await T.page.evaluate(() => { document.querySelectorAll('.driver-popover, .driver-overlay').forEach(x => x.remove()); window.router('checklist'); });
    await T.page.fill('#check-aim', 'To increase to 90% by June 2027.');
    await T.page.locator('#check-aim').blur();
    await T.page.waitForTimeout(3000);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.aim, 'To increase to 90% by June 2027.');
    assert.equal(saved.meta.title, 'Browser test sepsis project');
});

test('text is saved while it is being typed, without leaving the box', async () => {
    await T.page.evaluate(() => { window.closeOnboarding(); window.router('checklist'); });
    await T.page.click('#check-problem');
    await T.page.keyboard.type('Typed and never left the box.');
    assert.match(await T.page.evaluate(() => document.getElementById('save-status').innerText), /Saving/, 'the status says a save is waiting');
    await T.page.waitForTimeout(5000);
    assert.equal(await T.page.evaluate(() => document.activeElement.id), 'check-problem', 'the cursor is still in the box');
    let saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.problem_desc, 'Typed and never left the box.');
    assert.match(await T.page.evaluate(() => document.getElementById('save-status').innerText), /Saved/);
    // Typing goes on in the same box and is saved again.
    await T.page.keyboard.type(' More.');
    await T.page.waitForTimeout(5000);
    saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.problem_desc, 'Typed and never left the box. More.');
    assert.equal(await T.page.evaluate(() => document.getElementById('check-problem').value), 'Typed and never left the box. More.');
});

test('text being typed is saved at once when the page is hidden', async () => {
    await T.page.click('#check-context');
    await T.page.keyboard.type('Phone locked mid-sentence');
    await T.page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
        document.dispatchEvent(new Event('visibilitychange'));
        delete document.visibilityState;
    });
    await T.page.waitForTimeout(1200);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.problem_context, 'Phone locked mid-sentence');
    await T.page.locator('#check-context').blur();
});

test('the save status shows on a phone-sized screen', async () => {
    await T.page.setViewportSize({ width: 390, height: 844 });
    const shown = await T.page.evaluate(() => { const r = document.getElementById('save-status').getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.right <= window.innerWidth; });
    await T.page.setViewportSize({ width: 1366, height: 900 });
    assert.equal(shown, true);
});

test('closing the set-up wizard keeps the step being typed', async () => {
    await T.page.evaluate(() => window.startOnboarding(2));
    await T.page.fill('#onboarding-problem', 'Wizard text typed, then closed with Escape.');
    await T.page.keyboard.press('Escape');
    await T.page.waitForTimeout(2500);
    assert.equal(await T.page.evaluate(() => document.getElementById('onboarding-modal').classList.contains('hidden')), true);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.problem_desc, 'Wizard text typed, then closed with Escape.');
});

test('offline, a quick-added data point shows at once and is not doubled', async () => {
    await T.page.evaluate(() => window.router('dashboard'));
    await T.ctx.setOffline(true);
    await T.page.fill('#quick-add-value', '42');
    await T.page.evaluate(() => { window.quickAddDataPoint(); });
    await T.page.waitForTimeout(800);
    assert.equal(await T.page.evaluate(() => document.getElementById('quick-add-value').value), '', 'the value box is cleared');
    assert.equal(await appState(T.page, s => s.projectData.chartData.length), 1);
    assert.match(await lastToast(T.page), /Added 42/);
    assert.match(await T.page.evaluate(() => document.getElementById('save-status').getAttribute('aria-label')), /offline/i);
    await T.ctx.setOffline(false);
    await T.page.waitForTimeout(4000);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.chartData.length, 1, 'the point reaches the database on reconnecting');
});

test('a repeated point is questioned before it is added', async () => {
    await T.page.evaluate(() => window.router('dashboard'));
    await T.page.fill('#quick-add-value', '42');
    await T.page.evaluate(() => { window.quickAddDataPoint(); });
    await T.page.waitForSelector('#confirm-modal:not(.hidden)');
    assert.match(await T.page.innerText('#confirm-modal'), /already have a point of 42/);
    await T.page.keyboard.press('Escape');
    assert.equal(await appState(T.page, s => s.projectData.chartData.length), 1);
    await T.page.fill('#quick-add-value', '');
});

test('two devices editing different PDSA cycles at once both keep their work', async () => {
    await T.page.evaluate(async () => {
        const { state } = await import('/state.js');
        state.projectData.changeIdeas = [{ id: 'ci-1', title: 'Prompt', description: '', driverLink: '', status: 'active',
            pdsaCycles: ['a', 'b', 'c'].map(id => ({ id, title: 'Cycle ' + id, plan: '', do: '', study: '', act: '', status: 'planning' })) }];
        await window.saveData();
    });
    const P = await open();
    await signIn(P.page, tEmail);
    await P.page.evaluate(id => window.openProject(id), pid);
    await P.page.waitForFunction(async () => ((await import('/state.js')).state.projectData?.changeIdeas || []).length === 1, null, { timeout: 20000 });
    await T.page.evaluate(() => { window.router('pdsa'); document.querySelectorAll('#pdsa-container [id^="cycle-body-"], #pdsa-container [id^="ci-body-"]').forEach(x => x.classList.remove('hidden')); });
    const box = T.page.locator('textarea[onchange*="updateCycleInIdea(0"][onchange*="\'study\'"]').first();
    await box.click();
    await T.page.keyboard.type('Laptop study');
    await P.page.evaluate(async () => { window.updateCycleInIdea(0, 2, 'study', 'Phone study'); });
    await T.page.waitForTimeout(1200);
    await box.blur();
    await T.page.waitForTimeout(3000);
    const studies = d => d.changeIdeas[0].pdsaCycles.map(c => c.study);
    assert.deepEqual(studies(await serverCopy(T.page, `users/${tUid}/projects/${pid}`)), ['Laptop study', '', 'Phone study']);
    assert.deepEqual(studies({ changeIdeas: await appState(T.page, s => s.projectData.changeIdeas) }), ['Laptop study', '', 'Phone study'], 'the laptop screen shows both');
    assert.deepEqual(studies({ changeIdeas: await appState(P.page, s => s.projectData.changeIdeas) }), ['Laptop study', '', 'Phone study'], 'and so does the phone');
    assert.deepEqual(P.errors, []);
    await P.ctx.close();
});

test('a data point added offline and one added on another device are both kept (lists are merged)', async () => {
    const P = await open();
    await signIn(P.page, tEmail);
    await P.page.evaluate(id => window.openProject(id), pid);
    await P.page.waitForFunction(async () => !!(await import('/state.js')).state.projectData, null, { timeout: 20000 });
    await P.page.waitForTimeout(800);
    const add = (page, date, value) => page.evaluate(async ([dt, v]) => {
        const { state } = await import('/state.js');
        state.projectData.chartData.push({ id: 'p' + dt, date: dt, value: v, grade: '', note: '' });
        window.saveData();          // not awaited: an offline write never settles
        await new Promise(r => setTimeout(r, 300));
    }, [date, value]);
    await T.ctx.setOffline(true);
    await T.page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await add(T.page, '2026-03-02', 11);                       // laptop, offline
    await add(P.page, '2026-03-09', 12);                       // phone, online
    await P.page.waitForTimeout(1500);
    await T.ctx.setOffline(false);
    await T.page.evaluate(() => window.dispatchEvent(new Event('online')));
    await T.page.waitForTimeout(5000);
    const pts = d => (d.measures || [])[0].chartData.filter(p => p.date.startsWith('2026-03')).map(p => p.date + ':' + p.value).sort();
    assert.deepEqual(pts(await serverCopy(T.page, `users/${tUid}/projects/${pid}`)), ['2026-03-02:11', '2026-03-09:12'], 'both points are in the database');
    assert.deepEqual(pts(await appState(T.page, s => s.projectData)), ['2026-03-02:11', '2026-03-09:12'], 'and on the laptop');
    // Two devices adding at the same moment, online.
    await Promise.all([add(T.page, '2026-03-16', 20), add(P.page, '2026-03-23', 21)]);
    await T.page.waitForTimeout(3000);
    assert.deepEqual(pts(await serverCopy(T.page, `users/${tUid}/projects/${pid}`)), ['2026-03-02:11', '2026-03-09:12', '2026-03-16:20', '2026-03-23:21']);
    // Tidy up for the later tests.
    await T.page.evaluate(async () => {
        const { state } = await import('/state.js');
        state.projectData.measures[0].chartData = state.projectData.measures[0].chartData.filter(p => !p.date.startsWith('2026-03'));
        state.projectData.chartData = state.projectData.measures[0].chartData;
        await window.saveData();
    });
    await T.page.waitForTimeout(1500);
    // A transaction that lost the race is refused by the database and retried.
    assert.deepEqual(P.errors.filter(e => !/Failed to load resource/.test(e)), []);
    await P.ctx.close();
});

test('script hidden in FMEA scores or a project date does not run', async () => {
    await T.page.evaluate(async () => {
        const { state } = await import('/state.js');
        window.__pwned = 0;
        state.projectData.fmea = [{ id: 'f1', step: 'Triage', failure: 'Missed', effect: '', cause: '', controls: '',
            likelihood: '"><img src=x onerror="window.__pwned=1">', severity: 9, detectability: 'x' }];
        state.projectData.meta = { ...(state.projectData.meta || {}), created: '<img src=x onerror="window.__pwned=2">' };
        await window.saveData();
    });
    await T.page.reload();
    await T.page.waitForFunction(async () => !!(await import('/state.js')).state.projectData, null, { timeout: 20000 });
    await T.page.evaluate(() => { window.__pwned = 0; try { window.router('tools'); } catch (e) {} });
    await T.page.waitForTimeout(800);
    const fm = await appState(T.page, s => s.projectData.fmea[0]);
    assert.equal(fm.likelihood, 1); assert.equal(fm.severity, 5); assert.equal(fm.detectability, 1);
    assert.equal(await T.page.evaluate(() => window.__pwned), 0);
    await T.page.evaluate(async () => { const { state } = await import('/state.js'); state.projectData.fmea = []; await window.saveData(); });
});

test('Back goes to the previous page and shuts dialogs, and a refresh reopens the project', async () => {
    await T.page.evaluate(() => { window.router('dashboard'); window.router('data'); window.router('team'); });
    await T.page.goBack();
    assert.equal(await visibleView(T.page), 'view-data');
    await T.page.evaluate(() => window.openGlobalSettings());
    await T.page.waitForTimeout(300);
    await T.page.goBack();
    await T.page.waitForTimeout(300);
    assert.equal(await visibleView(T.page), 'view-data', 'Back with a dialog open stays on the page');
    assert.equal(await T.page.evaluate(() => document.getElementById('global-settings-modal')?.classList.contains('hidden') ?? 'no such dialog'), true);
    await T.page.reload({ waitUntil: 'load' });
    await T.page.waitForFunction(async () => !!(await import('/state.js')).state.projectData, null, { timeout: 20000 });
    await T.page.waitForTimeout(500);
    assert.equal(await appState(T.page, s => s.currentProjectId), pid);
    assert.equal(await visibleView(T.page), 'view-data');
    assert.equal(await T.page.evaluate(() => document.getElementById('howto-modal')?.classList.contains('hidden') ?? true), true, 'the Quick Guide does not cover it');
});

test('the trainee adds a supervisor and switches the share link on', async () => {
    await T.page.evaluate(() => window.openGlobalSettings());
    await T.page.fill('#settings-supervisor-email', sEmail.toUpperCase());
    await T.page.evaluate(() => window.addSupervisorFromSettings());
    await T.page.waitForTimeout(1500);
    await T.page.evaluate(() => window.setShareLinkOn(true));
    await T.page.waitForTimeout(2000);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.supervisors.length, 1);
    assert.equal(saved.supervisors[0].email, sEmail);
    assert.equal(saved.sharing.linkOff, false);
    // The link itself can be seen and copied.
    await T.page.evaluate(() => window.closeGlobalSettings && window.closeGlobalSettings());
    await T.page.evaluate(() => window.router('supervisor'));
    await T.page.waitForSelector('#share-link-url');
    assert.equal(await T.page.inputValue('#share-link-url'), `${BASE}/index.html?share=${pid}&uid=${tUid}`);
    assert.match(await T.page.innerText('#slo11-signoff'), new RegExp('Waiting for ' + sEmail.replace(/\./g, '\\.')));
});

test('the trainee asks for a review, can withdraw it, and the supervisor sees it', async () => {
    const saved = async () => (await serverCopy(T.page, `users/${tUid}/projects/${pid}`)).reviewRequest;
    const box = () => T.page.innerText('#review-request');
    await T.page.evaluate(() => { document.getElementById('global-settings-modal').classList.add('hidden'); window.router('supervisor'); });
    // Nothing is claimed offline.
    await T.ctx.setOffline(true);
    await T.page.fill('#review-note', 'Is my aim specific enough?');
    await T.page.click('#review-ask-btn');
    await T.page.waitForTimeout(500);
    assert.match(await lastToast(T.page), /offline, so nothing was sent/);
    await T.ctx.setOffline(false);
    await T.page.waitForTimeout(1500);
    assert.equal(await saved(), undefined);
    await T.page.click('#review-ask-btn');
    await T.page.waitForFunction(() => /You asked for a review on/.test(document.getElementById('review-request')?.innerText || ''));
    assert.equal((await saved()).note, 'Is my aim specific enough?');
    const mail = await T.page.getAttribute('#review-request a', 'href');
    assert.ok(mail.startsWith('mailto:' + encodeURIComponent(sEmail) + '?subject='), 'an email to the supervisor is offered');
    // Undo is for the work, not for the request.
    await T.page.evaluate(async () => { document.activeElement?.blur(); (await import('/state.js')).state.projectData.checklist.learning_points = 'x'; await window.saveData(); window.undo(); });
    await T.page.waitForTimeout(1500);
    assert.ok((await saved()).at, 'Undo leaves the request alone');
    await T.page.evaluate(() => window.router('supervisor'));
    await T.page.click('text=Withdraw the request');
    await T.page.waitForSelector('#review-ask-btn');
    assert.equal((await saved()).at, '');
    await T.page.fill('#review-note', 'Please check my <b>baseline</b>.');
    await T.page.click('#review-ask-btn');
    await T.page.waitForFunction(() => /You asked for a review on/.test(document.getElementById('review-request')?.innerText || ''));
    assert.match(await box(), /Please check my <b>baseline<\/b>\./);
});

test('the supervisor can comment and sign off, but cannot change the trainee\'s work', async () => {
    S = await open();
    await signIn(S.page, sEmail);
    await S.page.waitForFunction(async () => ((await import('/state.js')).state.supervisorProjects || []).length > 0, null, { timeout: 20000 });
    await S.page.evaluate(() => window.showSupervisorOverview());
    await S.page.waitForSelector('#sup-cards h3');
    assert.match(await S.page.innerText('#sup-cards'), /Review asked for/);
    assert.match(await S.page.innerText('#sidebar-supervisor-home-label'), /1 to review/);
    assert.equal(await S.page.evaluate(() => getComputedStyle(document.querySelector('#sup-cards h3 + p')).color), 'rgb(203, 213, 225)', 'the trainee\'s name is light on the dark card');
    await S.page.evaluate(() => window.reviewSupervisedProject(0));
    await S.page.waitForSelector('#sup-comments', { timeout: 20000 });
    assert.match(await S.page.innerText('#review-asked'), /asked for your review on .*\n+Please check my <b>baseline<\/b>\./);
    await S.page.evaluate(async () => { const s = (await import('/state.js')).state; s.projectData.checklist.aim = 'Changed by the supervisor'; await window.saveData(); });
    await S.page.fill('#sup-comments', 'Good progress. Add a balancing measure.');
    await S.page.evaluate(() => window.saveSupervisorComments());
    await S.page.waitForTimeout(1500);
    await T.page.evaluate(() => window.router('supervisor'));
    assert.match(await T.page.innerText('#review-request'), /has been answered/, 'the comments answer the request');
    await S.page.fill('#sup-gmc', '1234567');
    assert.equal(await S.page.inputValue('#sup-name'), 'Sam Supervisor', 'the account name is offered');
    await S.page.fill('#sup-name', sEmail);
    await S.page.evaluate(() => window.signOffProject());
    assert.match(await lastToast(S.page), /enter your full name/, 'an email address is not a name');
    await S.page.fill('#sup-name', 'Dr Sam Supervisor');
    await S.page.evaluate(() => window.signOffProject());
    await S.page.click('#confirm-modal-btn');
    await S.page.waitForTimeout(2500);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.aim, 'To increase to 90% by June 2027.', 'the trainee\'s aim is untouched');
    assert.equal(saved.assessment.signedOff, true);
    assert.equal(saved.assessment.signedOffBy, 'Dr Sam Supervisor');
    assert.equal(saved.assessment.signedOffGmc, '1234567');
    assert.equal(saved.assessment.supervisorComments, 'Good progress. Add a balancing measure.');
    assert.match(await lastToast(S.page), /Sign-off recorded in QIP Assist/);
    // Recorded with it: not an approved supervisor (no approved request), and a fingerprint of the work.
    assert.equal(saved.assessment.signedOffByApproved, false);
    assert.match(saved.assessment.signedOffContent, /^v1:[0-9a-f]{28}$/);
    const supLine = await S.page.innerText('[data-signoff-trust]');
    assert.match(supLine, new RegExp('Signed in as ' + sEmail.replace(/\./g, '\\.')));
    assert.match(supLine, /Not an approved Clinical Supervisor in QIP Assist/);
    assert.match(supLine, /No changes since sign-off/);
});

test('the trainee sees the sign-off details, and that the project changed after it', async () => {
    await T.page.evaluate(() => window.router('supervisor'));
    await T.page.waitForSelector('[data-signoff-trust]', { timeout: 15000 });
    assert.match(await T.page.innerText('[data-signoff-trust]'), /No changes since sign-off/, 'the trainee\'s copy gives the same fingerprint');
    await T.page.evaluate(async () => { const s = (await import('/state.js')).state; s.projectData.checklist.lit_review = 'Added after sign-off'; await window.saveData(true); });
    await T.page.evaluate(() => window.router('dashboard'));
    await T.page.evaluate(() => window.router('supervisor'));
    assert.match(await T.page.innerText('[data-signoff-trust]'), /Project changed since sign-off/);
});

test('a supervisor\'s unsaved comment survives a look at another page, and nothing is saved offline', async () => {
    await S.page.fill('#sup-comments', 'Draft comment, not saved yet.');
    await S.page.evaluate(() => window.router('data'));
    await S.page.waitForTimeout(500);
    await S.page.evaluate(() => window.router('supervisor'));
    await S.page.waitForSelector('#sup-comments');
    assert.equal(await S.page.inputValue('#sup-comments'), 'Draft comment, not saved yet.');
    await S.ctx.setOffline(true);
    await S.page.evaluate(() => { window.saveSupervisorComments(); });
    await S.page.waitForTimeout(800);
    assert.match(await lastToast(S.page), /offline, so this was not saved/);
    await S.ctx.setOffline(false);
    await S.page.waitForTimeout(1500);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.assessment.supervisorComments, 'Good progress. Add a balancing measure.', 'the saved comment is unchanged');
    assert.equal(await S.page.inputValue('#sup-comments'), 'Draft comment, not saved yet.', 'and the draft is still on screen');
    await S.page.fill('#sup-comments', 'Good progress. Add a balancing measure.');
    await S.page.evaluate(() => window.saveSupervisorComments());
    await S.page.waitForTimeout(1500);
});

test('after a revoke the trainee sees who withdrew the sign-off, and it no longer counts', async () => {
    await T.page.evaluate(() => window.router('dashboard')); // not looking at the sign-off page
    await S.page.evaluate(() => window.revokeSignOff());
    await S.page.click('#confirm-modal-btn');
    await S.page.waitForTimeout(2500);
    const a = (await serverCopy(T.page, `users/${tUid}/projects/${pid}`)).assessment;
    assert.equal(a.signedOff, false);
    assert.equal(a.signedOffBy, '');
    assert.equal(a.signedOffByEmail, sEmail);
    await T.page.evaluate(() => window.router('dashboard'));
    assert.match(await T.page.innerText('#qi-coach-banner'), /supervisor has left comments or changed the sign-off/);
    await T.page.evaluate(() => window.router('supervisor'));
    assert.match(await T.page.innerText('#slo11-signoff'), new RegExp('Sign-off withdrawn by ' + sEmail.replace(/\./g, '\\.')));
});

test('a new supervisor account keeps the name given and starts in the Supervisor view', async () => {
    const N = await open();
    const email = `newsup.${stamp}@example.org`;
    await N.page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await N.page.evaluate(() => { window._howtoAutoShown = true; window.showRegisterScreen(); window.toggleRegRole('supervisor'); });
    await N.page.evaluate(() => window.regNextStep());
    await N.page.fill('#reg-email', email);
    await N.page.fill('#reg-password', PASSWORD);
    await N.page.evaluate(() => window.submitRegister());
    assert.match(await N.page.innerText('#reg-error'), /enter your name/);
    await N.page.fill('#reg-name', 'Dr Nia New');
    await N.page.evaluate(() => window.submitRegister());
    await N.page.waitForSelector('#role-request-modal:not(.hidden)', { timeout: 20000 });
    assert.equal(await N.page.inputValue('#rr-fullName'), 'Dr Nia New');
    assert.equal(await appState(N.page, s => s.currentUser.displayName), 'Dr Nia New');
    await N.page.evaluate(() => window.closeRoleRequestForm());
    await N.page.waitForFunction(async () => (await import('/state.js')).state.supervisorHasRole, null, { timeout: 20000 });
    await N.page.waitForFunction(() => document.getElementById('qip-lead-dashboard-container')?.dataset.overview === 'supervisor', null, { timeout: 10000 });
    assert.match(await N.page.innerText('#qip-lead-dashboard-container'), /Confirm your email address/);
    assert.deepEqual(N.errors.filter(e => !/404|400/.test(e)), []);
    await N.ctx.close();
});

test('a trainee cannot forge a sign-off, on an existing project or a new one', async () => {
    assert.equal(await directWrite(T.page, `users/${tUid}/projects/${pid}`, { assessment: { signedOffBy: 'Forged' } }, true), 'permission-denied');
    const attempts = {
        tickAsNumber: { signedOff: 1, signedOffBy: 'Dr Fake', signedOffDate: '01/12/2026' },
        nameOnly: { signedOff: false, signedOffBy: 'Dr Fake' },
        commentsOnly: { supervisorComments: 'Excellent' }
    };
    for (const [name, assessment] of Object.entries(attempts)) {
        assert.equal(await directWrite(T.page, `users/${tUid}/projects/forge-${name}`, { meta: { title: 'x' }, checklist: {}, assessment }), 'permission-denied', name);
    }
});

test('a signed-out visitor can open the share link', async () => {
    const V = await open();
    await V.page.goto(`${BASE}/index.html?share=${pid}&uid=${tUid}`, { waitUntil: 'load' });
    await V.page.waitForFunction(() => document.getElementById('project-header-title')?.textContent === 'Browser test sepsis project', null, { timeout: 20000 });
    for (const v of ['checklist', 'data', 'pdsa', 'supervisor', 'full']) { await V.page.evaluate(v => window.router(v), v); await V.page.waitForTimeout(400); }
    assert.match(await V.page.innerText('#readonly-indicator'), /Shared copy of/);
    assert.equal(await V.page.isVisible('#btn-switch-project'), false, 'no way to lose the project');
    assert.deepEqual(V.errors, []);
    await V.ctx.close();
});

test('removing a supervisor ends their access in the database', async () => {
    await T.page.evaluate(() => window.setShareLinkOn(false));
    await T.page.waitForTimeout(1500);
    await T.page.evaluate(() => { window.removeSettingsSupervisor(0); });
    assert.equal(await appState(T.page, s => s.projectData.supervisors.length), 1, 'asks first');
    await T.page.click('#confirm-modal-btn');
    await T.page.waitForTimeout(2500);
    assert.deepEqual(await appState(T.page, s => s.projectData.supervisors), []);
    assert.equal(await directWrite(S.page, `users/${tUid}/projects/${pid}`, { assessment: { supervisorComments: 'after removal' } }, true), 'permission-denied');
    await S.ctx.close();
});

test('the export libraries are fetched only when someone exports', async () => {
    assert.equal(await T.page.evaluate(() => typeof window.PptxGenJS + typeof window.html2pdf + typeof window.html2canvas), 'undefinedundefinedundefined');
    const ok = await T.page.evaluate(async () => (await import('/export-libs.js')).loadExportLib('html2canvas'));
    assert.equal(ok, true, 'html2canvas loads on demand and passes its fingerprint check');
    assert.equal(await T.page.evaluate(() => typeof window.html2canvas), 'function');
});

test('an imported project can be restored from a backup, and a second import is marked', async () => {
    const backup = await appState(T.page, s => JSON.stringify(s.projectData));
    const importFile = async (mode) => {
        await T.page.evaluate(m => window.triggerImportProject(m), mode);
        await T.page.setInputFiles('#project-upload-input', { name: 'backup.json', mimeType: 'application/json', buffer: Buffer.from(backup) });
    };
    await importFile('new');
    await T.page.waitForFunction(async ([p]) => { const s = (await import('/state.js')).state; return s.currentProjectId && s.currentProjectId !== p && !!s.projectData; }, [pid], { timeout: 20000 });
    await T.page.waitForTimeout(1500);
    const importedId = await appState(T.page, s => s.currentProjectId);
    let copy = await serverCopy(T.page, `users/${tUid}/projects/${importedId}`);
    assert.match(copy.meta.title, /^Browser test sepsis project \(imported /, 'a copy with the same title says it was imported');
    assert.equal(copy.assessment.signedOff, undefined, 'the sign-off is not copied');
    await importFile('replace');
    await T.page.click('#confirm-modal-btn');
    await T.page.waitForFunction(() => [...document.querySelectorAll('#toast-container > div')].some(t => /restored from backup|Could not restore/.test(t.innerText)), null, { timeout: 20000 });
    assert.match(await lastToast(T.page), /Project restored from backup/);
    copy = await serverCopy(T.page, `users/${tUid}/projects/${importedId}`);
    assert.equal(copy.meta.title, 'Browser test sepsis project');
    await T.page.evaluate(async ([sdk, p]) => { const f = await import(sdk); await f.deleteDoc(f.doc(window.__db, p)); }, [FS_SDK, `users/${tUid}/projects/${importedId}`]);
    await T.page.waitForFunction(async () => (await import('/state.js')).state.currentProjectId === null, null, { timeout: 20000 });
    await T.page.evaluate(p => window.openProject(p), pid);
    await T.page.waitForFunction(async ([p]) => { const s = (await import('/state.js')).state; return s.currentProjectId === p && !!s.projectData; }, [pid], { timeout: 20000 });
    await T.page.waitForTimeout(1000);
});

test('the Quick Guide never opens on top of something already started', async () => {
    const email = `guide-${Date.now()}@example.com`;
    await mkUser(email, 'Gita Guide');
    const { ctx, page, errors } = await open();
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await page.fill('#email', email);
    await page.fill('#password', PASSWORD);
    await page.click('#auth-form button[type="submit"]');
    await page.waitForFunction(async () => !!(await import('/state.js')).state.currentUser, null, { timeout: 20000 });
    await page.evaluate(() => window.createNewProject());
    await page.waitForTimeout(4000);
    assert.equal(await page.isVisible('#howto-modal'), false, 'the guide stays shut');
    assert.equal(await page.isVisible('#new-project-modal'), true);
    assert.deepEqual(errors, []);
    await ctx.close();
});

test('on a phone: every tool scrolls into view, cards move by touch, saved charts are full size', async () => {
    const { ctx, page, errors } = await open({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await page.click('#demo-auth-btn');
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.closeHowTo(); window.openDemoProject(); });
    await page.waitForTimeout(1000);
    const seen = (sel) => page.evaluate(s => {
        const c = document.getElementById('content-area'); c.scrollTo(0, c.scrollHeight);
        const all = document.querySelectorAll(s), r = all[all.length - 1].getBoundingClientRect(), v = c.getBoundingClientRect();
        return r.height > 0 && r.bottom <= v.bottom + 1;
    }, sel);
    for (const mode of ['driver', 'fishbone', 'process', 'fivewhys']) {
        await page.evaluate(m => { window.router('tools'); window.setToolMode(m); }, mode);
        await page.waitForTimeout(200);
        assert.ok(await seen('#diagram-canvas'), `the end of the ${mode} tool can be reached`);
    }
    // Drag a stakeholder with a finger, then set power from the dialog.
    await page.evaluate(() => { window._stakeMatrixChosen = true; window.router('stakeholders'); });
    await page.waitForTimeout(400);
    const was = await appState(page, s => ({ x: s.projectData.stakeholders[0].x, y: s.projectData.stakeholders[0].y }));
    const cdp = await ctx.newCDPSession(page);
    const from = await page.evaluate(() => { const m = document.getElementById('stake-0'); m.scrollIntoView({ block: 'center' }); const r = m.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    const touch = (type, p) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
    await touch('touchStart', from);
    for (let i = 1; i <= 5; i++) await touch('touchMove', { x: from.x - i * 25, y: from.y });
    await touch('touchEnd');
    const now = await appState(page, s => ({ x: s.projectData.stakeholders[0].x, y: s.projectData.stakeholders[0].y }));
    assert.ok(now.x < was.x - 20, `the card moved left (${was.x} to ${now.x})`);
    await page.tap('#stake-0'); // the first tap after a drag brings no click event
    await page.waitForTimeout(500);
    await page.selectOption('#imodal-power', 'low');
    await page.click('#input-modal-submit');
    const low = await appState(page, s => ({ x: s.projectData.stakeholders[0].x, y: s.projectData.stakeholders[0].y }));
    assert.ok(low.y < 50, 'power is now low');
    assert.equal(low.x, now.x, 'interest was not touched, so the card kept its place');
    // The whole timeline fits, and Settings has a usable scrolling part.
    await page.evaluate(() => window.router('gantt'));
    await page.waitForTimeout(300);
    const over = await page.evaluate(() => { const b = document.querySelector('#gantt-container .overflow-x-auto'); return b.scrollWidth - b.clientWidth; });
    assert.ok(over <= 2, `Fit All fits (over by ${over})`);
    await page.evaluate(() => window.openGlobalSettings());
    const h = await page.evaluate(() => document.querySelector('#global-settings-modal .overflow-y-auto').clientHeight);
    assert.ok(h > 300, `Settings scrolls in a ${h}px box`);
    await page.evaluate(() => document.getElementById('global-settings-modal').classList.add('hidden'));
    // A chart saved on a phone is the same size as one saved on a laptop.
    await page.evaluate(() => window.router('data'));
    await page.waitForTimeout(500);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.evaluate(() => window.downloadChartPNG())]);
    const png = fs.readFileSync(await dl.path());
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [2400, 1350]);
    // A PDSA cycle can be renamed and moved.
    const order = () => appState(page, s => s.projectData.changeIdeas.map(i => i.pdsaCycles.map(c => c.title)));
    const idea = (await order()).findIndex(c => c.length > 1);
    await page.evaluate(i => { window.router('pdsa'); window.updateCycleInIdea(i, 0, 'title', 'Renamed cycle'); window.moveCycleInIdea(i, 0, 1); }, idea);
    assert.equal((await order())[idea][1], 'Renamed cycle');
    assert.deepEqual(errors, []);
    await ctx.close();
});

test('exports: what is missing is listed, the poster stays on one page, and the slides download', async () => {
    const { ctx, page, errors } = await open({ viewport: { width: 390, height: 844 } });
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await page.click('#demo-auth-btn');
    await page.waitForTimeout(1500);
    await page.evaluate(() => { window.closeHowTo && window.closeHowTo(); window.openDemoProject(); });
    await page.waitForTimeout(800);
    await page.evaluate(() => window.openExportCenter());
    assert.equal(await page.isVisible('#export-missing'), false, 'the worked example has nothing missing');
    await page.evaluate(async () => {
        const d = (await import('/state.js')).state.projectData;
        d.checklist.process_measure = '';
        d.checklist.problem_desc = 'The wait is long. '.repeat(400);
        d.checklist.learning_points = 'We learnt a lot. '.repeat(400);
        window.openExportCenter();
    });
    assert.match(await page.innerText('#export-missing'), /^Missing: process measure\./);
    const [poster] = await Promise.all([ctx.waitForEvent('page'), page.evaluate(() => { window.exportToA3(); })]);
    await poster.waitForFunction(() => /shortened/.test(document.getElementById('note')?.textContent || ''), null, { timeout: 60000 });
    const over = await poster.evaluate(() => { const c = document.querySelector('.cols'); return Math.max(...[...c.children].map(x => x.scrollHeight)) - c.clientHeight; });
    assert.ok(over <= 1, `the poster fits its page (over by ${over}px)`);
    assert.match(await poster.innerText('#sheet'), /Alex Morgan/);
    assert.equal(await poster.evaluate(() => document.querySelectorAll('#sheet .chart').length), 1);
    await poster.close();
    const [dl] = await Promise.all([page.waitForEvent('download', { timeout: 60000 }), page.evaluate(() => { window.exportPPTX(); })]);
    assert.match(dl.suggestedFilename(), /^[a-z0-9_]{1,60}\.pptx$/);
    assert.ok(fs.statSync(await dl.path()).size > 100000);
    // The chosen decision wins over the words in the Act box.
    await page.evaluate(async () => {
        const d = (await import('/state.js')).state.projectData;
        const cycle = d.changeIdeas.flatMap(i => i.pdsaCycles)[0];
        cycle.actDecision = 'abandoned'; cycle.act = 'Adopt something else';
        window.closeExportCenter(); window.router('pdsa');
    });
    const chips = await page.evaluate(() => document.querySelector('[id^="ci-body-"] [onclick*="cycle-body-"]').innerText);
    assert.match(chips, /abandoned/i);
    // The run chart rules leave the page when another chart is chosen.
    await page.evaluate(() => { window.router('data'); });
    await page.waitForTimeout(600);
    assert.notEqual(await page.innerText('#signal-panel'), '');
    await page.evaluate(() => window.setChartMode('spc'));
    assert.equal(await page.innerText('#signal-panel'), '');
    assert.deepEqual(errors, []);
    await ctx.close();
});

test('keyboard and screen reader: skip link, page names, headings, cards, dialogs, chart and print', async () => {
    const V = await open();
    const { page } = V;
    await page.route('**/generativelanguage.googleapis.com/**', r => r.abort());
    await page.goto(`${BASE}/index.html`, { waitUntil: 'load' });
    await page.evaluate(() => { window._howtoAutoShown = true; });
    await page.click('#demo-auth-btn');
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.closeHowTo && window.closeHowTo());

    // A project opens with Tab and Enter alone.
    await page.waitForSelector('#view-projects h2 button');
    await page.focus('#view-projects h2 button');
    await page.keyboard.press('Enter');
    await page.waitForFunction(() => document.querySelector('.view-section:not(.hidden)')?.id === 'view-dashboard');
    await page.waitForTimeout(500);
    await page.evaluate(() => window.closeOnboarding && window.closeOnboarding());

    // The skip link goes past the menu and leaves the address alone.
    const before = page.url();
    await page.focus('#skip-link');
    assert.ok(await page.evaluate(() => document.getElementById('skip-link').getBoundingClientRect().top >= 0), 'the skip link is seen when it has focus');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'content-area');
    assert.equal(page.url(), before);

    // Every page: one main heading, and its name in the browser tab.
    for (const v of ['dashboard', 'full', 'checklist', 'charter', 'team', 'stakeholders', 'tools', 'surveys', 'data', 'pdsa', 'results', 'gantt', 'action-plan', 'green', 'supervisor', 'publish', 'intro', 'learn', 'aireview']) {
        await page.evaluate(x => window.router(x), v);
        await page.waitForTimeout(150);
        const r = await page.evaluate(x => ({ h1: document.querySelectorAll(`#view-${x} h1`).length, title: document.title, nav: document.querySelector(`#nav-${x} .truncate`)?.textContent.trim() }), v);
        assert.equal(r.h1, 1, `${v} has one main heading`);
        assert.ok(r.nav && r.title.startsWith(r.nav), `${v}: the tab says "${r.title}"`);
    }

    // Section headings fold from the keyboard and say whether they are open.
    await page.evaluate(() => window.router('checklist'));
    const fold = () => page.getAttribute('#cs-header-1 .fold-btn', 'aria-expanded');
    assert.equal(await fold(), 'true');
    await page.focus('#cs-header-1 .fold-btn');
    await page.keyboard.press('Enter');
    assert.equal(await fold(), 'false');
    assert.equal(await page.evaluate(() => document.querySelectorAll('button button, button a').length), 0, 'no control sits inside another');

    // A PDSA cycle opens from the keyboard; its row says so.
    await page.evaluate(() => window.router('pdsa'));
    const row = page.locator('.cycle-toggle').first();
    await page.evaluate(() => document.querySelectorAll('[id^="ci-body-"]').forEach(b => b.classList.remove('hidden')));
    await row.focus();
    await page.keyboard.press('Enter');
    assert.equal(await row.getAttribute('aria-expanded'), 'true');

    // The chart is described in words and signals have their own shapes.
    await page.evaluate(() => window.router('data'));
    await page.waitForTimeout(800);
    const label = await page.getAttribute('#mainChart', 'aria-label');
    assert.match(label, /^Run chart: .*49 points, from .*Signals: /);
    assert.ok(await page.evaluate(() => new Set(document.getElementById('mainChart').chartInstance.data.datasets.flatMap(d => [].concat(d.pointStyle || []))).size > 1));

    // Removing a reference or a filled-in risk asks first; the dialog has a name.
    const refs = () => appState(page, s => s.projectData.checklist.referencesList.length);
    const n = await refs();
    await page.evaluate(() => window.deleteReference(0));
    await page.waitForTimeout(300);
    assert.equal(await refs(), n);
    assert.ok(await page.evaluate(() => { const d = document.querySelector('[role="dialog"][aria-modal="true"], [role="alertdialog"]'); return !!d && !!(d.getAttribute('aria-label') || document.getElementById(d.getAttribute('aria-labelledby'))?.textContent.trim()); }), 'the dialog has a name');
    await page.keyboard.press('Escape');

    // Printing from any page prints the whole project, then goes back.
    await page.evaluate(() => { document.getElementById('full-project-container').innerHTML = ''; window.dispatchEvent(new Event('beforeprint')); });
    assert.ok(await page.evaluate(() => document.getElementById('view-full').innerText.length > 2000), 'the printed page is filled in');
    await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
    assert.equal(await visibleView(page), 'view-data');
    assert.deepEqual(V.errors, []);
    await V.ctx.close();
});

test('a project deleted on another device closes with a message', async () => {
    await T.page.evaluate(() => window.router('checklist'));
    await T.page.evaluate(async ([sdk, p]) => { const f = await import(sdk); await f.deleteDoc(f.doc(window.__db, p)); }, [FS_SDK, `users/${tUid}/projects/${pid}`]);
    await T.page.waitForFunction(async () => (await import('/state.js')).state.currentProjectId === null, null, { timeout: 20000 });
    assert.match(await lastToast(T.page), /deleted on another device/);
    assert.equal(await visibleView(T.page), 'view-projects');
    await T.page.waitForTimeout(3000);
    assert.equal(await serverCopy(T.page, `users/${tUid}/projects/${pid}`), null, 'nothing brings the deleted project back');
    await T.page.evaluate(() => window.openProject('no-such-project'));
    await T.page.waitForFunction(() => [...document.querySelectorAll('#toast-container > div')].some(t => /no longer exists/.test(t.innerText)), null, { timeout: 20000 });
    assert.equal(await visibleView(T.page), 'view-projects');
    assert.deepEqual(T.errors, []);
});

test('"Delete my account" removes the projects, their invites, the profile and the sign-in, and leaves an entry for the admin', async () => {
    const email = `leaver.${stamp}@example.org`;
    const uid = await mkUser(email, 'Lee Leaver');
    const L = await open();
    await signIn(L.page, email);
    await L.page.evaluate(() => window.createNewProject());
    await L.page.fill('#new-project-title', 'Project to delete');
    await L.page.click('#new-project-submit');
    await L.page.waitForFunction(async () => !!(await import('/state.js')).state.projectData, null, { timeout: 20000 });
    await L.page.waitForTimeout(1500);
    await L.page.keyboard.press('Escape');
    const lpid = await appState(L.page, s => s.currentProjectId);
    await L.page.evaluate(() => document.querySelectorAll('.driver-popover, .driver-overlay').forEach(x => x.remove()));
    await L.page.evaluate(() => window.openGlobalSettings());
    await L.page.fill('#settings-supervisor-email', sEmail);
    await L.page.evaluate(() => window.addSupervisorFromSettings());
    await L.page.waitForTimeout(2000);
    const rest = (p) => fetch(`http://127.0.0.1:8080/v1/projects/demo-qipassist/databases/(default)/documents/${p}`, { headers: { Authorization: 'Bearer owner' } }).then(r => r.status === 200 ? r.json() : null);
    assert.ok(await rest(`users/${uid}/projects/${lpid}`), 'the project is there before');
    assert.ok(await rest(`supervisorInvites/${sEmail}/invites/${uid}_${lpid}`), 'and so is the supervisor\'s invite');
    // Typing anything but DELETE deletes nothing.
    await L.page.evaluate(() => window.deleteMyAccount());
    await L.page.click('#confirm-modal-btn');
    await L.page.fill('#imodal-confirm', 'delete');
    await L.page.click('#input-modal-submit');
    await L.page.waitForTimeout(800);
    assert.ok(await rest(`users/${uid}/projects/${lpid}`), 'not deleted without DELETE');
    await L.page.evaluate(() => window.deleteMyAccount());
    await L.page.click('#confirm-modal-btn');
    await L.page.fill('#imodal-confirm', 'DELETE');
    await L.page.click('#input-modal-submit');
    await L.page.waitForFunction(() => [...document.querySelectorAll('#toast-container > div')].some(t => /account has been deleted/.test(t.innerText)), null, { timeout: 20000 });
    assert.equal(await rest(`users/${uid}/projects/${lpid}`), null, 'the project is gone');
    assert.equal(await rest(`supervisorInvites/${sEmail}/invites/${uid}_${lpid}`), null, 'the invite is gone');
    assert.equal(await rest(`qipUsers/${uid}`), null, 'the profile is gone');
    const log = await fetch('http://127.0.0.1:8080/v1/projects/demo-qipassist/databases/(default)/documents/roleAuditLog?pageSize=300', { headers: { Authorization: 'Bearer owner' } }).then(r => r.json());
    assert.ok((log.documents || []).some(d => d.fields.uid?.stringValue === uid && d.fields.action?.stringValue === 'account_deleted'), 'an entry tells the admin to finish');
    const login = await fetch(`${AUTH}/accounts:signInWithPassword?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: PASSWORD, returnSecureToken: true }) }).then(r => r.json());
    assert.match(login.error?.message || '', /EMAIL_NOT_FOUND|INVALID_LOGIN_CREDENTIALS/, 'the sign-in is gone');
    assert.deepEqual(L.errors, []);
    await L.ctx.close();
});
