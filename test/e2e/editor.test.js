import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const fixture = JSON.parse(readFileSync('fixtures/resume.json', 'utf8'));
const two = structuredClone(fixture);
two.work.push({ name: 'Globex', position: 'Engineer', highlights: ['Built the thing', 'Fixed the other thing'] });
two.work[0].highlights.push('Third bullet');

const dir = mkdtempSync(join(tmpdir(), 'jobseek-e2e-'));
let child, base, browser, page;

before(async () => {
  child = spawn('node', ['server.js'], { env: { ...process.env, PORT: '0', JOBSEEK_DATA: dir }, stdio: ['ignore', 'pipe', 'inherit'] });
  const line = await new Promise((res) => child.stdout.once('data', res));
  base = `http://127.0.0.1:${/:(\d+)/.exec(String(line))[1]}`;
  browser = await chromium.launch();
});
// Pages are left unsaved on purpose in some tests; stop them from flushing into the next test's data.
afterEach(async () => { await page?.evaluate(() => { unsaved = false; clearTimeout(timer); }).catch(() => {}); await page?.close(); });
after(async () => { await browser?.close(); child?.kill(); });

const api = (path, init) => fetch(base + path, init);
const seed = (r) => api('/api/resume', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) });
const saved = async () => (await api('/api/resume')).json();


