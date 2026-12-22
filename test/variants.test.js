import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import http from 'node:http';
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixture = JSON.parse(readFileSync('fixtures/resume.json', 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'jobseek-var-'));
const vdir = join(dir, 'variants');
const baseFile = join(dir, 'resume.json');
let child, base, baseBytes;

before(async () => {
  writeFileSync(baseFile, JSON.stringify(fixture, null, 2));
  baseBytes = readFileSync(baseFile);
  child = spawn('node', ['server.js'], { env: { ...process.env, PORT: '0', JOBSEEK_DATA: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((res) => child.stdout.once('data', res));
  base = `http://127.0.0.1:${/:(\d+)/.exec(String(line))[1]}`;
});
after(() => { child.kill(); });

const call = (method, path, body) => fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
const mk = (over = {}) => ({ title: 'Engineer', company: 'Acme', resume: fixture, keywords: ['node'], scoreBefore: { matched: 1, total: 4 }, scoreAfter: { matched: 3, total: 4 }, jobText: 'job text', ...over });
const create = async (over) => { const r = await call('POST', '/api/variants', mk(over)); return { r, j: await r.json() }; };
// raw request: fetch normalizes dot segments, so use http for traversal paths
const raw = (path, method = 'GET') => new Promise((resolve, reject) => {
  const u = new URL(base);
  const q = http.request({ host: u.hostname, port: u.port, path, method }, (res) => {
    const c = []; res.on('data', (d) => c.push(d)); res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(c).toString() }));
  });
  q.on('error', reject); q.end(method === 'PUT' || method === 'POST' ? JSON.stringify(fixture) : undefined);
});

test('create, get, list (metadata only), put, preview, json, pdf, delete', async () => {
  const { r, j } = await create({ title: 'Senior Engineer', company: 'Acme Corp' });
  assert.equal(r.status, 200);
  assert.equal(j.slug, 'acme-corp-senior-engineer');
  const f = JSON.parse(readFileSync(join(vdir, `${j.slug}.json`), 'utf8'));
  assert.equal(f.meta.title, 'Senior Engineer');
  assert.equal(f.meta.jobText, 'job text');
  assert.ok(!Number.isNaN(Date.parse(f.meta.createdAt)));
  assert.deepEqual(f.resume, fixture);

  const g = await (await call('GET', `/api/variants/${j.slug}`)).json();
  assert.deepEqual(g.resume, fixture);
  assert.equal(g.meta.company, 'Acme Corp');

  const list = await (await call('GET', '/api/variants')).json();
  const row = list.find((x) => x.slug === j.slug);
  assert.equal(row.title, 'Senior Engineer');
  assert.deepEqual(row.keywords, ['node']);
  assert.ok(!('jobText' in row) && !('resume' in row));

  const edited = { ...fixture, basics: { ...fixture.basics, name: 'Variant Person' } };
  assert.equal((await call('PUT', `/api/variants/${j.slug}`, edited)).status, 200);
  const after = JSON.parse(readFileSync(join(vdir, `${j.slug}.json`), 'utf8'));
  assert.equal(after.resume.basics.name, 'Variant Person');
  assert.equal(after.meta.title, 'Senior Engineer');

  const html = await (await call('GET', `/preview?variant=${j.slug}`)).text();
  assert.match(html, /Variant Person/);
  assert.ok(!(await (await call('GET', '/preview')).text()).includes('Variant Person'));

  const jr = await call('GET', `/api/variants/${j.slug}/export.json`);
  assert.match(jr.headers.get('content-disposition'), /attachment/);
  assert.equal((await jr.json()).basics.name, 'Variant Person');

  const pr = await call('GET', `/api/variants/${j.slug}/export.pdf`);
  assert.equal(pr.headers.get('content-disposition'), 'attachment; filename="variant-person.pdf"');
  assert.equal(Buffer.from(await pr.arrayBuffer()).subarray(0, 5).toString(), '%PDF-');

  assert.equal((await call('DELETE', `/api/variants/${j.slug}`)).status, 200);
  assert.ok(!existsSync(join(vdir, `${j.slug}.json`)));
  assert.equal((await call('GET', `/api/variants/${j.slug}`)).status, 404);
});

