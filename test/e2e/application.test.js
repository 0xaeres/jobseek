import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const evil = '<img src=x onerror="window.injected=1">';
const edit = (field, text, extra = {}) => ({ field, text, reason: 'Names the gain first.', outcome: '', measure: '', contribution: '', emphasis: '', ...extra });
const letter = 'Dear Example hiring team,\n\nI reduced deploy time from 40 to 12 minutes. I built latency telemetry with Kafka for every service.\n\nSincerely,\nAvery Quill';
const reply = {
  company: 'Example', title: 'Backend Engineer', question: 'How many services did the telemetry cover?', letter,
  outreach: 'Subject: Backend role and faster deploys\n\nHi there,\n\nI built latency telemetry with Kafka. Could we talk this week?\n\nAvery',
  requirements: [{ requirement: 'Fast delivery', path: 'work.0.highlights.0', quote: 'Cut deploy time from 40 to 12 minutes' }, { requirement: 'Python ' + evil, path: '', quote: '' }],
  edits: [edit('work.0.highlights.0', 'Reduced deploy time from 40 to 12 minutes', { outcome: 'Cut deploy time' }),
    edit('work.0.highlights.2', 'Added latency telemetry with Kafka to every service'), edit('work.0.highlights.1', 'Led 9 junior engineers ' + evil)]
};
const jobText = 'Hiring a backend engineer in Delhi for our small AI startup building deployment infrastructure for other teams.';
const kafka = 'I built latency telemetry with Kafka for every service.';

const button = (page, name) => page.getByRole('button', { name, exact: true });
const change = (page, name) => page.getByRole('listitem', { name });
const decide = (page, item, choice) => change(page, item).getByRole('radio', { name: choice, exact: true });
const claims = (page, where) => page.getByRole('group', { name: `Claims to check in ${where}` });
const saved = page => page.getByRole('status').getByText('Saved', { exact: true });
const warns = page => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
const letterBox = page => page.getByRole('textbox', { name: 'Cover letter' });

// The review shows one step at a time, and outreach opens one at a time.
const step = (page, name) => page.getByRole('navigation', { name: 'Review steps' }).getByRole('button', { name }).click();
const expand = async (page, ...names) => { for (const name of names) { const head = page.getByRole('button', { name, expanded: false }); if (await head.count()) await head.click(); } };

// Holds matching requests until released, then lets `answer` reply.
async function hold(page, url, answer = route => route.continue()) {
  let release;
  const released = new Promise(resolve => { release = resolve; });
  await page.route(url, async route => { await released; await answer(route); });
  return release;
}
// Waits for the server to hold what a page saved on its own.
async function until(ready) {
  for (let i = 0; i < 100; i++) { if (await ready()) return; await new Promise(resolve => setTimeout(resolve, 50)); }
  assert.fail('Not saved: ' + ready);
}
async function open(t, options) {
  const space = await workspace(t, browser, options);
  space.account = { configured: false, email: '' };
  await space.page.route('**/api/gmail', route => route.fulfill({ json: space.account }));
  return space;
}
async function application(space, tab = '', extra = {}) {
  const { slug } = await space.api('/api/variants', { title: 'Backend Engineer', company: 'Example', resume, jobText, letter: '', ...extra });
  await space.page.goto(`${space.base}/#/applications/${slug}${tab && '/' + tab}`);
  await space.page.getByRole('heading', { level: 1, name: 'Backend Engineer' }).waitFor();
  return { slug, meta: async () => (await space.api('/api/variants/' + slug)).meta };
}
async function draft({ page, base, assistant }, data = reply) {
  assistant('claude', 'reply', data);
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Or paste the job description').fill(jobText);
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
}

test('Draft from a job, keep and leave out edits, and save only on request', async t => {
  const space = await open(t), { page, base, api, assistant, errors } = space;
  assistant('claude', 'reply', reply);
  await api('/api/jobs', {});
  const job = (await api('/api/jobs')).find(j => j.company === 'sarvam');
  await page.goto(`${base}/#/applications/new/${job.id}`);
  await page.getByText(`${job.title}, Sarvam AI`).waitFor();
  assert.match(await page.getByRole('main').innerText(), /Claude Code receives the posting, this focus and your master resume.*does not receive your email, phone/);
  assert.equal(await warns(page), false);
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
  const prompt = readFileSync(join(space.dir, 'prompt'), 'utf8');
  assert.match(prompt, /Bengaluru, India/);
  assert.ok(!prompt.includes(resume.basics.email));

  const summary = page.getByRole('main').getByRole('status').first();
  await summary.getByText('1 of 2 requirements supported, 1 gap, 1 of 3 changes kept, 2 claims to check.').waitFor();
  const headings = () => page.getByRole('heading', { level: 2 }).allInnerTexts();
  assert.deepEqual(await headings(), ['Requirements and evidence', 'One question for you']);
  assert.match(await page.getByRole('region', { name: 'Requirements and evidence' }).innerText(), /Fast delivery\s+“Cut deploy time from 40 to 12 minutes” Acme Widgets, bullet 1\s+Python .*\s+Gap\./);
  // Flagged edits start left out and say why.
  await button(page, 'Next: resume edits').click();
  assert.deepEqual(await headings(), ['Resume edits']);
  assert.equal(await decide(page, 'Acme Widgets · Bullet 1', 'Keep').isChecked(), true);
  assert.equal(await decide(page, 'Acme Widgets · Bullet 2', 'Leave out').isChecked(), true);
  assert.match(await change(page, 'Acme Widgets · Bullet 2').innerText(), /Left out until you check it\. Your resume does not show this figure/);
  // Changed words are struck or underlined, not only coloured.
  const first = change(page, 'Acme Widgets · Bullet 1');
  assert.equal((await first.locator('del').innerText()).trim(), 'Cut');
  assert.match(await first.locator('del').evaluate(e => getComputedStyle(e).textDecorationLine), /line-through/);
  assert.equal((await first.locator('ins').innerText()).trim(), 'Reduced');
  assert.match(await first.locator('ins').evaluate(e => getComputedStyle(e).textDecorationLine), /underline/);

  // The letter and email rest on the Kafka edit. Keeping it clears them, leaving it out flags them at once.
  await step(page, /Cover letter/);
  await claims(page, 'cover letter').getByText('It relies on a resume edit you left out', { exact: false }).waitFor();
  await button(page, 'Next: email').click();
  await claims(page, 'message').getByText('It relies on a resume edit you left out', { exact: false }).waitFor();
  await step(page, /Resume edits/);
  await decide(page, 'Acme Widgets · Bullet 3', 'Keep').check();
  await summary.getByText('2 of 3 changes kept, 0 claims to check.').waitFor();
  await step(page, /Cover letter/);
  assert.equal(await claims(page, 'cover letter').getByRole('listitem').count(), 0);
  await step(page, /Resume edits/);
  await decide(page, 'Acme Widgets · Bullet 3', 'Leave out').check();
  await step(page, /Cover letter/);
  await claims(page, 'cover letter').getByText('“' + kafka + '”').waitFor({ timeout: 1000 });
  await step(page, /Email/);
  await claims(page, 'message').getByRole('listitem').waitFor({ timeout: 1000 });
  assert.equal(await page.getByRole('button', { name: /I can support this/ }).count(), 0);

  assert.equal(await warns(page), true);
  assert.deepEqual(await api('/api/variants'), []);
  assert.deepEqual(await api('/api/resume'), resume);
  await button(page, 'Next: save').click();
  assert.deepEqual(await headings(), ['Save as']);
  await page.getByRole('textbox', { name: 'Company' }).fill('Example Labs');
  await page.evaluate(() => { window.sameDocument = true; });
  await button(page, 'Save application').click();
  await page.waitForURL('**/#/applications/example-labs-backend-engineer');
  await page.getByRole('region', { name: 'Checklist' }).getByText('2 claims to check: 1 in the letter and 1 in the email').waitFor();
  assert.equal(await page.evaluate(() => window.sameDocument), true);
  assert.equal(await warns(page), false);
  const { meta, resume: copy } = await api('/api/variants/example-labs-backend-engineer');
  assert.deepEqual(copy.work[0].highlights, ['Reduced deploy time from 40 to 12 minutes', ...resume.work[0].highlights.slice(1)]);
  assert.deepEqual(meta.edits.map(e => e.decision), ['accepted', 'rejected', 'rejected']);
  assert.equal(meta.jobUrl, job.url);
  assert.equal(meta.claims.filter(c => c.warning).length, 2);
  await page.getByRole('navigation', { name: 'Application' }).getByRole('link', { name: 'Resume' }).click();
  assert.match(await page.getByRole('region', { name: 'Edits you left out' }).innerText(), /Acme Widgets · Bullet 2[\s\S]*Led 9 junior engineers <img/);
  assert.equal(await page.getByRole('region', { name: 'Edits you kept' }).getByRole('listitem').count(), 1);
  assert.equal(await page.locator('main img').count(), 0);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  assert.deepEqual(errors, []);
});

