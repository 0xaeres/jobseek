import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lowContrast, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const rows = page => page.getByRole('listbox', { name: 'Roles' }).getByRole('option');
const switcher = page => page.getByRole('button', { name: /^Search profile: / });
const kind = (page, name) => page.getByRole('checkbox', { name, exact: true });
const size = (page, name) => page.getByRole('radio', { name, exact: true });
const count = page => page.getByRole('group', { name: 'Kinds of role' }).getByRole('status');
const button = (page, name) => page.getByRole('button', { name, exact: true });
const card = page => page.getByRole('region', { name: 'Search profile' });
const question = page => page.getByRole('dialog', { name: 'Split into separate profiles?' });
const fits = page => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth &&
  [...document.querySelectorAll('[role=dialog]')].every(e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().left >= 0 && e.getBoundingClientRect().right <= innerWidth && e.getBoundingClientRect().bottom <= innerHeight));

async function settings(t, roleFamilies, options) {
  const space = await workspace(t, browser, { prefs: { roleFamilies }, ...options });
  await space.api('/api/jobs', {});
  await space.page.goto(space.base + '/#/settings');
  await count(space.page).getByText(/./).waitFor();
  return space;
}
async function newProfile(page, base) {
  await page.goto(base + '/#/jobs');
  await rows(page).first().waitFor();
  await switcher(page).click();
  await button(page, 'New profile').click();
  const form = page.getByRole('dialog', { name: 'New search profile' });
  await form.waitFor();
  return form;
}

test('A new profile is guided by explained choices, a count and a name that fills itself', async t => {
  const { page, base, api, errors } = await workspace(t, browser, { prefs: { roleFamilies: ['applied AI'], locations: ['Pune'], employerType: 'scale-up' } });
  const form = await newProfile(page, base);
  for (const text of ['Small and early, often under 100 people. Broad work and fast decisions, with more risk. Pay may include equity.',
    'The product works and the company is growing fast, often 100 to 1,000 people. More structure, still changing quickly.',
    'An established company, often in many countries (a multinational). Clearer levels, steadier pay and benefits, slower change.',
    'Company size does not affect the ranking.']) await form.getByText(text, { exact: true }).waitFor();
  assert.equal(await size(form, 'Scale-up').isChecked(), true);
  const name = form.getByLabel('Name', { exact: true });
  await button(form, 'Create profile').click();
  await form.getByRole('alert').getByText('Choose at least one kind of role.').waitFor();
  await kind(form, 'Mobile').check();
  await count(form).getByText('Boards have not been searched for Mobile yet. That happens after you save.', { exact: true }).waitFor();
  assert.equal(await name.inputValue(), 'Mobile');
  await kind(form, 'Mobile').uncheck();
  await kind(form, 'Backend').check();
  assert.equal(await name.inputValue(), 'Backend');
  await name.fill('Server work');
  await form.getByLabel('Add your own').fill('payments');
  await button(form, 'Add kind').click();
  await button(form, 'Remove payments').click();
  assert.equal(await page.evaluate(() => document.activeElement.name), 'ownKind');
  assert.equal(await name.inputValue(), 'Server work');
  await size(form, 'Large company or MNC').check();
  // Words still in the field are not lost.
  await form.getByLabel('Add your own').fill('platform');
  await button(form, 'Create profile').click();
  await button(page, 'Search profile: Server work').waitFor();
  await rows(page).filter({ hasText: 'Backend' }).first().waitFor();
  const made = await api('/api/preferences');
  assert.deepEqual([made.name, made.roleFamilies, made.employerType, made.locations], ['Server work', ['Backend', 'platform'], 'multinational', ['Pune']]);
  // None of the five boards is a large company, and the reader says what the choice did.
  await rows(page).first().click();
  await page.getByText(/^It is a (scale-up|startup), not the type you prefer\.$/).waitFor();
  assert.deepEqual(errors, []);
});

