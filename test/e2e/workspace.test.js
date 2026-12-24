import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const list = page => page.getByRole('listbox', { name: 'Roles' });
const rows = page => list(page).getByRole('option');
const reader = page => page.getByRole('region', { name: 'Role', exact: true });
const settled = page => page.getByText('Up to date').waitFor({ state: 'attached' });
const heading = page => reader(page).getByRole('heading', { level: 2 });
const application = (title, company, extra = {}) => ({ title, company, resume, letter: 'Hello', jobText: 'Posting', ...extra });

async function openJobs(page, base, path = 'jobs') {
  await page.goto(base + '/#/' + path);
  await rows(page).first().waitFor();
  await settled(page);
}

test('First visit asks for a preference inline, saves it and then searches', async t => {
  const { page, base, api, errors } = await workspace(t, browser, { prefs: { chosen: false } });
  await page.goto(base + '/#/jobs');
  await page.getByText('Where do you want to work?').waitFor();
  assert.equal(await page.getByRole('dialog').count(), 0);
  await page.getByRole('button', { name: 'Save and find roles' }).click();
  await page.getByRole('alert').getByText(/Choose one/).waitFor();
  await page.getByRole('radio', { name: 'Startup', exact: true }).check();
  await page.getByLabel('Prefer YC companies').uncheck();
  await page.getByRole('button', { name: 'Save and find roles' }).click();
  await rows(page).first().waitFor();
  const prefs = await api('/api/preferences');
  assert.deepEqual([prefs.chosen, prefs.employerType, prefs.preferYC, prefs.preferRecentlyFunded], [true, 'startup', false, true]);
  await page.reload();
  await rows(page).first().waitFor();
  assert.equal(await page.getByText('Where do you want to work?').count(), 0);
  assert.deepEqual(errors, []);
});

test('Search lists ranked roles with names, bands and counts, filters them and reads one safely', async t => {
  const { page, base } = await workspace(t, browser);
  await openJobs(page, base);
  // When YC answers before the boards, the roles of the boards wait behind a button.
  const board = list(page).getByText('Sarvam AI').first(), waiting = page.getByRole('button', { name: /^Show \d+ new roles?$/ });
  await board.or(waiting).first().waitFor();
  if (await waiting.count()) await waiting.click();
  await board.waitFor();
  assert.equal(await list(page).getByText('Sales Engineer').count(), 0);
  assert.match(await rows(page).first().innerText(), /(Strong|Possible|Stretch)\s+\d+/);
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('sarvam platform');
  assert.equal(await rows(page).count(), 1);
  await page.getByRole('button', { name: /^All 1$/ }).waitFor();
  await rows(page).first().click();
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('');
  assert.equal(await heading(page).innerText(), 'Platform Engineer');
  await reader(page).getByText('Date not given').waitFor();
  await reader(page).getByRole('heading', { name: 'What we look for' }).waitFor();
  assert.equal(await reader(page).getByRole('region', { name: 'Posting' }).getByRole('listitem').first().innerText(), '9+ years of backend experience');
  assert.equal(await page.evaluate(() => window.injected), undefined);
  assert.equal(await reader(page).locator('img').count(), 0);
  const why = reader(page).getByRole('complementary', { name: 'Why it ranks here' });
  await why.getByText('Score by part').first().click();
  assert.equal(await why.getByRole('row').count(), 7);
  assert.match(await why.innerText(), /The role matches your backend focus\./);
  assert.match(await reader(page).getByRole('link', { name: 'Original posting' }).getAttribute('href'), /^https:\/\/jobs\.ashbyhq\.com\/sarvam/);
  await page.getByRole('combobox', { name: 'Strength' }).selectOption('stretch');
  for (const text of await rows(page).allTextContents()) assert.match(text, /Stretch/);
});

