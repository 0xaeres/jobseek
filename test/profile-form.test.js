import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { rank } from '../lib/rank.js';
import { listings, remember } from '../lib/listings.js';
import { createProfile, deleteProfile, matches, openProfile, preferences, savePreferences, search, splitProfile, storedJobs, withResumes } from '../lib/jobs.js';
import { suggestName } from '../lib/profiles.js';
import { addKinds, matchSummary, sentence } from '../ui/text.js';

const resume = JSON.parse(readFileSync('fixtures/resume.json'));
const now = Date.now();
const role = (id, company, extra = {}) => ({ id, source: 'greenhouse', company, title: 'Backend Engineer', location: 'Pune, India', eligibility: 'confirmed',
  url: 'https://boards.greenhouse.io/' + id, description: '', verifiedAt: new Date(now).toISOString(), ...extra });
const state = { saved: false, applied: false, dismissed: false };

function store(t, prefs = {}, jobs = []) {
  const before = process.env.JOBSEEK_DATA, dir = mkdtempSync(join(tmpdir(), 'jobseek-form-'));
  process.env.JOBSEEK_DATA = dir;
  const file = join(dir, 'preferences.json');
  writeFileSync(file, JSON.stringify({ roleFamilies: ['applied AI', 'backend'], boards: ['ashby:one'], chosen: true, ...prefs }));
  writeFileSync(join(dir, 'listings.json'), JSON.stringify(Object.fromEntries(jobs.map(({ state: own, ...listing }) =>
    [listing.id, { listing, state: { ...state, ...own }, lastSeen: now }]))));
  t.after(() => {
    before === undefined ? delete process.env.JOBSEEK_DATA : process.env.JOBSEEK_DATA = before;
    rmSync(dir, { recursive: true });
  });
  return { read: () => JSON.parse(readFileSync(file, 'utf8')) };
}

const employer = (job, employerType) => {
  const { components, reasons } = rank(job, resume, { employerType, preferYC: false, preferRecentlyFunded: false }, now);
  return [components.employer, reasons.find(reason => /company type|company size/i.test(reason))];
};

test('A starter board gives a role its company type, a type from YC wins, and an unknown size costs nothing', () => {
  for (const [source, company, type] of [['greenhouse', 'stripe', 'multinational'], ['lever', 'cred', 'multinational'], ['ashby', 'openai', 'multinational'],
    ['ashby', 'smallest', 'startup'], ['lever', 'fampay', 'startup'], ['ashby', 'supabase', 'scale-up'], ['lever', 'zeta', 'scale-up']]) {
    assert.deepEqual(employer(role('aa', company, { source }), type), [8, 'Preferred company type: ' + type], company);
    const other = type === 'startup' ? 'multinational' : 'startup';
    assert.deepEqual(employer(role('aa', company, { source }), other), [2, 'Other company type: ' + type], company);
  }
  assert.deepEqual(employer(role('aa', 'smallest', { source: 'ashby', employerType: 'scale-up' }), 'scale-up'), [8, 'Preferred company type: scale-up']);
  assert.deepEqual(employer(role('aa', 'nimbus', { source: 'yc', employerType: 'startup' }), 'startup'), [8, 'Preferred company type: startup']);
  const unknown = role('aa', 'elsewhere');
  assert.deepEqual(employer(unknown, 'multinational'), [5, 'Company size unknown']);
  assert.deepEqual(employer(unknown, 'balanced'), [5, undefined]);
  assert.deepEqual(employer(role('aa', 'stripe'), 'balanced'), [5, undefined]);
  // The same name on another job board service may be another company.
  assert.deepEqual(employer(role('aa', 'stripe', { source: 'lever' }), 'multinational'), [5, 'Company size unknown']);
});

test('Choosing a large company puts roles stored without a type in a new order', t => {
  store(t, {}, [role('aa', 'supabase', { source: 'ashby' }), role('bb', 'elsewhere'), role('cc', 'stripe')]);
  const order = employerType => storedJobs(resume, { roleFamilies: ['backend'], employerType }).map(job => job.company);
  assert.deepEqual(order('multinational'), ['stripe', 'elsewhere', 'supabase']);
  assert.deepEqual(order('scale-up'), ['supabase', 'elsewhere', 'stripe']);
});

test('One role found on YC and on the company’s board keeps the type from YC, whichever is read first', t => {
  const board = role('aa', 'smallest', { source: 'ashby' }), yc = role('bb', 'smallest', { source: 'yc', employerType: 'scale-up', ycBatch: 'W24' });
  for (const [first, second] of [[board, yc], [yc, board]]) {
    store(t);
    for (const job of [first, second, board]) remember([job], now, new Set(), ['backend']);
    assert.deepEqual(listings().map(job => [job.id, job.employerType]), [['aa', 'scale-up']]);
  }
});

