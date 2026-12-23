import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const jobText = 'Hiring a backend engineer in Delhi for our small AI startup building deployment infrastructure for other teams.';
const letter = 'Dear Example hiring team,\n\nI cut deploy time from 40 to 12 minutes.\n\nSincerely,\nAvery Quill';
const reply = { company: 'Example', title: 'Backend Engineer', question: '', letter, outreach: 'Subject: Hello\n\nHi there,\n\nAvery', requirements: [],
  edits: [{ field: 'work.0.highlights.0', text: 'Reduced deploy time from 40 to 12 minutes', reason: 'Names the gain.', outcome: '', measure: '', contribution: '', emphasis: '' }] };
const button = (page, name) => page.getByRole('button', { name, exact: true });
const focusField = page => page.getByLabel('Focus or extra facts (optional)');
const card = page => page.getByRole('region', { name: 'Resume for this profile' });
const warns = page => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const to = (page, hash) => page.evaluate(hash => { location.hash = hash; }, hash);
const sent = space => readFileSync(join(space.dir, 'prompt'), 'utf8');
const switchTo = async (page, name) => {
  await page.getByRole('button', { name: /^Search profile: / }).click();
  await page.getByRole('dialog').getByRole('button', { name, exact: true }).click();
  await page.getByRole('button', { name: 'Search profile: ' + name, exact: true }).waitFor();
};
async function until(ready) {
  for (let i = 0; i < 100; i++) { if (await ready()) return; await new Promise(resolve => setTimeout(resolve, 50)); }
  assert.fail('Never: ' + ready);
}

// "Applied AI" has its own resume whose summary says so, and "Backend" uses the master.
async function open(t, options) {
  const space = await workspace(t, browser, { prefs: { roleFamilies: ['applied AI'] }, ...options }), { api } = space;
  space.backend = (await api('/api/search-profiles', { name: 'Backend', roleFamilies: ['backend'] })).active;
  await api('/api/search-profiles/main/open', {});
  await api('/api/preferences', { focus: 'Lead with retrieval.' }, 'PUT');
  space.entry = async (id = 'main') => (await api('/api/preferences')).profiles.find(p => p.id === id);
  space.link = async (summary = 'Own summary words.') => {
    await api('/api/search-profiles/main/resume', {});
    space.slug = (await space.entry()).resume;
    await api('/api/variants/' + space.slug, { ...resume, basics: { ...resume.basics, summary } }, 'PUT');
  };
  return space;
}

