// The service worker (sw.js) run against stand-in caches and network
// (26 Dec 2026 review: functional F11, security F5). No browser needed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const SOURCE = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
const ORIGIN = 'https://app.example';
const FIREBASE = 'https://www.gstatic.com/firebasejs/10.13.0/firebase-app.js';

// `fails(url)` says which downloads break; `old` is what an earlier version stored.
function worker({ fails = () => false, old = null } = {}) {
    const stores = new Map();
    const keyOf = r => new URL(typeof r === 'string' ? r : r.url, ORIGIN).href;
    const net = async r => {
        const url = keyOf(r);
        if (fails(url)) throw new TypeError('network');
        return { ok: true, type: 'basic', from: 'network', url, clone() { return this; } };
    };
    const openStore = name => {
        if (!stores.has(name)) stores.set(name, new Map());
        const m = stores.get(name);
        return {
            add: async r => { m.set(keyOf(r), await net(r)); },
            put: async (r, res) => { m.set(keyOf(r), res); },
            match: async r => m.get(keyOf(r)),
            keys: async () => [...m.keys()], delete: async k => m.delete(k)
        };
    };
    const bare = href => href.split('?')[0];
    const caches = {
        open: async n => openStore(n), keys: async () => [...stores.keys()], delete: async n => stores.delete(n),
        match: async (r, o = {}) => {
            for (const m of stores.values()) for (const [k, v] of m) if (k === keyOf(r) || (o.ignoreSearch && bare(k) === bare(keyOf(r)))) return v;
        }
    };
    if (old) { const c = openStore('rcem-qip-static-v0.0.1'); old.forEach(u => c.put(u, { ok: true, from: 'old version', clone() { return this; } })); }
    const handlers = {};
    let skipped = false;
    const self = {
        addEventListener: (t, f) => { handlers[t] = f; }, location: { origin: ORIGIN },
        registration: { active: old ? {} : null }, clients: { claim: async () => {} }, skipWaiting: async () => { skipped = true; }
    };
    vm.runInNewContext(SOURCE, { self, caches, fetch: net, URL, Promise, Set, console: { log() {}, warn() {} }, clients: {} });
    const fire = async (type, extra = {}) => {
        const waits = [];
        let answer;
        handlers[type]({ waitUntil: p => waits.push(p), respondWith: p => { answer = p; }, ...extra });
        await Promise.all(waits);
        const res = await answer;
        await new Promise(r => setTimeout(r, 0));
        return res;
    };
    return { fire, caches, stores, skipped: () => skipped };
}

test('an update that cannot fetch app.js is not installed, so the working version stays', async () => {
    const w = worker({ old: ['/', '/index.html', '/app.js'], fails: u => u.endsWith('/app.js') });
    await assert.rejects(w.fire('install'));
    assert.equal(w.skipped(), false);
    assert.equal((await w.caches.match('/app.js')).from, 'old version');
});

test('a complete update is installed and the old version removed', async () => {
    const w = worker({ old: ['/', '/index.html', '/app.js'] });
    await w.fire('install');
    assert.equal(w.skipped(), true);
    await w.fire('activate');
    assert.equal([...w.stores.keys()].some(k => k.includes('v0.0.1')), false);
    assert.equal((await w.caches.match('/app.js')).from, 'network');
});

test('an icon or a library host that cannot be reached does not block an update, and a stored library is carried over', async () => {
    const w = worker({ old: ['/index.html', FIREBASE], fails: u => u.endsWith('.png') || !u.startsWith(ORIGIN) });
    await w.fire('install');
    await w.fire('activate');
    assert.equal((await w.caches.match(FIREBASE)).from, 'old version', 'still there once the old version has gone');
});

test('a first visit with a file missing still installs what it can', async () => {
    const w = worker({ fails: u => u.endsWith('/app.js') });
    await w.fire('install');
    assert.ok(await w.caches.match('/index.html'));
});

test('a share link\'s address, which names the project and its owner, is not stored', async () => {
    const w = worker();
    const request = { method: 'GET', mode: 'navigate', url: `${ORIGIN}/?share=project1&uid=owner1` };
    await w.fire('fetch', { request });
    const stored = [...w.stores.values()].flatMap(m => [...m.keys()]);
    assert.deepEqual(stored.filter(k => k.includes('share=')), []);
    assert.ok(stored.includes(`${ORIGIN}/`), 'the page itself is stored for offline use');
});