test('Roles found later wait for a click and never move the list or the selection', async t => {
  const { page, base } = await workspace(t, browser, { env: { YC_DELAY: '1500' } });
  await page.goto(base + '/#/jobs');
  await page.getByText(/Read 0 of 1 startup pages|Reading startup pages/).waitFor();
  await rows(page).nth(3).click();
  const before = await rows(page).allTextContents(), title = await heading(page).innerText(), url = page.url();
  await page.getByRole('button', { name: 'Show 1 new role' }).waitFor({ timeout: 15000 });
  assert.deepEqual(await rows(page).allTextContents(), before);
  await page.getByRole('button', { name: 'Show 1 new role' }).click();
  await list(page).getByText('Founding Backend Engineer').waitFor();
  assert.match(await list(page).getByRole('option').filter({ hasText: 'Founding' }).textContent(), /Nimbus AI.*YC W21/);
  assert.equal(await heading(page).innerText(), title);
  assert.equal(page.url(), url);
});

test('Save, dismiss and undo persist', async t => {
  const { page, base, api } = await workspace(t, browser);
  await openJobs(page, base);
  const total = await rows(page).count();
  const title = await heading(page).innerText();
  await reader(page).getByRole('button', { name: 'Save', exact: true }).click();
  await reader(page).getByRole('button', { name: 'Saved', exact: true }).waitFor();
  await page.getByRole('button', { name: 'Saved 1' }).waitFor();
  const id = (await api('/api/jobs')).find(job => job.saved).id;
  await reader(page).getByRole('button', { name: 'Dismiss' }).click();
  await page.getByText('Dismissed ' + title).waitFor();
  assert.equal(await rows(page).count(), total - 1);
  assert.equal((await api('/api/jobs/' + id)).dismissed, true);
  assert.equal(await list(page).locator('[aria-selected=true]').count(), 1);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(n => document.querySelectorAll('[role=option]').length === n, total);
  assert.equal((await api('/api/jobs/' + id)).dismissed, false);
  assert.match(page.url(), new RegExp(id));
  await page.reload();
  await page.getByRole('button', { name: 'Saved 1' }).waitFor();
});

test('Fit check names the assistant, runs while the user moves on, and offers the other at a usage limit', async t => {
  const { page, base, assistant } = await workspace(t, browser);
  await openJobs(page, base);
  assistant('claude', 'limit');
  assistant('codex', 'reply', { met: [{ requirement: 'Faster delivery', evidence: 'Cut deploy time from 40 to 12 minutes' }, { requirement: 'Invented', evidence: 'Led a team of ninety people' }],
    gaps: ['No Python work shown'], dealBreakers: [], verdict: 'stretch' });
  await reader(page).getByRole('button', { name: 'Check my fit with Claude Code' }).click();
  await reader(page).getByRole('alert').getByText(/Claude Code has reached its usage limit/).waitFor();
  await reader(page).getByRole('button', { name: 'Use Codex instead' }).click();
  await page.getByRole('link', { name: 'Applications' }).click();
  await page.getByRole('heading', { name: 'Applications', exact: true }).waitFor();
  await page.goBack();
  await reader(page).getByRole('heading', { name: 'A stretch, but possible' }).waitFor();
  const fit = reader(page).getByRole('region', { name: 'Your fit' });
  assert.match(await fit.innerText(), /Faster delivery\s+Your resume: “Cut deploy time from 40 to 12 minutes”/);
  assert.match(await fit.innerText(), /Gaps\s+No Python work shown/);
  assert.doesNotMatch(await fit.innerText(), /Invented/);
  await reader(page).getByRole('button', { name: 'Check my fit with Codex' }).waitFor();
  assert.equal(await page.evaluate(() => localStorage.provider), 'codex');
});

