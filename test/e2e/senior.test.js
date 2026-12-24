import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const list = page => page.getByRole('listbox', { name: 'Roles' });
const rows = page => list(page).getByRole('option');
const titles = page => rows(page).evaluateAll(all => all.map(e => e.querySelector('.font-medium').textContent));
const selected = page => list(page).locator('[aria-selected=true] .font-medium').first().textContent();
const heading = page => page.getByRole('region', { name: 'Role', exact: true }).getByRole('heading', { level: 2 });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const all = (page, n) => button(page, `All ${n}`).waitFor();
const reason = 'Roles that ask for at least 2 more years than the resume in use shows.';
const longer = { ...resume, work: [{ ...resume.work[0], startDate: 'Jan 2005' }] };

async function start(t, { board = 'ladder', ...options } = {}) {
  const space = await workspace(t, browser, { prefs: { roleFamilies: ['mobile'], boards: ['ashby:' + board] }, ...options });
  await space.api('/api/jobs', {});
  await space.page.goto(space.base + '/#/jobs');
  await space.page.getByText('Up to date').waitFor({ state: 'attached' });
  return space;
}

test('Senior roles wait behind their own button, below the general one, and join the end of All', async t => {
  const { page, errors } = await start(t);
  await all(page, 1);
  assert.deepEqual(await titles(page), ['Android Engineer']);
  await page.getByText(reason).waitFor();
  const [generalTop, seniorTop] = await Promise.all(['Show 1 general title', 'Show 2 senior roles'].map(async name => (await button(page, name).boundingBox()).y));
  assert.ok(generalTop < seniorTop);
  assert.equal(await button(page, 'Show 2 senior roles').getAttribute('aria-describedby'), 'senior-roles');

  // The keyboard stops at what is shown.
  await page.keyboard.press('j');
  assert.equal(await selected(page), 'Android Engineer');
  await button(page, 'Show 2 senior roles').focus();
  await page.keyboard.press('Enter');
  await all(page, 3);
  assert.equal(await page.evaluate(() => document.activeElement.role), 'listbox');
  assert.deepEqual((await titles(page)).slice(1).toSorted(), ['Product Engineer', 'iOS Engineer']);
  assert.equal(await rows(page).filter({ hasText: 'Senior role' }).count(), 2);
  // Product Engineer is general and senior, so it counts as senior alone.
  await button(page, 'Show 1 general title').click();
  await all(page, 4);
  assert.deepEqual((await titles(page)).slice(0, 2), ['Android Engineer', 'Founding Engineer']);
  for (let i = 0; i < 5; i++) await page.keyboard.press('j');
  assert.equal(await selected(page), (await titles(page))[3]);
  const counted = async () => (await page.getByRole('combobox', { name: 'Strength' }).locator('option').allTextContents())
    .slice(1).reduce((sum, text) => sum + Number(text.match(/\d+/)[0]), 0);
  assert.equal(await counted(), 4);
  await page.waitForTimeout(250);
  assert.deepEqual((await page.evaluate(lowContrast)).found, []);

  // The choice lasts while the window is open.
  await page.reload();
  await all(page, 4);
  await button(page, 'Hide senior roles').click();
  await all(page, 2);
  assert.equal(await counted(), 2);
  await button(page, 'Show 2 senior roles').waitFor();
  assert.deepEqual(errors, []);
});

test('Text search finds senior roles and labels them', async t => {
  const { page } = await start(t);
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('ios');
  await all(page, 1);
  assert.match(await rows(page).textContent(), /iOS Engineer.*Senior role/);
  assert.equal(await page.getByRole('button', { name: /senior role/ }).count(), 0);
});

test('A saved or applied senior role stays in All, Saved and Applied while the rest are hidden', async t => {
  const { page, api } = await start(t);
  const jobs = await api('/api/jobs'), id = title => jobs.find(job => job.title === title).id;
  await api('/api/jobs/' + id('iOS Engineer'), { saved: true }, 'PUT');
  await api('/api/variants', { title: 'Product Engineer', company: 'Senior', resume, letter: 'Hello', jobText: 'Posting', status: 'applied',
    jobUrl: jobs.find(job => job.title === 'Product Engineer').url });
  await page.reload();
  await all(page, 3);
  assert.deepEqual((await titles(page)).toSorted(), ['Android Engineer', 'Product Engineer', 'iOS Engineer']);
  assert.equal(await page.getByRole('button', { name: /senior role/ }).count(), 0);
  await button(page, 'Saved 1').click();
  assert.deepEqual(await titles(page), ['iOS Engineer']);
  await button(page, 'Applied 1').click();
  assert.deepEqual(await titles(page), ['Product Engineer']);
});

