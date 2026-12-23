import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lowContrast, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const list = page => page.getByRole('listbox', { name: 'Roles' });
const rows = page => list(page).getByRole('option');
const heading = page => page.getByRole('region', { name: 'Role', exact: true }).getByRole('heading', { level: 2 });
const settled = page => page.getByText('Up to date').waitFor({ state: 'attached' });
const titles = page => rows(page).evaluateAll(all => all.map(e => e.querySelector('.font-medium').textContent));
// A row that has not been painted yet has text but no innerText.
const selected = page => list(page).locator('[aria-selected=true] .font-medium').first().textContent();
const showGeneral = (page, n = 3) => page.getByRole('button', { name: `Show ${n} general titles`, exact: true });
const hideGeneral = page => page.getByRole('button', { name: 'Hide general titles', exact: true });
const all = (page, n) => page.getByRole('button', { name: `All ${n}`, exact: true }).waitFor();
const ordinary = ['Founding Engineer', 'Product Engineer', 'Software Engineer II'];

async function start(t, { board = 'mixed', ...options } = {}) {
  const space = await workspace(t, browser, { prefs: { roleFamilies: ['mobile'], boards: ['ashby:' + board] }, ...options });
  await space.api('/api/jobs', {});
  await space.page.goto(space.base + '/#/jobs');
  await settled(space.page);
  return space;
}
// Adds roles to every later list, as a refresh that found them would.
async function add(page, ...roles) {
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    await route.fulfill({ json: [...roles.map((role, i) => ({ ...list[0], id: String(i + 1).repeat(64), url: 'https://a.example/' + i, ...role })), ...list] });
  });
  await page.getByRole('button', { name: 'Refresh roles' }).click();
}

test('General titles wait behind one button at the end, and showing them moves no focused role', async t => {
  const { page, api, errors } = await start(t);
  const focused = await titles(page);
  assert.deepEqual(focused.toSorted(), ['Android Engineer', 'Software Engineer, Payments', 'iOS Engineer']);
  await all(page, 3);
  await page.getByText('Engineering roles whose title and duties do not name the kind you want.').waitFor();
  assert.deepEqual((await api('/api/jobs')).map(job => job.focus).toSorted(), ['', '', '', 'duties', 'title', 'title']);
  const place = () => rows(page).evaluateAll(all => all.slice(0, 3).map(e => e.getBoundingClientRect().top));
  const before = await place(), was = await selected(page);
  await showGeneral(page).focus();
  await page.keyboard.press('Enter');
  await hideGeneral(page).waitFor();
  await all(page, 6);
  assert.deepEqual((await titles(page)).slice(0, 3), focused);
  assert.deepEqual((await titles(page)).slice(3).toSorted(), ordinary);
  assert.deepEqual(await place(), before);
  assert.equal(await selected(page), was);
  assert.equal(await rows(page).filter({ hasText: 'General title' }).count(), 3);
  // Only options sit in the list, and the list keeps the keyboard.
  assert.equal(await list(page).evaluate(e => [...e.children].every(child => child.role === 'option') && !e.querySelector('button')), true);
  assert.equal(await page.evaluate(() => document.activeElement.role), 'listbox');
  await page.waitForTimeout(250);
  assert.deepEqual((await page.evaluate(lowContrast)).found, []);

  // The choice lasts while the window is open.
  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByRole('link', { name: 'Jobs', exact: true }).click();
  await all(page, 6);
  await page.reload();
  await hideGeneral(page).click();
  await all(page, 3);
  assert.deepEqual(await titles(page), focused);
  assert.match(await page.evaluate(() => document.activeElement.textContent), /^Show 3 general titles$/);
  assert.deepEqual(errors, []);
});

test('j and k cross from focused to general roles and stop at the end that is shown', async t => {
  const { page } = await start(t);
  const last = (await titles(page))[2];
  for (let i = 0; i < 5; i++) await page.keyboard.press('j');
  assert.equal(await selected(page), last);
  await showGeneral(page).click();
  await page.keyboard.press('j');
  assert.equal(await selected(page), (await titles(page))[3]);
  assert.equal(await list(page).getAttribute('aria-activedescendant'), await list(page).locator('[aria-selected=true]').getAttribute('id'));
  await page.keyboard.press('k');
  assert.equal(await selected(page), last);
  for (let i = 0; i < 5; i++) await page.keyboard.press('j');
  assert.equal(await selected(page), (await titles(page))[5]);
});

test('Strength and its counts cover general titles only while they are shown', async t => {
  const { page, api } = await start(t);
  const jobs = await api('/api/jobs');
  const strength = page.getByRole('combobox', { name: 'Strength' });
  const counts = () => strength.locator('option').allTextContents();
  const expected = kept => ['strong', 'possible', 'stretch'].map(band => `${band[0].toUpperCase() + band.slice(1)} (${kept.filter(job => job.band === band).length})`);
  assert.deepEqual((await counts()).slice(1), expected(jobs.filter(job => job.focus)));
  for (const band of new Set(jobs.map(job => job.band))) {
    const of = kept => kept.filter(job => job.band === band).length;
    const general = of(jobs.filter(job => !job.focus)), focused = of(jobs.filter(job => job.focus));
    await strength.selectOption(band);
    assert.equal(await rows(page).count(), focused);
    const show = page.getByRole('button', { name: /^Show \d+ general titles?$/ });
    assert.equal(await show.count(), general ? 1 : 0);
    if (!general) continue;
    assert.equal(await show.innerText(), `Show ${general} general title${general === 1 ? '' : 's'}`);
    await show.click();
    assert.equal(await rows(page).count(), focused + general);
    assert.deepEqual((await counts()).slice(1), expected(jobs));
    await hideGeneral(page).click();
  }
});