test('The reasons name company types in the words of the form', () => {
  assert.equal(sentence('Preferred company type: multinational'), 'It is a large company or MNC, the type you prefer.');
  assert.equal(sentence('Other company type: scale-up'), 'It is a scale-up, not the type you prefer.');
  assert.equal(sentence('Company size unknown'), 'The company’s size is unknown, so it does not affect the ranking.');
});

const stored = [role('aa', 'one', { title: 'AI Engineer' }), role('bb', 'one', { title: 'Backend Engineer' }), role('cc', 'one', { title: 'Platform Engineer' }),
  role('dd', 'one', { title: 'Software Engineer II' }), role('ee', 'one', { title: 'Software Engineer III', description: 'Build voice agents for clinics.' }),
  role('ff', 'one', { title: 'Backend Engineer, Billing', state: { dismissed: true } }), role('gg', 'gone', { title: 'Senior Backend Engineer' })];

test('The count is the focused roles the list would show, for ready-made, custom and unmatched kinds', async t => {
  store(t, { excludedCompanies: ['gone'] }, stored);
  assert.deepEqual(matches({ roleFamilies: ['backend', 'agentic ai', 'Mobile'] }), { count: 2, kinds: [
    { kind: 'backend', count: 2, searched: true }, { kind: 'agentic ai', count: 0, searched: false, close: 'Applied AI' }, { kind: 'Mobile', count: 0, searched: false, close: undefined }] });
  // Both words of a custom kind are looked for in titles and duties, and a role that fits two kinds counts once.
  assert.deepEqual(matches({ roleFamilies: ['voice agents', 'Voice AI'] }).count, 1);
  // The preferred title terms of the profile on screen do not name a kind.
  savePreferences({ roles: 'software' });
  assert.equal(matches({ roleFamilies: ['Mobile'] }).count, 0);
  // Roles kept for another kind can match a new one, but the boards were never read for it.
  assert.deepEqual(matches({ roleFamilies: ['platform'] }).kinds, [{ kind: 'platform', count: 1, searched: false }]);
  for (const input of [null, {}, { roleFamilies: 'backend' }, { roleFamilies: [] }, { roleFamilies: [' '] }, { roleFamilies: [5] }, { roleFamilies: ['x'.repeat(101)] }])
    assert.throws(() => matches(input), { status: 400 });
});

test('A kind counts as searched once a board was read for a profile that asks for it', async t => {
  store(t, { roleFamilies: ['backend', 'agentic coding'] });
  const seen = kind => matches({ roleFamilies: [kind] }).kinds[0];
  assert.equal(seen('agentic coding').searched, false);
  const fetch = t.mock.method(globalThis, 'fetch', async () => { throw new Error('offline'); });
  await search({}, resume);
  assert.equal(seen('agentic coding').searched, false);
  fetch.mock.mockImplementation(async () => Response.json({ jobs: [] }));
  await search({}, resume);
  assert.deepEqual(seen('Agentic Coding'), { kind: 'Agentic Coding', count: 0, searched: true, close: undefined });
  assert.equal(seen('Security').searched, false);
  // Its roles are no longer kept once no profile asks for it.
  savePreferences({ roleFamilies: ['backend'] });
  assert.equal(seen('agentic coding').searched, false);
  const reads = fetch.mock.callCount();
  matches({ roleFamilies: ['backend'] });
  assert.equal(fetch.mock.callCount(), reads);
});

test('The count says what it knows and what it does not', () => {
  const kind = (kind, count, searched, close) => ({ kind, count, searched, close });
  assert.equal(matchSummary({ count: 12, kinds: [kind('Backend', 12, true)] }), '12 roles already read match.');
  assert.equal(matchSummary({ count: 1, kinds: [kind('Backend', 1, false)] }), '1 role already read matches. Boards have not been searched for Backend yet. That happens after you save, so more may turn up.');
  assert.equal(matchSummary({ count: 0, kinds: [kind('Mobile', 0, false), kind('Security', 0, false)] }), 'Boards have not been searched for Mobile and Security yet. That happens after you save.');
  assert.equal(matchSummary({ count: 9, kinds: [kind('applied AI', 9, true), kind('voice agents', 0, true, 'Voice AI')] }), '9 roles already read match. No posting in the list names “voice agents”, but Voice AI is close.');
  assert.equal(matchSummary({ count: 0, kinds: [kind('robotics', 0, true)] }), 'No posting in the list names “robotics”.');
});

test('Kinds typed by hand become the ready-made one when there is one, and nothing is added twice', () => {
  const ready = ['Applied AI', 'Backend'], old = ['applied AI', 'agentic ai'];
  assert.deepEqual(addKinds(old, ' backend, Agentic AI ,, voice agents,APPLIED AI', ready), ['applied AI', 'agentic ai', 'Backend', 'voice agents']);
  assert.equal(addKinds(old, ' , ', ready), old);
});

