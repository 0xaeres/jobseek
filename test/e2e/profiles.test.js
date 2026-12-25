import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const ai = { prefs: { roleFamilies: ['applied AI'] } };
const rows = page => page.getByRole('listbox', { name: 'Roles' }).getByRole('option');
const settled = page => page.getByText('Up to date').waitFor({ state: 'attached' });
const switcher = page => page.getByRole('button', { name: /^Search profile: / });
const showing = (page, name) => page.getByRole('button', { name: 'Search profile: ' + name, exact: true }).waitFor();
async function open(page, name) {
  await switcher(page).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await showing(page, name);
}
// Two profiles whose roles are read and stored, with the AI one open.
async function two(t, options = {}) {
  const space = await workspace(t, browser, { ...ai, ...options });
  const { api } = space;
  const backend = (await api('/api/search-profiles', { name: 'Backend', roleFamilies: ['backend'] })).active;
  await api('/api/jobs', {});
  await api('/api/search-profiles/main/open', {});
  return { ...space, backend };
}
async function openJobs({ page, base }) {
  await page.goto(base + '/#/jobs');
  await rows(page).first().waitFor();
  await settled(page);
}
// Keeps the first matching request waiting until the returned function is called.
async function hold(page, matches) {
  const gate = Promise.withResolvers(), reached = Promise.withResolvers();
  let held = false;
  await page.route(url => url.pathname.startsWith('/api/'), async route => {
    const url = new URL(route.request().url());
    if (held || !matches(url, route.request())) return route.continue();
    held = true;
    const response = await route.fetch();
    reached.resolve();
    await gate.promise;
    await route.fulfill({ response });
  });
  return { reached: reached.promise, release: gate.resolve };
}

test('A second profile is made and opened by keyboard, and each lists its own roles', async t => {
  const { page, base, api, errors } = await workspace(t, browser, ai);
  let reads = 0;
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/jobs') reads++; });
  await openJobs({ page, base });
  await showing(page, 'Applied AI');
  assert.equal(await rows(page).filter({ hasText: 'Backend' }).count(), 0);
  const total = await rows(page).count();
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('AI Engineer');
  await switcher(page).focus();
  await page.keyboard.press('Enter');
  const panel = page.getByRole('dialog', { name: 'Search profiles' });
  assert.equal(await panel.getByRole('button', { name: 'Applied AI' }).getAttribute('aria-current'), 'true');
  await panel.getByRole('button', { name: 'New profile' }).press('Enter');
  await page.waitForFunction(() => document.activeElement.closest('[role=dialog]') && document.activeElement.parentElement.textContent === 'Applied AI');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await page.keyboard.press('Space');
  const name = page.getByLabel('Name', { exact: true });
  assert.equal(await name.inputValue(), 'Backend');
  await name.fill('applied ai');
  await page.keyboard.press('Enter');
  await page.getByRole('alert').getByText('You already have a search profile called applied ai.').waitFor();
  await name.fill('');
  await page.keyboard.press('Enter');
  await showing(page, 'Backend');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await rows(page).filter({ hasText: 'Senior Backend Engineer' }).first().waitFor();
  await settled(page);
  assert.equal(await rows(page).filter({ hasText: 'AI Engineer' }).count(), 0);
  assert.equal(await page.getByRole('searchbox', { name: 'Filter roles' }).inputValue(), '');
  assert.deepEqual((await api('/api/preferences')).locations, ['Bengaluru']);

  await rows(page).nth(1).click();
  const before = reads;
  await open(page, 'Applied AI');
  await rows(page).first().waitFor();
  assert.equal(await rows(page).count(), total);
  assert.equal(await rows(page).filter({ hasText: 'Backend' }).count(), 0);
  await page.waitForURL('**/#/jobs');
  assert.equal(reads, before);
  await page.reload();
  await showing(page, 'Applied AI');
  assert.deepEqual(errors, []);
});