test('A question is answered, revised, and a late reply keeps what was typed meanwhile', async t => {
  const space = await open(t), { page, assistant, dir } = space;
  await draft(space);
  await page.getByText('How many services did the telemetry cover?').waitFor();
  await step(page, /Resume edits/);
  await decide(page, 'Acme Widgets · Bullet 3', 'Keep').check();
  await step(page, /Your fit/);
  await page.getByLabel('Your answer').fill('It covered 14 services.');
  assistant('claude', 'reply', { ...reply, question: '', letter: 'A newer letter.', outreach: 'Subject: Newer\n\nNewer email.' });
  const release = await hold(page, '**/api/build');
  await button(page, 'Revise with Claude Code').click();
  await page.getByText('Revising the draft with Claude Code.').waitFor();
  assert.equal(await button(page, 'Save application').isDisabled(), true);
  await step(page, /Cover letter/);
  await letterBox(page).fill('My own letter.');
  release();
  await page.getByText('You edited this while the assistant was working, so your version was kept.').waitFor();
  assert.match(readFileSync(join(dir, 'prompt'), 'utf8'), /"question":"How many services did the telemetry cover\?","answer":"It covered 14 services\."/);
  assert.equal(await letterBox(page).inputValue(), 'My own letter.');
  await step(page, /Email/);
  assert.equal(await page.getByRole('textbox', { name: 'Message' }).inputValue(), 'Newer email.');
  await step(page, /Resume edits/);
  assert.equal(await decide(page, 'Acme Widgets · Bullet 3', 'Keep').isChecked(), true);
  await step(page, /Your fit/);
  assert.equal(await page.getByLabel('Your answer').count(), 0);
  await step(page, /Cover letter/);
  await page.getByText('Read the new version').click();
  await page.getByText('A newer letter.').waitFor();
  await button(page, 'Use the new version').click();
  assert.equal(await letterBox(page).inputValue(), 'A newer letter.');
});

test('A draft survives other views, names a usage limit, and asks before it is discarded or replaced', async t => {
  const space = await open(t), { page, base, api, assistant } = space;
  await api('/api/jobs', {});
  const job = (await api('/api/jobs')).find(j => j.company === 'ema');
  assistant('claude', 'limit');
  assistant('codex', 'reply', reply);
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Or paste the job description').fill(jobText);
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('alert').getByText(/Claude Code has reached its usage limit/).waitFor();
  const release = await hold(page, '**/api/build');
  await button(page, 'Use Codex instead').click();
  await page.getByText('Drafting your application with Codex.').waitFor();
  assert.equal(await warns(page), true);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  assert.equal(await page.getByRole('radio', { name: 'Codex' }).isChecked(), true);
  release();
  // Opening the resume editor in between must not lose it either.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resume' }).click();
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
  await page.goto(base + '/#/applications/new');
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
  await step(page, /Cover letter/);
  await letterBox(page).fill('My own letter.');
  await page.goto(`${base}/#/applications/new/${job.id}`);
  await page.getByRole('heading', { name: 'You have an unsaved draft' }).waitFor();
  await button(page, 'Continue that draft').click();
  assert.equal(await letterBox(page).inputValue(), 'My own letter.');
  await button(page, 'Discard').click();
  await page.getByRole('dialog', { name: 'Discard this draft?' }).getByRole('button', { name: 'Cancel' }).click();
  assert.equal(await letterBox(page).inputValue(), 'My own letter.');
  await button(page, 'Discard').click();
  await button(page, 'Discard draft').click();
  await page.getByLabel('Job link').waitFor();
  assert.equal(await page.getByLabel('Or paste the job description').inputValue(), '');
  assert.equal(await warns(page), false);
  assert.deepEqual(await api('/api/variants'), []);
});

