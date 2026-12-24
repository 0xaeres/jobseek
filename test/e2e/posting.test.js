import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const reader = page => page.getByRole('region', { name: 'Role', exact: true });
const postingOf = page => reader(page).getByRole('region', { name: 'Posting' });

// The stored YC role, after a run that has finished.
async function startupRole(api) {
  for (;;) {
    const { pending, results } = await api('/api/discover', {});
    if (!pending) return results.find(job => job.source === 'yc');
  }
}

test('A YC role is shown with its full posting, and Jobs says how far the reading is', async t => {
  // Longer than the 10 seconds one request waits, so the run is seen part way.
  const { page, base, api, errors } = await workspace(t, browser, { env: { YC_DELAY: '6000' } });
  await page.goto(base + '/#/jobs');
  await page.getByText('Read 0 of 1 startup posting').waitFor({ state: 'attached', timeout: 20000 });
  const job = await startupRole(api);
  await page.goto(`${base}/#/jobs/${job.id}`);
  await postingOf(page).getByText('You will own the APIs').waitFor();
  assert.match(await postingOf(page).innerText(), /Skills: Node\.js/);
  assert.equal(await reader(page).getByText('only a summary').count(), 0);
  assert.deepEqual(errors, []);
});

test('A YC role whose posting cannot be read says so, and asks for pasted text before any assistant', async t => {
  const { page, base, api, dir, errors } = await workspace(t, browser, { env: { YC_POSTING: 'broken' } });
  const job = await startupRole(api);
  await page.goto(`${base}/#/jobs/${job.id}`);
  await reader(page).getByText('This is only a summary. Jobseek could not read the full posting.').waitFor();
  assert.match(await postingOf(page).innerText(), /Skills: Node\.js/);
  assert.deepEqual((await page.evaluate(lowContrast)).found, []);
  await reader(page).getByRole('button', { name: 'Check my fit with Claude Code' }).click();
  await reader(page).getByRole('alert').getByText(/A fit check needs the full posting/).waitFor();

  await reader(page).getByRole('button', { name: 'Tailor application' }).click();
  const text = page.getByLabel('Posting text');
  await text.waitFor();
  assert.equal(await text.inputValue(), '');
  await page.getByText('Jobseek could not read this posting. Paste it here.').waitFor();
  // Opening an untouched draft again tries the posting again.
  await page.goto(base + '/#/jobs');
  const again = page.waitForRequest(request => request.url().endsWith('/api/jobs/' + job.id));
  await page.goto(`${base}/#/applications/new/${job.id}`);
  await again;
  await text.waitFor();
  const draft = page.getByRole('button', { name: 'Draft with Claude Code' });
  await draft.click();
  assert.equal(await text.evaluate(field => field.validity.valueMissing), true);
  // Blank text passes the browser's check, so the server refuses it.
  await text.fill('   ');
  await draft.click();
  await page.getByRole('alert').getByText(/Paste the job description/).waitFor();
  const refused = await api('/api/build', { provider: 'claude', resume, application: true, jobUrl: job.url, jobText: '' });
  assert.match(refused.error, /Paste the job description/);
  assert.equal(existsSync(join(dir, 'calls')), false);
  await text.fill('Build backend services in Node.js for our payments product. Run PostgreSQL and own the on-call rota with a small team.');
  await draft.click();
  while (!existsSync(join(dir, 'calls'))) await page.waitForTimeout(50);
  assert.deepEqual(errors, []);
});

test('Postings left unread by a pause are counted in Jobs', async t => {
  const { page, base } = await workspace(t, browser, { env: { YC_POSTING: 'pause' } });
  await page.goto(base + '/#/jobs');
  await page.getByText('1 startup posting left for later. YC asked for a pause.').waitFor({ state: 'attached', timeout: 20000 });
});

test('A role found to exclude India when opened says it is no longer stored', async t => {
  const { page, base, api } = await workspace(t, browser);
  const job = await startupRole(api);
  await page.route(`**/api/jobs/${job.id}?*`, route => route.fulfill({ status: 404, json: { error: 'Listing not found' } }));
  await page.goto(`${base}/#/jobs/${job.id}`);
  await reader(page).getByRole('alert').getByText('This role is no longer stored. Choose another from the list.').waitFor();
});
