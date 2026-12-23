import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProfile, deleteProfile, openProfile, preferences, savePreferences, search, storedJobs } from '../lib/jobs.js';
import { listings, remember, updateListing } from '../lib/listings.js';
import { searchYC } from '../lib/yc.js';
import { runDiscovery } from '../lib/discover.js';
import { withFake } from '../fixtures/fake-helper.js';
import { company, page, posting } from '../fixtures/yc.js';

const resume = JSON.parse(readFileSync('fixtures/resume.json'));
const old = { roleFamilies: ['applied AI', 'backend', 'voice agents'], locations: ['Pune'], workplace: 'remote', employerType: 'startup', preferYC: false,
  preferRecentlyFunded: false, fundingWindowDays: 90, excludedCompanies: ['acme'], roles: 'platform', boards: ['ashby:one'], chosen: true };

function store(t, prefs) {
  const before = process.env.JOBSEEK_DATA;
  const dir = mkdtempSync(join(tmpdir(), 'jobseek-profiles-'));
  process.env.JOBSEEK_DATA = dir;
  const file = join(dir, 'preferences.json');
  if (prefs !== undefined) writeFileSync(file, typeof prefs === 'string' ? prefs : JSON.stringify(prefs));
  t.after(() => {
    before === undefined ? delete process.env.JOBSEEK_DATA : process.env.JOBSEEK_DATA = before;
    rmSync(dir, { recursive: true });
  });
  return { file, backup: join(dir, 'preferences.v1.json') };
}

const role = title => ({ title, jobUrl: 'https://jobs.ashbyhq.com/one/' + encodeURIComponent(title), location: 'Pune, India', descriptionPlain: 'Work with us.' });
// One board. `hold` keeps its reply back until it is called.
function board(t, titles) {
  let reads = 0, hold;
  t.mock.method(globalThis, 'fetch', async () => {
    reads++;
    await hold?.promise;
    return Response.json({ jobs: titles.map(role) });
  });
  return { reads: () => reads, hold: () => { hold = Promise.withResolvers(); return hold.resolve; } };
}
const titles = id => storedJobs(resume, preferences(id)).map(job => job.title).sort();

test('An old preferences file reads as one profile, and is kept once when first saved', t => {
  const { file, backup } = store(t, old);
  const before = readFileSync(file, 'utf8');
  const { active, name, profiles, ...fields } = preferences();
  assert.deepEqual(fields, { ...old, focus: '', pay: null });
  assert.equal(name, 'Applied AI and backend');
  assert.deepEqual([active, profiles], ['main', [{ id: 'main', name }]]);
  assert.equal(readFileSync(file, 'utf8'), before);
  savePreferences({ workplace: 'hybrid' });
  assert.equal(readFileSync(backup, 'utf8'), before);
  savePreferences({ workplace: 'any' });
  assert.equal(readFileSync(backup, 'utf8'), before);
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(saved).sort(), ['active', 'boards', 'chosen', 'excludedCompanies', 'profiles']);
  assert.deepEqual([saved.profiles[0].id, saved.profiles[0].workplace, saved.profiles[0].roles], ['main', 'any', 'platform']);
});

test('A missing or empty preferences file is a first visit', t => {
  const { file, backup } = store(t);
  assert.equal(preferences().chosen, false);
  savePreferences({ employerType: 'balanced' });
  assert.equal(preferences().chosen, true);
  assert.equal(existsSync(backup), false);
  for (const text of ['', '\n', '{}']) {
    writeFileSync(file, text);
    const { chosen, profiles, boards } = preferences();
    assert.deepEqual([chosen, profiles.length, boards.length > 5], [false, 1, true]);
  }
});

test('A damaged preferences file is reported and never overwritten', async t => {
  const { file, backup } = store(t);
  for (const text of ['{"boards":["ashby:o', 'null', '[]', '{"profiles":[]}', '{"profiles":[null]}', '{"profiles":"x"}']) {
    writeFileSync(file, text);
    const damaged = { status: 500, message: /damaged/ };
    assert.throws(() => preferences(), damaged, text);
    assert.throws(() => savePreferences({ workplace: 'any' }), damaged, text);
    assert.throws(() => createProfile({ name: 'New', roleFamilies: ['backend'] }), damaged, text);
    assert.throws(() => deleteProfile('main'), damaged, text);
    await assert.rejects(search({}, resume), damaged, text);
    assert.equal(readFileSync(file, 'utf8'), text);
    assert.equal(existsSync(backup), false);
  }
});