test('The letter saves itself, survives a failed save and warns before closing', async t => {
  const space = await open(t), { page } = space;
  const { slug, meta } = await application(space, 'letter');
  await letterBox(page).fill('I like this role.');
  await saved(page).waitFor();
  assert.equal((await meta()).letter, 'I like this role.');
  await page.frameLocator('iframe[title="Cover letter preview"]').getByText('I like this role.').waitFor();
  await page.getByText('4 words, 166 short of 170 to 240.').waitFor();
  assert.equal(await warns(page), false);
  await page.route('**/documents', route => route.fulfill({ status: 500, json: { error: 'disk full' } }));
  await letterBox(page).fill('Kept text.');
  await page.getByRole('alert').getByText(/Save failed: disk full/).waitFor();
  assert.equal(await letterBox(page).inputValue(), 'Kept text.');
  assert.equal(await warns(page), true);
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Settings' }).click();
  assert.equal(await warns(page), true);
  await page.goBack();
  await page.getByRole('alert').getByText(/Save failed/).waitFor();
  assert.equal(await letterBox(page).inputValue(), 'Kept text.');
  await page.unroute('**/documents');
  await button(page, 'Try again').click();
  await saved(page).waitFor();
  assert.equal((await meta()).letter, 'Kept text.');
  // An edit inside the pause before saving survives a reload.
  page.on('dialog', dialog => dialog.accept());
  await letterBox(page).fill('Typed just before closing.');
  await page.reload();
  await until(async () => (await meta()).letter === 'Typed just before closing.');
  const download = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  assert.match((await download).url(), new RegExp(`/${slug}/letter\\.pdf$`));
});

test('One claim is confirmed beside its sentence, and editing the sentence flags it again', async t => {
  const space = await open(t), { page } = space;
  const { meta } = await application(space, 'letter', { letter: `I built search with Redis. ${kafka}` });
  const flags = claims(page, 'cover letter').getByRole('listitem');
  await flags.nth(1).waitFor();
  assert.equal(await flags.count(), 2);
  await page.getByRole('button', { name: 'Show in text: ' + kafka }).click();
  assert.equal(await letterBox(page).evaluate(e => e.value.slice(e.selectionStart, e.selectionEnd)), kafka);
  assert.deepEqual(await page.locator('.mirror mark').allTextContents(), ['I built search with Redis.', kafka]);
  await page.getByRole('button', { name: 'I can support this: ' + kafka }).click();
  await page.waitForFunction(() => document.querySelectorAll('.mirror mark').length === 1);
  assert.deepEqual((await meta()).claims.filter(c => c.warning).map(c => c.text), ['I built search with Redis.']);
  await letterBox(page).fill(`I built search with Redis. ${kafka.replace('every service', 'nine services')}`);
  await page.waitForFunction(() => document.querySelectorAll('.mirror mark').length === 2);
  assert.equal((await meta()).claims.filter(c => c.warning).length, 2);
});

test('Research shows sources, fills only published addresses and never overwrites a typed note', async t => {
  const space = await open(t), { page, assistant } = space;
  const { slug, meta } = await application(space, 'outreach');
  const source = 'https://team.example/about', date = '2026-11-03';
  await page.getByText('No address yet. Enter one you have verified.').waitFor();
  // The assistant suggests an address no page confirms. The server drops it.
  assistant('claude', 'reply', { people: [{ name: 'Dana Roe', role: 'Founder', source, date, email: 'dana@team.example', emailSource: 'https://team.invalid/contact' }], facts: [] });
  await button(page, 'Research company and contacts with Claude Code').click();
  const people = page.getByRole('list', { name: 'People' });
  await people.getByText('No published address found. Jobseek does not guess one.').waitFor();
  assert.ok(!(await page.getByRole('main').innerText()).includes('dana@team.example'));
  assert.doesNotMatch(readFileSync(join(space.dir, 'prompt'), 'utf8'), /Avery Quill|Acme Widgets/);

  const release = await hold(page, '**/api/research', route => route.fulfill({ json: { people: [{ name: 'Ada Stone', role: 'Head of platform', source, date, email: 'ada@team.example', emailSource: source },
      { name: evil, role: 'Founder', source: 'javascript:alert(1)', date, email: 'guess@team.example', emailSource: '' }],
      facts: [{ fact: 'Moved its builds to one shared cache. ' + evil, source, date }] } }));
  await button(page, 'Research company and contacts with Claude Code').click();
  await page.getByText('Researching the company and contacts with Claude Code.').waitFor();
  await expand(page, /Why them/);
  await page.getByLabel('What caught your attention?').fill('Your build cache post.');
  release();
  await people.getByText('Ada Stone').waitFor();
  assert.equal(await page.getByLabel('What caught your attention?').inputValue(), 'Your build cache post.');
  const ada = people.getByRole('listitem').filter({ hasText: 'Ada Stone' });
  assert.match(await ada.innerText(), /Found on team\.example, 3 Nov[\s\S]*ada@team\.example, published on team\.example\/about/);
  assert.equal(await ada.getByRole('link', { name: 'team.example/about' }).getAttribute('href'), source);
  await people.getByText('no page confirms it', { exact: false }).waitFor();
  assert.ok(!(await page.getByRole('main').innerText()).includes('guess@team.example'));
  assert.equal(await page.locator('main img, a[href^="javascript"]').count(), 0);
  await button(page, 'Write to Ada Stone').click();
  assert.equal(await page.getByLabel('Email address').inputValue(), 'ada@team.example');
  assert.equal(await page.getByLabel('First name').inputValue(), 'Ada');
  await page.locator('#recipient-note').getByText('Published on').waitFor();
  await page.getByRole('button', { name: /^Write to <img/ }).click();
  assert.equal(await page.getByLabel('Email address').inputValue(), '');
  await page.getByLabel('Email address').fill('someone@team.example');
  await page.getByText('Jobseek has not verified this address.', { exact: false }).waitFor();
  await page.getByRole('radio', { name: /Moved its builds/ }).check();
  await saved(page).waitFor();
  const stored = await meta();
  assert.deepEqual([stored.chosenFinding, stored.angle, stored.recipient, stored.findings.people.length], [0, 'Your build cache post.', 'someone@team.example', 2]);
  assert.equal(await page.evaluate(() => window.injected), undefined);
  assert.ok(slug);
});