test('A fit check that ends while another view is open says so in the sidebar and leads back to it', async t => {
  const { page, base, assistant } = await workspace(t, browser);
  await openJobs(page, base);
  assistant('claude', 'reply', { met: [], gaps: ['No Python work shown'], dealBreakers: [], verdict: 'stretch' });
  await page.route('**/assess*', async route => { await new Promise(resolve => setTimeout(resolve, 800)); await route.continue(); });
  const running = page.getByRole('link', { name: 'Checking your fit' }), ready = page.getByRole('link', { name: 'Fit check ready' });
  await reader(page).getByRole('button', { name: 'Check my fit with Claude Code' }).click();
  await reader(page).getByText(/^Checking your fit with/).waitFor();
  assert.equal(await running.count(), 0);
  await page.getByRole('link', { name: 'Settings' }).click();
  await running.waitFor();
  await ready.click();
  await reader(page).getByRole('heading', { name: 'A stretch, but possible' }).waitFor();
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('heading', { name: 'Settings', exact: true }).waitFor();
  assert.equal(await ready.count(), 0);
});

test('Every dismissed role can come back, the last one first', async t => {
  const { page, base } = await workspace(t, browser);
  await openJobs(page, base);
  const total = await rows(page).count(), first = await heading(page).innerText();
  await page.keyboard.press('x');
  await page.getByText('Dismissed ' + first).waitFor();
  const second = await heading(page).innerText();
  await page.keyboard.press('x');
  await page.getByText('Dismissed ' + second).waitFor();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByText('Dismissed ' + first).waitFor();
  assert.equal(await heading(page).innerText(), second);
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.waitForFunction(n => document.querySelectorAll('[role=option]').length === n, total);
  assert.equal(await page.getByRole('button', { name: 'Undo' }).count(), 0);
});

test('Saving a role says so, and an undo that failed can be tried again', async t => {
  const { page, base } = await workspace(t, browser);
  await openJobs(page, base);
  const title = await heading(page).innerText();
  await page.keyboard.press('s');
  await page.getByText('Saved ' + title).waitFor();
  await page.route('**/api/jobs/**', route => route.abort());
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: 'Undo' }).waitFor({ state: 'detached' });
  await page.unroute('**/api/jobs/**');
  await page.getByRole('button', { name: 'Close message' }).click();
  await page.getByRole('button', { name: 'Undo' }).click();
  await page.getByRole('button', { name: /^Saved 0$/ }).waitFor();
});