test('Today and Skill insights follow the profile, and a late report is dropped', async t => {
  // Unread, the YC posting is too short for insights, so only the boards are counted.
  const space = await two(t, { env: { YC_POSTING: 'broken' } }), { page, base } = space;
  await page.goto(base + '/#/today');
  await page.getByRole('region', { name: 'Best matches' }).getByText('AI Engineer').first().waitFor();
  await open(page, 'Backend');
  const best = page.getByRole('region', { name: 'Best matches' });
  await best.getByText('Backend Engineer').first().waitFor();
  assert.equal(await best.getByText('AI Engineer').count(), 0);
  await page.goto(base + '/#/insights');
  await showing(page, 'Backend');
  // Five boards each hold three backend roles and one AI role.
  await page.getByText(/It has 15 roles/).waitFor();
  const late = await hold(page, (url, request) => url.pathname === '/api/insights' && url.searchParams.get('profile') === 'main');
  await open(page, 'Applied AI');
  await late.reached;
  await open(page, 'Backend');
  await page.getByText(/It has 15 roles/).waitFor();
  late.release();
  await page.waitForTimeout(200);
  await page.getByText(/It has 15 roles/).waitFor();
  await open(page, 'Applied AI');
  await page.getByText(/It has 5 roles/).waitFor();
});

for (const [view, path, loading, loaded] of [
  ['today', '/api/variants', 'Working out your next step', page => page.getByRole('region', { name: 'Next step' })],
  ['insights', '/api/insights', 'Loading skill insights', page => page.getByText(/It has \d+ roles/)],
]) test(`The profile menu and the new profile form stay open when #/${view} finishes loading`, async t => {
  const { page, base, errors } = await two(t, { env: { YC_POSTING: 'broken' } });
  const slow = await hold(page, url => url.pathname === path);
  await page.goto(`${base}/#/${view}`);
  await switcher(page).click();
  const menu = page.getByRole('dialog', { name: 'Search profiles' });
  await menu.waitFor();
  await slow.reached;
  assert.equal(await page.getByText(loading).count(), 1);
  slow.release();
  await loaded(page).waitFor();
  await page.waitForTimeout(300);
  assert.equal(await menu.isVisible(), true);
  // The menu follows its button, which moves on Today.
  const [button, panel] = [await switcher(page).boundingBox(), await menu.boundingBox()];
  assert.ok(Math.abs(panel.y - button.y - button.height) < 12, `menu at ${panel.y}, button ends at ${button.y + button.height}`);
  await page.keyboard.press('Escape');
  await menu.waitFor({ state: 'detached' });
  assert.equal(await switcher(page).evaluate(e => e === document.activeElement), true);

  const again = await hold(page, url => url.pathname === path);
  await page.reload();
  await switcher(page).click();
  await menu.getByRole('button', { name: 'New profile' }).click();
  await page.getByLabel('Name', { exact: true }).fill('Half typed');
  await again.reached;
  assert.equal(await page.getByText(loading).count(), 1);
  again.release();
  await page.getByText(loading).waitFor({ state: 'detached' });
  await page.waitForTimeout(300);
  assert.equal(await page.getByLabel('Name', { exact: true }).inputValue(), 'Half typed');
  assert.deepEqual(errors, []);
});

test('A list asked for before a switch never appears under the new profile', async t => {
  const space = await two(t), { page } = space;
  await openJobs(space);
  const late = await hold(page, (url, request) => url.pathname === '/api/jobs' && request.method() === 'GET');
  // The searches that follow would ask for the right list again and hide a wrong one.
  for (const path of ['jobs', 'discover']) await page.route(`**/api/${path}?*`, route => route.request().method() === 'POST' ? route.abort() : route.fallback());
  await page.getByRole('button', { name: 'Refresh roles' }).click();
  await late.reached;
  await open(page, 'Backend');
  await rows(page).filter({ hasText: 'Backend Engineer' }).first().waitFor();
  const shown = await rows(page).allTextContents();
  late.release();
  await page.waitForTimeout(300);
  assert.deepEqual(await rows(page).allTextContents(), shown);
  assert.equal(await rows(page).filter({ hasText: 'AI Engineer' }).count(), 0);
  // Nor does it wait behind the button for roles found later.
  assert.equal(await page.getByRole('button', { name: /^Show \d+ new role/ }).count(), 0);
});

test('A startup search stays with the profile it was started for', async t => {
  const space = await two(t), { page, base, assistant } = space;
  assistant('claude', 'reply', { roles: ['Founding ML engineer'], companies: [] });
  const late = await hold(page, (url, request) => url.pathname === '/api/discover' && /claude/.test(request.postData()));
  await page.goto(base + '/#/jobs/startups');
  await showing(page, 'Applied AI');
  await page.getByRole('button', { name: 'Search with Claude Code' }).click();
  await late.reached;
  await open(page, 'Backend');
  assert.equal(await page.getByText('Searching for startups').count(), 0);
  const replied = page.waitForResponse(response => /claude/.test(response.request().postData() ?? ''));
  late.release();
  await replied;
  await page.waitForTimeout(200);
  assert.equal(await page.getByRole('heading', { name: 'Related titles' }).count(), 0);
  await open(page, 'Applied AI');
  await page.getByRole('button', { name: 'Founding ML engineer' }).waitFor();
});