test('The new profile form works by keyboard and gives the focus back', async t => {
  const { page, base, api } = await workspace(t, browser, { prefs: { roleFamilies: ['applied AI'] } });
  await page.goto(base + '/#/jobs');
  await rows(page).first().waitFor();
  const opened = async () => {
    await switcher(page).focus();
    await page.keyboard.press('Enter');
    await button(page, 'New profile').press('Enter');
    await page.waitForFunction(() => document.activeElement.type === 'checkbox' && document.activeElement.closest('[role=dialog]'));
  };
  await opened();
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => /^Search profile: /.test(document.activeElement.textContent));
  await opened();
  const form = page.getByRole('dialog', { name: 'New search profile' });
  await form.getByLabel('Add your own').focus();
  await page.keyboard.type('platform');
  await page.keyboard.press('Enter');
  await button(form, 'Remove platform').waitFor();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  assert.equal(await size(form, 'No preference').evaluate(e => e === document.activeElement), true);
  await page.keyboard.press('ArrowUp');
  assert.equal(await size(form, 'Large company or MNC').isChecked(), true);
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(() => document.activeElement.value), 'Platform');
  await page.keyboard.press('Enter');
  await button(page, 'Search profile: Platform').waitFor();
  await form.waitFor({ state: 'detached' });
  await page.waitForFunction(() => /^Search profile: /.test(document.activeElement.textContent));
  assert.deepEqual((await api('/api/preferences')).roleFamilies, ['platform']);
});

test('The count asks once per pause, reads no board, and drops a late reply', async t => {
  const { page, base } = await settings(t, ['applied AI']);
  for (const body of ['null', '{}', '{"roleFamilies":[]}', 'x']) assert.equal((await fetch(base + '/api/matches', { method: 'POST', body })).status, 400, body);
  const asked = [];
  const late = Promise.withResolvers(), reached = Promise.withResolvers();
  page.on('request', request => { if (request.method() === 'POST') asked.push([new URL(request.url()).pathname, request.postDataJSON()?.roleFamilies?.at(-1)]); });
  await page.route('**/api/matches', async route => {
    if (route.request().postDataJSON().roleFamilies.at(-1) !== 'Mobile') return route.continue();
    const response = await route.fetch();
    reached.resolve();
    await late.promise;
    await route.fulfill({ response }).catch(() => {});
  });
  // Clicked inside the page, so a busy computer adds no pause between them.
  const toggle = async names => {
    const boxes = await Promise.all(names.map(name => kind(page, name).elementHandle()));
    await page.evaluate(async boxes => { for (const box of boxes) { box.click(); await new Promise(resolve => setTimeout(resolve)); } }, boxes);
  };
  await toggle(['Security', 'Frontend', 'Mobile']);
  await reached.promise;
  await toggle(['Security', 'Frontend', 'Mobile', 'Backend']);
  await count(page).getByText('5 roles already read match. Boards have not been searched for Backend yet. That happens after you save, so more may turn up.').waitFor();
  const text = await count(page).innerText();
  late.resolve();
  await page.waitForTimeout(300);
  assert.equal(await count(page).innerText(), text);
  assert.deepEqual(asked, [['/api/matches', 'Mobile'], ['/api/matches', 'Backend']]);
});

test('Old lower-case and custom kinds show as chips and are saved as they were', async t => {
  const old = ['applied AI', 'backend', 'agentic ai', 'voice agents'];
  const { page, api } = await settings(t, old);
  for (const name of ['Applied AI', 'Backend']) assert.equal(await kind(page, name).isChecked(), true);
  assert.equal(await page.getByRole('checkbox', { name: 'Voice AI' }).isChecked(), false);
  await button(page, 'Remove agentic ai').waitFor();
  await count(page).getByText('No posting in the list names “voice agents”, but Voice AI is close.').waitFor();
  await page.getByRole('combobox', { name: 'Workplace' }).selectOption('remote');
  await button(page, 'Save preferences').click();
  await page.getByText(/Saved\. Roles/).waitFor();
  assert.deepEqual((await api('/api/preferences')).roleFamilies, old);
  await button(page, 'Remove voice agents').click();
  await button(page, 'Save preferences').click();
  await page.getByText(/Saved\. Roles/).waitFor();
  assert.deepEqual((await api('/api/preferences')).roleFamilies, old.slice(0, 3));
});

