import test from 'node:test';
import assert from 'node:assert/strict';
import { linesOver } from '../lib/pdf.js';
import { render } from '../lib/render.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FAKE, withFake } from '../fixtures/fake-helper.js';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { build } from '../lib/builder.js';
import { reviewClaims } from '../lib/impact.js';
import * as variants from '../lib/variants.js';
import { applyEdits, outdated } from '../ui/edits.js';

const bullet = i => 'Shipped service number ' + i;
const tall = n => ({ basics: { name: 'Ada' }, work: [{ name: 'Acme', highlights: Array.from({ length: n }, (_, i) => bullet(i)) }] });

test('measures the lines past page one, and none when it fits', async () => {
  assert.equal(await linesOver(render(tall(10))), 0);
  const over = await linesOver(render(tall(80)));
  assert.ok(over > 5 && over < 40, String(over));
});

test('a measurement that takes too long or fails counts as no overflow', async () => {
  assert.equal(await linesOver(render(tall(80)), 1), 0);
  assert.equal(await linesOver(null), 0);
});

const edit = (field, extra = {}) => ({ field, text: '', reason: 'Least tied to this job.', outcome: '', measure: '', contribution: '', emphasis: '', ...extra });
const cut = (field, extra) => edit(field, { cut: true, ...extra });
const reply = edits => ({ requirements: [], edits, question: '', company: '', title: '', letter: '', outreach: '' });
const long = tall(80);
long.projects = [{ name: 'Tool', highlights: ['Only bullet', ''] }, { name: 'Other', highlights: ['First', 'Second'] }];
long.awards = [{ title: 'Prize', summary: 'Won it' }];

async function review(resume, edits, extra = { onePage: true }, provider = 'claude') {
  return withFake('reply', async dir => {
    writeFileSync(join(dir, 'reply.json'), JSON.stringify(reply(edits)));
    const result = await build({ resume, provider, ...extra });
    const sent = readFileSync(join(dir, 'prompt'), 'utf8');
    return { ...result, prompt: sent, args: JSON.parse(readFileSync(join(dir, 'args'), 'utf8')) };
  });
}
const schemaOf = args => JSON.parse(args[args.indexOf('--json-schema') + 1]).properties.edits.items;

test('a resume that runs over asks for shortening and then cuts, by how many lines', async () => {
  const { prompt, args, onePage } = await review(long, []);
  const over = await linesOver(render(long));
  assert.ok(prompt.includes(`runs past one page by about ${over} lines`), prompt.slice(-4000));
  assert.ok(prompt.indexOf('shorten wordy bullets') < prompt.indexOf('propose cutting'));
  assert.match(prompt, /does not count toward the limit of four/);
  assert.match(prompt, /"emphasis":"","cut":false\}/);
  assert.deepEqual(schemaOf(args).properties.cut, { type: 'boolean' });
  assert.equal(onePage, true);
});

test('a resume on one page, or one that need not fit, is asked for no cuts and gets none', async () => {
  for (const [resume, extra] of [[tall(10), { onePage: true }], [long, {}]]) {
    const { prompt, args, edits } = await review(resume, [cut('work.0.highlights.0')], extra);
    assert.doesNotMatch(prompt, /"cut"|past one page/);
    assert.equal(schemaOf(args).properties.cut, undefined);
    assert.deepEqual(edits, []);
  }
});

test('a cut takes out an existing bullet of work or projects and nothing else', async () => {
  const { edits, feedback } = await review(long, [cut('work.0.highlights.1'), cut('projects.0.highlights.1'),
    cut('projects.0.highlights.7'), cut('awards.0.summary'), cut('basics.summary'), cut('projects.1.description')]);
  assert.deepEqual(edits, [{ field: 'work.0.highlights.1', label: 'Acme · Bullet 2', before: bullet(1), after: '', warning: '', reason: 'Least tied to this job.', bold: '', cut: true }]);
  assert.deepEqual(feedback, []);
});