test('With only senior roles the list says so, and Today offers one plainly', async t => {
  const { page } = await start(t, { board: 'senior', page: { viewport: { width: 375, height: 812 } } });
  await page.getByText('Only senior roles here').waitFor();
  assert.equal(await rows(page).count(), 0);
  assert.equal(await page.getByRole('button', { name: /general title/ }).count(), 0);
  assert.equal(await page.getByText('No role matches these filters').count(), 0);
  await button(page, 'Show 2 senior roles').click();
  assert.equal(await rows(page).count(), 2);
  const box = await button(page, 'Hide senior roles').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 375);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375));
  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByRole('heading', { name: /^Read a senior role, at / }).waitFor();
  await page.getByRole('region', { name: 'Senior roles' }).waitFor();
});

test('When every role of the wanted kind is senior, the general titles are still in reach', async t => {
  const { page } = await start(t, { board: 'topheavy' });
  await page.getByText('Every role of the kind you want is senior').waitFor();
  assert.equal(await page.getByText('No role here names the kind you want').count(), 0);
  await button(page, 'Show 1 general title').waitFor();
  await button(page, 'Show 1 senior role').waitFor();
});

// Adds roles to every later list, as a refresh that found them would.
async function add(page, ...roles) {
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    await route.fulfill({ json: [...roles.map((role, i) => ({ ...list[0], id: String(i + 1).repeat(64), url: 'https://a.example/' + i, ...role })), ...list] });
  });
  await button(page, 'Refresh roles').click();
}

test('New roles that are all senior are named as such, and their button shows them', async t => {
  const { page } = await start(t);
  await add(page, { title: 'Flutter Lead Engineer', senior: true }, { title: 'Mobile Engineer II', focus: '', senior: true });
  await button(page, 'Show 2 new senior roles').click();
  await all(page, 5);
  assert.equal((await titles(page)).filter(title => /Flutter Lead|Mobile Engineer II/.test(title)).length, 2);
  await button(page, 'Hide senior roles').waitFor();
});

test('New roles are counted without the general and senior ones that stay hidden', async t => {
  const { page } = await start(t);
  await add(page, { title: 'Flutter Developer', senior: false }, { title: 'Flutter Lead Engineer', senior: true });
  await button(page, 'Show 1 new role').click();
  await all(page, 2);
  await button(page, 'Show 3 senior roles').waitFor();
});

test('The button for new roles clears the filters that would hide them', async t => {
  const { page } = await start(t);
  const strength = page.getByRole('combobox', { name: 'Strength' });
  await strength.selectOption('strong');
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('android');
  await add(page, { title: 'Flutter Developer', senior: false, band: 'stretch' }, { title: 'Founding Mobile Engineer', focus: '', senior: false });
  await button(page, 'Show 1 new role').click();
  await page.getByText('Filters cleared to show the new roles.').waitFor();
  await all(page, 2);
  assert.ok((await titles(page)).includes('Flutter Developer'));
  assert.equal(await strength.inputValue(), 'any');
});

test('A new senior role that is already saved counts as a new role, not a general title', async t => {
  const { page } = await start(t);
  await add(page, { title: 'Mobile Engineer II', focus: '', senior: true, saved: true });
  await button(page, 'Show 1 new role').click();
  await all(page, 2);
});

test('A role stops being senior when the resume shows enough years', async t => {
  const { page, api } = await start(t);
  await all(page, 1);
  await api('/api/resume', longer, 'PUT');
  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByRole('link', { name: 'Jobs', exact: true }).click();
  await all(page, 2);
  assert.equal(await page.getByRole('button', { name: /senior role/ }).count(), 0);
  await button(page, 'Show 2 general titles').waitFor();
});

test('A profile resume with its own dates decides which roles are senior for that profile', async t => {
  const { api } = await start(t);
  const senior = async profile => (await api('/api/jobs?profile=' + profile)).filter(job => job.senior).length;
  const other = (await api('/api/search-profiles', { name: 'Apps', roleFamilies: ['mobile'] })).active;
  await api('/api/search-profiles/main/open', {});
  await api('/api/search-profiles/main/resume', {});
  const { resume: slug } = (await api('/api/preferences')).profiles.find(profile => profile.id === 'main');
  await api('/api/variants/' + slug, longer, 'PUT');
  assert.deepEqual([await senior('main'), await senior(other)], [0, 2]);
});
