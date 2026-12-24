import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const list = page => page.getByRole('listbox', { name: 'Roles' });
const rows = page => list(page).getByRole('option');
const ids = page => rows(page).evaluateAll(all => all.map(e => e.id.slice('job-'.length)));
const button = (page, name) => page.getByRole('button', { name, exact: true });
const hero = page => page.getByRole('region', { name: 'Next step' });
const suggested = async page => (await hero(page).getByRole('link').getAttribute('href')).split('/').at(-1);
const settled = page => page.getByText('Up to date').waitFor({ state: 'attached' });
const jobsView = async page => {
  await page.getByRole('link', { name: 'Jobs', exact: true }).click();
  await rows(page).first().waitFor();
};
const todayView = async page => {
  await page.getByRole('link', { name: 'Today' }).click();
  await hero(page).waitFor();
};

// `view.change` alters every later list of roles, as a refresh that found something else would.
async function start(t, options = {}) {
  const space = await workspace(t, browser, options);
  const view = { change: list => list };
  await space.page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const response = await route.fetch();
    await route.fulfill({ json: view.change(await response.json()) });
  });
  await space.api('/api/jobs', {});
  await space.page.goto(space.base + '/#/jobs');
  await settled(space.page);
  return { ...space, view };
}
async function refresh(page) {
  const read = page.waitForResponse(reply => reply.request().method() === 'POST' && new URL(reply.url()).pathname === '/api/jobs');
  await button(page, 'Refresh roles').click();
  await read;
  await settled(page);
}
const better = list => ({ ...list[0], id: 'f'.repeat(64), url: 'https://a.example/new', title: 'Brand New Role', score: 100, band: 'strong' });

test('A better role found by an hourly refresh is on Today without a visit to Jobs, and the rows stay', async t => {
  const space = await workspace(t, browser);
  const { page, base } = space;
  let found = false;
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    await route.fulfill({ json: found ? [better(list), ...list] : list });
  });
  await page.addInitScript(() => localStorage.scan = 'true');
  await page.clock.install();
  await page.goto(base + '/#/jobs');
  await settled(page);
  const before = await ids(page);
  // Today ranks again as it opens, so the new role has to come after that.
  const ranked = page.waitForResponse(reply => reply.request().method() === 'GET' && new URL(reply.url()).pathname === '/api/jobs');
  await todayView(page);
  await (await ranked).finished();
  found = true;
  await page.clock.fastForward(3600000);
  await hero(page).getByText('Brand New Role').waitFor();
  await jobsView(page);
  assert.deepEqual(await ids(page), before);
  await button(page, 'Show 1 new role').click();
  await list(page).getByText('Brand New Role').waitFor();
});

test('A closed or removed role keeps its place in Jobs, marked, and Today never suggests it', async t => {
  const { page, view, errors } = await start(t);
  const before = await ids(page);
  const [closed, removed, promoted] = before;
  view.change = list => list.filter(job => job.id !== removed)
    .map(job => job.id === closed ? { ...job, status: 'closed' } : job.id === promoted ? { ...job, senior: true, focus: '' } : job);
  await refresh(page);
  assert.deepEqual(await ids(page), before);
  for (const id of [closed, removed]) assert.match(await page.locator('#job-' + id).textContent(), /No longer listed/);
  await todayView(page);
  assert.ok(![closed, removed].includes(await suggested(page)));
  for (const link of await page.getByRole('region', { name: 'Best matches' }).getByRole('link').all())
    assert.ok(![closed, removed].includes((await link.getAttribute('href')).split('/').at(-1)));
  assert.deepEqual(errors, []);
});

test('With every role closed Today suggests none, and Jobs marks each', async t => {
  const { page, view } = await start(t);
  const count = await rows(page).count();
  view.change = list => list.map(job => ({ ...job, status: 'closed' }));
  await refresh(page);
  assert.equal(await rows(page).filter({ hasText: 'No longer listed' }).count(), count);
  await todayView(page);
  await hero(page).getByText('Look for more startups').waitFor();
  assert.equal(await page.getByRole('region', { name: 'Best matches' }).count(), 0);
});

test('A resume edit ranks shown and waiting roles again while they wait', async t => {
  const space = await workspace(t, browser, { prefs: { roleFamilies: ['mobile'], boards: ['ashby:ladder'] } });
  const { page, base, api } = space;
  await api('/api/jobs', {});
  const senior = (await api('/api/jobs')).find(job => job.title === 'iOS Engineer').id;
  let hidden = true;
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    await route.fulfill({ json: hidden ? list.filter(job => job.id !== senior) : list });
  });
  await page.goto(base + '/#/jobs');
  await settled(page);
  const before = await ids(page);
  hidden = false;
  await refresh(page);
  await button(page, 'Show 1 new senior role').waitFor();
  await api('/api/resume', { ...resume, work: [{ ...resume.work[0], startDate: 'Jan 2005' }] }, 'PUT');
  await todayView(page);
  await jobsView(page);
  await button(page, 'Show 1 new role').waitFor();
  assert.equal(await page.getByRole('button', { name: /senior role/ }).count(), 0);
  assert.equal((await ids(page)).includes(senior), false);
  await button(page, 'Show 1 new role').click();
  await page.locator('#job-' + senior).waitFor();
  assert.equal(await rows(page).filter({ hasText: 'Senior role' }).count(), 0);
});