test('Filtering by text finds a general title and says it is one', async t => {
  const { page } = await start(t);
  const filter = page.getByRole('searchbox', { name: 'Filter roles' });
  await filter.fill('founding');
  await all(page, 1);
  assert.match(await rows(page).textContent(), /Founding Engineer.*General title/);
  assert.equal(await page.getByRole('button', { name: /general title/ }).count(), 0);
  await filter.fill('engineer');
  await all(page, 6);
  assert.deepEqual((await titles(page)).slice(3).toSorted(), ordinary);
  await filter.fill('zzz');
  await page.getByText('No role matches these filters').waitFor();
  await page.getByRole('button', { name: 'Show all roles' }).click();
  await all(page, 3);
  await showGeneral(page).waitFor();
});

test('Dismissing the last focused role says none is left and keeps the general ones in reach', async t => {
  const { page } = await start(t);
  const none = page.getByText('No role here names the kind you want');
  for (const left of [2, 1, 0]) {
    assert.equal(await none.count(), 0);
    await page.keyboard.press('x');
    await all(page, left);
  }
  await none.waitFor();
  assert.match(page.url(), /#\/jobs$/);
  await page.getByText('Choose a role to read it here.').waitFor();
  await showGeneral(page).click();
  await all(page, 3);
  await none.waitFor();
  assert.deepEqual((await titles(page)).toSorted(), ordinary);
  await page.getByRole('button', { name: 'Undo' }).click();
  await all(page, 4);
  await none.waitFor({ state: 'detached' });
});

test('A general role opened by link is read while the list keeps general titles hidden', async t => {
  const { page, api, base } = await start(t);
  const job = (await api('/api/jobs')).find(job => job.title === 'Founding Engineer');
  await page.goto(`${base}/#/jobs/${job.id}`);
  await page.waitForFunction(() => document.querySelector('[aria-label="Role"] h2')?.textContent === 'Founding Engineer');
  assert.equal(await rows(page).count(), 3);
  assert.equal(await list(page).getAttribute('aria-activedescendant'), null);
  await showGeneral(page).click();
  assert.equal(await selected(page), 'Founding Engineer');
  await hideGeneral(page).click();
  assert.equal(await heading(page).innerText(), 'Founding Engineer');
  await page.keyboard.press('j');
  assert.equal(await selected(page), (await titles(page))[0]);
});

test('New general titles are named as such, and their button shows them', async t => {
  const { page } = await start(t);
  const before = await titles(page);
  await add(page, { title: 'Staff Engineer', focus: '', score: 1 });
  await page.getByRole('button', { name: 'Show 1 new general title', exact: true }).click();
  await all(page, 7);
  assert.deepEqual((await titles(page)).slice(0, 3), before);
  assert.ok(await rows(page).filter({ hasText: 'Staff Engineer' }).evaluate(e => {
    const row = e.getBoundingClientRect(), pane = e.closest('section').getBoundingClientRect();
    return row.top >= pane.top && row.bottom <= pane.bottom;
  }));
});

test('New focused roles are counted without the general ones that stay hidden', async t => {
  const { page } = await start(t);
  await add(page, { title: 'Flutter Developer' }, { title: 'Staff Engineer', focus: '' });
  await page.getByRole('button', { name: 'Show 1 new role', exact: true }).click();
  await all(page, 4);
  assert.equal(await rows(page).filter({ hasText: 'Staff Engineer' }).count(), 0);
  await showGeneral(page, 4).waitFor();
});

test('With only general titles the list says so, and Today offers one plainly', async t => {
  const { page } = await start(t, { board: 'general', page: { viewport: { width: 375, height: 812 } } });
  await page.getByText('No role here names the kind you want').waitFor();
  assert.equal(await rows(page).count(), 0);
  await showGeneral(page).waitFor();
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375));
  await showGeneral(page).click();
  assert.equal(await rows(page).count(), 3);
  const box = await hideGeneral(page).boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 375);
  await page.getByRole('link', { name: 'Today' }).click();
  await page.getByRole('heading', { name: /^Read a role with a general title, at / }).waitFor();
  assert.equal(await page.getByRole('heading', { name: 'Best matches' }).count(), 0);
  const badge = await page.getByRole('region', { name: 'General titles' }).getByText(/^(Strong|Possible|Stretch) \d+$/).first().boundingBox();
  assert.ok(badge.x + badge.width <= 375);
});

test('300 general titles open and close quickly', async t => {
  const { page } = await start(t, { board: 'many' });
  const press = name => page.evaluate(async name => {
    const button = [...document.querySelectorAll('button')].find(button => button.textContent === name);
    const start = performance.now();
    button.click();
    await new Promise(requestAnimationFrame);
    await new Promise(requestAnimationFrame);
    return performance.now() - start;
  }, name);
  for (const [name, count] of [['Show 300 general titles', 301], ['Hide general titles', 1]]) {
    const took = await press(name);
    assert.equal(await rows(page).count(), count);
    assert.ok(took < 1000, `${name} took ${took} ms`);
  }
});