test('A posting that forbids contact explains itself and offers no outreach', async t => {
  const space = await open(t), { page, api } = space;
  const quiet = jobText + ' Please do not contact anyone directly.';
  const { slug } = await application(space, 'outreach', { jobText: quiet, outreach: 'Subject: Hi\n\nHello.', recipient: 'a@example.org' });
  await page.getByRole('heading', { name: 'This posting asks applicants not to make direct contact' }).waitFor();
  for (const name of [/Research/, /Draft/, /Gmail/, /send/i]) assert.equal(await page.getByRole('main').getByRole('button', { name }).count(), 0);
  assert.equal(await page.getByRole('main').getByRole('textbox').count(), 0);
  await page.getByRole('navigation', { name: 'Application' }).getByRole('link', { name: 'Overview' }).click();
  await page.getByText('No email needed.', { exact: false }).waitFor();
  assert.equal((await fetch(space.base + '/api/gmail/compose', { method: 'POST', headers: { 'content-type': 'application/json', origin: space.base },
    body: JSON.stringify({ slug, recipient: 'a@example.org', outreach: 'Subject: Hi\n\nHello.' }) })).status, 400);
  await api('/api/variants', { title: 'Agency Role', company: 'Example', resume, jobText: jobText + ' No recruitment agencies. We do not accept calls from agencies.' });
  await page.goto(space.base + '/#/applications/example-agency-role/outreach');
  await button(page, 'Research company and contacts with Claude Code').waitFor();
  await draft(space);
  await step(page, /Email/);
  await page.getByRole('region', { name: 'Email' }).getByRole('textbox', { name: 'Message' }).waitFor();
  await button(page, 'Discard').click();
  await button(page, 'Discard draft').click();
  await page.getByLabel('Or paste the job description').fill(quiet);
  await button(page, 'Draft with Claude Code').click();
  await step(page, /Save/);
  await page.getByText('so no email was drafted', { exact: false }).waitFor();
  assert.equal(await page.getByRole('textbox', { name: 'Message' }).count(), 0);
});

test('A drafted email fills an empty field, and never replaces written text without asking', async t => {
  const space = await open(t), { page, assistant } = space;
  const { meta } = await application(space, 'outreach');
  const message = page.getByRole('textbox', { name: 'Message' });
  assistant('claude', 'reply', { outreach: 'Subject: First\n\nHello ' + evil });
  await expand(page, /The email/);
  await button(page, 'Draft email with Claude Code').click();
  await page.waitForFunction(() => document.querySelector('textarea[aria-label=Message]').value.startsWith('Hello'));
  assert.equal(await page.getByLabel('Subject').inputValue(), 'First');
  const preview = page.getByRole('complementary', { name: 'Email preview' });
  assert.match(await preview.innerText(), /First\s+From\s+The Gmail account you send from\s+To\s+No address yet\s+Hello <img/);
  assert.equal(await preview.locator('img').count(), 0);
  const release = await hold(page, '**/api/gmail/draft');
  assistant('claude', 'reply', { outreach: 'Subject: Second\n\nLater reply' });
  await button(page, 'Draft email with Claude Code').click();
  await page.getByText('Drafting the email with Claude Code.').waitFor();
  await message.fill('My newer words');
  await page.waitForTimeout(500);
  release();
  await page.getByRole('heading', { name: 'New draft' }).waitFor();
  assert.equal(await message.inputValue(), 'My newer words');
  await button(page, 'Keep my email').click();
  assert.equal(await page.getByRole('heading', { name: 'New draft' }).count(), 0);
  assert.equal((await meta()).outreach, 'Subject: First\n\nMy newer words');
  await page.unroute('**/api/gmail/draft');
  await button(page, 'Draft email with Claude Code').click();
  await button(page, 'Replace my email').click();
  await saved(page).waitFor();
  assert.equal((await meta()).outreach, 'Subject: Second\n\nLater reply');
});

test('Open in Gmail saves first, and an open claim stops it on the server', async t => {
  const space = await open(t), { page } = space;
  await application(space, 'outreach', { recipient: 'ada@example.org', outreach: `Subject: Hello\n\n${kafka}` });
  await page.context().route('https://mail.google.com/**', route => route.fulfill({ body: 'Mock Gmail' }));
  await expand(page, /The email/, /^4\s*Send/);
  await page.getByText('Rewrite or confirm the flagged claims in the email first.').waitFor();
  await button(page, 'Open in Gmail').click();
  await page.getByRole('alert').getByText('Rewrite or confirm flagged email claims before continuing.').waitFor();
  assert.equal(page.context().pages().length, 1);
  await page.getByRole('textbox', { name: 'Message' }).fill('Could we talk this week?');
  const popup = page.waitForEvent('popup');
  await button(page, 'Open in Gmail').click();
  const gmail = await popup;
  await gmail.waitForURL('https://mail.google.com/**');
  assert.equal(new URL(gmail.url()).searchParams.get('body'), 'Could we talk this week?');
});

test('Direct sending needs a review and an explicit send, warns of a duplicate and never retries an unclear delivery', async t => {
  const space = await open(t), { page } = space;
  space.account = { configured: true, email: 'me@example.org' };
  const { slug } = await application(space, 'outreach', { recipient: 'ada@example.org', outreach: 'Subject: Hello\n\nCould we talk this week?' });
  let previous, ids = 0;
  const sent = [], outcomes = [{ status: 502, json: { error: 'Delivery unconfirmed. Check Gmail Sent before trying again.' } }, 'abort', { status: 500, json: { error: 'Internal error' } }];
  await page.route('**/api/gmail/preview', route => route.fulfill({ json: { id: String(++ids), from: 'me@example.org', to: 'ada@example.org', subject: 'Hello', text: 'Could we talk this week?', filename: 'avery-quill-resume.pdf', pdf: 'JVBERg==', previous } }));
  await page.route('**/api/gmail/send', route => {
    sent.push(route.request().postDataJSON().id);
    const outcome = outcomes.shift() ?? { json: { receipt: { to: 'ada@example.org', from: 'me@example.org', at: new Date().toISOString() } } };
    return outcome === 'abort' ? route.abort() : route.fulfill(outcome);
  });
  const dialog = page.getByRole('dialog', { name: 'Review email' });
  const review = async () => { await button(page, 'Review and send with PDF').click(); await dialog.waitFor(); };
  await page.getByRole('complementary', { name: 'Email preview' }).getByText('avery-quill-resume.pdf').waitFor();
  await review();
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual(sent, []);
  for (let i = 0; i < 3; i++) {
    await review();
    await dialog.getByRole('button', { name: 'Send with Gmail' }).click();
    await dialog.getByRole('alert').getByText('Delivery unconfirmed. Check Gmail Sent before trying again.').waitFor();
    assert.equal(await dialog.getByRole('button', { name: 'Send with Gmail' }).isDisabled(), true);
    await dialog.getByRole('button', { name: 'Back to edit' }).click();
    await dialog.waitFor({ state: 'detached' });
  }
  previous = { to: 'ada@example.org', at: '2026-12-01T10:00:00Z' };
  await review();
  await dialog.getByText(/Already sent to ada@example\.org on 1 Dec 2026/).waitFor();
  await dialog.getByRole('button', { name: 'Send with Gmail' }).click();
  await dialog.waitFor({ state: 'detached' });
  assert.deepEqual(sent, ['2', '3', '4', '5']);
  assert.equal(new Set(sent).size, 4);
  assert.ok(slug);
});