// The best role is kept out of the first list, so it arrives later and waits. The YC role, which arrives in its own time, is left out.
async function waiting(t) {
  const space = await workspace(t, browser);
  const { page, base, api } = space;
  await api('/api/jobs', {});
  const best = (await api('/api/jobs'))[0].id;
  let hidden = true;
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    await route.fulfill({ json: list.filter(job => job.source !== 'yc' && !(hidden && job.id === best)) });
  });
  await page.goto(base + '/#/jobs');
  await settled(page);
  const before = await ids(page);
  hidden = false;
  await refresh(page);
  await button(page, 'Show 1 new role').waitFor();
  await todayView(page);
  assert.equal(await suggested(page), best);
  await hero(page).getByRole('link').click();
  await page.getByRole('complementary', { name: 'Why it ranks here' }).waitFor();
  return { ...space, best, before };
}

test('A waiting role saved from Today joins the end of the list, and Today moves on with it', async t => {
  const { page, best, before } = await waiting(t);
  await button(page, 'Save').click();
  await button(page, 'Saved 1').waitFor();
  assert.deepEqual(await ids(page), [...before, best]);
  assert.equal(await page.getByRole('button', { name: /new role/ }).count(), 0);
  await todayView(page);
  await hero(page).getByText(/^Tailor an application to /).waitFor();
  assert.equal(await suggested(page), best);
});

test('A waiting role dismissed from Today leaves both, and its undo brings both back', async t => {
  const { page, best, before } = await waiting(t);
  await button(page, 'Dismiss').click();
  await page.getByText(/^Dismissed /).waitFor();
  assert.equal(await page.getByRole('button', { name: /new role/ }).count(), 0);
  assert.deepEqual(await ids(page), before);
  await button(page, 'Undo').click();
  await button(page, 'Show 1 new role').waitFor();
  await todayView(page);
  assert.equal(await suggested(page), best);
  await hero(page).getByRole('link').click();
  await button(page, 'Dismiss').click();
  await page.getByText(/^Dismissed /).waitFor();
  await todayView(page);
  assert.notEqual(await suggested(page), best);
});

// Holds the next list of roles until `release` is called.
async function hold(page) {
  let release, reached;
  const gate = new Promise(resolve => release = resolve), asked = new Promise(resolve => reached = resolve);
  let held = false;
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET' || held) return route.fallback();
    held = true;
    const response = await route.fetch();
    reached();
    await gate;
    await route.fulfill({ response });
  });
  return { asked, release };
}

test('A role saved during a refresh stays saved on Today and in Jobs', async t => {
  const { page } = await start(t);
  const { asked, release } = await hold(page);
  await button(page, 'Refresh roles').click();
  await asked;
  await button(page, 'Save').click();
  await button(page, 'Saved 1').waitFor();
  release();
  await settled(page);
  await button(page, 'Saved 1').waitFor();
  await todayView(page);
  await hero(page).getByText(/^Tailor an application to /).waitFor();
});

test('A reply for the profile left behind during a refresh is dropped', async t => {
  const { page, api } = await start(t, { prefs: { roleFamilies: ['applied AI'] } });
  await api('/api/search-profiles', { name: 'Backend', roleFamilies: ['backend'] });
  await api('/api/search-profiles/main/open', {});
  await page.reload();
  await settled(page);
  await todayView(page);
  await jobsView(page);
  const { asked, release } = await hold(page);
  await button(page, 'Refresh roles').click();
  await asked;
  await page.getByRole('button', { name: /^Search profile: / }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Backend', exact: true }).click();
  await page.getByRole('button', { name: 'Search profile: Backend', exact: true }).waitFor();
  release();
  await page.waitForTimeout(300);
  await settled(page);
  await todayView(page);
  const best = page.getByRole('region', { name: 'Best matches' });
  await best.waitFor();
  assert.equal(await best.getByText('AI Engineer').count(), 0);
  assert.equal(await hero(page).getByText('AI Engineer').count(), 0);
});

test('A failed refresh leaves Today and Jobs as they were', async t => {
  const { page } = await start(t);
  const before = await ids(page);
  await todayView(page);
  const step = await suggested(page);
  await jobsView(page);
  await page.route('**/api/jobs?*', route => route.fulfill({ status: 500, json: {} }));
  await button(page, 'Refresh roles').click();
  await page.getByRole('alert').first().waitFor();
  assert.deepEqual(await ids(page), before);
  await todayView(page);
  assert.equal(await suggested(page), step);
});

test('Applying to the suggested role changes Today and Jobs together', async t => {
  const { page, api } = await start(t);
  await todayView(page);
  const best = await suggested(page);
  const job = (await api('/api/jobs')).find(job => job.id === best);
  await api('/api/variants', { title: 'Fresh Role', company: 'Acme', resume, letter: 'Hello', jobText: 'Posting', status: 'draft', jobUrl: job.url });
  await page.getByRole('link', { name: 'Applications', exact: true }).click();
  await page.getByRole('combobox', { name: 'Status of Fresh Role at Acme' }).selectOption('applied');
  await page.getByRole('status').getByText(/Fresh Role moved to applied/).waitFor();
  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByRole('region', { name: 'Best matches' }).waitFor();
  assert.equal(await page.getByRole('region', { name: 'Best matches' }).locator(`a[href="#/jobs/${best}"]`).count(), 0);
  await jobsView(page);
  await button(page, 'Applied 1').waitFor();
});

test('A refresh that lowers a score leaves the row under the strength filter in use', async t => {
  const { page, view } = await start(t);
  const strength = page.getByRole('combobox', { name: 'Strength' });
  const [option] = await strength.locator('option').evaluateAll(all => all.filter(o => o.value !== 'any' && !o.textContent.includes('(0)')).map(o => o.value));
  await strength.selectOption(option);
  const before = await ids(page);
  assert.ok(before.length);
  view.change = list => list.map(job => ({ ...job, score: 1, band: option === 'stretch' ? 'strong' : 'stretch' }));
  await refresh(page);
  assert.deepEqual(await ids(page), before);
});
