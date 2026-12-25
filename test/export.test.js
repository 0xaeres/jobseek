import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import http from 'node:http';
import { inflateSync } from 'node:zlib';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const fixture = JSON.parse(readFileSync('fixtures/resume.json', 'utf8'));
const dir = mkdtempSync(join(tmpdir(), 'jobseek-exp-'));
const file = join(dir, 'resume.json');
let child, base;

before(async () => {
  child = spawn('node', ['server.js'], { env: { ...process.env, PORT: '0', JOBSEEK_DATA: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((res) => child.stdout.once('data', res));
  base = `http://127.0.0.1:${/:(\d+)/.exec(String(line))[1]}`;
});
after(() => child.kill());

const put = (body) => fetch(`${base}/api/resume`, { method: 'PUT', headers: { 'content-type': 'application/json', connection: 'close' }, body: JSON.stringify(body) });
const post = (raw) => fetch(`${base}/api/import-json`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: raw });
const pdf = async () => {
  const r = await fetch(`${base}/api/export.pdf`);
  return { r, buf: Buffer.from(await r.arrayBuffer()) };
};

// Chromium PDFs: one char per glyph, ToUnicode CMaps, one BT..ET block per text run.
// Returns pages as arrays of lines (runs grouped by baseline y, in file order).
function pdfPages(buf) {
  const s = buf.toString('latin1');
  const objs = {};
  for (const m of s.matchAll(/(\d+) 0 obj\n([\s\S]*?)endobj/g)) objs[m[1]] = m[2];
  const stream = (n) => {
    const o = objs[n], i = o.indexOf('stream\n') + 7;
    return inflateSync(Buffer.from(o.slice(i, o.lastIndexOf('endstream')), 'latin1')).toString('latin1');
  };
  const fontMaps = {};
  for (const [, name, n] of s.matchAll(/\/(F\d+) (\d+) 0 R/g)) {
    const map = (fontMaps[name] = new Map());
    const cm = stream(/\/ToUnicode (\d+) 0 R/.exec(objs[n])[1]);
    const u = (h) => String.fromCodePoint(parseInt(h, 16));
    for (const [, a] of cm.matchAll(/beginbfchar([\s\S]*?)endbfchar/g))
      for (const [, k, v] of a.matchAll(/<(\w+)> <(\w+)>/g)) map.set(k, u(v));
    for (const [, a] of cm.matchAll(/beginbfrange([\s\S]*?)endbfrange/g))
      for (const [, lo, hi, v] of a.matchAll(/<(\w+)> <(\w+)> <(\w+)>/g))
        for (let c = parseInt(lo, 16); c <= parseInt(hi, 16); c++) map.set(c.toString(16).padStart(4, '0').toUpperCase(), String.fromCodePoint(parseInt(v, 16) + c - parseInt(lo, 16)));
  }
  const kids = [...s.match(/\/Kids \[([^\]]*)\]/)[1].matchAll(/(\d+) 0 R/g)].map((m) => m[1]);
  return kids.map((k) => {
    const lines = new Map();
    for (const [, bt] of stream(/\/Contents (\d+) 0 R/.exec(objs[k])[1]).matchAll(/BT([\s\S]*?)ET/g)) {
      const font = /\/(F\d+) [\d.]+ Tf/.exec(bt)[1], y = /(\S+) (\S+) Tm/.exec(bt)[2];
      const text = [...bt.matchAll(/<(\w+)> Tj/g)].flatMap((m) => m[1].match(/..../g)).map((g) => fontMaps[font].get(g.toUpperCase()) ?? '?').join('');
      lines.set(y, (lines.get(y) ?? '') + text);
    }
    return [...lines.values()];
  });
}

test('export.pdf: valid PDF, headers, text has name and bullet, no split words or ligatures', async () => {
  assert.equal((await put(fixture)).status, 200);
  const { r, buf } = await pdf();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/pdf');
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="avery-quill.pdf"');
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  assert.match(buf.subarray(-16).toString('latin1'), /%%EOF\s*$/);
  const text = pdfPages(buf).flat().join(' ');
  assert.ok(text.includes('Avery Quill'), 'name');
  for (const b of fixture.work[0].highlights) assert.ok(text.includes(b), `bullet: ${b}`);
  assert.ok(!/[ﬁﬂ]/.test(text), 'ligature');
});

test('export.pdf: long resume paginates and no section heading ends a page', async () => {
  const heads = ['PROFESSIONAL SUMMARY', 'PROFESSIONAL EXPERIENCE', 'PROJECTS', 'EDUCATION', 'AWARDS', 'TECHNICAL SKILLS'];
  let multi = 0;
  for (let n = 5; n <= 16; n++) {
    await put({ ...fixture, work: Array.from({ length: n }, () => fixture.work[0]) });
    const pages = pdfPages((await pdf()).buf);
    if (pages.length > 1) multi++;
    for (const p of pages.slice(0, -1)) assert.ok(!heads.includes(p.at(-1).toUpperCase()), `n=${n}: page ends with heading "${p.at(-1)}"`);
  }
  assert.ok(multi > 0, 'some size paginated');
  assert.ok(pdfPages((await pdf()).buf).length >= 2, 'longest resume has 2+ pages');
});

const exported = async (resume) => { await put(resume); return pdfPages((await pdf()).buf); };

test('export.pdf: blank bullets and keywords are not printed, as in the preview', async () => {
  const work = [{ name: 'Acme', highlights: ['Kept', ...Array(120).fill('')] }];
  const pages = await exported({ ...fixture, work, projects: [{ name: 'Tool', keywords: ['', 'Rust', ''] }], skills: [{ name: 'Empty', keywords: [''] }] });
  assert.equal(pages.length, 1);
  assert.ok(pages[0].includes('Rust') && pages[0].includes('Empty'), pages[0].join('\n'));
});

test('export.pdf: contact and links share a line, as do a project description and its technologies', async () => {
  const bare = (name, more) => ({ name, highlights: ['Bullet of ' + name], ...more });
  const [page] = await exported({ ...fixture, projects: [...fixture.projects,
    bare('Nodesc', { keywords: ['Rust', 'Kafka'] }), bare('Notech', { description: 'Only words.' }), bare('Neither')] });
  assert.ok(page.includes('avery@example.com | 555-0100 | Springfield, IL, US | https://avery.example.com | GitHub'), page.join('\n'));
  assert.ok(page.includes('A small job queue. | Node.js | SQLite'), page.join('\n'));
  for (const line of ['Rust | Kafka', 'Only words.']) assert.ok(page.includes(line), line + '\n' + page.join('\n'));
  assert.equal(page[page.indexOf('Neither') + 1].replace('• ', '').trim(), 'Bullet of Neither');
  const [only] = await exported({ basics: { name: 'Solo', profiles: [{ network: 'GitHub', url: 'https://github.com/solo' }] } });
  assert.ok(only.includes('GitHub'), only.join('\n'));
});

test('export.pdf: a project description never ends a page without its bullets', async () => {
  const projects = Array.from({ length: 30 }, (_, i) => ({ ...fixture.projects[0], name: 'Queue ' + i }));
  for (let lines = 0; lines < 5; lines++) {
    const pages = await exported({ ...fixture, work: [{ ...fixture.work[0], highlights: Array(lines).fill('Filler') }], projects });
    assert.ok(pages.length > 1);
    for (const page of pages.slice(0, -1)) assert.doesNotMatch(page.at(-1), /A small job queue|Queue \d+$/, `${lines} lines`);
  }
});

test('a long name and many links wrap without overlap', async () => {
  const { render } = await import('../lib/render.js');
  const { chromium } = await import('playwright');
  const profiles = Array.from({ length: 9 }, (_, i) => ({ network: 'Profile network number ' + i, url: 'https://example.com/' + i }));
  const resume = { ...fixture, basics: { ...fixture.basics, name: 'Alexandria Montgomery-Featherstonehaugh '.repeat(3).trim(),
    url: 'https://example.com/' + 'x'.repeat(160), profiles } };
  const [first] = await exported(resume);
  const text = first.join('').replaceAll(' ', '');
  const order = [resume.basics.email, resume.basics.url, ...profiles.map(p => p.network.replaceAll(' ', ''))].map(v => text.indexOf(v));
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
  assert.ok(order[0] > 0, String(order));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 704, height: 800 } });
    await page.emulateMedia({ media: 'print' });
    await page.setContent(render(resume));
    const { outside, overlaps } = await page.evaluate(() => {
      const rects = [...document.querySelectorAll('.header h1, .header-title, .contact-row > *')].flatMap(e => [...e.getClientRects()]);
      const cross = (a, b) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 3;
      return { outside: rects.filter(r => r.left < 0 || r.right > 705).length,
        overlaps: rects.filter((a, i) => rects.slice(i + 1).some(b => cross(a, b))).length };
    });
    assert.deepEqual({ outside, overlaps }, { outside: 0, overlaps: 0 });
  } finally { await browser.close(); }
});