test('A sent receipt suggests a follow-up, which is set on request', async t => {
  const space = await open(t), { page } = space;
  const { meta, slug } = await application(space, 'outreach');
  // Stands in for the receipt the server records after a real send.
  await page.route('**/api/variants/' + slug, async route => {
    const response = await route.fetch(), data = await response.json();
    data.meta.lastSent = { to: 'ada@example.org', at: '2026-12-20T10:00:00Z' };
    await route.fulfill({ json: data });
  });
  await page.reload();
  await page.getByText(/Sent to ada@example\.org on 20 Dec 2026/).waitFor();
  assert.equal((await meta()).followUpAt, null);
  await page.getByRole('button', { name: /^Set a follow-up for/ }).click();
  await page.getByRole('status').getByText(/^Follow-up set for/).waitFor();
  assert.ok((await meta()).followUpAt);
  assert.equal(await page.getByRole('button', { name: /^Set a follow-up for/ }).count(), 0);
});

test('The editor and the application pages never save over each other', async t => {
  const space = await open(t), { page, base, api, assistant } = space;
  const { slug } = await application(space, 'letter');
  await page.evaluate(() => { window.sameDocument = true; });
  await letterBox(page).fill('Letter from the page.');
  // Straight to the editor, before the letter has been saved.
  await page.goto(`${base}/#/resume/${slug}`);
  await page.getByRole('heading', { name: 'Example · Backend Engineer' }).waitFor();
  const summary = page.getByRole('textbox', { name: 'Professional summary' });
  await summary.fill('Summary from the editor.');
  // And back again before the resume has been saved.
  await page.getByRole('link', { name: 'Back to application' }).click();
  await page.frameLocator('iframe[title="Resume preview"]').getByText('Summary from the editor.').waitFor();
  await until(async () => (await api('/api/variants/' + slug)).resume.basics.summary === 'Summary from the editor.');
  const { meta, resume: copy } = await api('/api/variants/' + slug);
  assert.deepEqual([meta.letter, copy.basics.summary], ['Letter from the page.', 'Summary from the editor.']);

  // A review applies to the resume as it is now, refuses to undo newer wording, and the editor then shows it.
  assistant('claude', 'reply', { ...reply, letter: '', outreach: '', edits: [edit('basics.summary', 'Summary from the review.')] });
  await page.getByRole('link', { name: 'Ask the builder' }).click();
  await button(page, 'Review with Claude Code').click();
  await step(page, /Resume edits/);
  await decide(page, 'Professional summary', 'Keep').check();
  await page.goto(`${base}/#/resume/${slug}`);
  await summary.fill('Newer words from the editor.');
  await page.getByRole('link', { name: 'Ask the builder' }).click();
  await button(page, 'Apply to this application').click();
  await page.getByRole('alert').getByText(/Professional summary changed after this review/).waitFor();
  assert.equal((await api('/api/variants/' + slug)).resume.basics.summary, 'Newer words from the editor.');
  assistant('claude', 'reply', { ...reply, letter: '', outreach: '', edits: [edit('basics.summary', 'Reviewed words from the editor.')] });
  await step(page, /Your fit/);
  await button(page, 'Revise with Claude Code').click();
  await page.getByText('Revising the draft', { exact: false }).waitFor({ state: 'detached' });
  await step(page, /Resume edits/);
  await page.getByRole('listitem', { name: 'Professional summary' }).getByText('Reviewed').waitFor();
  await button(page, 'Apply to this application').click();
  await page.waitForURL(`**/#/applications/${slug}/resume`);
  await page.getByRole('link', { name: 'Edit resume' }).click();
  await summary.waitFor();
  assert.equal(await summary.inputValue(), 'Reviewed words from the editor.');
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resume' }).click();
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
  await summary.waitFor();
  assert.equal(await summary.inputValue(), resume.basics.summary);
  assert.deepEqual(await api('/api/resume'), resume);
  assert.equal((await api('/api/variants/' + slug)).meta.letter, 'Letter from the page.');
  assert.equal(await page.evaluate(() => window.sameDocument), true);
});

test('A resume copy that cannot be saved keeps its text on every page, and never touches the master', async t => {
  const space = await open(t), { page, base, api } = space;
  const { slug } = await application(space);
  await page.goto(`${base}/#/resume/${slug}`);
  await page.route('**/documents', route => route.fulfill({ status: 500, json: { error: 'disk full' } }));
  const summary = page.getByRole('textbox', { name: 'Professional summary' });
  await summary.fill('Not on disk yet.');
  const failed = page.getByRole('alert').getByText('Save failed: disk full');
  await failed.waitFor();
  // The master is another file, so it opens and saves meanwhile. The window still warns.
  await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: 'Resume' }).click();
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
  assert.equal(await summary.inputValue(), resume.basics.summary);
  assert.equal(await failed.count(), 0);
  await summary.fill('Master words.');
  await saved(page).waitFor();
  assert.equal(await warns(page), true);
  await page.goto(`${base}/#/resume/${slug}`);
  await failed.waitFor();
  assert.equal(await summary.inputValue(), 'Not on disk yet.');
  await page.getByRole('link', { name: 'Back to application' }).click();
  await failed.waitFor();
  // A review waits for the save as well, so it can never run on, or write over, older words.
  await page.getByRole('link', { name: 'Ask the builder' }).click();
  await button(page, 'Review with Claude Code').click();
  await page.getByRole('alert').getByText(/disk full/).first().waitFor();
  await page.goBack();
  await page.unroute('**/documents');
  await button(page, 'Try again').first().click();
  await failed.waitFor({ state: 'detached' });
  assert.equal((await api('/api/variants/' + slug)).resume.basics.summary, 'Not on disk yet.');
  assert.equal((await api('/api/resume')).basics.summary, 'Master words.');
});

