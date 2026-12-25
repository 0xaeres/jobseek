import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { lowContrast, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const mark = 'Quokka lighthouses';
const note = `I spend weekends on ${mark}.`;
const jobText = 'We need a search engineer to build an index and own retrieval for our small team in Delhi.';
const draft = { company: 'Example', title: 'Engineer', letter: 'I built search.', outreach: '', question: '', edits: [], requirements: [] };

test('Settings keeps the About me note, counts it and says where it goes', async t => {
  const { base, page, dir, errors } = await workspace(t, browser);
  await page.goto(base + '/#/settings');
  const card = page.getByRole('region', { name: 'About me' });
  const field = card.getByRole('textbox', { name: 'Your note' });
  await field.waitFor();
  await card.getByText('It is kept on this computer and sent to Claude Code or Codex only when the assistant drafts, revises or checks a letter or email').waitFor();
  for (const prompt of ['even when nobody asks', 'enjoy most', 'learn or do more of', 'like building for']) await card.getByText(prompt).waitFor();
  assert.equal(await field.getAttribute('placeholder'), null);
  assert.equal(await field.getAttribute('maxlength'), null);
  await field.fill(note);
  await card.getByText(`${note.length} of 2,000 characters`).waitFor();
  await card.getByRole('button', { name: 'Save note' }).click();
  await card.getByText('Saved.').waitFor();
  const stored = () => JSON.parse(readFileSync(join(dir, 'data', 'preferences.json'), 'utf8')).aboutMe;
  assert.equal(stored(), note);
  await page.reload();
  assert.equal(await field.inputValue(), note);
  assert.deepEqual((await page.evaluate(lowContrast)).found, []);
  await page.setViewportSize({ width: 420, height: 700 });
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
  await field.fill('');
  await card.getByRole('button', { name: 'Save note' }).click();
  await card.getByText('Saved.').waitFor();
  assert.equal(stored(), undefined);
  assert.deepEqual(errors, []);
});

test('Typed text is kept until it is saved', async t => {
  const { base, page, dir, errors } = await workspace(t, browser, { prefs: { aboutMe: 'Old note.' } });
  const stored = () => JSON.parse(readFileSync(join(dir, 'data', 'preferences.json'), 'utf8')).aboutMe;
  await page.goto(base + '/#/settings');
  const card = page.getByRole('region', { name: 'About me' });
  const field = card.getByRole('textbox', { name: 'Your note' });
  const save = card.getByRole('button', { name: /^Sav/ });
  const marked = card.getByText('Not saved yet.');
  const saved = card.getByText('Saved.', { exact: true });
  const warns = () => page.evaluate(() => { const event = new Event('beforeunload', { cancelable: true }); dispatchEvent(event); return event.defaultPrevented; });
  const away = async () => {
    await page.getByRole('link', { name: 'Skill insights' }).click();
    await page.getByRole('heading', { name: 'Skill insights' }).waitFor();
    await page.getByRole('link', { name: 'Settings', exact: true }).click();
  };
  await field.waitFor();
  assert.equal(await warns(), false);

  await field.fill('Typed, not saved.');
  await marked.waitFor();
  await away();
  assert.equal(await field.inputValue(), 'Typed, not saved.');
  await marked.waitFor();
  assert.equal(await warns(), true);

  const failing = route => route.request().method() === 'PUT' ? route.fulfill({ status: 500, json: { error: 'The disk is full.' } }) : route.continue();
  await page.route('**/api/preferences*', failing);
  await save.click();
  await card.getByText('The disk is full.').waitFor();
  assert.equal(await field.inputValue(), 'Typed, not saved.');
  assert.equal(await saved.count(), 0);
  await away();
  assert.equal(await field.inputValue(), 'Typed, not saved.');
  await page.unroute('**/api/preferences*', failing);

  let release, puts = 0;
  const held = new Promise(resolve => { release = resolve; });
  await page.route('**/api/preferences*', async route => {
    if (route.request().method() !== 'PUT') return route.continue();
    puts++;
    await held;
    await route.continue();
  });
  await save.click();
  await field.fill('Typed, not saved. More.');
  assert.equal(await save.isDisabled(), true);
  // Coming back during the save does not allow a second one.
  await away();
  assert.equal(await save.isDisabled(), true);
  release();
  await card.getByRole('button', { name: 'Save note' }).and(page.locator(':enabled')).waitFor();
  assert.equal(puts, 1);
  assert.equal(stored(), 'Typed, not saved.');
  assert.equal(await field.inputValue(), 'Typed, not saved. More.');
  await marked.waitFor();
  assert.equal(await saved.count(), 0);
  await save.click();
  await saved.waitFor();
  assert.equal(await warns(), false);
  await field.fill('Changed again.');
  await marked.waitFor();
  assert.equal(await saved.count(), 0);

  // A long paste stays whole, and the count leaves out the spaces around it.
  const long = '  ' + 'a'.repeat(2500) + '  ';
  await field.fill(long);
  await card.getByText('2,500 of 2,000 characters').waitFor();
  const over = card.getByRole('alert').filter({ hasText: 'over 2,000 characters' });
  await over.waitFor();
  assert.equal(await field.getAttribute('aria-invalid'), 'true');
  await save.click();
  assert.equal(await field.inputValue(), long);
  assert.equal(puts, 2);
  assert.equal(stored(), 'Typed, not saved. More.');
  await away();
  assert.equal(await field.inputValue(), long);
  await field.fill(' ' + 'a'.repeat(2000) + ' ');
  await card.getByText('2,000 of 2,000 characters').waitFor();
  assert.equal(await over.count(), 0);
  assert.deepEqual(errors, []);
});

test('A damaged note on disk leaves Settings open', async t => {
  const { base, page, errors } = await workspace(t, browser, { prefs: { aboutMe: { text: 'x' } } });
  await page.goto(base + '/#/settings');
  const field = page.getByRole('region', { name: 'About me' }).getByRole('textbox');
  await field.waitFor();
  assert.equal(await field.inputValue(), '');
  assert.deepEqual(errors, []);
});

test('Only the writers receive the note, read by the server and never sent by the page', async t => {
  const { base, page, api, assistant, dir } = await workspace(t, browser, { prefs: { aboutMe: note } });
  const prompt = (name = 'prompt') => readFileSync(join(dir, name), 'utf8');
  const has = async (label, reply, path, body) => {
    assistant('claude', 'reply', reply);
    writeFileSync(join(dir, 'prompt'), '');
    const result = await api(path, body);
    assert.ok(prompt(), `${label} reached the assistant: ${JSON.stringify(result)}`);
    return prompt().includes(mark);
  };
  const master = await api('/api/resume');
  const build = extra => ({ provider: 'claude', resume: master, ...extra });
  assert.equal(await has('new application', draft, '/api/build', build({ application: true, jobText })), true);
  assert.ok(prompt('second-prompt').includes(mark));
  // A note sent by the page is replaced by the stored one.
  await has('forged note', draft, '/api/build', build({ application: true, jobText, aboutMe: 'Forged words' }));
  assert.ok(prompt().includes(mark) && !prompt().includes('Forged words'));

  await api('/api/jobs', {});
  const [job] = await api('/api/jobs');
  const report = await api('/api/insights');
  const gap = report.skills.find(skill => skill.support !== 'shown').skill;
  const others = [
    ['master resume review', draft, '/api/build', build({})],
    ['profile resume review', draft, '/api/build', build({ instruction: 'Lead with backend work.' })],
    ['company research', { people: [], facts: [] }, '/api/research', { company: 'Example', role: 'Engineer', jobText, provider: 'claude' }],
    ['startup discovery', { roles: [], companies: [] }, '/api/discover', { provider: 'claude' }],
    ['fit check', { met: [], gaps: [], dealBreakers: [], verdict: 'skip' }, `/api/jobs/${job.id}/assess`, { provider: 'claude' }],
    ['skill insights', { steps: [{ gap, project: master.projects[0].name, step: 'Try it.' }] }, '/api/insights', { provider: 'claude', skills: [gap] }],
    ['import', master, '/api/import-text', { text: 'Ada Lovelace, engineer. '.repeat(10), provider: 'claude' }]
  ];
  for (const [label, reply, path, body] of others) assert.equal(await has(label, reply, path, body), false, label);

  // The pages that say what is sent name the note.
  await page.goto(base + '/#/applications/new');
  await page.getByText('this focus, your About me note and your master resume').waitFor();
  const { slug } = await api('/api/variants', { ...draft, resume: master, jobText, letter: note });
  assert.deepEqual((await api('/api/variants/' + slug)).meta.claims.map(claim => claim.warning), ['']);
  await page.goto(`${base}/#/applications/${slug}/review`);
  await page.getByText('saved company research and your About me note').waitFor();
  await page.goto(`${base}/#/applications/${slug}/outreach`);
  await page.getByRole('button', { name: /The email/ }).click();
  await page.getByText('your follow-up answers and your About me note').waitFor();
  writeFileSync(join(dir, 'prompt'), '');
  assistant('claude', 'reply', { outreach: 'Subject: Hi\n\nHello there.' });
  const drafted = page.waitForResponse('**/api/gmail/draft');
  await page.getByRole('button', { name: 'Draft email with Claude Code' }).click();
  assert.equal((await drafted).status(), 200);
  // The browser sends the application and the assistant, not the note.
  assert.ok(!(await drafted).request().postData().includes(mark));
  assert.ok(prompt().includes(mark));
});