async function open(resume) {
  await seed(resume);
  page = await browser.newPage();
  await page.goto(base + '/');
  await page.getByRole('group', { name: 'Work 1' }).or(page.getByLabel('Name', { exact: true })).first().waitFor();
  return page;
}
const frame = () => page.frameLocator('#preview');
const status = () => page.locator('#status');
const lis = () => frame().locator('.job li').allInnerTexts();
const jobs = () => frame().locator('.job-company').allInnerTexts();
async function until(fn, want, ms = 3000) {
  const end = Date.now() + ms;
  let got;
  while (Date.now() < end) { try { got = await fn(); assert.deepEqual(got, want); return; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual(got, want);
}
const group = (name) => page.getByRole('group', { name, exact: true });
const confirmWith = (msgs, ok = true) => page.once('dialog', (d) => { msgs.push(d.message()); ok ? d.accept() : d.dismiss(); });

test('typed bullet shows in preview within 1s and persists after reload', async () => {
  await open(fixture);
  await group('Work 1').getByRole('button', { name: 'Add bullet' }).click();
  const t0 = Date.now();
  await group('Work 1').getByLabel('Bullet 3', { exact: true }).fill('Shipped the editor');
  await frame().getByText('Shipped the editor').waitFor({ timeout: 1000 });
  assert.ok(Date.now() - t0 < 1000);
  await status().getByText('Saved').waitFor();
  await page.reload();
  assert.equal(await group('Work 1').getByLabel('Bullet 3', { exact: true }).inputValue(), 'Shipped the editor');
  assert.ok((await saved()).work[0].highlights.includes('Shipped the editor'));
});

test('remove an entry: preview drops it', async () => {
  await open(two);
  await until(jobs, ['Acme Widgets', 'Globex']);
  await page.getByRole('button', { name: 'Remove work 1', exact: true }).click();
  await until(jobs, ['Globex']);
  assert.deepEqual((await saved()).work.map((w) => w.name), ['Globex']);
});

test('move an entry up: preview order follows', async () => {
  await open(two);
  await page.getByRole('button', { name: 'Move work 2 up', exact: true }).click();
  await until(jobs, ['Globex', 'Acme Widgets']);
  assert.equal(await group('Work 1').getByLabel('Company').inputValue(), 'Globex');
  assert.equal(await page.getByRole('button', { name: 'Move work 1 up', exact: true }).isDisabled(), true);
});

test('reorder bullets', async () => {
  await open(two);
  await group('Work 1').getByRole('button', { name: 'Move bullet 3 up' }).click();
  await until(async () => (await lis()).slice(0, 3), ['Cut deploy time from 40 to 12 minutes', 'Third bullet', 'Mentored four junior engineers']);
  await group('Work 1').getByRole('button', { name: 'Remove bullet 1' }).click();
  await until(async () => (await lis()).slice(0, 2), ['Third bullet', 'Mentored four junior engineers']);
});

test('add an entry in each section', async () => {
  await open({});
  const cases = [['Work', 'Company', '.job-company'], ['Project', 'Name', '.project-title'], ['Education', 'Institution', '.edu-title'], ['Award', 'Title', '.award-title'], ['Skill', 'Name', '.skill-category']];
  for (const [what, label, sel] of cases) {
    await page.getByRole('button', { name: `Add ${what.toLowerCase()}` }).click();
    await group(`${what} 1`).getByLabel(label, { exact: true }).fill(`New ${what}`);
    await frame().locator(sel).getByText(`New ${what}`).waitFor({ timeout: 2000 });
  }
  await group('Skill 1').getByLabel('Keywords').fill('Go, SQL, ');
  await until(() => frame().locator('.skill-item').innerText(), 'New Skill: Go, SQL');
  const s = await saved();
  assert.deepEqual(s.skills[0].keywords, ['Go', 'SQL']);
  for (const k of ['work', 'projects', 'education', 'awards', 'skills']) assert.equal(s[k].length, 1, k);
});

test('basics, profiles and summary are editable', async () => {
  await open({});
  await page.getByLabel('Name', { exact: true }).first().fill('Zed Zeta');
  await page.getByLabel('City').fill('Oslo');
  await page.getByLabel('Professional summary').fill('Hello summary');
  await page.getByRole('button', { name: 'Add profile' }).click();
  await group('Profile 1').getByLabel('URL').fill('https://example.com/zed');
  await frame().getByText('Hello summary').waitFor({ timeout: 2000 });
  await frame().getByText('example.com/zed').waitFor({ timeout: 2000 });
  const b = (await saved()).basics;
  assert.equal(b.name, 'Zed Zeta');
  assert.equal(b.location.city, 'Oslo');
});

test('HTML typed into fields is escaped in the preview', async () => {
  await open(fixture);
  const evil = '<img src=x onerror="window.top.__x=1"><script>window.top.__x=1</script>';
  await group('Work 1').getByLabel('Company').fill(evil);
  await page.getByLabel('Professional summary').fill(evil);
  await frame().locator('.job-company').getByText(evil, { exact: true }).waitFor({ timeout: 2000 });
  assert.equal(await frame().locator('img').count(), 0);
  assert.equal(await page.evaluate(() => window.__x), undefined);
  assert.equal(await page.locator('#form img').count(), 0);
});

test('failed save shows Save failed, keeps text, and recovers', async () => {
  await open(fixture);
  await page.route('**/api/resume', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"disk full"}' }) : r.continue()));
  await group('Work 1').getByLabel('Position').fill('Staff Engineer');
  await status().getByText('Save failed').waitFor();
  assert.equal(await group('Work 1').getByLabel('Position').inputValue(), 'Staff Engineer');
  assert.equal((await saved()).work[0].position, 'Senior Engineer');
  await page.unroute('**/api/resume');
  await group('Work 1').getByLabel('Position').fill('Staff Engineer 2');
  await status().getByText('Saved').waitFor();
  assert.equal((await saved()).work[0].position, 'Staff Engineer 2');
});

test('failed initial load blocks editing and never saves', async () => {
  await seed(fixture);
  page = await browser.newPage();
  let puts = 0;
  await page.route('**/api/resume', (r) => {
    if (r.request().method() === 'PUT') puts++;
    return r.request().method() === 'GET' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"corrupt"}' }) : r.continue();
  });
  await page.goto(base + '/');
  await status().getByText('Load failed').waitFor();
  assert.equal(await page.locator('#form input, #form textarea').count(), 0);
  assert.equal(puts, 0);
  assert.deepEqual((await saved()).basics.name, 'Avery Quill');
});

test('Upload JSON: confirm, post text, reload form; cancel posts nothing; error shown', async () => {
  await open(fixture);
  let served = null, posts = [];
  await page.route('**/api/resume', (r) => (served && r.request().method() === 'GET' ? r.fulfill({ json: served }) : r.continue()));
  let reply = { status: 200, json: { ok: true } };
  await page.route('**/api/import-json', (r) => { posts.push(r.request().postData()); if (reply.json.ok) served = { basics: { name: 'Imported Person' } }; return r.fulfill(reply); });
  const file = { name: 'r.json', mimeType: 'application/json', buffer: Buffer.from('{"basics":{"name":"Imported Person"}}') };
  const msgs = [];

  confirmWith(msgs, false);
  await page.locator('#upload').setInputFiles(file);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r())));
  assert.deepEqual(posts, []);

  confirmWith(msgs);
  await page.locator('#upload').setInputFiles(file);
  await page.waitForFunction(() => document.querySelector('#form input').value === 'Imported Person');
  assert.deepEqual(msgs, ['Replace your base resume?', 'Replace your base resume?']);
  assert.deepEqual(posts, ['{"basics":{"name":"Imported Person"}}']);

  reply = { status: 400, json: { error: 'Not a resume' } };
  confirmWith(msgs);
  await page.locator('#upload').setInputFiles(file);
  await status().getByText('Not a resume').waitFor();
});