test('A name is suggested from the kinds, is never taken and never too long', () => {
  assert.equal(suggestName(['applied AI', 'backend']), 'Applied AI and backend');
  assert.equal(suggestName(['backend'], ['BACKEND', 'Backend 2']), 'Backend 3');
  assert.equal(suggestName([]), '');
  const long = suggestName(['x'.repeat(60)]);
  assert.equal(long.length, 40);
  assert.equal(suggestName(['x'.repeat(60)], [long]).length, 40);
});

const four = ['applied AI', 'backend', 'agentic ai', 'voice agents'];
const note = { focus: 'Lead with retrieval.', employerType: 'startup', locations: ['Pune'] };
const summary = saved => saved.profiles.map(p => [p.name, p.roleFamilies, p.focus]);

test('A split narrows the profile and makes one for each other kind, in one write', t => {
  const { read } = store(t, { roleFamilies: four, ...note });
  savePreferences({ name: 'My search' });
  const file = read();
  file.profiles[0].resume = 'my-search'; file.profiles[0].checked = { work: 'x' };
  writeFileSync(join(process.env.JOBSEEK_DATA, 'preferences.json'), JSON.stringify(file));
  const after = splitProfile('main', { profiles: [{ name: 'Backend', kind: 'backend' }, { name: 'Agents', kind: 'agentic ai' }], keep: ['applied AI'], drop: ['voice agents'] });
  assert.deepEqual([after.active, after.name, after.roleFamilies], ['main', 'My search', ['applied AI']]);
  assert.deepEqual(summary(read()), [['My search', ['applied AI'], note.focus], ['Backend', ['backend'], ''], ['Agents', ['agentic ai'], '']]);
  const [own, ...made] = read().profiles;
  assert.deepEqual([own.id, own.resume, own.checked], ['main', 'my-search', { work: 'x' }]);
  for (const p of made) assert.deepEqual([p.employerType, p.locations, p.resume, p.checked], ['startup', ['Pune'], undefined, undefined]);
  assert.equal(new Set(read().profiles.map(p => p.id)).size, 3);
  savePreferences({ roleFamilies: ['applied AI', 'Mobile'] });
  const before = read();
  assert.throws(() => splitProfile('main', { name: 'Agents', profiles: [{ name: 'Mobile', kind: 'Mobile' }], keep: ['applied AI'] }), { status: 400 });
  assert.deepEqual(read(), before);
  assert.equal(splitProfile('main', { name: 'Applied AI', profiles: [{ name: 'Mobile', kind: 'Mobile' }], keep: ['applied AI'] }).name, 'Applied AI');
});

test('A split that is no longer possible changes nothing', t => {
  const { read } = store(t, { roleFamilies: ['applied AI', 'backend', 'Mobile'] });
  createProfile({ name: 'Taken', roleFamilies: ['Security'] });
  openProfile('main');
  const before = read(), rest = ['applied AI', 'Mobile'];
  const one = [{ name: 'New', kind: 'backend' }];
  for (const [input, status] of [
    [null, 400], [{}, 400], [{ profiles: [], keep: ['applied AI', 'backend', 'Mobile'] }, 400], [{ profiles: one, keep: [] }, 400], [{ profiles: one, keep: rest, drop: 'x' }, 400],
    [{ profiles: [{ name: 'taken', kind: 'backend' }], keep: rest }, 400], [{ profiles: [{ name: 'A', kind: 'backend' }, { name: 'a', kind: 'Mobile' }], keep: ['applied AI'] }, 400],
    [{ profiles: one, keep: ['applied AI'] }, 409], [{ profiles: one, keep: [...rest, 'backend'] }, 409], [{ profiles: [null], keep: rest }, 409], [{ profiles: [{ name: 'New', kind: 'Security' }], keep: rest }, 409]
  ]) {
    assert.throws(() => splitProfile('main', input), { status }, JSON.stringify(input));
    assert.deepEqual(read(), before);
  }
  assert.throws(() => splitProfile('gone', { profiles: one, keep: rest }), { status: 410 });
  const extra = ['b', 'c', 'd', 'e', 'f'].map(name => createProfile({ name, roleFamilies: ['Security'] }).active);
  const two = { profiles: [{ name: 'x', kind: 'backend' }, { name: 'y', kind: 'Mobile' }], keep: ['applied AI'] };
  assert.throws(() => splitProfile('main', two), { status: 409, message: /8/ });
  deleteProfile(extra[0]);
  splitProfile('main', two);
  assert.equal(read().profiles.length, 8);
});

test('A new profile takes its own company type, and the interface is told the ready-made kinds', t => {
  store(t, note);
  assert.equal(createProfile({ name: 'A', roleFamilies: ['Mobile'], employerType: 'multinational' }).employerType, 'multinational');
  assert.equal(createProfile({ name: 'B', roleFamilies: ['Mobile'] }, 'main').employerType, 'startup');
  assert.throws(() => createProfile({ name: 'C', roleFamilies: ['Mobile'], employerType: 'huge' }), { status: 400 });
  assert.deepEqual(withResumes(preferences()).readyKinds.slice(0, 3), ['Applied AI', 'Voice AI', 'Backend']);
});