test('A stored active profile that is gone falls back to the first, and asking for one that is gone says so', t => {
  const { file } = store(t, old);
  createProfile({ name: 'Backend', roleFamilies: ['backend'] });
  const saved = JSON.parse(readFileSync(file, 'utf8'));
  writeFileSync(file, JSON.stringify({ ...saved, active: 'gone' }));
  assert.equal(preferences().active, 'main');
  const gone = { status: 410, message: /deleted/ };
  for (const id of ['gone', '__proto__', ''])
    for (const ask of [() => preferences(id), () => savePreferences({ workplace: 'any' }, id), () => openProfile(id), () => deleteProfile(id)])
      assert.throws(ask, gone);
  assert.equal(preferences().profiles.length, 2);
});

test('A new profile copies the other settings, opens, and keeps its own changes', t => {
  store(t, old);
  const made = createProfile({ name: '  Voice   agents ', roleFamilies: ['voice agents'] }, 'main');
  assert.equal(made.name, 'Voice agents');
  assert.deepEqual([made.roleFamilies, made.locations, made.fundingWindowDays, made.boards], [['voice agents'], ['Pune'], 90, ['ashby:one']]);
  assert.equal(preferences().active, made.active);
  // A form opened for the first profile is saved after the second one was opened.
  savePreferences({ workplace: 'onsite', name: 'AI', excludedCompanies: ['initech'] }, 'main');
  assert.equal(preferences().active, made.active);
  assert.deepEqual([preferences().workplace, preferences('main').workplace, preferences('main').name], ['remote', 'onsite', 'AI']);
  assert.deepEqual(preferences().excludedCompanies, ['initech']);
  assert.equal(openProfile('main').name, 'AI');
  assert.equal(preferences().active, 'main');
});

test('Names are 1 to 40 characters and unique, there are at most eight profiles, and the last one stays', t => {
  const { file } = store(t, old);
  const make = name => createProfile({ name, roleFamilies: ['backend'] });
  const bad = { status: 400 };
  for (const name of ['', '  ', 'x'.repeat(41), 5, undefined, 'APPLIED ai and Backend']) {
    assert.throws(() => make(name), bad);
    if (name !== undefined && name !== 'APPLIED ai and Backend') assert.throws(() => savePreferences({ name }), bad);
  }
  for (const roleFamilies of [undefined, [], [' '], 'backend']) assert.throws(() => createProfile({ name: 'New', roleFamilies }), bad);
  assert.throws(() => createProfile(null), bad);
  assert.throws(() => savePreferences({ roleFamilies: [] }), bad);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).profiles, undefined);
  assert.throws(() => deleteProfile('main'), { status: 409 });
  // Its own name in another case is not a clash.
  assert.equal(savePreferences({ name: 'APPLIED AI and backend' }).name, 'APPLIED AI and backend');
  const made = ['x'.repeat(40), 'b', 'c', 'd', 'e', 'f', 'g'].map(name => make(name).active);
  assert.equal(new Set(made).size, 7);
  assert.throws(() => savePreferences({ name: 'B' }, made[2]), bad);
  assert.throws(() => make('h'), { status: 409, message: /8/ });
  assert.equal(deleteProfile(made[0]).active, made[6]);
  assert.equal(deleteProfile(made[6]).active, 'main');
  assert.equal(preferences().profiles.length, 6);
});

test('A search in one profile leaves the roles of the others stored, and switching reads no board', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  const boards = board(t, ['AI Engineer', 'Backend Engineer', 'Sales Engineer']);
  const { active: backend } = createProfile({ name: 'Backend', roleFamilies: ['backend'] });
  const { results, hidden } = await search({}, resume, 'main');
  assert.deepEqual([results.map(job => job.title), hidden], [['AI Engineer'], 2]);
  const reads = boards.reads();
  assert.deepEqual([titles('main'), titles(backend)], [['AI Engineer'], ['Backend Engineer']]);
  assert.equal(boards.reads(), reads);
  await search({}, resume, backend);
  assert.deepEqual([titles('main'), titles(backend)], [['AI Engineer'], ['Backend Engineer']]);
  assert.equal(listings().length, 2);
});

test('Saved and applied roles show in every profile, marked when they are not its own', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  board(t, ['AI Engineer', 'Backend Engineer']);
  const { active: backend } = createProfile({ name: 'Backend', roleFamilies: ['backend'] });
  await search({}, resume);
  updateListing(listings().find(job => job.title === 'Backend Engineer').id, { saved: true });
  const seen = id => storedJobs(resume, preferences(id)).map(job => [job.title, job.inProfile]).sort();
  assert.deepEqual(seen('main'), [['AI Engineer', true], ['Backend Engineer', false]]);
  deleteProfile(backend);
  await search({}, resume);
  assert.deepEqual(seen('main'), [['AI Engineer', true], ['Backend Engineer', false]]);
});

