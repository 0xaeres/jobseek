import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { render } from '../lib/render.js';

const fixture = JSON.parse(readFileSync('fixtures/resume.json', 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'jobseek-'));
const file = join(dir, 'resume.json');
let child, base;

before(async () => {
  child = spawn('node', ['server.js'], { env: { ...process.env, PORT: '0', JOBSEEK_DATA: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((res) => child.stdout.once('data', res));
  base = `http://127.0.0.1:${/:(\d+)/.exec(String(line))[1]}`;
});
after(() => child.kill());

const put = (body, raw) => fetch(`${base}/api/resume`, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: raw ?? JSON.stringify(body) });

test('no file: GET returns {}', async () => {
  const r = await fetch(`${base}/api/resume`);
  assert.equal(r.status, 200);
  assert.deepEqual(await r.json(), {});
});

test('fixture round-trips through PUT then GET', async () => {
  assert.equal((await put(fixture)).status, 200);
  assert.deepEqual(await (await fetch(`${base}/api/resume`)).json(), fixture);
});

test('preview contains name, every section heading, every bullet', async () => {
  const html = await (await fetch(`${base}/preview`)).text();
  assert.ok(html.includes('Avery Quill'));
  for (const h of ['Professional summary', 'Professional experience', 'Projects', 'Education', 'Awards', 'Technical skills']) assert.ok(html.includes(`>${h}<`), h);
  for (const b of [...fixture.work[0].highlights, ...fixture.projects[0].highlights]) assert.ok(html.includes(b), b);
});

test('GET / serves the app shell and nothing of the old screens', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /<div id="app"><\/div>/);
  assert.deepEqual([...html.matchAll(/(?:src|href)="([^"]+)"/g)].map(m => m[1]), ['/icon.svg', '/theme.css', '/studio.js']);
  assert.doesNotMatch(html, /<dialog|<iframe|<form/);
});

test('empty resume renders without sections or throwing', () => {
  const html = render({});
  assert.ok(!html.includes('class="section-title"'));
  assert.ok(html.startsWith('<!DOCTYPE html>'));
});

test('missing optional sections are omitted', () => {
  const html = render({ basics: { name: 'Zed' }, skills: fixture.skills });
  assert.ok(html.includes('>Technical skills<'));
  for (const h of ['Professional summary', 'Professional experience', 'Projects', 'Education', 'Awards']) assert.ok(!html.includes(`>${h}<`), h);
});

test('HTML in a field is escaped', () => {
  const html = render({ basics: { name: '<script>alert(1)</script>' }, work: [{ name: 'X', highlights: ['<script>alert(1)</script>'] }] });
  assert.ok(!html.includes('<script>'));
  assert.ok(html.includes('&lt;script&gt;alert(1)&lt;/script&gt;'));
});

test('5,000-char bullet renders', () => {
  const long = 'a'.repeat(5000);
  assert.ok(render({ work: [{ name: 'X', highlights: [long] }] }).includes(long));
});

test('no fi/fl ligature chars, ligatures off', () => {
  const html = render(fixture);
  assert.ok(!/[ﬁﬂ]/.test(html));
  assert.match(html, /font-variant-ligatures:\s*none/);
});

test('corrupt file on disk: GET gives JSON 500, server stays up', async () => {
  writeFileSync(file, '{not json');
  const r = await fetch(`${base}/api/resume`);
  assert.equal(r.status, 500);
  assert.match((await r.json()).error, /corrupt/i);
  assert.equal((await fetch(`${base}/preview`)).status, 500);
  assert.equal((await fetch(`${base}/`)).status, 200);
});

test('wrong-shape PUT returns 400, file bytes unchanged', async () => {
  writeFileSync(file, JSON.stringify(fixture));
  const before = readFileSync(file);
  const bad = [[], 'x', { basics: [] }, { basics: { name: 5 } }, { work: {} }, { work: [1] },
    { work: [{ highlights: 'x' }] }, { work: [{ highlights: [1] }] }, { skills: [{ keywords: [null] }] }];
  for (const b of bad) {
    const r = await put(b);
    assert.equal(r.status, 400, JSON.stringify(b));
    assert.ok((await r.json()).error);
  }
  assert.equal((await put(null, '{broken')).status, 400);
  assert.deepEqual(readFileSync(file), before);
  assert.ok(!existsSync(file + '.tmp'));
});

test('PUT with bad profiles returns 400, file untouched', async () => {
  writeFileSync(file, JSON.stringify(fixture));
  const before = readFileSync(file);
  for (const profiles of [[null], [{ url: 5 }], [{ network: 1 }], [{ username: [] }], 'x']) {
    const r = await put({ basics: { name: 'a', profiles } });
    assert.equal(r.status, 400, JSON.stringify(profiles));
  }
  assert.deepEqual(readFileSync(file), before);
});

test('render survives non-string profile url', () => {
  assert.doesNotThrow(() => render({ basics: { name: 'a', profiles: [null, { url: 5 }, { network: 3 }] } }));
});

test('links: no javascript: href, no raw quote inside href', () => {
  const html = render({ basics: { name: 'a', url: 'javascript:alert(1)', email: 'a"onmouseover=x@b', phone: '5"5',
    profiles: [{ url: ' javascript:x' }] } });
  assert.ok(!/href="\s*javascript/i.test(html));
  for (const [, v] of html.matchAll(/href="([^]*?)>/g)) assert.ok(/^[^"]*"$/.test(v.replace(/"$/, '"')) && !v.slice(0, -1).includes('"'), v);
  assert.ok(!html.includes('"onmouseover'));
});

const raw = (path, host) => new Promise((resolve, reject) => {
  const u = new URL(base);
  const r = http.request({ host: u.hostname, port: u.port, path, headers: host ? { host } : {} }, (res) => {
    res.resume(); res.on('end', () => resolve(res.statusCode));
  });
  r.on('error', reject); r.end();
});

test('foreign Host header gets 403 (DNS rebinding)', async () => {
  assert.equal(await raw('/api/resume', 'evil.example.com'), 403);
  assert.equal(await raw('/api/resume', 'evil.example.com:80'), 403);
  assert.equal(await raw('/api/resume', 'localhost:1234'), 200);
  assert.equal(await raw('/api/resume', '[::1]:1234'), 200);
  assert.equal(await raw('/api/resume', '127.0.0.1'), 200);
});

test('malformed request URL gets 400', async () => {
  assert.equal(await raw('//['), 400);
});

test('body over 1 MB gets 413, file untouched', async () => {
  writeFileSync(file, JSON.stringify(fixture));
  const before = readFileSync(file);
  const r = await put(null, JSON.stringify({ basics: { name: 'x'.repeat(1_100_000) } }));
  assert.equal(r.status, 413);
  assert.deepEqual(readFileSync(file), before);
});

test('corrupt-file error hides absolute path', async () => {
  writeFileSync(file, '{nope');
  const msg = (await (await fetch(`${base}/api/resume`)).json()).error;
  assert.ok(!msg.includes(dir), msg);
});
