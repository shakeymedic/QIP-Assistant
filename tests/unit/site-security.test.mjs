// The security settings in netlify.toml and index.html (26 Dec 2026 security
// review, F4). Run by the "Unit tests" check.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const read = f => fs.readFileSync(new URL('../../' + f, import.meta.url), 'utf8');

test('every page is sent with the security headers', () => {
    const toml = read('netlify.toml');
    const header = name => (toml.match(new RegExp(`^ {4}${name} = "(.*)"$`, 'm')) || [])[1] || '';
    assert.match(header('Strict-Transport-Security'), /^max-age=31536000$/);
    for (const x of ['camera', 'microphone', 'geolocation', 'payment']) assert.ok(header('Permissions-Policy').includes(`${x}=()`), x);
    const csp = header('Content-Security-Policy');
    for (const x of ["object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'self' https://emevidence.org https://www.emevidence.org"]) assert.ok(csp.includes(x), x);
});

test('files from other sites carry a fingerprint, and links to them cannot reach back', () => {
    const html = read('index.html');
    const tags = html.match(/<(?:script|link)\b[^>]*https:\/\/(?:unpkg\.com|cdn\.jsdelivr\.net|cdnjs\.cloudflare\.com)[^>]*>/g).filter(t => !/rel="(preconnect|dns-prefetch)"/.test(t));
    assert.ok(tags.length >= 5);
    tags.forEach(t => assert.match(t, /integrity="sha384-[^"]+" crossorigin="anonymous"/, t));
    (html.match(/<a [^>]*href="https:[^>]*target="_blank"[^>]*>/g) || []).forEach(t => assert.match(t, /rel="noopener/, t));
    assert.doesNotMatch(read('renderers.js'), /window\.open\('https:[^)]*'_blank\\'\)/);
});