test('a cut never leaves an entry without a printed bullet', async () => {
  const { edits } = await review(long, [cut('projects.0.highlights.0'), cut('projects.1.highlights.0'), cut('projects.1.highlights.1')]);
  assert.deepEqual(edits.map(e => e.field), ['projects.1.highlights.0']);
});

test('a rewrite of a bullet wins over its cut, and advice alone does not', async () => {
  const rewrite = edit('work.0.highlights.0', { text: 'Shipped it' });
  const { edits } = await review(long, [cut('work.0.highlights.0'), rewrite, edit('work.0.highlights.1'), cut('work.0.highlights.1')]);
  assert.deepEqual(edits.map(e => [e.field, e.after, !!e.cut]), [['work.0.highlights.0', 'Shipped it', false], ['work.0.highlights.1', '', true]]);
});


const lines = ['Added latency telemetry with Kafka to every service', 'Moved every service to containers', 'Wrote the onboarding notes'];
const whole = { basics: { name: 'Ada' }, work: [{ name: 'Acme', highlights: lines, emphasis: [{ line: lines[0], phrase: 'Kafka' }] }] };
const removal = i => ({ field: 'work.0.highlights.' + i, label: 'Acme · Bullet ' + (i + 1), before: lines[i], after: '', warning: '', reason: 'Least tied.', bold: '', cut: true });
const decided = (edits, decision) => edits.map(e => ({ ...e, decision }));
const marked = (resume, letter, edits) => reviewClaims(resume, { letter, edits }).map(c => c.warning);

test('a sentence that rests on a cut bullet is marked when the cut is kept, not when it is left in', () => {
  const cuts = [removal(0)], after = applyEdits(whole, cuts);
  for (const letter of ['I built latency telemetry with Kafka for every service.', 'I added latency telemetry to every service.']) {
    assert.match(marked(after, letter, decided(cuts, 'accepted'))[0], /^Cut bullet/, letter);
    assert.deepEqual(marked(whole, letter, decided(cuts, 'rejected')), [''], letter);
  }
  assert.deepEqual(marked(after, 'I moved every service to containers.', decided(cuts, 'accepted')), ['']);
});

test('a kept cut is still known after a later edit of the bullet now in its place', () => withFake('reply', async dir => {
  const old = process.env.JOBSEEK_DATA;
  process.env.JOBSEEK_DATA = dir;
  try {
    const cuts = [removal(0)], letter = 'I added latency telemetry to every service.';
    const slug = variants.create({ title: 'T', company: 'C', letter, resume: applyEdits(whole, cuts), edits: decided(cuts, 'accepted') });
    const { resume } = variants.get(slug), field = 'work.0.highlights.0';
    const edits = [{ field, label: 'Acme', before: resume.work[0].highlights[0], after: resume.work[0].highlights[0] + ' again', decision: 'accepted' }];
    variants.put(slug, applyEdits(resume, edits), { edits });
    assert.match(variants.get(slug).meta.claims.map(c => c.warning).join(), /Cut bullet/);
  } finally { if (old === undefined) delete process.env.JOBSEEK_DATA; else process.env.JOBSEEK_DATA = old; }
}));

test('a bullet changed since the review makes its cut outdated', () => {
  const changed = structuredClone(whole);
  changed.work[0].highlights[0] = 'Added tracing';
  assert.deepEqual(outdated(changed, [removal(0)]).map(e => e.field), ['work.0.highlights.0']);
});