test('A plan asked for before a switch stays with its profile', async t => {
  const space = await workspace(t, browser), { page, base, api, assistant } = space;
  await api('/api/jobs', {});
  await api('/api/search-profiles', { name: 'Other', roleFamilies: ['applied AI', 'backend'] });
  await api('/api/search-profiles/main/open', {});
  assistant('claude', 'reply', { steps: [{ gap: 'Python', project: 'Tinyqueue', step: 'Write a Python client.' }] });
  await page.goto(base + '/#/insights');
  await page.getByRole('checkbox', { name: 'Python', exact: true }).check();
  const late = await hold(page, (url, request) => url.pathname === '/api/insights' && request.method() === 'POST');
  await page.getByRole('button', { name: 'Plan next steps with Claude Code' }).click();
  await late.reached;
  await open(page, 'Other');
  await page.getByRole('checkbox', { name: 'Python', exact: true }).waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Python', exact: true }).isChecked(), false);
  late.release();
  await page.waitForTimeout(300);
  assert.equal(await page.getByText('Write a Python client.').count(), 0);
  await open(page, 'Applied AI and backend');
  await page.getByText('Write a Python client.').waitFor();
  assert.equal(await page.getByRole('checkbox', { name: 'Python', exact: true }).isChecked(), true);
});

test('Two windows keep their own profile, a form saves the one it was opened for, and a deleted one is replaced', async t => {
  const space = await two(t), { page, base, api, backend } = space;
  await page.goto(base + '/#/settings');
  await page.getByLabel('Profile name').fill('Machine learning');
  const other = await page.context().newPage();
  await openJobs({ page: other, base });
  await open(other, 'Backend');
  await page.getByRole('combobox', { name: 'Workplace' }).selectOption('remote');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByText(/Saved\. Roles/).waitFor();
  const [first, second] = [await api('/api/preferences?profile=main'), await api('/api/preferences?profile=' + backend)];
  assert.deepEqual([first.name, first.workplace, second.name, second.workplace], ['Machine learning', 'remote', 'Backend', 'any']);
  assert.equal((await api('/api/preferences')).active, backend);
  await page.getByRole('link', { name: 'Jobs', exact: true }).click();
  await showing(page, 'Machine learning');
  await rows(page).first().waitFor();
  assert.equal(await rows(page).filter({ hasText: 'Backend' }).count(), 0);

  await api('/api/search-profiles/main', {}, 'DELETE');
  await page.getByRole('link', { name: 'Today' }).click();
  await showing(page, 'Backend');
  await page.getByRole('region', { name: 'Best matches' }).getByText('Backend Engineer').first().waitFor();
});

test('Applying marks the role of another profile, and saved and applied roles show in both', async t => {
  const space = await two(t), { page, base, api, backend } = space;
  const job = (await api('/api/jobs?profile=' + backend))[0];
  const { slug } = await api('/api/variants', { title: job.title, company: 'Sarvam', resume, letter: 'Hello', jobText: 'Posting', jobUrl: job.url });
  await openJobs(space);
  const total = await rows(page).count();
  await page.goto(base + '/#/applications/' + slug);
  await page.getByRole('combobox', { name: /^Status of/ }).selectOption('applied');
  await page.waitForFunction(async id => (await (await fetch('/api/jobs/' + id)).json()).applied, job.id);
  await page.goto(base + '/#/jobs');
  await page.getByRole('button', { name: 'Applied 1' }).click();
  await rows(page).filter({ hasText: job.title }).waitFor();
  await page.getByRole('button', { name: `All ${total}`, exact: true }).click();
  assert.equal(await rows(page).filter({ hasText: job.title }).count(), 0);
});

