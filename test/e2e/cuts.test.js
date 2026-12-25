import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { linesOver } from '../../lib/pdf.js';
import { render } from '../../lib/render.js';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const jobText = 'Hiring a backend engineer in Delhi for our small AI startup building deployment infrastructure for other teams.';
const special = 'Tuned the Zookeeper quorum for failover';
const extra = [special, ...Array.from({ length: 7 }, (_, i) => 'Wrote meeting notes for week ' + (i + 1))];
const names = extra.map((_, i) => 'Acme Widgets · Bullet ' + (resume.work[0].highlights.length + i + 1));

// The fixture resume, filled until it runs a few lines onto a second page.
async function twoPages() {
  const long = structuredClone(resume), work = long.work[0];
  work.highlights.push(...extra);
  work.emphasis = [{ line: special, phrase: 'Zookeeper' }];
  const filler = { name: 'Earlier Co', highlights: [] };
  long.work.push(filler);
  for (let i = 0; i < 80 && await linesOver(render(long)) < 3; i++) filler.highlights.push('Answered support questions, batch ' + (filler.highlights.length + 1));
  assert.ok(await linesOver(render(long)) >= 3);
  return long;
}

const reply = { company: 'Example', title: 'Backend Engineer', question: '', requirements: [],
  letter: `Dear Example hiring team,\n\nI tuned the Zookeeper quorum for failover.\n\nSincerely,\nAvery Quill`, outreach: '',
  edits: extra.map((_, i) => ({ field: 'work.0.highlights.' + (resume.work[0].highlights.length + i), text: '', cut: true,
    reason: 'Says little about deployment work.', outcome: '', measure: '', contribution: '', emphasis: '' })) };

const pages = async (base, path) => {
  const pdf = Buffer.from(await (await fetch(base + path)).arrayBuffer()).toString('latin1');
  return [...pdf.match(/\/Kids \[([^\]]*)\]/)[1].matchAll(/\d+ 0 R/g)].length;
};
const button = (page, name) => page.getByRole('button', { name, exact: true });
const radio = (page, item, choice) => page.getByRole('listitem', { name: item, exact: true }).getByRole('radio', { name: choice, exact: true });
const step = (page, name) => page.getByRole('navigation', { name: 'Review steps' }).getByRole('button', { name }).click();
const says = (page, text) => page.getByRole('status').filter({ hasText: text }).waitFor();
const relies = page => page.getByRole('group', { name: 'Claims to check in cover letter' }).getByText('It relies on a bullet you cut', { exact: false });

test('a two-page resume reaches one page by keeping the proposed cuts', async t => {
  const space = await workspace(t, browser), { page, base, api, assistant, errors } = space;
  const long = await twoPages();
  await api('/api/resume', long, 'PUT');
  assert.equal(await pages(base, '/api/export.pdf'), 2);
  assistant('claude', 'reply', reply);
  await page.goto(base + '/#/applications/new');
  await page.getByLabel('Or paste the job description').fill(jobText);
  await button(page, 'Draft with Claude Code').click();
  await page.getByRole('heading', { name: 'Review your application' }).waitFor();
  await step(page, /Resume edits/);

  await says(page, /With these choices the resume prints on 2 pages\. About \d+ lines run past the first page\./);
  for (const name of names) assert.equal(await radio(page, name, 'Leave it in').isChecked(), true, name);
  const first = page.getByRole('listitem', { name: names[0], exact: true });
  assert.equal(await first.locator('del').innerText(), special);
  assert.match(await first.innerText(), /Cut\s+Tuned .*\s+Says little about deployment work\./);
  assert.equal(await first.locator('ins').count(), 0);
  assert.deepEqual((await page.evaluate(lowContrast)).found, []);
  await step(page, /Cover letter/);
  assert.equal(await relies(page).count(), 0);
  await step(page, /Resume edits/);

  // The choice works from the keyboard, as the other edits do.
  await radio(page, names[0], 'Leave it in').focus();
  await page.keyboard.press('ArrowLeft');
  assert.equal(await radio(page, names[0], 'Cut it').isChecked(), true);
  await step(page, /Cover letter/);
  await relies(page).waitFor();
  await step(page, /Resume edits/);
  await radio(page, names[0], 'Leave it in').check();
  await step(page, /Cover letter/);
  await relies(page).waitFor({ state: 'detached' });
  await step(page, /Resume edits/);

  // A revision that proposes the same cut keeps the choice, and leaves the others waiting.
  await radio(page, names[1], 'Cut it').check();
  await Promise.all([page.waitForResponse('**/api/claims'), button(page, 'Revise with Claude Code').click()]);
  assert.equal(await radio(page, names[1], 'Cut it').isChecked(), true);
  assert.equal(await radio(page, names[2], 'Leave it in').isChecked(), true);

  for (const name of names) await radio(page, name, 'Cut it').check();
  await says(page, 'With these choices the resume fits one page.');
  await button(page, 'Next: cover letter').click();
  await relies(page).waitFor();
  await step(page, /Save/);
  await button(page, 'Save application').click();
  await page.waitForURL('**/#/applications/example-backend-engineer');

  const { resume: copy, meta } = await api('/api/variants/example-backend-engineer');
  assert.deepEqual(copy.work[0].highlights, resume.work[0].highlights);
  assert.equal(copy.work[0].emphasis, undefined);
  assert.equal(meta.claims.filter(c => /Cut bullet/.test(c.warning)).length, 1);
  assert.equal(await pages(base, '/api/variants/example-backend-engineer/export.pdf'), 1);
  assert.deepEqual(errors, []);
});

test('a saved copy gets cuts, a changed bullet stops the save, and the master gets neither', async t => {
  const space = await workspace(t, browser), { page, base, api, assistant, errors } = space;
  const long = await twoPages();
  await api('/api/resume', long, 'PUT');
  const { slug } = await api('/api/variants', { title: 'Backend Engineer', company: 'Example', resume: long, jobText, letter: '' });
  assistant('claude', 'reply', { ...reply, letter: '' });
  await page.goto(`${base}/#/applications/${slug}/review`);
  await button(page, 'Review with Claude Code').click();
  await says(page, 'prints on 2 pages');
  await radio(page, names[0], 'Cut it').check();
  const changed = structuredClone(long);
  changed.work[0].highlights[resume.work[0].highlights.length] = 'Rebuilt the quorum';
  delete changed.work[0].emphasis;
  await api('/api/variants/' + slug, changed, 'PUT');
  await button(page, 'Apply to this application').click();
  await page.getByRole('alert').getByText('changed after this review', { exact: false }).waitFor();
  assert.deepEqual((await api('/api/variants/' + slug)).resume, changed);

  await page.goto(base + '/#/review');
  await button(page, 'Review with Claude Code').click();
  await page.getByRole('heading', { name: 'Resume edits' }).waitFor();
  assert.equal(await page.getByRole('radio').count(), 0);
  assert.equal(await page.getByText('With these choices').count(), 0);
  assert.deepEqual(errors, []);
});
