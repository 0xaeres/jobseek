import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { company, page, posting, postingPage } from '../fixtures/yc.js';
import { withFake } from '../fixtures/fake-helper.js';
import { readNow, searchYC } from '../lib/yc.js';
import { assessListing, getListing, listings, remember, updateListing } from '../lib/listings.js';

const resume = JSON.parse(readFileSync('fixtures/resume.json'));
const hour = 3600000;
const summary = 'Skills: Node.js\n3+ years of experience';
const full = 'About the role\n' + 'You will build and run backend services for our payments product with a small team. '.repeat(4).trim();
const address = (slug, job = 'abc-backend-engineer') => `https://www.ycombinator.com/companies/${slug}/jobs/${job}`;
const idOf = (...args) => createHash('sha256').update(address(...args)).digest('hex');

function temporaryStore(t) {
  const old = process.env.JOBSEEK_DATA;
  const dir = mkdtempSync(join(tmpdir(), 'jobseek-posting-'));
  process.env.JOBSEEK_DATA = dir;
  t.after(() => {
    if (old === undefined) delete process.env.JOBSEEK_DATA;
    else process.env.JOBSEEK_DATA = old;
    rmSync(dir, { recursive: true });
  });
}

// One company per slug. `site.jobs[slug]` is what its page lists and `site.text` answers a posting page.
function yc(t, slugs, text = () => new Response(postingPage(full))) {
  temporaryStore(t);
  const site = { text, asked: [], jobs: Object.fromEntries(slugs.map(slug => [slug, [posting(slug)]])) };
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/hiring.json')) return Response.json(slugs.map(slug => company(slug)));
    const [, slug, job] = /companies\/([\w-]+)\/jobs\/?([\w-]*)$/.exec(url);
    if (!job) return new Response(page(site.jobs[slug]));
    site.asked.push(slug);
    return site.text(slug);
  });
  return site;
}
const answer = description => () => new Response(postingPage(description));
// A company page is read, and no posting is wanted yet.
function summaryOnly(slug, extra = {}) {
  remember([{ id: idOf(slug), source: 'yc', company: slug, title: 'Backend Engineer', location: 'Bengaluru, KA, India',
    eligibility: 'confirmed', workplace: 'unknown', url: address(slug), date: '', summary, description: summary,
    verifiedAt: new Date().toISOString(), ...extra }]);
  return idOf(slug);
}
const until = async check => { while (!check()) await new Promise(resolve => setTimeout(resolve, 5)); };

test('The run reads each posting after the company pages, and keeps the text while the summary is the same', async t => {
  const site = yc(t, ['reads']), start = Date.now() - 2 * hour;
  const result = await searchYC(resume, { asOf: start });
  assert.deepEqual([result.postings, result.postingsRead, result.stopped], [1, 1, false]);
  const read = () => getListing(idOf('reads'));
  assert.deepEqual([read().description, read().summary, read().summaryOnly], [summary + '\n' + full, summary, false]);
  await searchYC(resume, { asOf: start + 25 * hour });
  assert.equal(read().description, summary + '\n' + full);
  assert.deepEqual(site.asked, ['reads']);
  site.jobs.reads = [posting('reads', { skills: ['Go'] })];
  await searchYC(resume, { asOf: start + 50 * hour });
  assert.deepEqual(site.asked, ['reads', 'reads']);
  assert.equal(read().description, 'Skills: Go\n3+ years of experience\n' + full);
});

test('Only roles a profile wants, open in India and not dismissed have their posting read', async t => {
  const site = yc(t, ['wanted']);
  site.jobs.wanted = [posting('wanted'),
    posting('wanted', { title: 'Sales Manager', url: '/companies/wanted/jobs/sales' }),
    posting('wanted', { url: '/companies/wanted/jobs/us', location: 'Remote (US)' }),
    posting('wanted', { title: 'Backend Developer', url: '/companies/wanted/jobs/gone' })];
  remember([{ id: idOf('wanted', 'gone'), source: 'yc', company: 'wanted', title: 'Backend Developer', url: address('wanted', 'gone'),
    location: 'Bengaluru, KA, India', eligibility: 'confirmed', description: '' }]);
  updateListing(idOf('wanted', 'gone'), { dismissed: true });
  const result = await searchYC(resume);
  assert.deepEqual([result.postings, site.asked.length], [1, 1]);
});

