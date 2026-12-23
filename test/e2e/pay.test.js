import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { lowContrast, resume, workspace } from '../../fixtures/workspace.js';

let browser;
before(async () => { browser = await chromium.launch(); });
after(() => browser?.close());

const min = page => page.getByLabel('Minimum', { exact: true }), max = page => page.getByLabel('Maximum, optional');
const currency = page => page.getByLabel('Currency', { exact: true });
const group = page => page.getByRole('group', { name: 'Expected pay a year' });
const button = (page, name) => page.getByRole('button', { name, exact: true });
const paidRow = page => page.getByRole('option').filter({ hasText: 'Founding Backend Engineer' });
const reader = page => page.getByRole('region', { name: 'Role', exact: true });
const said = (page, text) => page.getByText(text, { exact: true }).waitFor();
const lakhs = (min, max = null) => ({ currency: 'INR', min: min * 100000, max: max && max * 100000 });

async function open(t, pay, published, options) {
  const space = await workspace(t, browser, { prefs: { roleFamilies: ['applied AI', 'backend'], pay }, env: { YC_PAY: published }, ...options });
  await space.api('/api/jobs', {});
  await space.api('/api/discover', {});
  return space;
}
async function openRole({ page, base }) {
  await page.goto(base + '/#/jobs');
  await paidRow(page).click();
  await reader(page).getByRole('heading', { name: 'Founding Backend Engineer' }).waitFor();
}

test('Expected pay is typed by keyboard, read back, kept through a currency change, saved and cleared', async t => {
  const { page, base, api, errors } = await open(t, undefined, '');
  await page.goto(base + '/#/settings');
  await said(page, 'Not set, so pay does not affect the ranking.');
  const split = button(page, 'Split into separate profiles');
  assert.equal(await split.isDisabled(), false);
  await currency(page).focus();
  await page.keyboard.press('Tab');
  await page.keyboard.type('30');
  await page.keyboard.press('Tab');
  await page.keyboard.type('4');
  await said(page, 'The maximum is under the minimum. Raise it, or leave it blank.');
  assert.equal(await split.isDisabled(), true);
  await page.keyboard.press('Enter');
  assert.equal(await max(page).evaluate(e => e === document.activeElement), true);
  await page.getByRole('alert').getByText('Nothing was saved. Correct your expected pay first.').waitFor();
  assert.equal((await api('/api/preferences')).pay, null);
  await page.keyboard.type('5');
  // Focus does not select, so the digit follows the first one.
  await said(page, '₹30,00,000 to ₹45,00,000 a year');
  await currency(page).selectOption('USD');
  await said(page, '$30,000 to $45,000 a year');
  assert.deepEqual([await min(page).inputValue(), await max(page).inputValue()], ['30', '45']);
  await group(page).getByText('thousand', { exact: true }).first().waitFor();
  await currency(page).selectOption('INR');
  await min(page).fill('7.5');
  await min(page).press('Enter');
  await page.getByText(/Saved\. Roles/).waitFor();
  assert.deepEqual((await api('/api/preferences')).pay, lakhs(7.5, 45));
  assert.equal(await split.isDisabled(), false);
  await page.reload();
  await said(page, '₹7,50,000 to ₹45,00,000 a year');
  await min(page).fill('');
  await button(page, 'Save preferences').click();
  assert.equal(await min(page).evaluate(e => e === document.activeElement), true);
  await said(page, 'Give a minimum too, or clear both to leave expected pay out.');
  await max(page).fill('');
  await button(page, 'Save preferences').click();
  await page.getByText(/Saved\. Roles/).waitFor();
  assert.equal((await api('/api/preferences')).pay, null);
  assert.deepEqual(errors, []);
});

test('Low pay is named on the row, in the reader and in the score, and follows a change in the Jobs popover', async t => {
  const space = await open(t, lakhs(30, 45), '₹1.5M - ₹2.5M INR'), { page, errors } = space;
  await openRole(space);
  await paidRow(page).getByText('Below your range', { exact: true }).waitFor();
  await said(reader(page), 'Below your range: ₹15 lakh to ₹25 lakh a year');
  await said(reader(page), 'The published pay is below your range.');
  await reader(page).getByText('Score by part').first().click();
  assert.equal(await reader(page).getByRole('row', { name: /^Pay/ }).innerText(), 'Pay\t−10');
  await button(page, 'Search preferences').click();
  await min(page).fill('10');
  await max(page).fill('12');
  await button(page, 'Save preferences').click();
  await said(reader(page), 'Above your range: ₹15 lakh to ₹25 lakh a year');
  assert.equal(await reader(page).getByRole('row', { name: /^Pay/ }).count(), 0);
  // Another role states no pay. Its row stays quiet and the reader says so.
  const other = page.getByRole('option').filter({ hasText: 'AI Engineer' }).first();
  assert.doesNotMatch(await other.innerText(), /pay|range/i);
  await other.click();
  await said(reader(page), 'Pay not given');
  assert.deepEqual(errors, []);
});