test('A split is previewed, confirmed once, and keeps the profile with its resume and note', async t => {
  const { page, api, errors } = await settings(t, ['applied AI', 'backend', 'agentic ai', 'voice agents']);
  await api('/api/search-profiles', { name: 'Backend', roleFamilies: ['Security'] });
  await api('/api/search-profiles/main/open', {});
  await api('/api/preferences', { focus: 'Lead with retrieval.' }, 'PUT');
  await api('/api/search-profiles/main/resume', {});
  await page.reload();
  await count(page).getByText(/already read/).waitFor();
  await kind(page, 'Mobile').check();
  assert.equal(await button(page, 'Split into separate profiles').isDisabled(), true);
  await page.reload();
  // Any unsaved setting would be missing from the new profiles.
  await page.getByRole('combobox', { name: 'Workplace' }).selectOption('remote');
  assert.equal(await button(page, 'Split into separate profiles').isDisabled(), true);
  await page.reload();
  await count(page).getByText(/already read/).waitFor();
  await button(page, 'Split into separate profiles').click();
  const ask = question(page), go = button(ask, 'Split profile');
  const line = name => ask.locator('label').filter({ has: page.getByRole('checkbox', { name: new RegExp('^' + name) }) });
  // All ticked: the first kind stays, and a taken name gets a number.
  assert.match(await line('applied AI').innerText(), /Stays in this profile, renamed “Applied AI”\s+5 roles/);
  assert.match(await line('backend').innerText(), /New profile “Backend 2”\s+15 roles/);
  assert.match(await line('voice agents').innerText(), /0 roles/);
  await ask.getByText('“Applied AI and backend” becomes “Applied AI”. It keeps its resume and note and from now on looks only for applied AI.').waitFor();
  await ask.getByText('3 new profiles copy its other settings, but not its resume or note.').waitFor();
  // None ticked.
  for (const name of ['applied AI', 'backend', 'agentic ai', 'voice agents']) await line(name).getByRole('checkbox').uncheck();
  await ask.getByText('Tick at least one kind to give it its own profile.').waitFor();
  assert.equal(await go.isDisabled(), true);
  // Some ticked, and the kinds nothing names left out.
  await line('backend').getByRole('checkbox').check();
  await ask.getByText(/looks only for applied AI, agentic ai and voice agents\./).waitFor();
  await ask.getByRole('checkbox', { name: /^Leave out agentic ai and voice agents/ }).check();
  await ask.getByText(/looks only for applied AI\./).waitFor();
  // Choices of a cancelled question are forgotten.
  await button(ask, 'Cancel').click();
  await button(page, 'Split into separate profiles').click();
  assert.equal(await ask.getByRole('checkbox', { name: /^Leave out/ }).isChecked(), false);
  for (const name of ['applied AI', 'agentic ai', 'voice agents']) await line(name).getByRole('checkbox').uncheck();
  await ask.getByRole('checkbox', { name: /^Leave out/ }).check();
  await page.waitForTimeout(200);
  assert.deepEqual((await page.evaluate(lowContrast)).found, []);
  assert.equal((await api('/api/preferences')).profiles.length, 2);
  await go.click();
  await page.getByText('Made Backend 2. Open it from the profile menu in Jobs.').waitFor();
  await ask.waitFor({ state: 'detached' });
  await page.waitForFunction(() => /^Made /.test(document.activeElement.textContent));
  assert.equal(await kind(page, 'Backend').isChecked(), false);
  assert.equal(await button(page, 'Split into separate profiles').count(), 0);
  // A later save keeps the new name.
  assert.equal(await page.getByLabel('Profile name').inputValue(), 'Applied AI');
  await button(page, 'Save preferences').click();
  await page.getByText(/Saved\. Roles/).waitFor();
  const prefs = await api('/api/preferences'), [own, , made] = prefs.profiles;
  assert.deepEqual([prefs.active, own.name, own.roleFamilies, own.focus, own.resume], ['main', 'Applied AI', ['applied AI'], 'Lead with retrieval.', 'applied-ai-and-backend']);
  assert.deepEqual([made.name, made.roleFamilies, made.focus, made.resume], ['Backend 2', ['backend'], '', '']);
  assert.deepEqual(errors, []);
});