test('slug from hostile and unicode titles is safe', async () => {
  for (const [title, company, want] of [
    ['../../etc/passwd', '', /^[a-z0-9-]+$/], ['..', '..', /^variant(-\d+)?$/], ['日本語', '日本', /^variant(-\d+)?$/],
    ['__proto__', '', /^proto$/], ['a/b\\c', 'x', /^x-a-b-c$/], ['x'.repeat(200), 'y', /^.{1,60}$/],
  ]) {
    const { r, j } = await create({ title, company });
    assert.equal(r.status, 200, title);
    assert.match(j.slug, want);
    assert.match(j.slug, /^[a-z0-9-]{1,64}$/);
    assert.ok(existsSync(join(vdir, `${j.slug}.json`)));
  }
  assert.deepEqual(readdirSync(dir).sort(), ['resume.json', 'variants']);
});

test('same title twice gets -2, -3; concurrent posts get distinct slugs', async () => {
  const a = (await create({ title: 'Dup', company: 'Same' })).j.slug;
  const b = (await create({ title: 'Dup', company: 'Same' })).j.slug;
  const c = (await create({ title: 'Dup', company: 'Same' })).j.slug;
  assert.deepEqual([a, b, c], ['same-dup', 'same-dup-2', 'same-dup-3']);
  const rs = await Promise.all(Array.from({ length: 6 }, () => create({ title: 'Race', company: 'R' })));
  assert.equal(new Set(rs.map((x) => x.j.slug)).size, 6);
});

test('list is newest first', async () => {
  const s = [];
  for (const t of ['ord1', 'ord2', 'ord3']) s.push((await create({ title: t, company: 'ord' })).j.slug);
  const list = (await (await call('GET', '/api/variants')).json()).map((x) => x.slug);
  assert.deepEqual(list.filter((x) => s.includes(x)), s.reverse());
});

test('wrong shapes rejected, no file written or changed', async () => {
  const before = readdirSync(vdir).sort();
  const bad = [
    mk({ resume: { basics: 5 } }), mk({ resume: { work: [{ highlights: [1] }] } }), mk({ resume: [] }),
    mk({ title: 5 }), mk({ company: null }), mk({ keywords: 'x' }), mk({ keywords: [1] }),
    mk({ scoreBefore: 3 }), mk({ scoreAfter: { matched: 'a', total: 1 } }), mk({ scoreBefore: { matched: 1 } }),
    mk({ jobText: 5 }), mk({ jobText: 'x'.repeat(50 * 1024 + 1) }), null, [],
  ];
  for (const b of bad) assert.equal((await call('POST', '/api/variants', b)).status, 400, JSON.stringify(b)?.slice(0, 60));
  assert.equal((await call('POST', '/api/variants', mk({ scoreBefore: null, scoreAfter: null }))).status, 200);
  assert.equal(readdirSync(vdir).length, before.length + 1);
  const { j } = await create({ title: 'shape', company: 'put' });
  const f = join(vdir, `${j.slug}.json`), bytes = readFileSync(f);
  for (const r of [{ basics: 5 }, [], { work: 'x' }]) assert.equal((await call('PUT', `/api/variants/${j.slug}`, r)).status, 400);
  assert.deepEqual(readFileSync(f), bytes);
});

test('unknown slug: get, put, delete, preview, exports are 404; put creates nothing', async () => {
  const n = readdirSync(vdir).length;
  for (const [m, p] of [['GET', '/api/variants/nope'], ['PUT', '/api/variants/nope'], ['DELETE', '/api/variants/nope'],
    ['GET', '/preview?variant=nope'], ['GET', '/api/variants/nope/export.pdf'], ['GET', '/api/variants/nope/export.json']]) {
    const r = await raw(p, m);
    assert.equal(r.status, 404, `${m} ${p}`);
    assert.ok(JSON.parse(r.body).error);
  }
  assert.equal(readdirSync(vdir).length, n);
});

test('path-escape slugs on every route never read, write or delete outside variants', async () => {
  writeFileSync(join(dir, 'secret.json'), JSON.stringify({ meta: {}, resume: { basics: { name: 'LEAKED' } } }));
  const slugs = ['..', '%2e%2e', '%2e%2e%2f', '..%2fsecret', 'a/b', 'a%2fb', '%5c..%5csecret', '..%5csecret', 'x'.repeat(5000), 'a'.repeat(65), '__proto__', 'constructor', 'toString', '', '%00', 'A', 'a.b'];
  for (const s of slugs) {
    for (const [m, suffix] of [['GET', ''], ['PUT', ''], ['DELETE', ''], ['GET', '/export.pdf'], ['GET', '/export.json']]) {
      const r = await raw(`/api/variants/${s}${suffix}`, m);
      // the URL parser folds `/api/variants/../export.pdf` into the base export route: legit, reads nothing from variants
      const folded = ['..', '%2e%2e'].includes(s) && suffix && m === 'GET';
      assert.ok(folded || [400, 404].includes(r.status), `${m} ${s.slice(0, 20)}${suffix} -> ${r.status}`);
      assert.ok(!r.body.includes('LEAKED'));
    }
    const p = await raw(`/preview?variant=${s}`);
    assert.ok([400, 404].includes(p.status), `preview ${s.slice(0, 20)} -> ${p.status}`);
    assert.ok(!p.body.includes('LEAKED'));
  }
  assert.ok(existsSync(join(dir, 'secret.json')));
  assert.deepEqual(readFileSync(baseFile), baseBytes);
});