test('saving a kept cut stores no blank bullet, no bold mark, and requirements that still point at their lines', () => withFake('reply', async dir => {
  const old = process.env.JOBSEEK_DATA;
  process.env.JOBSEEK_DATA = dir;
  try {
    const cuts = [removal(0)];
    const requirement = i => ({ requirement: 'R' + i, path: 'work.0.highlights.' + i, quote: lines[i], gap: false });
    const slug = variants.create({ title: 'T', company: 'C', resume: applyEdits(whole, cuts), edits: decided(cuts, 'accepted'), requirements: [0, 1, 2].map(requirement) });
    const { resume, meta } = variants.get(slug);
    assert.deepEqual(resume.work[0], { name: 'Acme', highlights: lines.slice(1) });
    assert.deepEqual(meta.requirements, [{ requirement: 'R0', path: '', quote: '', gap: true },
      { ...requirement(1), path: 'work.0.highlights.0' }, { ...requirement(2), path: 'work.0.highlights.1' }]);
    // A later review without new requirements moves the stored ones too.
    const next = [{ ...removal(1), field: 'work.0.highlights.0' }];
    variants.put(slug, applyEdits(resume, next), { edits: decided(next, 'accepted') });
    assert.deepEqual(variants.get(slug).meta.requirements.map(r => [r.path, r.gap]), [['', true], ['', true], ['work.0.highlights.0', false]]);
    // A cut left in changes nothing.
    const kept = variants.create({ title: 'K', company: 'C', resume: whole, edits: decided(cuts, 'rejected'), requirements: [requirement(1)] });
    assert.deepEqual(variants.get(kept).resume, whole);
    assert.equal(variants.get(kept).meta.requirements[0].path, 'work.0.highlights.1');
  } finally { if (old === undefined) delete process.env.JOBSEEK_DATA; else process.env.JOBSEEK_DATA = old; }
}));

// A server on its own data, with the fake assistant. `env` can take the PDF browser away.
async function serve(t, env = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jobseek-cuts-'));
  const bin = join(dir, 'claude');
  writeFileSync(bin, `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
  writeFileSync(join(dir, 'reply.json'), JSON.stringify({ ...reply([cut('work.0.highlights.0')]), letter: 'Hello.' }));
  const child = spawn(process.execPath, ['server.js'], { env: { ...process.env, PORT: '0', JOBSEEK_DATA: dir, CLAUDE_BIN: bin,
    FAKE_CLAUDE_MODE: 'reply', FAKE_CLAUDE_DIR: dir, ...env }, stdio: ['ignore', 'pipe', 'inherit'] });
  t.after(() => { child.kill(); rmSync(dir, { recursive: true, force: true }); });
  const base = String(await new Promise(done => child.stdout.once('data', done))).trim().split(' ').pop();
  const call = async (path, body, method = 'POST') => {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    return { status: response.status, ...await response.json() };
  };
  return { call, prompt: () => readFileSync(join(dir, 'prompt'), 'utf8') };
}
const posting = 'We need an engineer to own delivery and reliability for our small product team in Delhi, India.';

test('the server asks for cuts only for a new application or a saved application copy', async t => {
  const { call, prompt } = await serve(t);
  const ask = async body => {
    const result = await call('/api/build', { provider: 'claude', resume: long, ...body });
    assert.equal(result.status, 200, result.error);
    return [result.onePage, result.edits.length, prompt().includes('past one page')];
  };
  const { slug } = await call('/api/variants', { title: 'T', company: 'C', resume: long });
  await call('/api/resume', long, 'PUT');
  const settings = await call('/api/search-profiles', { name: 'Backend', roleFamilies: ['backend'] });
  assert.equal(settings.status, 201, settings.error);
  const own = (await call(`/api/search-profiles/${settings.active}/resume`, {})).profiles.find(p => p.id === settings.active).resume;
  assert.ok(own);
  assert.deepEqual(await ask({ application: true, jobText: posting }), [true, 1, true]);
  assert.deepEqual(await ask({ slug }), [true, 1, true]);
  // The master resume, a profile's resume and whatever the browser claims.
  assert.deepEqual(await ask({}), [false, 0, false]);
  assert.deepEqual(await ask({ slug: own, onePage: true }), [false, 0, false]);
  assert.deepEqual(await ask({ onePage: true }), [false, 0, false]);
  assert.equal((await call('/api/build', { provider: 'claude', resume: long, slug: 'nothing-here' })).status, 404);
});

test('a draft still arrives, without cuts, when the resume cannot be measured', async t => {
  const { call, prompt } = await serve(t, { PLAYWRIGHT_BROWSERS_PATH: '/nonexistent' });
  const result = await call('/api/build', { provider: 'claude', resume: long, application: true, jobText: posting });
  assert.equal(result.status, 200, result.error);
  assert.deepEqual(result.edits, []);
  assert.ok(!prompt().includes('past one page'));
});