test('Import from text: result goes to form after confirm and autosaves; errors shown', async () => {
  await open(fixture);
  const bodies = [];
  let reply = { status: 200, json: { resume: { basics: { name: 'Pasted Person' }, work: [{ name: 'Initech', highlights: ['Did TPS reports'] }] } } };
  await page.route('**/api/import-text', (r) => { bodies.push(r.request().postDataJSON()); return r.fulfill(reply); });
  const msgs = [];
  await page.getByRole('button', { name: 'Import from text' }).click();
  await page.getByLabel('Paste your existing resume').fill('Pasted Person, Initech');
  reply = { status: 422, json: { error: 'Could not parse' } };
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.getByRole('alert').getByText('Could not parse').waitFor();
  assert.equal((await saved()).basics.name, 'Avery Quill');

  reply = { status: 200, json: { resume: { basics: { name: 'Pasted Person' }, work: [{ name: 'Initech', highlights: ['Did TPS reports'] }] } } };
  confirmWith(msgs);
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await page.waitForFunction(() => document.querySelector('#form input').value === 'Pasted Person');
  assert.deepEqual(msgs, ['Replace your base resume?']);
  assert.deepEqual(bodies.at(-1), { text: 'Pasted Person, Initech' });
  await status().getByText('Saved').waitFor();
  assert.equal((await saved()).work[0].name, 'Initech');
  await frame().getByText('Initech').waitFor({ timeout: 2000 });
});

test('toolbar links, static assets and allowlist', async () => {
  await open(fixture);
  assert.equal(await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href'), '/api/export.pdf');
  assert.equal(await page.getByRole('link', { name: 'Download JSON' }).getAttribute('href'), '/api/export.json');
  for (const [p, type] of [['/app.js', 'text/javascript'], ['/style.css', 'text/css']]) {
    const r = await api(p);
    assert.equal(r.status, 200);
    assert.ok(r.headers.get('content-type').startsWith(type), p);
  }
  for (const p of ['/server.js', '/public/app.js', '/..%2fserver.js', '/app.js/../server.js', '/lib/store.js']) {
    const r = await api(p);
    assert.equal(r.status, 404, p);
    assert.ok(!(await r.text()).includes('createServer'), p);
  }
});

const unloadWarns = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

test('edit made inside the debounce window survives an immediate reload; unsaved/failed state warns', async () => {
  await open(fixture);
  page.on('dialog', (d) => d.accept());
  assert.equal(await unloadWarns(), false);
  await group('Work 1').getByLabel('Position').fill('Flushed on pagehide');
  assert.equal(await unloadWarns(), true);
  await page.reload();
  await until(async () => (await saved()).work[0].position, 'Flushed on pagehide');

  await page.route('**/api/resume', (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, json: { error: 'x' } }) : r.continue()));
  await group('Work 1').getByLabel('Position').fill('Will fail');
  await status().getByText('Save failed').waitFor();
  assert.equal(await unloadWarns(), true);
  await page.unroute('**/api/resume');
  await group('Work 1').getByLabel('Position').fill('Recovered');
  await status().getByText('Saved').waitFor();
  assert.equal(await unloadWarns(), false);
});