test('A resume is made for a profile once, reviewed with its role kinds and note filled in, and is not an application', async t => {
  const space = await open(t), { page, base, api, assistant, errors, dir } = space;
  assistant('claude', 'reply', reply);
  await page.goto(base + '/#/settings');
  await card(page).getByText(/“Applied AI” uses your master resume/).waitFor();
  await button(page, 'Make a resume for this profile').dblclick();
  await page.getByRole('heading', { level: 1, name: 'Resume for Applied AI' }).waitFor();
  assert.equal(await focusField(page).inputValue(), 'Aim this resume at these kinds of role: applied AI.\nWhat to lead with: Lead with retrieval.');
  assert.match(await page.getByRole('main').innerText(), /Claude Code receives your “Applied AI” resume, including your name/);
  assert.equal(await warns(page), false);
  assert.equal(existsSync(join(dir, 'calls')), false);
  assert.deepEqual(readdirSync(join(dir, 'data', 'variants')), ['applied-ai.json']);

  await button(page, 'Review with Claude Code').click();
  await page.getByRole('listitem', { name: 'Acme Widgets · Bullet 1' }).waitFor();
  assert.match(sent(space), /Aim this resume at these kinds of role: applied AI/);
  // The reply held a letter and an email, which this resume has no place for.
  assert.equal(await page.getByRole('navigation', { name: 'Review steps' }).count(), 0);
  await button(page, 'Apply to this resume').click();
  await page.waitForURL('**/#/resume/applied-ai');
  await page.getByText('This is the resume of your search profile “Applied AI”.', { exact: false }).waitFor();
  const { resume: copy, meta } = await api('/api/variants/applied-ai');
  assert.deepEqual([copy.work[0].highlights[0], meta.letter, meta.outreach], ['Reduced deploy time from 40 to 12 minutes', '', '']);
  assert.deepEqual(await api('/api/resume'), resume);
  assert.equal(await page.getByRole('link', { name: /application|letter|outreach/i }).filter({ hasNotText: /^Applications$/ }).count(), 0);
  assert.equal(await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resume' }).getAttribute('aria-current'), 'page');

  // An address that treats it as an application leads back to its editor.
  await to(page, '#/applications/applied-ai/letter');
  await page.waitForURL('**/#/resume/applied-ai');
  await to(page, '#/applications');
  await page.getByText('No applications yet').waitFor();
  await page.keyboard.press('ControlOrMeta+k');
  await page.getByRole('option', { name: 'New application' }).waitFor();
  assert.equal(await page.getByRole('option', { name: /applied/i }).count(), 0);
  await page.keyboard.press('Escape');
  await to(page, '#/resume');
  await page.getByRole('link', { name: 'Applied AI' }).click();
  await page.getByRole('heading', { level: 1, name: 'Resume for Applied AI' }).waitFor();

  // Going back to the master leaves an ordinary copy.
  await to(page, '#/settings');
  await button(page, 'Use the master resume').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use the master resume' }).click();
  await button(page, 'Make a resume for this profile').waitFor();
  await to(page, '#/applications/applied-ai');
  await page.getByRole('navigation', { name: 'Application' }).waitFor();
  assert.deepEqual(errors, []);
});

test('A new application starts with the note of its profile, which alone is nothing to lose', async t => {
  const space = await open(t), { page, base, api, backend } = space;
  await space.link();
  await page.goto(base + '/#/applications/new');
  await page.getByText('receives the posting, this focus and your “Applied AI” resume, including', { exact: false }).waitFor();
  assert.equal(await focusField(page).inputValue(), 'Lead with retrieval.');
  assert.equal(await warns(page), false);
  // Nothing was typed, so another profile brings its own note and resume.
  await api('/api/preferences?profile=' + backend, { focus: 'Lead with uptime.' }, 'PUT');
  await to(page, '#/today');
  await switchTo(page, 'Backend');
  await to(page, '#/applications/new');
  await page.waitForFunction(() => [...document.querySelectorAll('textarea')].some(e => e.value === 'Lead with uptime.'));
  await page.getByText('this focus and your master resume', { exact: false }).waitFor();
  assert.equal(await warns(page), false);
  await focusField(page).fill('Mine');
  assert.equal(await warns(page), true);
  await to(page, '#/today');
  await switchTo(page, 'Applied AI');
  await to(page, '#/applications/new');
  await page.getByText('this focus and your master resume', { exact: false }).waitFor();
  assert.equal(await focusField(page).inputValue(), 'Mine');
});

test('A draft keeps the resume of its profile on Revise after a switch, and stays usable when that profile is deleted', async t => {
  const space = await open(t), { page, base, api, assistant } = space;
  await space.link();
  assistant('claude', 'reply', reply);
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Or paste the job description').fill(jobText);
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
  assert.match(sent(space), /Own summary words/);
  await to(page, '#/today');
  await switchTo(page, 'Backend');
  await api('/api/variants/' + space.slug, { ...resume, basics: { ...resume.basics, summary: 'Newer own words.' } }, 'PUT');
  await to(page, '#/applications/new');
  const revise = async () => {
    const done = page.waitForResponse('**/api/build');
    await button(page, 'Revise with Claude Code').click();
    await done;
    await page.getByText('Revising the draft').waitFor({ state: 'detached' });
  };
  await revise();
  assert.match(sent(space), /Newer own words/);

  await api('/api/search-profiles/main', {}, 'DELETE');
  await api('/api/variants/' + space.slug, { ...resume, basics: { ...resume.basics, summary: 'Words of an ordinary copy.' } }, 'PUT');
  await revise();
  await page.getByText('The search profile “Applied AI” was deleted. This draft keeps the resume it started with', { exact: false }).waitFor();
  assert.match(sent(space), /Newer own words/);
  await page.getByRole('navigation', { name: 'Review steps' }).getByRole('button', { name: /^\d?\s*Save/ }).click();
  await button(page, 'Save application').click();
  await page.waitForURL('**/#/applications/example-backend-engineer');
  assert.equal((await api('/api/variants/example-backend-engineer')).resume.basics.summary, 'Newer own words.');
});

test('A profile deleted before the first draft sends nothing until the page names the resume to be used', async t => {
  const space = await open(t), { page, base, api, assistant, dir } = space;
  await space.link();
  assistant('claude', 'reply', reply);
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Or paste the job description').fill(jobText);
  await api('/api/search-profiles/main', {}, 'DELETE');
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('alert').getByText('The search profile “Applied AI” was deleted, so nothing was sent.', { exact: false }).waitFor();
  assert.equal(existsSync(join(dir, 'calls')), false);
  await page.getByText('This application now starts from your master resume.', { exact: false }).waitFor();
  await page.getByText('this focus and your master resume', { exact: false }).waitFor();
  assert.equal(await page.getByLabel('Or paste the job description').inputValue(), jobText);
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
  assert.doesNotMatch(sent(space), /Own summary words/);
});

test('A fit result shows only for the profile and the resume text it was made with', async t => {
  const space = await open(t), { page, base, api, assistant, backend } = space;
  await space.link();
  await api('/api/jobs', {});
  const job = (await api('/api/jobs')).find(j => j.company === 'ema');
  await api('/api/jobs/' + job.id, { saved: true }, 'PUT');
  assistant('claude', 'reply', { met: [], gaps: ['Gap of the first'], dealBreakers: [], verdict: 'stretch' });
  await page.goto(`${base}/#/jobs/${job.id}`);
  const why = page.getByRole('complementary', { name: 'Why it ranks here' });
  await why.getByRole('link', { name: 'your “Applied AI” resume' }).waitFor();
  const check = () => button(page, 'Check my fit with Claude Code').click();
  const result = page.getByText('Gap of the first');
  await check();
  await result.waitFor();
  assert.match(sent(space), /Own summary words/);

  await switchTo(page, 'Backend');
  await to(page, '#/jobs/' + job.id);
  await why.waitFor();
  await button(page, 'Check my fit with Claude Code').waitFor();
  assert.equal(await result.count(), 0);
  assert.equal(await why.getByText('Compared with').count(), 0);
  await switchTo(page, 'Applied AI');
  await to(page, '#/jobs/' + job.id);
  await result.waitFor();

  // Edited here, and left before the save that follows a pause.
  await to(page, '#/resume/' + space.slug);
  await page.getByLabel('Professional summary').getByRole('textbox').fill('Changed words.');
  await to(page, '#/jobs/' + job.id);
  await page.getByText('Your resume changed after the last check.', { exact: false }).waitFor();
  assert.equal(await result.count(), 0);
  await check();
  await result.waitFor();
  assert.match(sent(space), /Changed words/);

  // Edited in another window while the result is on screen.
  await api('/api/variants/' + space.slug, resume, 'PUT');
  await page.evaluate(() => dispatchEvent(new Event('focus')));
  await page.getByText('Your resume changed after the last check.', { exact: false }).waitFor();
  assert.equal(await result.count(), 0);
  assert.equal((await api('/api/preferences?profile=' + backend)).name, 'Backend');
});

test('A changed master is named on the profile resume and in Settings until it is marked as checked', async t => {
  const space = await open(t), { page, base } = space;
  await space.link();
  const notice = page.getByRole('region', { name: 'Master resume changed' });
  await page.goto(base + '/#/resume/' + space.slug);
  await page.getByText('This is the resume of your search profile', { exact: false }).waitFor();
  assert.equal(await notice.count(), 0);
  // Left before the save that follows a pause.
  const edit = async (row, label, value) => {
    await to(page, '#/resume');
    await page.getByRole('heading', { level: 1, name: 'Master resume' }).waitFor();
    const field = page.getByLabel(label, { exact: true });
    if (!await field.count()) await page.locator(`[id="${row}"]`).click();
    await field.fill(value);
  };
  await edit('basics', 'Email', 'new@example.com');
  await to(page, '#/resume/' + space.slug);
  await until(async () => (await (await fetch(base + '/api/resume')).json()).basics.email === 'new@example.com');
  await page.reload();
  await notice.getByText('since you made or last checked this one: contact details.', { exact: false }).waitFor();
  await button(page, 'Mark as checked').click();
  await notice.waitFor({ state: 'detached' });
  await edit('projects.0', 'Description', 'A bigger job queue.');
  await to(page, '#/settings');
  await notice.getByText('since you made or last checked this one: projects.', { exact: false }).waitFor();
  await notice.getByRole('link', { name: 'Open this profile’s resume' }).click();
  await notice.getByRole('link', { name: 'Open master resume' }).waitFor();
  await notice.getByRole('button', { name: 'Mark as checked' }).click();
  await page.getByText('Marked as checked.').waitFor();
  assert.equal(await notice.count(), 0);
  // Typing afterwards keeps its focus.
  const summary = page.getByLabel('Professional summary').getByRole('textbox');
  await summary.click();
  await page.keyboard.type('More ');
  assert.match(await summary.inputValue(), /More /);
  await to(page, '#/settings');
  await card(page).getByRole('link', { name: 'Open resume' }).waitFor();
  assert.equal(await notice.count(), 0);
});

test('A failed save and a review of older wording never lose text of a profile resume', async t => {
  const space = await open(t), { page, base, api, assistant } = space;
  await space.link();
  assistant('claude', 'reply', reply);
  const path = '**/api/variants/' + space.slug + '/documents', summary = page.getByLabel('Professional summary').getByRole('textbox');
  const stored = async () => (await api('/api/variants/' + space.slug)).resume;
  await page.goto(base + '/#/review/' + space.slug);
  await button(page, 'Review with Claude Code').click();
  await button(page, 'Apply to this resume').waitFor();
  await to(page, '#/resume/' + space.slug);
  await page.route(path, route => route.fulfill({ status: 409, json: { error: 'Changed elsewhere' } }));
  await summary.fill('Typed during a conflict.');
  await page.getByRole('alert').getByText(/Save failed: Changed elsewhere/).waitFor();
  assert.equal(await warns(page), true);
  await page.locator('[id="work.0"]').click();
  await page.getByRole('textbox', { name: 'Bullet 1', exact: true }).first().fill('Wording typed after the review');
  // The review cannot be written over text that is not saved.
  await to(page, '#/review/' + space.slug);
  await button(page, 'Apply to this resume').click();
  await page.getByRole('alert').getByText(/could not be saved. Changed elsewhere/).waitFor();
  await page.unroute(path);
  await button(page, 'Apply to this resume').click();
  await page.getByRole('alert').getByText(/Acme Widgets, bullet 1 changed after this review/).waitFor();
  await to(page, '#/resume/' + space.slug);
  await summary.waitFor();
  assert.equal(await summary.inputValue(), 'Typed during a conflict.');
  const { basics, work } = await stored();
  assert.deepEqual([basics.summary, work[0].highlights[0]], ['Typed during a conflict.', 'Wording typed after the review']);
  assert.deepEqual(await api('/api/resume'), resume);
});

test('A missing resume falls back and says so, and an unreadable one is an error with a way out', async t => {
  const space = await open(t), { page, base, api, dir } = space;
  await space.link();
  await api('/api/jobs', {});
  const file = join(dir, 'data', 'variants', space.slug + '.json');
  rmSync(file);
  await page.goto(base + '/#/jobs');
  await page.getByText('The resume made for “Applied AI” is gone, so your master resume is used.', { exact: false }).waitFor();
  await to(page, '#/settings');
  await card(page).getByText('is gone, so your master resume is used', { exact: false }).waitFor();
  await button(page, 'Make a resume for this profile').waitFor();
  writeFileSync(file, '{"meta":');
  await page.reload();
  await card(page).getByRole('alert').getByText(/could not be read, so its roles cannot be ranked/).waitFor();
  assert.equal(await button(page, 'Make a resume for this profile').count(), 0);
  await to(page, '#/jobs');
  await page.getByRole('alert').getByText(/The resume of “Applied AI” could not be read/).first().waitFor();
  await to(page, '#/insights');
  await page.getByRole('alert').getByText(/The resume of “Applied AI” could not be read/).waitFor();
  await to(page, '#/settings');
  await button(page, 'Use the master resume').click();
  await page.getByRole('dialog').getByRole('button', { name: 'Use the master resume' }).click();
  await card(page).getByText(/“Applied AI” uses your master resume/).waitFor();
  assert.equal(readFileSync(file, 'utf8'), '{"meta":');
});

test('Skill insights name the resume in use, and every new page is readable and fits 375px', async t => {
  const space = await open(t), { page, base, api } = space;
  await api('/api/preferences', { roleFamilies: ['applied AI', 'backend'], name: 'W'.repeat(40) }, 'PUT');
  await space.link();
  await api('/api/resume', { ...resume, awards: [], projects: [] }, 'PUT');
  await api('/api/jobs', {});
  await page.goto(base + '/#/insights');
  await page.getByRole('link', { name: `your “${'W'.repeat(40)}” resume` }).waitFor();
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 812 });
    for (const [view, ready] of [['settings', /has its own resume/], ['insights', /Compared with/], ['resume', /use their own resume/],
      ['resume/' + space.slug, /technical skills|projects and awards/], ['review/' + space.slug, /receives your “W/], ['applications/new', /this focus and your “W/]]) {
      await to(page, '#/' + view);
      await page.getByText(ready).first().waitFor();
      await page.waitForTimeout(200);
      const at = `${view} at ${width}`;
      assert.deepEqual((await page.evaluate(lowContrast)).found, [], at);
      assert.ok(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.overflow-y-auto')].every(e => e.scrollWidth <= e.clientWidth + 1)), at);
    }
  }
});

test('Roles are ranked again when Jobs opens after an edit, and startup search names the resume it uses', async t => {
  const space = await open(t), { page, base } = space;
  await space.link();
  await page.goto(base + '/#/jobs');
  const why = page.getByRole('complementary', { name: 'Why it ranks here' });
  await why.waitFor();
  await page.getByText('Up to date').waitFor({ state: 'attached' });
  const before = (await space.api('/api/jobs'))[0].reasons.join();
  await to(page, '#/resume/' + space.slug);
  await page.getByRole('heading', { level: 1 }).waitFor();
  const stored = (await space.api('/api/variants/' + space.slug)).resume;
  await space.api('/api/variants/' + space.slug, { ...stored, projects: [{ name: 'Metrics', highlights: ['Ran PostgreSQL and observability for payments'] }] }, 'PUT');
  assert.notEqual((await space.api('/api/jobs'))[0].reasons.join(), before);
  await to(page, '#/jobs');
  await why.getByText(/Your work shows PostgreSQL and observability/).waitFor();
  await to(page, '#/jobs/startups');
  await page.getByText('the names of the skills in your “Applied AI” resume').waitFor();
});
