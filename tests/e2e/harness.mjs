// Shared set-up for the browser tests: serves the site, points it at the
// Firebase emulators (never the live database) and signs test accounts in.
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = process.env.QIP_ROOT || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const AUTH = 'http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1';
export const FS_SDK = 'https://www.gstatic.com/firebasejs/10.13.0/firebase-firestore.js';
export const PASSWORD = 'Test-only-' + Math.random().toString(36).slice(2);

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

// The security headers the live site sends (netlify.toml), so a header that
// breaks the app breaks these tests first.
const HEADERS = Object.fromEntries([...fs.readFileSync(path.join(ROOT, 'netlify.toml'), 'utf8').matchAll(/^ {4}([A-Z][A-Za-z-]+) = "(.*)"$/gm)].map(m => [m[1], m[2]]));

let server, browser;
export let BASE = '';
// One per test file, so files can run side by side without sharing accounts.
export const stamp = Date.now().toString(36) + process.pid.toString(36);

export async function mkUser(email, displayName) {
    const post = (p, body, headers = {}) => fetch(`${AUTH}/${p}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) }).then(r => r.json());
    const j = await post('accounts:signUp?key=fake-key', { email, password: PASSWORD, displayName, returnSecureToken: true });
    assert.ok(j.localId, 'test account created in the Auth emulator');
    await post('accounts:update', { localId: j.localId, emailVerified: true }, { Authorization: 'Bearer owner' });
    return j.localId;
}

export async function open(opts = {}) {
    const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, serviceWorkers: 'block', ...opts });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push('page error: ' + e.message));
    await page.route('**/config.js', r => r.fulfill({ contentType: 'application/javascript', body: EMU_CONFIG }));
    return { ctx, page, errors };
}
export const appState = (page, fn, arg) => page.evaluate(async ([src, a]) => (new Function('s', 'a', 'return (' + src + ')(s, a)'))((await import('/state.js')).state, a), [fn.toString(), arg]);
export const lastToast = page => page.evaluate(() => [...document.querySelectorAll('#toast-container > div')].map(t => t.innerText.trim()).pop() || '');
export const visibleView = page => page.evaluate(() => document.querySelector('.view-section:not(.hidden)')?.id || '');

export async function signIn(page, email) {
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
export const directWrite = (page, docPath, data, merge) => page.evaluate(async ([sdk, p, d, m]) => {
    const f = await import(sdk);
    try { await f.setDoc(f.doc(window.__db, p), d, m ? { merge: true } : undefined); return 'allowed'; } catch (e) { return e.code; }
}, [FS_SDK, docPath, data, merge]);
export const serverCopy = (page, docPath) => page.evaluate(async ([sdk, p]) => {
    const f = await import(sdk); const s = await f.getDocFromServer(f.doc(window.__db, p)); return s.exists() ? s.data() : null;
}, [FS_SDK, docPath]);


export async function start() {
    server = http.createServer((req, res) => {
        const rel = decodeURIComponent(new URL(req.url, BASE).pathname).replace(/^\/+/, '') || 'index.html';
        const file = path.join(ROOT, rel);
        if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
        res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' });
        fs.createReadStream(file).pipe(res);
    });
    await new Promise(r => server.listen(0, '127.0.0.1', r)); // any free port
    BASE = `http://127.0.0.1:${server.address().port}`;
    browser = await chromium.launch();
}
export async function stop() { await browser?.close(); server?.close(); }