test('keyboard actions keep focus inside the form', async () => {
  await open(two);
  const where = () => page.evaluate(() => { const a = document.activeElement; return a.closest('#form') ? a.tagName : a.tagName + ' outside'; });
  await group('Work 1').getByRole('button', { name: 'Move bullet 3 up', exact: true }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await where(), 'BUTTON');
  await page.keyboard.press('Enter');
  assert.equal(await where(), 'BUTTON');
  await page.getByRole('button', { name: 'Move work 2 up', exact: true }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await where(), 'BUTTON');
  await page.getByRole('button', { name: 'Remove work 1', exact: true }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await where(), 'BUTTON');
  await page.getByRole('button', { name: 'Add work', exact: true }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.closest('fieldset')?.querySelector('legend').textContent), 'Work 2');
  assert.equal(await page.evaluate(() => document.activeElement.tagName), 'INPUT');
  await group('Work 1').getByRole('button', { name: 'Add bullet' }).focus();
  await page.keyboard.press('Enter');
  assert.equal(await page.evaluate(() => document.activeElement.getAttribute('aria-label')), 'Bullet ' + (await group('Work 1').locator('.bullets textarea').count()));
});

test('Upload JSON discards pending edits and a late stale save never overwrites the import', async () => {
  await open(fixture);
  const puts = [];
  page.on('request', (r) => r.method() === 'PUT' && puts.push(r.postData()));
  await page.route('**/api/import-json', async (r) => { await seed({ basics: { name: 'Imported' } }); puts.length = 0; r.fulfill({ json: { ok: true } }); });
  await group('Work 1').getByLabel('Position').fill('Stale edit');
  page.once('dialog', (d) => d.accept());
  await page.locator('#upload').setInputFiles({ name: 'r.json', mimeType: 'application/json', buffer: Buffer.from('{}') });
  await page.waitForFunction(() => document.querySelector('#form input').value === 'Imported');
  await page.waitForTimeout(700); // negative check: a stale debounced PUT would have fired by now
  assert.deepEqual(puts, []);
  assert.equal((await saved()).basics.name, 'Imported');
});

test('Import from text after a failed initial load makes the form editable and saves', async () => {
  await seed(fixture);
  page = await browser.newPage();
  await page.route('**/api/resume', (r) => (r.request().method() === 'GET' ? r.fulfill({ status: 500, json: { error: 'corrupt' } }) : r.continue()));
  await page.route('**/api/import-text', (r) => r.fulfill({ json: { resume: { basics: { name: 'After Fail' } } } }));
  await page.goto(base + '/');
  await status().getByText('Load failed').waitFor();
  await page.getByRole('button', { name: 'Import from text' }).click();
  await page.getByLabel('Paste your existing resume').fill('x');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await status().getByText('Saved').waitFor();
  assert.equal((await saved()).basics.name, 'After Fail');
});

test('imported resume with non-array keywords/highlights still renders', async () => {
  await open(fixture);
  await page.route('**/api/import-text', (r) => r.fulfill({ json: { resume: { basics: { name: 'Odd', profiles: 'nope' }, work: [{ name: 'W', highlights: 'one bullet' }, 'junk'], skills: [{ name: 'S', keywords: 'Go' }], projects: [{ keywords: 5 }], education: null } } }));
  await page.getByRole('button', { name: 'Import from text' }).click();
  await page.getByLabel('Paste your existing resume').fill('x');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Import', exact: true }).click();
  await status().getByText('Saved').waitFor();
  assert.equal(await group('Skill 1').getByLabel('Keywords').inputValue(), 'Go');
  assert.equal(await group('Work 1').getByLabel('Bullet 1', { exact: true }).inputValue(), 'one bullet');
  assert.deepEqual((await saved()).skills[0].keywords, ['Go']);
});

test('Download link flushes pending edits before the download starts', async () => {
  await open(fixture);
  await group('Work 1').getByLabel('Position').fill('On screen');
  const dl = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download JSON' }).click();
  await dl;
  assert.equal((await saved()).work[0].position, 'On screen');
});