test('Tailor opens a new application page with the posting filled in', async t => {
  const { page, base } = await workspace(t, browser);
  await openJobs(page, base);
  await rows(page).filter({ hasText: 'Sarvam AI' }).first().click();
  await reader(page).getByRole('button', { name: 'Tailor application' }).click();
  const form = page.getByRole('main');
  await form.getByText(/, Sarvam AI$/).waitFor();
  assert.match(await form.getByRole('link', { name: 'Original posting' }).getAttribute('href'), /^https:\/\/jobs\.ashbyhq\.com\//);
  assert.equal(await form.getByLabel('Posting text').isVisible(), false);
  await form.getByText('Read or edit the posting text').click();
  assert.match(await form.getByLabel('Posting text').inputValue(), /Bengaluru, India\nAbout the role/);
});

test('Startup search shows leads as unconfirmed companies, apart from roles', async t => {
  const { page, base, assistant } = await workspace(t, browser);
  const date = new Date(Date.now() - 20 * 86400000).toISOString().slice(0, 10);
  assistant('claude', 'reply', { roles: ['Founding engineer'], companies: [{ name: 'Lumen Labs', website: '', careersUrl: 'https://careers.example/lumen',
    reason: 'Builds retrieval tools.', source: 'https://news.example/lumen', funding: { round: 'Seed', date, source: 'https://news.example/seed' } },
  { name: 'Risky', website: '', careersUrl: 'javascript:alert(1)', reason: 'Bad link.', source: 'https://news.example/risky', funding: { round: '', date: '', source: '' } }] });
  await openJobs(page, base);
  const before = await rows(page).count();
  await page.getByRole('link', { name: 'Find startups' }).click();
  await page.getByRole('textbox', { name: /What kind of startup/ }).fill('Retrieval teams');
  await page.getByRole('button', { name: 'Search with Claude Code' }).click();
  const lead = page.getByRole('listitem').filter({ hasText: 'Lumen Labs' });
  await lead.waitFor();
  assert.match(await lead.innerText(), /Seed announced[\s\S]*Unconfirmed: no supported job board found/);
  assert.equal(await lead.getByRole('link', { name: 'Careers page' }).getAttribute('href'), 'https://careers.example/lumen');
  assert.equal(await lead.getByRole('button').count(), 0);
  assert.equal(await page.locator('a[href^="javascript"]').count(), 0);
  await page.getByRole('button', { name: 'Founding engineer' }).click();
  assert.equal(await page.getByRole('searchbox', { name: 'Filter roles' }).inputValue(), 'Founding engineer');
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('');
  assert.equal(await rows(page).count(), before);
});

test('Applications group by status, put due follow-ups first and suggest one after applying', async t => {
  const { page, base, api } = await workspace(t, browser);
  await page.goto(base + '/#/applications');
  await page.getByRole('heading', { name: 'No applications yet' }).waitFor();
  assert.equal(await page.getByRole('main').getByRole('link', { name: 'Go to Jobs' }).getAttribute('href'), '#/jobs');
  const today = new Date(), date = n => new Date(today.getFullYear(), today.getMonth(), today.getDate() + n, 12);
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  await api('/api/jobs', {});
  const job = (await api('/api/jobs')).find(j => j.company === 'sarvam');
  await api('/api/variants', application('Late Role', 'Oldco', { status: 'applied', followUpAt: iso(date(-2)) }));
  await api('/api/variants', application('Newer Role', 'Newco', { status: 'applied' }));
  await api('/api/variants', application('Shut Role', 'Doneco', { status: 'rejected' }));
  await api('/api/variants', application('Fresh Role', 'Sarvam AI', { jobUrl: job.url }));
  await page.reload();
  const applied = page.getByRole('region', { name: 'Applied' });
  assert.match(await applied.getByRole('listitem').first().innerText(), /Late Role[\s\S]*Follow-up 2 days overdue/);
  assert.equal(await page.getByRole('link', { name: /Shut Role/ }).isVisible(), false);
  await page.getByRole('combobox', { name: 'Status of Fresh Role at Sarvam AI' }).selectOption('applied');
  await page.getByRole('status').getByText(/Fresh Role moved to applied\. Follow-up set for/).waitFor();
  const { meta } = await api('/api/variants/sarvam-ai-fresh-role');
  assert.deepEqual([meta.status, meta.followUpAt, meta.letter], ['applied', iso(date(7)), 'Hello']);
  await page.waitForFunction(async id => (await (await fetch('/api/jobs/' + id)).json()).applied, job.id);
  await applied.getByRole('button', { name: /^Follow up .*Fresh Role/ }).click();
  await page.getByRole('button', { name: 'Clear' }).click();
  await page.getByRole('status').getByText('Follow-up cleared.').waitFor();
  assert.equal((await api('/api/variants/sarvam-ai-fresh-role')).meta.followUpAt, null);
  await page.getByRole('link', { name: /Fresh Role/ }).click();
  await page.waitForURL('**/#/applications/sarvam-ai-fresh-role');
  await page.getByRole('heading', { name: 'Fresh Role', level: 1 }).waitFor();
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resume' }).click();
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
});

test('Skill insights group gaps by what to do, plan up to three and never add a skill', async t => {
  const { page, base, api, assistant } = await workspace(t, browser);
  await page.goto(base + '/#/insights');
  await page.getByText(/20 more matching roles from 5 more companies/).waitFor();
  await api('/api/jobs', {});
  await page.reload();
  await page.getByText(/Based on 20 roles at 5 companies/).waitFor();
  const group = name => page.locator('section').filter({ has: page.getByRole('heading', { name, exact: true }) }).last();
  assert.match(await group('Related work, different words').innerText(), /Observability[\s\S]*mentions latency telemetry: “Added latency telemetry to every service”/);
  assert.match(await group('You list it without proof').innerText(), /Go[\s\S]*100% of roles\s+5 companies/);
  assert.match(await group('Worth learning next').innerText(), /Python/);
  assert.equal(await page.getByText('Node.js', { exact: true }).isVisible(), false);
  assert.equal(await page.getByRole('button', { name: /add.*(skill|resume)/i }).count(), 0);
  for (const name of ['Observability', 'Go', 'Python']) await page.getByRole('checkbox', { name, exact: true }).check();
  assert.equal(await page.getByRole('checkbox', { name: 'PostgreSQL' }).isDisabled(), true);
  assistant('claude', 'reply', { steps: [{ gap: 'Python', project: 'Tinyqueue', step: 'Write a Python client for the queue.' }] });
  await page.getByRole('button', { name: 'Plan next steps with Claude Code' }).click();
  await page.getByText('Write a Python client for the queue.').waitFor();
  await group('Worth learning next').getByText(/example postings/).first().click();
  await group('Worth learning next').getByRole('link').first().click();
  await heading(page).waitFor();
  assert.match(page.url(), /#\/jobs\/[a-f0-9]{64}$/);
});

test('Command menu opens views, applications and actions by keyboard', async t => {
  const { page, base, api } = await workspace(t, browser);
  await api('/api/variants', application('Compiler Engineer', 'Hooli'));
  await page.goto(base + '/#/resume');
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
  const command = async text => {
    await page.keyboard.press('ControlOrMeta+k');
    await page.getByRole('combobox', { name: 'Search commands' }).fill(text);
    await page.getByRole('option').first().waitFor();
    await page.keyboard.press('Enter');
  };
  await command('insights');
  await page.getByRole('heading', { name: 'Skill insights' }).waitFor();
  await page.goBack();
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
  await page.goForward();
  await page.getByRole('heading', { name: 'Skill insights' }).waitFor();
  await command('new application');
  await page.getByRole('heading', { name: 'New application' }).waitFor();
  await command('compiler');
  await page.waitForURL('**/#/applications/hooli-compiler-engineer');
});

test('Jobs works by keyboard alone and leaves typing alone', async t => {
  const { page, base, api } = await workspace(t, browser);
  await openJobs(page, base);
  const selected = () => list(page).locator('[aria-selected=true]').innerText();
  const first = await selected();
  await page.keyboard.press('j');
  assert.notEqual(await selected(), first);
  await page.keyboard.press('ArrowUp');
  assert.equal(await selected(), first);
  await page.keyboard.press('s');
  await page.getByRole('button', { name: 'Saved 1' }).waitFor();
  await page.keyboard.press('/');
  await page.keyboard.type('jskx');
  assert.equal(await page.getByRole('searchbox', { name: 'Filter roles' }).inputValue(), 'jskx');
  assert.equal((await api('/api/jobs')).filter(job => job.dismissed).length, 0);
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('');
  await page.keyboard.press('Escape');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('role')), 'listbox');
  assert.notEqual(await list(page).evaluate(e => getComputedStyle(e).outlineStyle), 'none');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Role');
  await page.keyboard.press('x');
  await page.getByText(/^Dismissed /).waitFor();
  await page.keyboard.press('?');
  await page.getByRole('dialog', { name: 'Keyboard shortcuts' }).waitFor();
  await page.waitForFunction(() => document.activeElement.closest('[role=dialog]'));
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'detached' });
  await page.keyboard.press('t');
  await page.getByRole('heading', { name: 'New application' }).waitFor();
});