test('A profile added while boards are read finds its roles in that same read', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  const release = board(t, ['AI Engineer', 'Backend Engineer']).hold();
  const running = search({}, resume);
  const { active } = createProfile({ name: 'Backend', roleFamilies: ['backend'] });
  release();
  assert.deepEqual((await running).results.map(job => job.title), ['AI Engineer']);
  assert.deepEqual(titles(active), ['Backend Engineer']);
});

test('A profile added during a startup read also gets the pages read before it', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  const second = Promise.withResolvers(), third = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/hiring.json')) return Response.json(['early', 'late', 'last'].map(name => company(name)));
    const slug = url.split('/').at(-2);
    if (slug === 'late') { third.resolve(); await second.promise; }
    return new Response(page([posting(slug)]));
  });
  const running = searchYC(resume);
  await third.promise;
  while (!existsSync(join(process.env.JOBSEEK_DATA, 'yc-cache.json')) || Object.keys(JSON.parse(readFileSync(join(process.env.JOBSEEK_DATA, 'yc-cache.json'))).pages).length < 2)
    await new Promise(resolve => setTimeout(resolve, 5));
  const { active } = createProfile({ name: 'Backend', roleFamilies: ['backend'] });
  second.resolve();
  await running;
  assert.deepEqual(storedJobs(resume, preferences(active)).map(job => job.company).sort(), ['early', 'last', 'late']);
});

test('Deleting a profile while its search runs neither fails the search nor brings the profile back', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  const release = board(t, ['AI Engineer', 'Backend Engineer']).hold();
  const { active } = createProfile({ name: 'Backend', roleFamilies: ['backend'] });
  const running = search({}, resume, active);
  deleteProfile(active);
  release();
  await running;
  assert.deepEqual(preferences().profiles.map(p => p.id), ['main']);
  assert.deepEqual(listings().map(job => job.title), ['AI Engineer']);
});

test('A startup search keeps the preferences it was started with after a switch and a deletion', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 404 }));
  const { active } = createProfile({ name: 'Secret plan', roleFamilies: ['backend'] });
  await withFake('reply', async dir => {
    writeFileSync(join(dir, 'reply.json'), JSON.stringify({ roles: ['Platform Engineer'], companies: [] }));
    const running = runDiscovery({ provider: 'claude', request: 'infra' }, resume, { profile: active });
    deleteProfile(active);
    assert.deepEqual((await running).roles, ['Platform Engineer']);
    const prompt = readFileSync(join(dir, 'prompt'), 'utf8');
    assert.match(prompt, /"roleFamilies":\["backend"\]/);
    assert.doesNotMatch(prompt, /Secret plan/);
  });
});

test('A dismissed role stays dismissed when its profile is deleted and made again', async t => {
  store(t, { ...old, roleFamilies: ['applied AI'] });
  board(t, ['AI Engineer', 'Backend Engineer']);
  const make = () => createProfile({ name: 'Backend', roleFamilies: ['backend'] }).active;
  const first = make();
  await search({}, resume);
  updateListing(listings().find(job => job.title === 'Backend Engineer').id, { dismissed: true });
  deleteProfile(first);
  await search({}, resume);
  assert.deepEqual(storedJobs(resume).map(job => job.title), ['AI Engineer']);
  const again = make();
  assert.notEqual(again, first);
  assert.deepEqual((await search({}, resume)).results, []);
  assert.deepEqual(storedJobs(resume).map(job => job.dismissed), [true]);
});

test('A dismissed role stays dismissed when its YC and board records meet, whichever comes first', t => {
  store(t, old);
  const now = Date.now(), one = { company: 'one', title: 'Backend Engineer', location: 'Pune', description: '', verifiedAt: new Date(now).toISOString() };
  const yc = { ...one, id: 'aa', source: 'yc' }, onBoard = { ...one, id: 'bb', source: 'ashby' };
  remember([yc], now, new Set(), ['backend']);
  updateListing('aa', { dismissed: true });
  remember([onBoard], now, new Set(), ['backend']);
  remember([yc], now, new Set(), ['backend']);
  assert.deepEqual(listings().map(job => [job.id, job.dismissed]), [['bb', true]]);
});

test('Two stored profiles with one id count as damage, so a deletion cannot remove both', t => {
  const twin = { id: 'x', name: 'One', roleFamilies: ['backend'] };
  const { file } = store(t, { ...old, profiles: [twin, { ...twin, name: 'Two' }] });
  const before = readFileSync(file, 'utf8');
  assert.throws(() => deleteProfile('x'), /damaged/);
  assert.equal(readFileSync(file, 'utf8'), before);
});