test('letter.pdf: a full-length letter still prints on one page', async () => {
  const { renderLetter } = await import('../lib/render.js');
  const { toPdf } = await import('../lib/pdf.js');
  const letter = ['Dear hiring team,', ...Array.from({ length: 4 }, () => 'I build reliable services and like small teams. '.repeat(7)), 'Sincerely,\nAvery'].join('\n\n');
  assert.equal(pdfPages(await toPdf(renderLetter(fixture, letter))).length, 1);
});

test('export.pdf: empty resume gives a valid PDF', async () => {
  assert.equal((await put({})).status, 200);
  const { r, buf } = await pdf();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="resume.pdf"');
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  assert.match(buf.subarray(-16).toString('latin1'), /%%EOF\s*$/);
  assert.equal(pdfPages(buf).length, 1);
});

const descendants = () => {
  const rows = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,command=']).toString().trim().split('\n').map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/));
  const seen = new Set([String(child.pid)]);
  for (let grew = true; grew;) { grew = false; for (const [, pid, ppid] of rows) if (seen.has(ppid) && !seen.has(pid)) { seen.add(pid); grew = true; } }
  seen.delete(String(child.pid));
  return rows.filter((r) => seen.has(r[1])).map((r) => r[3]);
};

test('two concurrent exports succeed and leave no chromium child running', async () => {
  await put(fixture);
  const rs = await Promise.all([pdf(), pdf()]);
  for (const { r, buf } of rs) { assert.equal(r.status, 200); assert.equal(buf.subarray(0, 5).toString(), '%PDF-'); }
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(descendants(), []);
});