test('Every view shares one centred container, and Settings pairs line up', async t => {
  const { page, base } = await workspace(t, browser, { page: { viewport: { width: 2520, height: 1300 }, reducedMotion: 'reduce' } });
  const edges = async locator => { const { x, width } = await locator.boundingBox(); return [Math.round(x), Math.round(x + width)]; };
  await page.goto(base + '/#/settings');
  const card = name => page.getByRole('region', { name, exact: true });
  await card('Search profile').waitFor();
  const [left, right] = await edges(card('Search profile'));
  assert.equal(right - left, 1440);
  // The sidebar and its margin take the first 232px.
  assert.ok(Math.abs((left - 232) - (2520 - right)) <= 1);
  const [assistant, gmail] = [await card('Assistant').boundingBox(), await card('Gmail').boundingBox()];
  assert.deepEqual([assistant.y, assistant.height, assistant.width], [gmail.y, gmail.height, gmail.width]);
  assert.deepEqual([(await edges(card('Assistant')))[0], (await edges(card('Gmail')))[1]], [left, right]);
  await openJobs(page, base);
  assert.deepEqual([(await edges(page.getByRole('region', { name: 'Role list' })))[0], (await edges(page.getByRole('region', { name: 'Role', exact: true })))[1]], [left, right]);
  await page.goto(base + '/#/resume');
  assert.equal((await edges(page.getByRole('region', { name: 'Preview' })))[1], right);
});

