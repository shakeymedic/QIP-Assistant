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

async function open() {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block' });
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
});

test('the supervisor can comment and sign off, but cannot change the trainee\'s work', async () => {
    S = await open();
    await signIn(S.page, sEmail);
    await S.page.waitForFunction(async () => ((await import('/state.js')).state.supervisorProjects || []).length > 0, null, { timeout: 20000 });
    await S.page.evaluate(() => window.reviewSupervisedProject(0));
    await S.page.waitForSelector('#sup-comments', { timeout: 20000 });
    await S.page.evaluate(async () => { const s = (await import('/state.js')).state; s.projectData.checklist.aim = 'Changed by the supervisor'; await window.saveData(); });
    await S.page.fill('#sup-comments', 'Good progress. Add a balancing measure.');
    await S.page.evaluate(() => window.saveSupervisorComments());
    await S.page.waitForTimeout(1500);
    await S.page.fill('#sup-gmc', '1234567');
    await S.page.evaluate(() => window.signOffProject());
    await S.page.click('#confirm-modal-btn');
    await S.page.waitForTimeout(2500);
    const saved = await serverCopy(T.page, `users/${tUid}/projects/${pid}`);
    assert.equal(saved.checklist.aim, 'To increase to 90% by June 2027.', 'the trainee\'s aim is untouched');
    assert.equal(saved.assessment.signedOff, true);
    assert.equal(saved.assessment.signedOffBy, 'Sam Supervisor');
    assert.equal(saved.assessment.signedOffGmc, '1234567');
    assert.equal(saved.assessment.supervisorComments, 'Good progress. Add a balancing measure.');
    assert.match(await lastToast(S.page), /Sign-off recorded in QIP Assist/);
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
    assert.deepEqual(V.errors, []);
    await V.ctx.close();
});

test('removing a supervisor ends their access in the database', async () => {
    await T.page.evaluate(() => window.setShareLinkOn(false));
    await T.page.waitForTimeout(1500);
    await T.page.evaluate(() => window.removeSettingsSupervisor(0));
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