test('corrupt variant: JSON error without path, server stays up, list still works', async () => {
  writeFileSync(join(vdir, 'corrupt.json'), '{not json');
  writeFileSync(join(vdir, 'badshape.json'), JSON.stringify({ meta: 5 }));
  for (const [m, p] of [['GET', '/api/variants/corrupt'], ['PUT', '/api/variants/corrupt'], ['GET', '/preview?variant=corrupt'],
    ['GET', '/api/variants/corrupt/export.json'], ['GET', '/api/variants/corrupt/export.pdf'], ['GET', '/api/variants/badshape']]) {
    const r = await raw(p, m);
    assert.ok(r.status >= 400, `${m} ${p}`);
    const e = JSON.parse(r.body).error;
    assert.ok(e && !e.includes(dir) && !e.includes('/'), e);
  }
  assert.equal((await call('GET', '/api/variants')).status, 200);
  assert.equal((await call('GET', '/api/resume')).status, 200);
  assert.equal((await call('DELETE', '/api/variants/corrupt')).status, 200);
  await call('DELETE', '/api/variants/badshape');
});

test('documents saved alone keep the stored resume, and the page address new stays free', async () => {
  const { j: { slug } } = await create({ title: 'New', company: '', jobText: 'Please do not contact anyone directly.' });
  assert.equal(slug, 'new-2');
  const path = '/api/variants/' + slug;
  const edited = { ...fixture, basics: { ...fixture.basics, name: 'Edited Elsewhere' } };
  assert.equal((await call('PUT', path + '/documents', { resume: edited })).status, 200);
  assert.equal((await call('PUT', path + '/documents', { letter: 'Hello' })).status, 200);
  const { resume, meta, noContact } = await (await call('GET', path)).json();
  assert.deepEqual([resume.basics.name, meta.letter, noContact], ['Edited Elsewhere', 'Hello', true]);
  for (const body of [null, { resume: null }, { resume: 'x' }]) assert.equal((await call('PUT', path + '/documents', body)).status, 400);
  const { claims } = await (await call('POST', '/api/claims', { slug, resume, letter: 'I led 9 teams.' })).json();
  assert.match(claims[0].warning, /9teams/);
  assert.equal((await (await call('GET', path)).json()).meta.letter, 'Hello');
  assert.equal((await call('POST', '/api/claims', { letter: 'x' })).status, 400);
});

test('cap of 200: 201st is 409', async () => {
  const have = readdirSync(vdir).filter((f) => f.endsWith('.json')).length;
  const body = JSON.stringify({ meta: { title: 't', company: 'c', createdAt: new Date().toISOString(), keywords: [], scoreBefore: null, scoreAfter: null, jobText: '' }, resume: {} });
  for (let i = have; i < 200; i++) writeFileSync(join(vdir, `fill-${i}.json`), body);
  const r = await call('POST', '/api/variants', mk());
  assert.equal(r.status, 409);
  assert.match((await r.json()).error, /200/);
  assert.equal(readdirSync(vdir).length, 200);
  for (const f of readdirSync(vdir).filter((f) => f.startsWith('fill-'))) await call('DELETE', `/api/variants/${f.slice(0, -5)}`);
});

test('body cap and host check apply', async () => {
  const big = await call('POST', '/api/variants', mk({ jobText: 'x'.repeat(1_100_000) }));
  assert.equal(big.status, 413);
  const r = await new Promise((resolve) => http.get({ host: '127.0.0.1', port: new URL(base).port, path: '/api/variants', headers: { host: 'evil.example' } }, (res) => { res.resume(); resolve(res.statusCode); }));
  assert.equal(r, 403);
});

test('base resume file bytes identical after everything', () => {
  assert.deepEqual(readFileSync(baseFile), baseBytes);
});