test('The app is dark in a light system, and Settings change assistant, preferences and boards', async t => {
  const { page, base, api } = await workspace(t, browser, { page: { colorScheme: 'light' } });
  await page.goto(base + '/#/settings');
  await page.getByRole('radio', { name: 'Codex' }).check();
  await page.reload();
  assert.equal(await page.locator('html').evaluate(e => getComputedStyle(e).colorScheme), 'dark');
  assert.equal(await page.getByRole('radio', { name: 'Codex' }).isChecked(), true);
  assert.equal(await page.evaluate(() => localStorage.provider), 'codex');
  await page.goto(base + '/#/applications/new');
  await page.getByRole('button', { name: 'Draft with Codex' }).waitFor();
  await page.goBack();
  assert.equal(await page.getByText('Appearance').count(), 0);
  await page.getByRole('combobox', { name: 'Job board service' }).selectOption('ashby');
  await page.getByRole('textbox', { name: 'Board name' }).fill('small');
  await page.getByRole('button', { name: 'Add board' }).click();
  await page.getByText('Small added.').waitFor();
  await page.getByRole('button', { name: 'Remove Kong' }).click();
  await page.getByText('Kong removed.').waitFor();
  assert.deepEqual((await api('/api/preferences')).boards, ['ashby:sarvam', 'ashby:atlan', 'ashby:ema', 'ashby:harvey', 'ashby:small']);
  await page.getByLabel('Companies to leave out').fill('Sarvam AI');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await page.getByText(/Saved\. Roles/).waitFor();
  assert.deepEqual((await api('/api/preferences')).excludedCompanies, ['sarvam']);
  await page.getByRole('button', { name: 'Connect Gmail' }).click();
  await page.getByRole('dialog', { name: 'Gmail settings' }).waitFor();
});

test('An address without a view opens Today, and old links still work', async t => {
  const { page, base, api } = await workspace(t, browser);
  const { slug } = await api('/api/variants', application('Compiler Engineer', 'Hooli'));
  const level = name => page.getByRole('heading', { name, level: 1 });
  await page.goto(base);
  await level('Today').waitFor();
  await page.getByRole('link', { name: 'Skill insights' }).click();
  await level('Skill insights').waitFor();
  await page.goto('about:blank');
  await page.goto(base);
  await level('Today').waitFor();
  await page.goto(`${base}/?resume=${slug}`);
  await page.waitForURL(`${base}/#/applications/${slug}`);
  await page.getByRole('heading', { name: /Compiler Engineer/ }).waitFor();
});