test('A split respects the limit and says when the kinds changed meanwhile', async t => {
  const { page, api } = await settings(t, ['applied AI', 'backend', 'Mobile']);
  const made = [];
  for (let i = 0; i < 6; i++) made.push((await api('/api/search-profiles', { name: 'P' + i, roleFamilies: ['Security'] })).active);
  await api('/api/search-profiles/main/open', {});
  await page.reload();
  await count(page).getByText(/already read/).waitFor();
  await button(page, 'Split into separate profiles').click();
  const ask = question(page), go = button(ask, 'Split profile');
  await ask.getByRole('alert').getByText('There is room for 1 more profile. Untick 2 kinds to go on.').waitFor();
  assert.equal(await go.isDisabled(), true);
  await ask.getByRole('checkbox', { name: /^Mobile/ }).uncheck();
  await ask.getByText(/Untick 1 kind to go on/).waitFor();
  await ask.getByRole('checkbox', { name: /^applied AI/ }).uncheck();
  await api('/api/preferences?profile=main', { roleFamilies: ['applied AI', 'backend', 'Mobile', 'Data engineering'] }, 'PUT');
  await go.click();
  await ask.getByRole('alert').getByText(/kinds of role of this profile have changed, so nothing was split/).waitFor();
  await ask.getByRole('checkbox', { name: /^Data engineering/ }).waitFor();
  await button(ask, 'Cancel').click();
  await ask.waitFor({ state: 'detached' });
  await api('/api/search-profiles', { name: 'Last', roleFamilies: ['Security'] });
  await api('/api/search-profiles/main/open', {});
  await page.reload();
  await page.getByText(/You have 8 profiles, the most Jobseek keeps\. Delete one to split this one\./).waitFor();
  assert.equal(await button(page, 'Split into separate profiles').count(), 0);
});

test('First visit starts from the stored kinds, needs a company type and names the profile after the answer', async t => {
  const { page, base, api } = await workspace(t, browser, { prefs: { chosen: false }, page: { viewport: { width: 375, height: 812 } } });
  await page.goto(base + '/#/jobs');
  await page.getByRole('heading', { name: 'Before the first search' }).waitFor();
  assert.deepEqual([await kind(page, 'Applied AI').isChecked(), await kind(page, 'Backend').isChecked()], [true, true]);
  await count(page).getByText('Boards have not been searched for applied AI and backend yet. That happens after you save.').waitFor();
  assert.equal(await fits(page), true);
  await kind(page, 'Applied AI').uncheck();
  await kind(page, 'Backend').uncheck();
  await button(page, 'Save and find roles').click();
  await page.getByRole('alert').getByText('Choose at least one kind of role.').waitFor();
  await kind(page, 'Backend').check();
  await button(page, 'Save and find roles').click();
  await page.getByRole('alert').getByText(/Choose one of the four company types/).waitFor();
  assert.equal((await api('/api/preferences')).chosen, false);
  await size(page, 'No preference').check();
  await button(page, 'Save and find roles').click();
  await rows(page).first().waitFor();
  const { name, roleFamilies, employerType, chosen } = await api('/api/preferences');
  assert.deepEqual([name, roleFamilies, employerType, chosen], ['Backend', ['Backend'], 'balanced', true]);
});

test('The forms fit 375px and stay readable, with long kinds too', async t => {
  const long = 'W'.repeat(100);
  const { page, base } = await settings(t, ['applied AI', 'backend', long], { page: { viewport: { width: 375, height: 812 } } });
  const check = async name => {
    await page.waitForTimeout(200);
    assert.equal(await fits(page), true, name);
    assert.deepEqual((await page.evaluate(lowContrast)).found, [], name);
  };
  await size(page, 'Large company or MNC').check();
  await check('settings');
  await button(page, 'Save preferences').click();
  await page.getByText(/Saved\. Roles/).waitFor();
  await button(page, 'Split into separate profiles').click();
  await question(page).waitFor();
  await check('split');
  await page.keyboard.press('Escape');
  await question(page).waitFor({ state: 'detached' });
  const form = await newProfile(page, base);
  await kind(form, 'DevOps and SRE').check();
  await form.getByLabel('Add your own').fill(long);
  await button(form, 'Add kind').click();
  await count(form).getByText(/Boards have not/).waitFor();
  await check('new profile');
  await button(form, 'Create profile').scrollIntoViewIfNeeded();
  assert.equal(await button(form, 'Create profile').isVisible(), true);
  await page.keyboard.press('Escape');
  await form.waitFor({ state: 'detached' });
  await button(page, 'Search preferences').click();
  await size(page, 'Startup').check();
  await check('popover');
});