test('The master resume is reviewed on its own page and changes only when applied', async t => {
  const space = await open(t), { page, base, api, assistant } = space;
  assistant('claude', 'reply', { ...reply, letter: '', outreach: '', requirements: [] });
  await page.goto(base + '/#/resume');
  await page.getByRole('link', { name: 'Ask the builder' }).click();
  await button(page, 'Review with Claude Code').click();
  await step(page, /Resume edits/);
  await page.getByText('What the original line shows').first().click();
  await change(page, 'Acme Widgets · Bullet 1').getByText('“Cut deploy time”').waitFor();
  await page.getByText('1 of 3 changes kept.', { exact: true }).waitFor();
  assert.equal(await letterBox(page).count(), 0);
  assert.deepEqual(await api('/api/resume'), resume);
  await button(page, 'Apply to master resume').click();
  await page.getByRole('heading', { name: 'Master resume' }).waitFor();
  assert.equal((await api('/api/resume')).work[0].highlights[0], 'Reduced deploy time from 40 to 12 minutes');
  await page.frameLocator('iframe[title="Resume preview"]').getByText('Reduced deploy time from 40 to 12 minutes').waitFor();
});

test('A review that fails with nothing typed leaves nothing to lose', async t => {
  const { page, base } = await workspace(t, browser);
  let answer;
  const asked = new Promise(resolve => page.route('**/api/build', route => { answer = () => route.fulfill({ status: 502, json: { error: 'The assistant stopped.' } }); resolve(); }));
  await page.goto(base + '/#/review');
  await page.getByRole('button', { name: /^Review with/ }).click();
  await asked;
  assert.equal(await warns(page), true);
  await answer();
  await page.getByText('The assistant stopped.').waitFor();
  assert.equal(await warns(page), false);
  await page.getByLabel('Focus or extra facts (optional)').fill('Target platform roles.');
  assert.equal(await warns(page), true);
});

test('Status, follow-up and deletion work from the application page', async t => {
  const space = await open(t), { page, base, api } = space;
  const { slug, meta } = await application(space);
  await page.getByRole('combobox', { name: 'Status of Backend Engineer at Example' }).selectOption('applied');
  await page.getByRole('status').getByText(/moved to applied\. Follow-up set for/).waitFor();
  assert.equal((await meta()).status, 'applied');
  await button(page, 'Delete application').click();
  const dialog = page.getByRole('dialog', { name: 'Delete this application?' });
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  assert.equal((await api('/api/variants')).length, 1);
  await dialog.waitFor({ state: 'detached' });
  await button(page, 'Delete application').click();
  await dialog.getByRole('button', { name: 'Delete application' }).click();
  await page.getByRole('heading', { name: 'No applications yet' }).waitFor();
  assert.deepEqual(await api('/api/variants'), []);
  await page.goto(`${base}/#/applications/${slug}`);
  await page.getByRole('heading', { name: 'Application not found' }).waitFor();
});

test('An application is drafted, reviewed and saved by keyboard alone', async t => {
  const { page, base, assistant, api } = await open(t);
  assistant('claude', 'reply', reply);
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Job link').waitFor();
  const reach = async (label, back) => {
    for (let i = 0; i < 80; i++) {
      const at = await page.evaluate(() => { const e = document.activeElement; return (e.ariaLabel || e.labels?.[0]?.textContent || e.textContent || '').trim(); });
      if (at.startsWith(label)) return assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', label);
      await page.keyboard.press(back ? 'Shift+Tab' : 'Tab');
    }
    assert.fail('Not reachable: ' + label);
  };
  await reach('Or paste the job description');
  await page.keyboard.type(jobText);
  await reach('Draft with Claude Code');
  await page.keyboard.press('Enter');
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
  await reach('Your answer');
  await reach('Next: resume edits');
  await page.keyboard.press('Enter');
  await reach('Keep');
  await page.keyboard.press('ArrowRight');
  assert.equal(await decide(page, 'Acme Widgets · Bullet 1', 'Leave out').isChecked(), true);
  await reach('Next: cover letter');
  await page.keyboard.press('Enter');
  await reach('Show in text');
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Cover letter');
  await reach('Save application');
  await page.keyboard.press('Enter');
  await page.waitForURL('**/#/applications/example-backend-engineer');
  assert.deepEqual((await api('/api/variants/example-backend-engineer')).meta.edits.map(e => e.decision), ['rejected', 'rejected', 'rejected']);
});

test('Application pages keep 4.5:1 text contrast', async t => {
  const space = await open(t), { page, base, assistant } = space;
  const check = async name => {
    await page.waitForTimeout(250);
    const { checked, found } = await page.evaluate(lowContrast);
    assert.ok(checked > 10, name);
    assert.deepEqual(found, [], name);
  };
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Job link').waitFor();
  await check('start');
  await draft(space);
  await check('review');
  await step(page, /Resume edits/);
  await check('review edits');
  await step(page, /Cover letter/);
  await claims(page, 'cover letter').getByRole('listitem').first().waitFor();
  await check('review letter');
  await button(page, 'Discard').click();
  await check('discard');
  await button(page, 'Discard draft').click();
  space.account = { configured: true, email: 'me@example.org' };
  const { slug } = await application(space, '', { letter: kafka, outreach: 'Subject: Hello\n\n' + kafka, requirements: [{ requirement: 'Speed', path: 'work.0.highlights.0', quote: 'Cut deploy time' }, { requirement: 'Python' }],
    edits: [{ field: 'work.0.highlights.0', label: 'Acme', before: 'Cut time', after: 'Reduced time', decision: 'rejected' }] });
  await page.getByText('2 claims to check', { exact: false }).waitFor();
  await check('overview');
  for (const tab of ['resume', 'letter', 'outreach', 'review']) {
    await page.goto(`${base}/#/applications/${slug}/${tab}`);
    await check(tab);
  }
  await page.goto(`${base}/#/applications/${slug}/outreach`);
  await page.route('**/api/research', route => route.fulfill({ json: { people: [{ name: 'Ada Stone', role: 'Founder', source: 'https://team.example', date: '2026-11-03', email: 'ada@team.example', emailSource: 'https://team.example' },
    { name: 'Dana Roe', role: 'Founder', source: 'https://team.example', date: '2026-11-03', email: '', emailSource: '' }], facts: [{ fact: 'Opened an office.', source: 'https://team.example', date: '2026-11-03' }] } }));
  await button(page, 'Research company and contacts with Claude Code').click();
  await button(page, 'Write to Ada Stone').click();
  await page.route('**/api/gmail/preview', route => route.fulfill({ json: { id: '1', from: 'me@example.org', to: 'ada@team.example', subject: 'Hello', text: 'Hi', filename: 'a.pdf', pdf: 'JVBERg==', previous: { to: 'ada@team.example', at: '2026-12-01T10:00:00Z' } } }));
  await expand(page, /Why them/, /The email/, /^4\s*Send/);
  await check('contacts');
  await button(page, 'Review and send with PDF').click();
  await page.getByRole('dialog', { name: 'Review email' }).waitFor();
  await check('send');
  await page.keyboard.press('Escape');
  assistant('claude', 'limit');
  await button(page, 'Draft email with Claude Code').click();
  await page.getByRole('alert').getByText(/usage limit/).waitFor();
  await check('limit');
});