test('Hourly refresh is off until switched on, runs only then, and never moves the list', async t => {
  const { page, base } = await workspace(t, browser);
  await page.clock.install();
  let searches = 0;
  page.on('request', request => { if (request.method() === 'POST' && new URL(request.url()).pathname === '/api/jobs') searches++; });
  await openJobs(page, base);
  assert.equal(searches, 1);
  await page.clock.fastForward(2 * 3600000);
  await page.goto(base + '/#/settings');
  const hourly = page.getByRole('switch', { name: /every hour/ });
  assert.equal(await hourly.isChecked(), false);
  assert.equal(searches, 1);
  await hourly.check();
  assert.equal(await page.evaluate(() => localStorage.scan), 'true');
  await page.reload();
  assert.equal(await hourly.isChecked(), true);
  await openJobs(page, base);
  // Ids, because the age of a posting changes when the clock passes midnight.
  const ids = () => rows(page).evaluateAll(all => all.map(e => e.id));
  const shown = await ids(), title = await heading(page).innerText(), before = searches;
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    await route.fulfill({ json: [{ ...list[0], id: 'f'.repeat(64), title: 'Brand New Role' }, ...list] });
  });
  await page.clock.fastForward(3600000);
  await page.getByRole('button', { name: 'Show 1 new role' }).waitFor();
  assert.equal(searches, before + 1);
  assert.deepEqual(await ids(), shown);
  assert.equal(await heading(page).innerText(), title);
});

test('Locations read once, and the search finds both spellings', async t => {
  const { page, base } = await workspace(t, browser);
  await page.route('**/api/jobs?*', async route => {
    if (route.request().method() !== 'GET') return route.continue();
    const list = await (await route.fetch()).json();
    if (list.length) list[0].location = 'Bengaluru, KA, India / Bengaluru, Karnataka, India';
    if (list.length) list[1].location = 'IN-Bangalore-MSO';
    await route.fulfill({ json: list });
  });
  await openJobs(page, base);
  assert.match(await rows(page).nth(0).innerText(), /Bengaluru, Karnataka, India/);
  assert.doesNotMatch(await rows(page).nth(0).innerText(), /KA/);
  assert.match(await rows(page).nth(1).innerText(), /Bangalore, India/);
  await page.getByRole('searchbox', { name: 'Filter roles' }).fill('IN-Bangalore-MSO');
  assert.equal(await rows(page).count(), 1);
});

test('The score table is closed until asked for, so the posting starts sooner', async t => {
  const { page, base } = await workspace(t, browser, { page: { viewport: { width: 1024, height: 768 } } });
  await openJobs(page, base);
  await rows(page).filter({ hasText: 'Sarvam AI' }).first().click();
  await reader(page).getByRole('heading', { name: 'What we look for' }).waitFor();
  const why = reader(page).getByRole('complementary', { name: 'Why it ranks here' });
  assert.match(await why.innerText(), /The role matches/);
  assert.equal(await why.getByRole('row').count(), 0);
  // Measured from the top of the role, because the click may scroll it.
  const top = async () => (await reader(page).getByRole('region', { name: 'Posting' }).boundingBox()).y - (await reader(page).locator('article').boundingBox()).y;
  const closed = await top();
  await why.locator('summary').click();
  assert.equal(await why.getByRole('row').count(), 7);
  assert.ok(await top() > closed + 100);
});

test('Text contrast is at least 4.5:1 in every view', async t => {
  const { page, base, api } = await workspace(t, browser);
  await api('/api/variants', application('Late Role', 'Oldco', { status: 'applied', followUpAt: '2026-01-01' }));
  await openJobs(page, base);
  await rows(page).filter({ hasText: 'Sarvam AI' }).first().click();
  await reader(page).getByRole('heading', { name: 'What we look for' }).waitFor();
  const check = async name => {
    // A busy computer can need longer than the first wait to load the view.
    let checked = 0, found;
    for (let tries = 0; checked <= 10 && tries < 20; tries++) {
      await page.waitForTimeout(250);
      ({ checked, found } = await page.evaluate(lowContrast));
    }
    assert.ok(checked > 10, name);
    assert.deepEqual(found, [], name);
  };
  await check('jobs');
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('option', { name: 'Find jobs' }).waitFor();
  await check('command menu');
  await page.keyboard.press('Escape');
  for (const view of ['today', 'jobs/startups', 'applications', 'insights', 'settings', 'resume']) {
    await page.goto(base + '/#/' + view);
    await check(view);
  }
});