test('Roles outside India are not stored, and stored ones go unless saved or applied', async t => {
  const site = yc(t, ['abroad']);
  const away = job => posting('abroad', { url: '/companies/abroad/jobs/' + job, location: 'Remote (US)' });
  const old = job => ({ id: idOf('abroad', job), source: 'yc', company: 'abroad', title: 'Backend Engineer',
    url: address('abroad', job), location: 'Remote (US)', description: '', verifiedAt: new Date().toISOString() });
  remember([old('plain'), old('saved'), old('applied'), old('dismissed')]);
  for (const job of ['saved', 'applied', 'dismissed']) updateListing(idOf('abroad', job), { [job]: true });
  site.jobs.abroad = ['plain', 'saved', 'applied', 'dismissed', 'new'].map(away);
  // This company has left the YC directory, so no page names its role again.
  remember([{ ...old('left'), id: idOf('left'), company: 'left', url: address('left') }]);
  await searchYC(resume);
  assert.deepEqual(listings().map(job => [job.id, job.status]).sort(),
    [[idOf('abroad', 'saved'), 'open'], [idOf('abroad', 'applied'), 'open']].sort());
});

test('A posting that excludes India is blocked for good, and a doubtful one is marked', async t => {
  const site = yc(t, ['nope', 'doubt', 'kept'], slug => answer(full + '\n' +
    (slug === 'doubt' ? 'Must be based in Canada.' : 'We cannot hire in India.'))());
  updateListing(summaryOnly('kept'), { saved: true });
  const start = Date.now() - 2 * hour;
  await searchYC(resume, { asOf: start });
  await searchYC(resume, { asOf: start + 25 * hour });
  assert.deepEqual(listings().map(job => [job.company, job.eligibility]).sort(), [['doubt', 'uncertain'], ['kept', 'uncertain']]);
  assert.deepEqual(site.asked.sort(), ['doubt', 'kept', 'nope']);
  // A new summary is judged again.
  site.jobs.nope = [posting('nope', { skills: ['Go'] })];
  site.text = answer(full);
  await searchYC(resume, { asOf: start + 50 * hour });
  assert.equal(getListing(idOf('nope')).eligibility, 'confirmed');
});

for (const [slug, name, respond] of [
  ['missing', 'no description', answer(undefined)],
  ['empty', 'an empty description', answer('  ')],
  ['short', 'a description under 200 characters', answer('Apply to learn more.')],
  ['markup', 'a description that is only markup', answer('<script>' + full + '</script><p></p>')],
  ['object', 'a description that is not text', answer({ html: full })],
  ['format', 'a changed page format', () => new Response('<div id="app">redesigned</div>')],
  ['broken', 'broken page data', () => new Response('<div data-page="{oops"></div>')],
  ['large', 'a page over 5 MB', answer('a '.repeat(2_600_000))],
  ['status', 'an error status', () => new Response('', { status: 500 })],
  ['network', 'a network error', () => { throw new Error('down'); }]
]) test(`A posting page with ${name} leaves the summary, and is not asked again for 10 minutes`, async t => {
  const site = yc(t, [slug], respond), id = summaryOnly(slug);
  await readNow(id);
  assert.deepEqual([getListing(id).description, getListing(id).summaryOnly], [summary, true]);
  await readNow(id);
  assert.equal((await searchYC(resume)).postings, 0);
  assert.equal(site.asked.length, 1);
  t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 11 * 60000 });
  site.text = answer(full);
  await readNow(id);
  assert.equal(getListing(id).summaryOnly, false);
});

test('An oversized description is cut, and a late line that excludes India still counts', async t => {
  yc(t, ['long'], answer('word '.repeat(100_000)));
  const id = summaryOnly('long');
  await readNow(id);
  assert.equal(getListing(id).description.length, summary.length + 1 + 50000);
  const late = summaryOnly('late');
  t.mock.method(globalThis, 'fetch', async () => new Response(postingPage('word '.repeat(5000) + '\nWe cannot hire in India.')));
  await readNow(late);
  assert.equal(listings().some(job => job.id === late), false);
});

test('Hostile HTML in a posting is stored as plain text', async t => {
  yc(t, ['hostile'], answer(`<h2>About</h2><p>${full}</p><img src=x onerror="window.injected=1"><script>evil()</script><ul><li>Go &amp; SQL</li></ul>`));
  const id = summaryOnly('hostile');
  await readNow(id);
  const { description } = getListing(id);
  assert.match(description, /About\nAbout the role[\s\S]*Go & SQL$/);
  assert.doesNotMatch(description, /[<>]|evil|onerror/);
});

test('Markdown in a posting is stored as plain text', async t => {
  yc(t, ['marked'], answer(`# **Backend Engineer**\n\n**Company:** Marked\\\n***\n## What you will do\n* Own _all_ of the \`api_v2_core\` service\n- Read [our blog](https://a.example/x)\n1\\. Ship 2 * 3 things\n${full}`));
  const id = summaryOnly('marked');
  await readNow(id);
  assert.equal(getListing(id).description, summary + `\nBackend Engineer\nCompany: Marked\nWhat you will do\n* Own all of the api_v2_core service\n- Read our blog\n1. Ship 2 * 3 things\n${full}`);
});

