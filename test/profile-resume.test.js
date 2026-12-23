import { after, before, beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { withFake } from '../fixtures/fake-helper.js';

const fixture = JSON.parse(readFileSync('fixtures/resume.json'));
const dir = mkdtempSync(join(tmpdir(), 'jobseek-profile-resume-'));
const file = name => join(dir, name);
const stored = name => JSON.parse(readFileSync(file(name)));
const put = (name, value) => writeFileSync(file(name), typeof value === 'string' ? value : JSON.stringify(value));
const previous = process.env.JOBSEEK_DATA;
let server, base;

const job = { id: 'aa', source: 'ashby', company: 'one', title: 'Backend Engineer', location: 'Pune, India', url: 'https://jobs.ashbyhq.com/one/aa',
  eligibility: 'eligible', verifiedAt: new Date().toISOString(), description: 'You will run Kafka in production. We value clear writing.' };

before(async () => {
  process.env.JOBSEEK_DATA = dir;
  ({ server } = await import('../server.js'));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  previous === undefined ? delete process.env.JOBSEEK_DATA : process.env.JOBSEEK_DATA = previous;
  rmSync(dir, { recursive: true });
});
beforeEach(() => {
  for (const name of readdirSync(dir)) rmSync(file(name), { recursive: true });
  put('resume.json', fixture);
  put('listings.json', { aa: { listing: job, state: { saved: false, applied: false, dismissed: false }, lastSeen: Date.now() } });
  put('preferences.json', { roleFamilies: ['backend'], locations: ['Pune'], boards: ['ashby:one'], chosen: true });
});

const call = async (method, path, body) => {
  const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', connection: 'close' }, body: body && JSON.stringify(body) });
  return { status: response.status, data: await response.json() };
};
const get = async path => (await call('GET', path)).data;
const entry = async (id = 'main') => (await get('/api/preferences')).profiles.find(p => p.id === id);
const own = (id = 'main') => `/api/search-profiles/${id}/resume`;
const make = async (id = 'main') => (await call('POST', own(id), {})).data.profiles.find(p => p.id === id).resume;
const changed = async id => Object.keys((await entry(id)).changed).sort();
const withKafka = { ...fixture, projects: [{ name: 'Stream', highlights: ['Ran Kafka in production for two years'] }] };
const reasons = async (id = 'main') => (await get('/api/jobs?profile=' + id))[0].reasons.join('\n');

test('A profile uses the master until it has a resume of its own, and each profile keeps its own', async () => {
  const { active: other } = (await call('POST', '/api/search-profiles', { name: 'Platform', roleFamilies: ['backend'] })).data;
  assert.deepEqual(await get('/api/resume?profile=main'), fixture);
  const slug = await make();
  assert.equal(slug, 'backend');
  assert.deepEqual(await get('/api/resume?profile=main'), fixture);
  await call('PUT', '/api/variants/' + slug, withKafka);
  assert.deepEqual(await get('/api/resume?profile=main'), withKafka);
  assert.deepEqual(await get('/api/resume?profile=' + other), fixture);
  assert.deepEqual(await get('/api/resume'), fixture);
  assert.match(await reasons(), /Matching skills: Kafka/);
  assert.doesNotMatch(await reasons(other), /Matching skills: Kafka/);
  assert.equal((await entry()).resume, slug);
  assert.equal((await entry(other)).resume, '');
});

test('Making a resume twice makes one file, and an empty master makes none', async () => {
  const made = await Promise.all([make(), make(), make()]);
  assert.deepEqual([new Set(made).size, readdirSync(file('variants'))], [1, ['backend.json']]);
  const { active } = (await call('POST', '/api/search-profiles', { name: 'Other', roleFamilies: ['backend'] })).data;
  put('resume.json', {});
  assert.equal((await call('POST', own(active), {})).status, 400);
  assert.equal(readdirSync(file('variants')).length, 1);
});

test('A linked file is never listed as an application, and is an ordinary copy once unlinked or its profile is deleted', async () => {
  const { active } = (await call('POST', '/api/search-profiles', { name: 'Platform', roleFamilies: ['backend'] })).data;
  const first = await make(), second = await make(active);
  const listed = async () => (await get('/api/variants')).map(v => v.slug).sort();
  assert.deepEqual(await listed(), []);
  await call('DELETE', own(), {});
  assert.deepEqual(await listed(), [first]);
  assert.equal((await entry()).resume, '');
  assert.deepEqual(await changed(), []);
  await call('DELETE', '/api/search-profiles/' + active, {});
  assert.deepEqual(await listed(), [first, second].sort());
});

test('A linked file that is gone falls back to the master and says so', async () => {
  const slug = await make();
  await call('PUT', '/api/variants/' + slug, withKafka);
  rmSync(file(`variants/${slug}.json`));
  const { resume, problem } = await entry();
  assert.deepEqual([resume, problem], ['', 'missing']);
  assert.deepEqual(await get('/api/resume?profile=main'), fixture);
  assert.doesNotMatch(await reasons(), /Matching skills: Kafka/);
  await make();
  assert.equal((await entry()).problem, '');
});

test('An unreadable linked file is an error everywhere it would be used, and preferences still open', async () => {
  const slug = await make();
  for (const text of ['{"meta":', '{"meta":{},"resume":{"work":"x"}}']) {
    put(`variants/${slug}.json`, text);
    for (const [method, path] of [['GET', '/api/jobs'], ['POST', '/api/jobs'], ['GET', '/api/insights'], ['POST', '/api/discover'], ['GET', '/api/resume?profile=main'], ['POST', own()]]) {
      const { status, data } = await call(method, path, method === 'POST' ? {} : undefined);
      assert.equal(status, 500, method + path);
      assert.match(data.error, /resume of “Backend” could not be read/, method + path);
    }
    assert.equal((await call('POST', '/api/jobs/aa/assess', { provider: 'claude' })).status, 500);
    assert.equal((await entry()).problem, 'unreadable');
    // The posting itself can still be read.
    assert.equal((await get('/api/jobs/aa?profile=main')).title, job.title);
    assert.equal(readFileSync(file(`variants/${slug}.json`), 'utf8'), text);
  }
  await call('DELETE', own(), {});
  assert.deepEqual(await get('/api/resume?profile=main'), fixture);
});

test('Only real changes to the master are named, until they are marked as checked', async () => {
  await make();
  assert.deepEqual(await changed(), []);
  const contact = { ...fixture.basics, name: 'New Name', email: 'new@example.org', phone: '1', url: 'https://new.example.org', location: { city: 'Goa' }, profiles: [] };
  // The editor writes fields in another order and leaves empty ones behind.
  const work = fixture.work.map(item => ({ summary: '', url: null, ...Object.fromEntries(Object.entries(item).reverse()) }));
  await call('PUT', '/api/resume', { ...fixture, work });
  assert.deepEqual(await changed(), []);
  // An old phone or address in the copy would reach an employer, so contact details are named too.
  await call('PUT', '/api/resume', { ...fixture, basics: contact, work });
  assert.deepEqual(await changed(), ['contact']);
  await call('PUT', own(), { changed: (await entry()).changed });
  const next = { ...fixture, basics: { ...contact, summary: 'New words.' }, projects: withKafka.projects };
  await call('PUT', '/api/resume', next);
  const seen = (await entry()).changed;
  assert.deepEqual(Object.keys(seen).sort(), ['basics', 'projects']);
  // A section changed after the notice was read is still named afterwards.
  await call('PUT', '/api/resume', { ...next, awards: [{ title: 'Late award' }] });
  assert.equal((await call('PUT', own(), { changed: seen })).status, 200);
  assert.deepEqual(await changed(), ['awards']);
  for (const bad of [null, [], { other: 'x' }, { work: 5 }]) assert.equal((await call('PUT', own(), { changed: bad })).status, 400);
  // Changing the copy is not a change to the master.
  await call('PUT', '/api/variants/backend', withKafka);
  assert.deepEqual(await changed(), ['awards']);
});

test('A new profile starts without the resume, note or checks of the one it copies', async () => {
  await make();
  await call('PUT', '/api/preferences', { focus: 'Lead with latency.', workplace: 'remote' });
  const made = (await call('POST', '/api/search-profiles?profile=main', { name: 'Copy', roleFamilies: ['backend'] })).data;
  assert.deepEqual([made.workplace, made.focus], ['remote', '']);
  const [first, second] = stored('preferences.json').profiles;
  assert.deepEqual([first.resume, first.focus, Object.keys(first.checked).length], ['backend', 'Lead with latency.', 7]);
  assert.deepEqual([second.resume, second.checked], [undefined, undefined]);
  assert.equal((await call('PUT', '/api/preferences', { focus: 'x'.repeat(501) })).status, 400);
  assert.equal((await call('PUT', '/api/preferences', { focus: 5 })).status, 400);
  // Saving the form keeps the link.
  await call('PUT', '/api/preferences?profile=main', { workplace: 'any' });
  assert.equal((await entry()).resume, 'backend');
});

test('An older file without the new fields works, and is not rewritten by reading', async () => {
  put('preferences.json', { boards: ['ashby:one'], excludedCompanies: [], chosen: true, active: 'x', profiles: [{ id: 'x', name: 'Old', roleFamilies: ['backend'] }] });
  const before = readFileSync(file('preferences.json'), 'utf8');
  const { resume, focus, problem, changed: list } = await entry('x');
  assert.deepEqual([resume, focus, problem, list], ['', '', '', {}]);
  assert.equal((await get('/api/jobs')).length, 1);
  assert.equal(readFileSync(file('preferences.json'), 'utf8'), before);
  assert.equal(existsSync(file('variants')), false);
  // A link without checks has nothing to compare with.
  await make('x');
  const saved = stored('preferences.json');
  delete saved.profiles[0].checked;
  put('preferences.json', saved);
  await call('PUT', '/api/resume', withKafka);
  assert.deepEqual(await changed('x'), []);
});

test('A fit check uses the resume of the profile and says which text it read', async () => {
  const slug = await make();
  await call('PUT', '/api/variants/' + slug, withKafka);
  const { active: other } = (await call('POST', '/api/search-profiles', { name: 'Platform', roleFamilies: ['backend'] })).data;
  await withFake('reply', async fake => {
    writeFileSync(join(fake, 'reply.json'), JSON.stringify({ met: [], gaps: [], dealBreakers: [], verdict: 'stretch' }));
    const assess = async id => (await call('POST', '/api/jobs/aa/assess?profile=' + id, { provider: 'claude' })).data;
    const read = async id => (await get('/api/jobs/aa?profile=' + id)).resume;
    const [one, two] = [await assess('main'), await assess(other)];
    assert.match(readFileSync(join(fake, 'calls'), 'utf8'), /^xx$/);
    assert.deepEqual([one.resume === await read('main'), two.resume === await read(other), one.resume === two.resume], [true, true, false]);
    await call('PUT', '/api/variants/' + slug, fixture);
    assert.notEqual(one.resume, await read('main'));
  });
});

test('A startup search sends the skills of the profile resume and never the note', async () => {
  const slug = await make();
  await call('PUT', '/api/preferences', { focus: 'Private note' });
  await call('PUT', '/api/variants/' + slug, { ...fixture, skills: [{ name: 'Data', keywords: ['Kafka'] }], work: [], projects: [] });
  await withFake('reply', async fake => {
    writeFileSync(join(fake, 'reply.json'), JSON.stringify({ roles: [], companies: [] }));
    assert.equal((await call('POST', '/api/discover', { provider: 'claude', request: '' })).status, 200);
    const prompt = readFileSync(join(fake, 'prompt'), 'utf8');
    assert.match(prompt, /"skills":\["Kafka"\]/);
    assert.doesNotMatch(prompt, /Private note/);
  });
});

test('A new application never takes the name of a profile resume whose file is gone', async () => {
  const slug = await make();
  rmSync(file(`variants/${slug}.json`));
  const created = (await call('POST', '/api/variants', { title: 'Backend', company: '', resume: fixture })).data.slug;
  assert.equal(created, 'backend-2');
  assert.deepEqual((await get('/api/variants')).map(app => app.slug), ['backend-2']);
  assert.equal((await entry()).problem, 'missing');
});