test('At 375px the list and reader take turns and nothing overflows', async t => {
  const { page, base } = await workspace(t, browser, { page: { viewport: { width: 375, height: 812 } } });
  await openJobs(page, base);
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= 375));
  await fits();
  const strength = await page.getByRole('combobox', { name: 'Strength' }).boundingBox();
  assert.ok(strength.x + strength.width <= 375);
  assert.equal(await reader(page).isVisible(), false);
  await rows(page).nth(1).click();
  await reader(page).getByRole('button', { name: 'Tailor application' }).waitFor();
  assert.equal(await list(page).isVisible(), false);
  await fits();
  await page.goBack();
  await rows(page).first().waitFor();
  for (const view of ['today', 'applications', 'insights', 'settings', 'resume', 'jobs/startups']) {
    await page.goto(base + '/#/' + view);
    await page.getByRole('heading', { level: 1 }).last().waitFor();
    await fits();
  }
  assert.equal(await page.getByRole('navigation', { name: 'Main' }).getByRole('link').count(), 6);
});

test('300 roles with long titles stay quick, and offline or failing searches explain themselves', async t => {
  const { page, base, errors } = await workspace(t, browser, { prefs: { boards: ['ashby:bulk', 'ashby:missing'] } });
  await openJobs(page, base);
  await page.getByText('1 job board could not be read').waitFor();
  assert.ok(await rows(page).count() >= 300);
  const took = await page.evaluate(async () => {
    const start = performance.now();
    for (let i = 0; i < 20; i++) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'j', bubbles: true }));
      await new Promise(requestAnimationFrame);
    }
    return performance.now() - start;
  });
  assert.ok(took < 2000, `20 moves took ${took} ms`);
  await page.context().setOffline(true);
  await page.getByText('You are offline.').waitFor();
  await page.getByRole('button', { name: 'Refresh roles' }).click();
  await page.getByRole('alert').getByText(/Jobseek is not responding.*These are the roles from last time/).waitFor();
  assert.ok(await rows(page).count() >= 300);
  assert.deepEqual(errors, []);
});

test('Today names one next step, and it moves on as the work does', async t => {
  const { page, base, api } = await workspace(t, browser, { prefs: { chosen: false } });
  const next = page.getByRole('region', { name: 'Next step' });
  await page.goto(base);
  await next.getByRole('link', { name: 'Choose preferences' }).click();
  await page.getByRole('radio', { name: 'Startup', exact: true }).check();
  await page.getByRole('button', { name: 'Save and find roles' }).click();
  await rows(page).first().waitFor();
  await page.getByRole('link', { name: 'Today' }).click();
  await next.getByRole('heading', { name: /^Read your best match/ }).waitFor();
  await api('/api/variants', application('Ready Role', 'Readyco', { letter: 'Hello team' }));
  await page.reload();
  await next.getByRole('heading', { name: 'Apply to Readyco' }).waitFor();
  await next.getByRole('link', { name: 'Finish applying' }).click();
  await next.getByRole('button', { name: 'I have applied' }).click();
  await next.getByRole('heading', { name: 'Waiting to hear from Readyco' }).waitFor();
  await api('/api/variants/readyco-ready-role/documents', { followUpAt: '2026-01-01' }, 'PUT');
  await page.goto(base + '/#/today');
  await next.getByRole('heading', { name: 'Follow up with Readyco' }).waitFor();
  await next.getByRole('link', { name: 'Open follow-up' }).click();
  await next.getByRole('button', { name: 'Done, remind me in 7 days' }).click();
  await next.getByRole('heading', { name: 'Waiting to hear from Readyco' }).waitFor();
});