test('At 375px every application page fits and its text field does not overflow', async t => {
  const space = await open(t, { page: { viewport: { width: 375, height: 812 } } }), { page, base } = space;
  const fits = async name => assert.ok(await page.evaluate(() => {
    const scroller = document.querySelector('main').parentElement;
    return document.documentElement.scrollWidth <= 375 && document.documentElement.scrollHeight <= innerHeight && scroller.scrollWidth <= scroller.clientWidth;
  }), name);
  await draft(space, { ...reply, letter: letter + ' ' + 'unbroken'.repeat(30) });
  await fits('review');
  await step(page, /Cover letter/);
  await fits('review letter');
  await button(page, 'Save application').click();
  await page.getByRole('region', { name: 'Checklist' }).waitFor();
  await fits('overview');
  for (const tab of ['resume', 'letter', 'outreach', 'review']) {
    await page.goto(`${base}/#/applications/example-backend-engineer/${tab}`);
    await page.getByRole('main').getByRole('heading', { level: 1 }).waitFor();
    await page.waitForTimeout(150);
    await fits(tab);
  }
  await page.goto(`${base}/#/applications/example-backend-engineer/letter`);
  const box = await letterBox(page).boundingBox(), mark = await page.locator('.mirror mark').first().boundingBox();
  assert.ok(mark.y > box.y && mark.y + mark.height < box.y + box.height);
});

test('A resume over one page says so wherever its PDF is offered, and still downloads', async t => {
  const space = await open(t), { page, base, errors } = space;
  const long = { ...resume, work: Array.from({ length: 14 }, () => resume.work[0]) };
  const { slug } = await application(space, '', { resume: long, letter: 'Dear team,' });
  // The editor counts the same pages, so its number is the one to say.
  await page.goto(`${base}/#/resume/${slug}`);
  const counted = await page.getByRole('region', { name: 'Preview' }).getByText(/past the first page/).innerText();
  const warning = 'The resume prints on 2 pages' + counted.slice(counted.indexOf('.'));
  assert.match(warning, /^The resume prints on 2 pages\. About \d+ lines? runs? past the first page\.$/);
  const at = async tab => { await page.goto(`${base}/#/applications/${slug}${tab}`); await page.getByRole('heading', { level: 1 }).waitFor(); };
  const downloads = async name => {
    const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('main').getByRole('link', { name }).click()]);
    assert.equal(readFileSync(await file.path()).toString('latin1').match(/\/Type \/Page\b(?!s)/g).length, 2);
  };
  await at('');
  await page.getByRole('region', { name: 'Checklist' }).getByRole('link', { name: warning }).waitFor();
  await at('/resume');
  await page.getByRole('main').getByText(warning, { exact: true }).waitFor();
  await downloads('Download PDF');
  await at('/outreach');
  await expand(page, /^\d?\s*Send/);
  await page.getByRole('region', { name: 'Send' }).getByText(warning, { exact: true }).waitFor();
  await downloads('Download resume PDF');
  // One page: nothing is said.
  const short = await application(space, 'resume');
  await page.getByRole('link', { name: 'Download PDF' }).waitFor();
  await page.waitForTimeout(500);
  assert.equal(await page.getByText(/prints on \d/).count(), 0, short.slug);
  assert.equal(await page.locator('body > iframe').count(), 0);
  assert.deepEqual(errors, []);
});

const story = 'I wrote a retry queue after a vendor kept timing out.';
const unseen = 'Your resume does not show that this happened.';
const unread = 'The second read did not finish, so check what this says about your work yourself.';
const secondRead = (space, ...sentences) => writeFileSync(join(space.dir, 'second.json'),
  sentences[0] === 'fail' ? 'fail' : JSON.stringify({ unsupported: sentences.map(sentence => ({ sentence, why: 'Not there.' })) }));

test('A sentence the second read marks stays amber through review and saving until it is confirmed', async t => {
  const space = await open(t), { page, api } = space;
  secondRead(space, story);
  await draft(space, { ...reply, question: '', letter: story, outreach: 'Subject: Hello\n\n' + story });
  await step(page, /Cover letter/);
  await claims(page, 'cover letter').getByText(unseen).waitFor();
  await page.getByText('1 word', { exact: false }).count();
  await step(page, /Email/);
  await claims(page, 'message').getByText(unseen).waitFor();
  assert.equal(await page.getByText(unread).count(), 0);
  // Edited away, then typed back, before saving.
  await step(page, /Cover letter/);
  await letterBox(page).fill('Something else.');
  await claims(page, 'cover letter').getByRole('listitem').waitFor({ state: 'detached' });
  await letterBox(page).fill(story);
  await claims(page, 'cover letter').getByText(unseen).waitFor();
  await step(page, /Save/);
  await button(page, 'Save application').click();
  await page.waitForURL('**/#/applications/example-backend-engineer');
  await page.goto(space.base + '/#/applications/example-backend-engineer/letter');
  await page.reload();
  await claims(page, 'cover letter').getByText(unseen).waitFor();
  await page.getByRole('button', { name: 'I can support this: ' + story }).click();
  await page.waitForFunction(() => !document.querySelector('.mirror mark'));
  await page.reload();
  await letterBox(page).waitFor();
  assert.equal(await page.locator('.mirror mark').count(), 0);
  const { meta } = await api('/api/variants/example-backend-engineer');
  assert.deepEqual(meta.claims.filter(c => c.warning).map(c => c.document), ['outreach']);
});