test('A summary saved before this change is kept and read', async t => {
  yc(t, ['legacy']);
  const id = summaryOnly('legacy', { summary: undefined });
  await searchYC(resume);
  assert.deepEqual([getListing(id).summary, getListing(id).description], [summary, summary + '\n' + full]);
});

// The posting is answered when the test says so.
function held(t, slug) {
  const gate = Promise.withResolvers();
  const site = yc(t, [slug], () => gate.promise.then(answer(full)));
  return { site, release: gate.resolve };
}

test('A role opened while the run reads it is asked for once', async t => {
  const { site, release } = held(t, 'once');
  const running = searchYC(resume);
  await until(() => site.asked.length);
  const opened = readNow(idOf('once'));
  release();
  await Promise.all([running, opened]);
  assert.deepEqual([site.asked.length, getListing(idOf('once')).summaryOnly], [1, false]);
});

test('Saving, dismissing or a board taking over while a posting is read is not lost', async t => {
  for (const [slug, change] of [['saving', { saved: true }], ['dismissing', { dismissed: true }], ['taken', null]]) {
    const { release, site } = held(t, slug), id = summaryOnly(slug);
    const opened = readNow(id);
    await until(() => site.asked.length);
    if (change) updateListing(id, change);
    else remember([{ id: 'b1', source: 'lever', company: slug, title: 'Backend Engineer', location: 'Bengaluru, KA, India',
      eligibility: 'confirmed', url: `https://jobs.lever.co/${slug}/1`, description: 'Board text' }]);
    release();
    await opened;
    if (change) assert.deepEqual([getListing(id)[Object.keys(change)[0]], getListing(id).summaryOnly], [true, false]);
    else assert.deepEqual(listings().map(job => job.description), ['Board text']);
    t.mock.restoreAll();
  }
});

test('Opening a role waits for its posting at most 4 seconds, and the text still arrives', async t => {
  const { release } = held(t, 'slowly'), id = summaryOnly('slowly');
  const start = Date.now();
  await readNow(id);
  assert.ok(Date.now() - start >= 3900 && Date.now() - start < 6000);
  assert.equal(getListing(id).summaryOnly, true);
  release();
  await until(() => !getListing(id).summaryOnly);
});

test('A fit check without the full posting says so and calls no assistant', async t => {
  temporaryStore(t);
  const id = summaryOnly('fit');
  await withFake('reply', async dir => {
    await assert.rejects(assessListing(id, resume, 'claude'), { status: 422, message: /full posting/ });
    assert.equal(existsSync(join(dir, 'calls')), false);
  });
});

test('A 429 on a posting with retry-after is waited out and read again', async t => {
  const site = yc(t, ['waits'], () => site.asked.length === 1
    ? new Response('', { status: 429, headers: { 'retry-after': '1' } }) : answer(full)());
  const start = Date.now();
  const result = await searchYC(resume);
  assert.ok(Date.now() - start >= 900);
  assert.deepEqual([site.asked.length, result.postingsRead, result.stopped], [2, 1, false]);
});

test('Repeated 429 on postings stops the run and leaves them for later', async t => {
  const limited = () => new Response('', { status: 429, headers: { 'retry-after': '0' } });
  const site = yc(t, ['l1', 'l2', 'l3', 'l4', 'l5'], limited);
  const result = await searchYC(resume);
  assert.deepEqual([result.stopped, result.postings, result.postingsRead, result.notRead], [true, 5, 0, 0]);
  const asked = site.asked.length;
  assert.ok(asked <= 6);
  await readNow(idOf('l5'));
  assert.equal((await searchYC(resume)).stopped, true);
  assert.equal(site.asked.length, asked);
});

test('A long pause asked of an opened role holds back every other posting', async t => {
  const site = yc(t, ['asks', 'other'], () => new Response('', { status: 429, headers: { 'retry-after': '3600' } }));
  await readNow(summaryOnly('asks'));
  await readNow(summaryOnly('other'));
  assert.equal((await searchYC(resume)).stopped, true);
  assert.deepEqual(site.asked, ['asks']);
});

// Last, because the wait it asks for would hold up a test after it.
test('A 429 without retry-after on an opened role holds back the next one', async t => {
  const site = yc(t, ['bare', 'next'], () => new Response('', { status: 429 }));
  await readNow(summaryOnly('bare'));
  await readNow(summaryOnly('next'));
  assert.deepEqual(site.asked, ['bare']);
});