test('Published pay shows without expected pay, and nothing is said when neither is known', async t => {
  const space = await open(t, undefined, '$30K - $60K'), { page } = space;
  await openRole(space);
  await said(reader(page), '$30K to $60K a year');
  assert.doesNotMatch(await paidRow(page).innerText(), /range/);
  await page.getByRole('option').filter({ hasText: 'AI Engineer' }).first().click();
  await reader(page).getByRole('heading', { name: 'AI Engineer' }).waitFor();
  assert.doesNotMatch(await reader(page).innerText(), /Pay not given|your range/);
});

test('Converted pay says about, names the date of the rates, and everything fits 375px with readable text', async t => {
  const space = await open(t, lakhs(70), '$30K - $60K', { page: { viewport: { width: 375, height: 812 } } }), { page, base } = space;
  const check = async name => {
    await page.waitForTimeout(200);
    assert.deepEqual((await page.evaluate(lowContrast)).found, [], name);
    assert.ok(await page.evaluate(() => [document.documentElement, ...document.querySelectorAll('.overflow-y-auto, fieldset, [role=dialog]')]
      .every(e => e.scrollWidth <= e.clientWidth + 1)), name);
  };
  await page.goto(base + '/#/jobs');
  const label = paidRow(page).getByText('Below your range (about)', { exact: true });
  await label.waitFor();
  assert.ok(await label.evaluate(e => e.getBoundingClientRect().right <= e.parentElement.getBoundingClientRect().right));
  await check('rows');
  await button(page, 'Search preferences').click();
  await min(page).fill('70.125');
  await currency(page).selectOption('SGD');
  await check('popover');
  await max(page).fill('1');
  await check('popover with a mistake');
  await page.keyboard.press('Escape');
  await openRole(space);
  await said(reader(page), 'Below your range (about): $30K to $60K a year');
  await said(reader(page), 'That is about ₹27.8 lakh to ₹55.7 lakh a year. Converted amounts are approximate, at European Central Bank rates of 22 December 2026.');
  await check('reader');
  await page.goto(base + '/#/settings');
  await said(page, '₹70,00,000 a year or more');
  await check('settings');
});

test('No request to an assistant carries expected pay', async t => {
  const pay = { currency: 'SGD', min: 7654000, max: 8765000 }, space = await open(t, pay, ''), { base, api, assistant, dir } = space;
  const [job] = await api('/api/jobs');
  const jobText = 'Build backend services.', provider = 'claude';
  const { slug } = await api('/api/variants', { title: 'Backend Engineer', company: 'Atlan', resume, jobText, angle: 'Its data catalogue.' });
  const gap = (await api('/api/insights')).skills.find(s => s.support !== 'shown').skill;
  assistant('claude', 'reply', {});
  for (const [path, body] of [[`/api/jobs/${job.id}/assess`, { provider }], ['/api/discover', { provider, request: 'voice startups' }],
    ['/api/build', { provider, resume, jobText }], ['/api/research', { provider, company: 'Atlan', role: 'Backend Engineer', jobText }], ['/api/gmail/draft', { provider, slug }],
    ['/api/insights', { provider, skills: [gap] }], ['/api/import-text', { provider, text: 'Ada Lovelace. '.repeat(20) }]]) {
    rmSync(join(dir, 'prompt'), { force: true });
    await fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify(body) });
    assert.ok(existsSync(join(dir, 'prompt')), path + ' asked the assistant');
    assert.doesNotMatch(readFileSync(join(dir, 'prompt'), 'utf8') + readFileSync(join(dir, 'args'), 'utf8'), /7654|8765|SGD|"pay"|expected pay/i, path);
  }
  assert.deepEqual((await api('/api/preferences')).pay, pay);
});