test('Settings rename a profile, and delete it in place while its saved roles stay', async t => {
  const space = await two(t), { page, base, api, backend } = space;
  const saved = (await api('/api/jobs?profile=' + backend))[0];
  await api('/api/jobs/' + saved.id, { saved: true }, 'PUT');
  await openJobs(space);
  await open(page, 'Backend');
  await page.getByRole('link', { name: 'Settings', exact: true }).click();
  const section = page.getByRole('region', { name: 'Search profile' });
  await section.getByText(/These settings belong to “Backend”/).waitFor();
  await section.getByRole('heading', { name: 'Shared by all your search profiles' }).waitFor();
  await page.getByText(/All your search profiles share this list/).waitFor();
  await section.getByLabel('Profile name').fill('Platform');
  await section.getByRole('button', { name: 'Save preferences' }).click();
  await section.getByText(/These settings belong to “Platform”/).waitFor();
  await section.getByRole('button', { name: 'Delete this profile' }).click();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await section.getByText(/Saved and applied roles stay, and so do your applications/).waitFor();
  await page.waitForFunction(() => document.activeElement.textContent === 'Keep profile');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.textContent === 'Delete this profile');
  assert.equal((await api('/api/preferences')).profiles.length, 2);
  await page.keyboard.press('Enter');
  await section.getByRole('button', { name: 'Delete profile', exact: true }).click();
  await section.getByText('“Platform” was deleted. This is “Applied AI” now.').waitFor();
  assert.equal(await section.getByLabel('Profile name').inputValue(), 'Applied AI');
  assert.equal(await section.getByRole('button', { name: /Delete/ }).count(), 0);
  await page.getByRole('link', { name: 'Jobs', exact: true }).click();
  await page.getByRole('button', { name: 'Saved 1' }).click();
  await rows(page).filter({ hasText: saved.title }).waitFor();
});

test('The switcher fits 375px and wider windows with 40-character names, and stays readable', async t => {
  const space = await workspace(t, browser, { ...ai, page: { viewport: { width: 375, height: 812 } } }), { page, base, api } = space;
  const long = i => `${i} ` + 'W'.repeat(38);
  for (let i = 1; i < 8; i++) await api('/api/search-profiles', { name: long(i), roleFamilies: ['backend'] });
  for (const width of [375, 640, 760, 1440]) {
    await page.setViewportSize({ width, height: 812 });
    for (const view of ['jobs', 'jobs/startups', 'today', 'insights']) {
      await page.goto(base + '/#/' + view);
      await switcher(page).waitFor();
      const at = `${view} at ${width}`;
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), at);
      const { overlaps, inside } = await switcher(page).evaluate(button => {
        const box = button.getBoundingClientRect();
        const others = [...button.closest('header').querySelectorAll('h1, nav, button')].filter(e => e !== button).map(e => e.getBoundingClientRect());
        return { inside: box.left >= 0 && box.right <= innerWidth && box.width > 60,
          overlaps: others.some(o => o.left < box.right - 1 && o.right > box.left + 1 && o.top < box.bottom - 1 && o.bottom > box.top + 1) };
      });
      assert.deepEqual([inside, overlaps], [true, false], at);
      await switcher(page).click();
      const panel = page.getByRole('dialog', { name: 'Search profiles' });
      await panel.getByText(/You have 8 profiles/).waitFor();
      assert.ok(await panel.evaluate(e => e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().right <= innerWidth && e.scrollWidth <= e.clientWidth), at);
      await page.waitForTimeout(200);
      assert.deepEqual((await page.evaluate(lowContrast)).found, [], at);
      await page.keyboard.press('Escape');
      await panel.waitFor({ state: 'detached' });
    }
  }
});

test('Dismissing a role and then switching at once leaves the other profile where it was', async t => {
  const space = await two(t), { page } = space;
  await openJobs(space);
  await rows(page).first().click();
  const late = await hold(page, (url, request) => request.method() === 'PUT' && url.pathname.startsWith('/api/jobs/'));
  await page.keyboard.press('x');
  await late.reached;
  await open(page, 'Backend');
  await rows(page).first().waitFor();
  const shown = await rows(page).count(), before = page.url();
  const saved = page.waitForResponse(response => response.request().method() === 'PUT');
  late.release();
  await saved;
  await page.waitForTimeout(100);
  assert.equal(page.url(), before);
  assert.ok(await rows(page).count() >= shown - 1);
});

test('A settings form left open does not undo companies left out in another window', async t => {
  const { page, base, api } = await workspace(t, browser, ai);
  await page.goto(base + '/#/settings');
  await page.getByLabel('Profile name').waitFor();
  await api('/api/preferences', { excludedCompanies: ['kong'] }, 'PUT');
  await page.getByLabel('Workplace').selectOption('remote');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByText('Saved. Roles are being ranked again.').waitFor();
  const prefs = await api('/api/preferences');
  assert.deepEqual([prefs.workplace, prefs.excludedCompanies], ['remote', ['kong']]);
});