test('export.json returns stored resume as pretty attachment', async () => {
  await put(fixture);
  const r = await fetch(`${base}/api/export.json`);
  assert.equal(r.headers.get('content-type'), 'application/json');
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="resume.json"');
  const text = await r.text();
  assert.deepEqual(JSON.parse(text), fixture);
  assert.equal(text, JSON.stringify(fixture, null, 2));
});

test('import-json stores a valid resume', async () => {
  await put({});
  const res = await post(JSON.stringify(fixture));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true });
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), fixture);
});

test('import-json rejects bad input with 400 and leaves file byte-identical', async () => {
  await put(fixture);
  const before = readFileSync(file);
  const bad = ['{"foo":1}', '{}', '[]', '[{"basics":{"name":"x"}}]', '{not json', '', 'null', '{"basics":{"name":5}}', '{"work":"x"}'];
  for (const raw of bad) {
    const res = await post(raw);
    assert.equal(res.status, 400, raw);
    assert.equal(typeof (await res.json()).error, 'string', raw);
    assert.ok(readFileSync(file).equals(before), `changed by ${raw}`);
  }
});

test('import-json over the size cap gets 413 and file unchanged', async () => {
  await put(fixture);
  const before = readFileSync(file);
  const res = await post(JSON.stringify({ basics: { name: 'x'.repeat(1_100_000) } }));
  assert.equal(res.status, 413);
  assert.ok(readFileSync(file).equals(before));
});

test('export.pdf: Chromium failure gives JSON 500 without attachment header', async () => {
  const c = spawn('node', ['server.js'], { env: { ...process.env, PORT: '0', JOBSEEK_DATA: dir, PLAYWRIGHT_BROWSERS_PATH: join(dir, 'none') }, stdio: ['ignore', 'pipe', 'ignore'] });
  try {
    const line = await new Promise((res) => c.stdout.once('data', res));
    const r = await fetch(`http://127.0.0.1:${/:(\d+)/.exec(String(line))[1]}/api/export.pdf`);
    assert.equal(r.status, 500);
    assert.equal(r.headers.get('content-disposition'), null);
    assert.deepEqual(await r.json(), { error: 'Internal error' });
  } finally { c.kill(); }
});

test('toPdf makes no network requests and runs no script', async () => {
  const { toPdf } = await import('../lib/pdf.js');
  const hits = [];
  const srv = http.createServer((q, s) => { hits.push(q.url); s.end(); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const u = `http://127.0.0.1:${srv.address().port}`;
  try {
    const buf = await toPdf(`<img src="${u}/img"><link rel="stylesheet" href="${u}/css"><script>fetch("${u}/js")</script><p>hi</p>`);
    assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
    assert.deepEqual(hits, []);
  } finally { srv.close(); }
});

test('hostile basics.name gives a safe filename header', async () => {
  await put({ basics: { name: 'a"\r\nX: y' } });
  const { r } = await pdf();
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-disposition'), 'attachment; filename="a-x-y.pdf"');
  assert.equal(r.headers.get('x'), null);
});

test('foreign Host header gets 403 on export and import routes', async () => {
  const hit = (method, path) => new Promise((res, rej) => {
    const q = http.request(new URL(base + path), { method, headers: { host: 'evil.example' } }, (s) => { s.resume(); res(s.statusCode); });
    q.on('error', rej); q.end(method === 'POST' ? '{}' : undefined);
  });
  assert.equal(await hit('GET', '/api/export.pdf'), 403);
  assert.equal(await hit('GET', '/api/export.json'), 403);
  assert.equal(await hit('POST', '/api/import-json'), 403);
});