test('A failed second read keeps the draft and says so on the review and outreach pages', async t => {
  const space = await open(t), { page, assistant, api } = space;
  secondRead(space, 'fail');
  await draft(space, { ...reply, question: '' });
  await page.getByText(unread).waitFor();
  await step(page, /Cover letter/);
  assert.equal(await letterBox(page).inputValue(), letter);
  await button(page, 'Discard').click();
  await button(page, 'Discard draft').click();
  const { slug, meta } = await application(space, 'outreach', { unsupported: [{ document: 'outreach', text: story }] });
  assistant('claude', 'reply', { outreach: 'Subject: First\n\n' + story });
  await expand(page, /The email/);
  await button(page, 'Draft email with Claude Code').click();
  await page.getByText(unread).waitFor();
  await page.waitForFunction(() => document.querySelector('textarea[aria-label=Message]').value);
  // Written text is replaced only by choice, and the new draft brings its own marks.
  secondRead(space, story);
  assistant('claude', 'reply', { outreach: 'Subject: Second\n\n' + story });
  await button(page, 'Draft email with Claude Code').click();
  await page.getByRole('heading', { name: 'New draft' }).waitFor();
  assert.equal(await page.getByText(unread).count(), 0);
  await button(page, 'Replace my email').click();
  await claims(page, 'message').getByText(unseen).waitFor();
  assert.deepEqual((await meta()).unsupported, [{ document: 'outreach', text: story }]);
  secondRead(space, 'fail');
  await button(page, 'Draft email with Claude Code').click();
  await button(page, 'Keep my email').click();
  assert.deepEqual((await meta()).unsupported, [{ document: 'outreach', text: story }]);
  // The notice stands above the steps, so it shows with every one of them closed.
  const opened = page.getByRole('main').getByRole('button', { expanded: true });
  while (await opened.count()) await opened.first().click();
  await page.getByText(unread).waitFor();
  // Leaving the page does not lose it, and only a read that succeeds clears it.
  await page.getByRole('navigation', { name: 'Application' }).getByRole('link', { name: 'Overview' }).click();
  await page.getByRole('navigation', { name: 'Application' }).getByRole('link', { name: 'Outreach' }).click();
  await page.getByText(unread).waitFor();
  secondRead(space);
  await expand(page, /The email/);
  await button(page, 'Draft email with Claude Code').click();
  await page.getByText(unread).waitFor({ state: 'detached' });
  assert.equal((await api('/api/variants/' + slug)).meta.lastSent, undefined);
});

test('Revising a saved application sends its research facts and only ever adds marks', async t => {
  const space = await open(t), { page, api, assistant } = space;
  const fact = 'Example moved its builds to one shared cache.';
  const { slug, meta } = await application(space, 'review', { letter: story, unsupported: [{ document: 'letter', text: story }],
    findings: { people: [], facts: [{ fact, source: 'https://team.example/about', date: '2026-11-03' }] } });
  const next = 'I rebuilt the queue overnight.';
  secondRead(space, next);
  assistant('claude', 'reply', { ...reply, question: '', edits: [], letter: next, outreach: '' });
  await button(page, 'Review with Claude Code').click();
  await step(page, /Cover letter/);
  assert.ok(readFileSync(join(space.dir, 'prompt'), 'utf8').includes(fact));
  await claims(page, 'cover letter').getByText(unseen).waitFor();
  // Keeping the saved letter keeps its marks.
  await page.getByRole('radio', { name: 'Keep the saved one' }).check();
  await button(page, 'Apply to this application').click();
  await page.waitForURL(`**/#/applications/${slug}/resume`);
  assert.ok((await meta()).unsupported.some(mark => mark.text === story));
  await page.goto(`${space.base}/#/applications/${slug}/review`);
  assert.match(await page.getByRole('main').innerText(), /receives this resume copy, its posting, letter, email and saved company research/);
  await button(page, 'Review with Claude Code').click();
  await step(page, /Cover letter/);
  await button(page, 'Apply to this application').click();
  await page.waitForURL(`**/#/applications/${slug}/resume`);
  assert.deepEqual((await meta()).unsupported.map(mark => mark.text), [story, next]);
  assert.ok((await api('/api/variants/' + slug)).meta.claims.some(c => c.text === next && c.warning === 'Not in your resume'));
});

test('A new version held back by typing brings its marks when it is used', async t => {
  const space = await open(t), { page, assistant } = space;
  await draft(space, { ...reply, letter: 'First letter.', outreach: '' });
  const release = await hold(page, '**/api/build');
  secondRead(space, story);
  assistant('claude', 'reply', { ...reply, letter: story, outreach: '' });
  await button(page, 'Revise with Claude Code').click();
  await step(page, /Cover letter/);
  await letterBox(page).fill('My own words.');
  release();
  await button(page, 'Use the new version').click();
  await claims(page, 'cover letter').getByText(unseen).waitFor();
});

test('A revision that returns the saved letter unchanged still marks it', async t => {
  const space = await open(t), { page, assistant } = space;
  const { slug, meta } = await application(space, 'review', { letter: story });
  secondRead(space, story);
  assistant('claude', 'reply', { ...reply, question: '', edits: [], letter: story, outreach: '' });
  await button(page, 'Review with Claude Code').click();
  // An unchanged letter has no step of its own, and its mark is saved all the same.
  await button(page, 'Apply to this application').click();
  await page.waitForURL(`**/#/applications/${slug}/resume`);
  assert.deepEqual((await meta()).unsupported, [{ document: 'letter', text: story }]);
});

test('A letter read later does not clear the notice for an email that was not read', async t => {
  const space = await open(t), { page, assistant } = space;
  secondRead(space, 'fail');
  await draft(space);
  await page.getByText(unread).waitFor();
  secondRead(space);
  assistant('claude', 'reply', { ...reply, outreach: '' });
  await step(page, /Your fit/);
  await button(page, 'Revise with Claude Code').click();
  await page.getByText('Revising the draft', { exact: false }).waitFor({ state: 'detached' });
  await page.getByText(unread).waitFor();
  assistant('claude', 'reply', reply);
  await button(page, 'Revise with Claude Code').click();
  await page.getByText(unread).waitFor({ state: 'detached' });
});
