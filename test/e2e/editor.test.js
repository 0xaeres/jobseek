import { test, before, after, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { render } from '../../lib/render.js';
import { lowContrast } from '../../fixtures/workspace.js';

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
afterEach(async () => { await page?.context().setOffline(true); await page?.close(); page = null; });
after(async () => { await browser?.close(); child?.kill(); rmSync(dir, { recursive: true, force: true }); });

const api = (path, init) => fetch(base + path, init);
const seed = (r) => api('/api/resume', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(r) });
const saved = async () => (await api('/api/resume')).json();

async function visit(path = '/#/resume', options) {
  page = await browser.newPage(options);
  page.setDefaultTimeout(5000);
  await page.goto(base + path);
  return page;
}
async function open(resume, options) {
  await seed(resume);
  await visit('/#/resume', options);
  await editor().waitFor();
}
const editor = () => page.locator('section[aria-label="Editor"] > div:not([inert])');
const frame = () => page.frameLocator('iframe[title="Resume preview"]');
const status = () => page.getByRole('banner').or(page.locator('main > header')).getByRole('status');
const allSaved = () => status().getByText('Saved', { exact: true }).waitFor();
const at = (id) => page.locator(`[id="${id}"]`);
const lis = () => frame().locator('.job li').allInnerTexts();
const jobs = () => frame().locator('.job-company').allInnerTexts();
const group = (name) => page.getByRole('listitem', { name, exact: true });
const bullet = (n, role = 'Role 1') => group(role).getByRole('textbox', { name: `Bullet ${n}`, exact: true });
const focused = () => page.evaluate(() => document.activeElement.id);
const expand = (...ids) => ids.reduce((done, id) => done.then(() => at(id).click()), Promise.resolve());
const choose = async (item, action) => {
  await page.getByRole('button', { name: 'Move or remove ' + item, exact: true }).click();
  await page.getByRole('menuitem', { name: action }).click();
  await page.getByRole('menu').waitFor({ state: 'detached' });
};
const more = async (action) => {
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: action }).click();
};
async function until(fn, want, ms = 3000) {
  const end = Date.now() + ms;
  let got;
  while (Date.now() < end) { try { got = await fn(); assert.deepEqual(got, want); return; } catch {} await new Promise((r) => setTimeout(r, 50)); }
  assert.deepEqual(got, want);
}
const replaceDialog = () => page.getByRole('dialog', { name: 'Replace your master resume?' });
const json = (name, data) => ({ name, mimeType: 'application/json', buffer: Buffer.from(typeof data === 'string' ? data : JSON.stringify(data)) });
const upload = async (file) => {
  const chooser = page.waitForEvent('filechooser');
  await more('Upload JSON');
  await (await chooser).setFiles(file);
};
const failing = (r) => (r.request().method() === 'PUT' ? r.fulfill({ status: 500, json: { error: 'disk full' } }) : r.continue());

test('typed bullet shows in preview within 1s and persists after reload', async () => {
  await open(fixture);
  await expand('work.0');
  await group('Role 1').getByRole('button', { name: 'Add bullet' }).click();
  const t0 = Date.now();
  await bullet(3).fill('Shipped the editor');
  await frame().getByText('Shipped the editor').waitFor({ timeout: 1000 });
  assert.ok(Date.now() - t0 < 1000);
  await allSaved();
  await page.reload();
  await expand('work.0');
  assert.equal(await bullet(3).inputValue(), 'Shipped the editor');
  assert.ok((await saved()).work[0].highlights.includes('Shipped the editor'));
});

test('remove an entry: preview drops it, and Undo brings it back in place', async () => {
  await open(two);
  await until(jobs, ['Acme Widgets', 'Globex']);
  await choose('Senior Engineer', 'Remove');
  await until(jobs, ['Globex']);
  await until(async () => (await saved()).work.map((w) => w.name), ['Globex']);
  await page.getByRole('status').getByText('Removed Senior Engineer').waitFor();
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await until(jobs, ['Acme Widgets', 'Globex']);
  await until(saved, two);
  assert.equal(await focused(), 'work.0');
  // The offer goes away once something else has changed, because it would undo that instead.
  await choose('Engineer', 'Remove');
  await page.getByLabel('Professional summary').last().fill('Newer');
  assert.equal(await page.getByRole('button', { name: 'Undo', exact: true }).count(), 0);
});

test('move an entry from its menu: preview order follows and the ends are closed', async () => {
  await open(two);
  await choose('Engineer', 'Move up');
  await until(jobs, ['Globex', 'Acme Widgets']);
  await page.getByRole('status').getByText('Engineer moved to position 1 of 2.').waitFor({ state: 'attached' });
  assert.match(await at('work.0').innerText(), /Engineer\s+Globex/);
  await page.getByRole('button', { name: 'Move or remove Engineer', exact: true }).click();
  assert.equal(await page.getByRole('menuitem', { name: 'Move up' }).getAttribute('aria-disabled'), 'true');
  assert.equal(await page.getByRole('menuitem', { name: 'Move down' }).getAttribute('aria-disabled'), null);
});

test('reorder and remove bullets from their menu', async () => {
  await open(two);
  await expand('work.0');
  await choose('Bullet 3', 'Move up');
  await until(async () => (await lis()).slice(0, 3), ['Cut deploy time from 40 to 12 minutes', 'Third bullet', 'Mentored four junior engineers']);
  await choose('Bullet 1', 'Remove');
  await until(async () => (await lis()).slice(0, 2), ['Third bullet', 'Mentored four junior engineers']);
});

test('rows and bullets move by dragging, and Escape cancels a drag', async () => {
  await open(two);
  const grab = async (name) => {
    const grip = page.getByRole('button', { name, exact: true });
    await grip.evaluate((e) => e.scrollIntoView({ block: 'center' }));
    const box = await grip.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
  };
  const over = async (id, part) => {
    const box = await at(id).boundingBox();
    await page.mouse.move(box.x + 40, box.y + box.height * part, { steps: 4 });
  };
  await grab('Move or remove Senior Engineer');
  await over('work.1', 0.9);
  assert.equal(await page.locator('[data-drop=after]').count(), 1);
  await page.keyboard.press('Escape');
  await page.mouse.up();
  assert.equal(await page.locator('[data-drop], [data-dragging]').count(), 0);
  assert.deepEqual(await jobs(), ['Acme Widgets', 'Globex']);
  await grab('Move or remove Senior Engineer');
  await over('work.1', 0.9);
  await page.mouse.up();
  await until(jobs, ['Globex', 'Acme Widgets']);
  assert.equal(await page.getByRole('menu').count(), 0);
  await expand('work.1');
  await grab('Move or remove Bullet 3');
  await over('work.1.highlights.0', 0.1);
  await page.mouse.up();
  await until(async () => (await lis()).slice(2), ['Third bullet', 'Cut deploy time from 40 to 12 minutes', 'Mentored four junior engineers']);
  await until(async () => (await saved()).work[1].highlights[0], 'Third bullet');
});

test('Enter adds the next bullet, Backspace removes an empty one, and neither changes other text', async () => {
  await open(fixture);
  await expand('work.0');
  await bullet(1).click();
  await page.keyboard.press('Home');
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'work.0.highlights.1');
  await page.keyboard.type('Second now');
  await until(async () => (await saved()).work[0].highlights, ['Cut deploy time from 40 to 12 minutes', 'Second now', 'Mentored four junior engineers']);
  await page.keyboard.press('Enter');
  // A blank line is never saved or printed.
  await until(lis, ['Cut deploy time from 40 to 12 minutes', 'Second now', 'Mentored four junior engineers']);
  await page.keyboard.press('Backspace');
  assert.equal(await focused(), 'work.0.highlights.1');
  await page.keyboard.type('!');
  assert.equal(await bullet(2).inputValue(), 'Second now!');
  assert.equal(await bullet(3).inputValue(), 'Mentored four junior engineers');
  // Backspace in a bullet with text only deletes text, and the last bullet leaves the focus on Add bullet.
  await expand('projects.0');
  await bullet(1, 'Project 1').fill('a');
  await page.keyboard.press('Backspace');
  assert.equal(await bullet(1, 'Project 1').count(), 1);
  await page.keyboard.press('Backspace');
  assert.equal(await bullet(1, 'Project 1').count(), 0);
  assert.equal(await focused(), 'projects.0.highlights.add');
  // The field grows with its text.
  const small = (await bullet(3).boundingBox()).height;
  await bullet(3).fill('many words here '.repeat(20));
  assert.ok((await bullet(3).boundingBox()).height > small * 2);
});

test('undo and redo cover typing, moves and removals, one sensible step at a time', async () => {
  await open(two);
  const summary = at('basics.summary');
  await summary.evaluate((e) => { e.focus(); e.setSelectionRange(e.value.length, e.value.length); });
  await page.keyboard.type(' Typed in one go.');
  assert.match(await summary.inputValue(), /Typed in one go\.$/);
  await expand('work.0');
  await at('work.0.position').fill('Staff');
  await page.keyboard.press('Alt+ArrowDown');
  await until(jobs, ['Globex', 'Acme Widgets']);
  assert.equal(await focused(), 'work.1.position');
  await choose('Engineer', 'Remove');
  await until(jobs, ['Acme Widgets']);
  await page.keyboard.press('ControlOrMeta+z');
  await until(jobs, ['Globex', 'Acme Widgets']);
  await page.keyboard.press('ControlOrMeta+z');
  await until(jobs, ['Acme Widgets', 'Globex']);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await at('work.0.position').inputValue(), 'Senior Engineer');
  assert.equal(await focused(), 'work.0.position');
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(await summary.inputValue(), two.basics.summary);
  await until(saved, two);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ControlOrMeta+Shift+z');
  await until(async () => { const s = await saved(); return [s.basics.summary, s.work.map((w) => w.position)]; }, [two.basics.summary + ' Typed in one go.', ['Engineer', 'Staff']]);
  // A new change ends the redo steps.
  await summary.fill('Fresh');
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await page.getByRole('status').getByText('Nothing to redo.').waitFor({ state: 'attached' });
  assert.equal(await summary.inputValue(), 'Fresh');
});

test('add an entry in each section', async () => {
  await open({ basics: { name: 'Example' } });
  const cases = [['skill group', 'Skill group 1', 'Name', '.skill-category'], ['role', 'Role 1', 'Company', '.job-company'], ['project', 'Project 1', 'Name', '.project-title'],
    ['education', 'Education 1', 'Institution', '.edu-title'], ['award', 'Award 1', 'Title', '.award-title']];
  for (const [what, item, label, sel] of cases) {
    await page.getByRole('button', { name: `Add ${what}`, exact: true }).click();
    assert.equal(await page.evaluate(() => document.activeElement.closest('li').ariaLabel), item);
    await group(item).getByLabel(label, { exact: true }).fill(`New ${what}`);
    await frame().locator(sel).getByText(`New ${what}`).waitFor({ timeout: 2000 });
  }
  await group('Skill group 1').getByLabel('Keywords').pressSequentially('Go, SQL, ');
  assert.equal(await group('Skill group 1').getByLabel('Keywords').inputValue(), 'Go, SQL, ');
  await until(() => frame().locator('.skill-item').innerText(), 'New skill group: Go, SQL');
  await allSaved();
  const s = await saved();
  assert.deepEqual(s.skills[0].keywords, ['Go', 'SQL']);
  for (const k of ['work', 'projects', 'education', 'awards', 'skills']) assert.equal(s[k].length, 1, k);
  // The order on screen is the order in print.
  assert.deepEqual(await editor().getByRole('heading', { level: 2 }).allInnerTexts(),
    ['Personal details', 'Professional summary', 'Technical skills', 'Professional experience', 'Projects', 'Education', 'Awards']);
});

test('basics, profiles and summary are editable', async () => {
  await open({ basics: { name: 'Example' } });
  await expand('basics');
  await page.getByLabel('Name', { exact: true }).fill('Zed Zeta');
  await page.getByLabel('City').fill('Oslo');
  await at('basics.summary').fill('Hello summary');
  await page.getByRole('button', { name: 'Add link' }).click();
  await group('Link 1').getByLabel('URL').fill('https://example.com/zed');
  await frame().getByText('Hello summary').waitFor({ timeout: 2000 });
  await frame().getByText('example.com/zed').waitFor({ timeout: 2000 });
  await allSaved();
  const b = (await saved()).basics;
  assert.equal(b.name, 'Zed Zeta');
  assert.equal(b.location.city, 'Oslo');
  assert.deepEqual(b.profiles, [{ url: 'https://example.com/zed' }]);
});

test('every field reaches the file under its own key, and fields the editor does not know survive', async () => {
  const odd = structuredClone(fixture);
  Object.assign(odd, { $schema: 'https://example.org/schema', languages: [{ language: 'Hindi', fluency: '' }], meta: { tags: ['', 'x'], n: 0 } });
  odd.basics.image = 'a.png';
  odd.basics.profiles[0].since = 2014;
  odd.work[0].team = { size: 4, names: [''] };
  odd.work[0].emphasis = [{ line: 'Cut deploy time from 40 to 12 minutes', phrase: '40 to 12 minutes', by: 'review' }];
  await open(odd);
  await expand('basics', 'basics.profiles.0', 'skills.0', 'work.0', 'projects.0', 'education.0', 'awards.0');
  const want = structuredClone(odd), fields = { basics: ['name', 'label', 'email', 'phone', 'url', 'summary', 'location.city', 'location.region', 'profiles.0.network', 'profiles.0.username', 'profiles.0.url'],
    'skills.0': ['name'], 'work.0': ['name', 'position', 'location', 'startDate', 'endDate', 'summary'], 'projects.0': ['name', 'description', 'url', 'startDate', 'endDate'],
    'education.0': ['institution', 'studyType', 'area', 'startDate', 'endDate', 'score'], 'awards.0': ['title', 'awarder', 'date', 'summary'] };
  for (const [entry, keys] of Object.entries(fields)) for (const key of keys) {
    const path = `${entry}.${key}`, parts = path.split('.'), last = parts.pop();
    await at(path).fill('v ' + path);
    parts.reduce((value, part) => value[part], want)[last] = 'v ' + path;
  }
  await bullet(1).fill('We cut deploy time from 40 to 12 minutes');
  want.work[0].highlights[0] = want.work[0].emphasis[0].line = 'We cut deploy time from 40 to 12 minutes';
  await until(saved, want);
  assert.equal(await frame().locator('li strong').innerText(), '40 to 12 minutes');
  // An emptied field is removed, not stored blank.
  await at('work.0.location').fill('');
  delete want.work[0].location;
  await until(saved, want);
});

test('hostile text in every field is escaped in the editor and the preview', async () => {
  const evil = '<img src=x onerror="window.top.__x=1"><script>window.top.__x=1</script>';
  const poison = (value) => typeof value === 'string' ? evil : Array.isArray(value) ? value.map(poison) : Object.fromEntries(Object.entries(value).map(([k, v]) => [k, poison(v)]));
  await open(poison(fixture));
  await expand('basics', 'basics.profiles.0', 'skills.0', 'work.0', 'projects.0', 'education.0', 'awards.0');
  await at('work.0.name').fill(evil + ' typed');
  await frame().locator('.job-company').getByText(evil + ' typed', { exact: true }).waitFor({ timeout: 2000 });
  assert.equal(await frame().locator('img, script').count(), 0);
  assert.equal(await page.locator('main img').count(), 0);
  assert.equal(await page.evaluate(() => window.__x), undefined);
  // A script address is never a link, and a click in the preview opens nothing.
  await seed({ basics: { name: 'A', url: 'javascript:window.top.__x=1', profiles: [{ network: 'P', url: 'https://example.com/' }] } });
  await page.context().setOffline(true);
  await page.close();
  await visit();
  await frame().getByText('javascript:').waitFor();
  assert.equal(await frame().locator('a[href^="javascript"]').count(), 0);
  await frame().getByRole('link', { name: 'P', exact: true }).click();
  assert.equal(await focused(), 'basics');
  assert.equal(await frame().getByText('javascript:').count(), 1);
});

test('failed save says so, keeps text, and recovers', async () => {
  await open(fixture);
  await expand('work.0');
  await page.route('**/api/resume', failing);
  const position = at('work.0.position');
  await position.fill('Staff Engineer');
  await page.getByRole('alert').getByText('Save failed: disk full').waitFor();
  assert.equal(await status().innerText(), 'Not saved');
  assert.equal(await position.inputValue(), 'Staff Engineer');
  assert.equal((await saved()).work[0].position, 'Senior Engineer');
  // It survives other views, which still warn before the window closes.
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('heading', { name: 'Settings' }).waitFor();
  assert.equal(await unloadWarns(), true);
  await page.goBack();
  await page.getByRole('alert').getByText('Save failed').waitFor();
  assert.equal(await position.inputValue(), 'Staff Engineer');
  await page.unroute('**/api/resume');
  await position.fill('Staff Engineer 2');
  await allSaved();
  assert.equal((await saved()).work[0].position, 'Staff Engineer 2');
  assert.equal(await page.getByRole('alert').count(), 0);
});

test('a failed save is retried without another edit', async () => {
  await open(fixture);
  await page.route('**/api/resume', failing);
  await at('basics.summary').fill('Kept');
  await page.getByRole('alert').getByText('Save failed').waitFor();
  await page.unroute('**/api/resume');
  await page.getByRole('button', { name: 'Try again' }).click();
  await allSaved();
  await page.route('**/api/resume', failing);
  await at('basics.summary').fill('Kept again');
  await page.getByRole('alert').getByText('Save failed').waitFor();
  await page.unroute('**/api/resume');
  await until(async () => (await saved()).basics.summary, 'Kept again', 8000);
});

test('failed initial load blocks editing and never saves', async () => {
  await seed(fixture);
  page = await browser.newPage();
  let puts = 0;
  await page.route('**/api/resume', (r) => {
    if (r.request().method() === 'PUT') puts++;
    return r.request().method() === 'GET' ? r.fulfill({ status: 500, contentType: 'application/json', body: '{"error":"corrupt"}' }) : r.continue();
  });
  // Also without an address: an unreadable profile is not a missing one.
  await page.goto(base + '/');
  await page.getByRole('alert').getByText(/could not be read, so editing is off to protect it\. corrupt/).waitFor();
  assert.equal(await page.locator('main input:not([type=file]), main textarea').count(), 0);
  assert.equal(await page.getByText('Start from scratch').count(), 0);
  await page.keyboard.press('ControlOrMeta+z');
  assert.equal(puts, 0);
  assert.deepEqual((await saved()).basics.name, 'Avery Quill');
  await page.unroute('**/api/resume');
  await page.getByRole('button', { name: 'Try again' }).click();
  await editor().waitFor();
  assert.match(await at('basics').innerText(), /Avery Quill/);
});

test('Upload JSON: confirm, post the file, show it; cancel posts nothing; error shown', async () => {
  await open(fixture);
  const posts = [];
  await page.route('**/api/import-json', (r) => { posts.push(r.request().postDataJSON()); return r.continue(); });
  const imported = { basics: { name: 'Imported Person' } };
  await upload(json('r.json', imported));
  await replaceDialog().getByText('Everything in it is replaced by r.json.').waitFor();
  await replaceDialog().getByRole('button', { name: 'Cancel' }).click();
  await replaceDialog().waitFor({ state: 'detached' });
  assert.deepEqual(posts, []);

  await upload(json('r.json', imported));
  await replaceDialog().getByRole('button', { name: 'Replace resume' }).click();
  await at('basics').getByText('Imported Person').waitFor();
  assert.deepEqual(posts, [imported]);
  assert.deepEqual(await saved(), imported);
  // Even a whole import can be undone.
  await replaceDialog().waitFor({ state: 'detached' });
  await page.keyboard.press('ControlOrMeta+z');
  await until(saved, fixture);

  await upload(json('r.json', { foo: 1 }));
  await replaceDialog().getByRole('button', { name: 'Replace resume' }).click();
  await replaceDialog().getByRole('alert').getByText('Not a JSON Resume').waitFor();
  await replaceDialog().getByRole('button', { name: 'Cancel' }).click();
  await replaceDialog().waitFor({ state: 'detached' });
  await upload(json('bad.json', '{nope'));
  await page.getByRole('alert').getByText('bad.json is not valid JSON.').waitFor();
  assert.deepEqual(await saved(), fixture);
});

test('Import from text: nothing changes before the review; errors shown', async () => {
  await open(fixture);
  const bodies = [], pasted = { basics: { name: 'Pasted Person' }, work: [{ name: 'Initech', highlights: ['Did TPS reports'] }] };
  let reply = { status: 422, json: { error: 'Could not parse' } };
  await page.route('**/api/import-text', (r) => { bodies.push(r.request().postDataJSON()); return r.fulfill(reply); });
  await more('Import from text');
  await page.getByLabel('Paste your existing resume').fill('Pasted Person, Initech');
  await page.getByRole('button', { name: 'Build resume' }).click();
  await page.getByRole('alert').getByText('Could not parse').waitFor();
  assert.deepEqual(await saved(), fixture);

  reply = { status: 200, json: { resume: pasted } };
  await page.getByRole('button', { name: 'Build resume' }).click();
  await page.getByText('Saving replaces your current master resume.').waitFor();
  await page.frameLocator('iframe[title="Imported resume preview"]').getByText('Initech').waitFor();
  assert.deepEqual(await saved(), fixture);
  await page.getByRole('button', { name: 'Cancel' }).click();
  await editor().waitFor();
  assert.deepEqual(await saved(), fixture);

  await more('Import from text');
  assert.equal(await page.getByLabel('Paste your existing resume').inputValue(), '');
  await page.getByLabel('Paste your existing resume').fill('Pasted Person, Initech');
  await page.getByRole('button', { name: 'Build resume' }).click();
  await page.getByRole('button', { name: 'Replace master resume' }).click();
  await at('basics').getByText('Pasted Person').waitFor();
  assert.deepEqual(bodies.at(-1), { text: 'Pasted Person, Initech', provider: 'claude' });
  assert.deepEqual(await saved(), pasted);
  await frame().getByText('Initech').waitFor({ timeout: 2000 });
});

test('header actions, static assets and allowlist', async () => {
  await open(fixture);
  assert.equal(await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href'), '/api/export.pdf');
  assert.equal(await page.getByRole('link', { name: 'Ask the builder' }).getAttribute('href'), '#/review');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'New copy' }).waitFor();
  assert.deepEqual((await page.getByRole('menuitem').allInnerTexts()).map((t) => t.split('\n')[0]),
    ['Undo', 'Redo', 'Import CV', 'Import from text', 'Upload JSON', 'Download JSON', 'New copy']);
  for (const [p, type] of [['/studio.js', 'text/javascript'], ['/theme.css', 'text/css'], ['/pdf.mjs', 'text/javascript'], ['/pdf.worker.mjs', 'text/javascript']]) {
    const r = await api(p);
    assert.equal(r.status, 200);
    assert.ok(r.headers.get('content-type').startsWith(type), p);
  }
  for (const p of ['/server.js', '/public/studio.js', '/..%2fserver.js', '/studio.js/../server.js', '/lib/store.js', '/app.js', '/portal.js', '/cv.js', '/gmail.js', '/style.css', '/fflate.js']) {
    const r = await api(p);
    assert.equal(r.status, 404, p);
    assert.ok(!(await r.text()).includes('createServer'), p);
  }
});

const unloadWarns = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });

test('closing the page during a save keeps the newest text', async () => {
  await open(fixture);
  await expand('work.0');
  await page.evaluate(() => {
    const real = window.fetch;
    window.puts = [];
    window.fetch = (url, options = {}) => {
      if (options.method !== 'PUT') return real(url, options);
      window.puts.push({ keepalive: !!options.keepalive, signal: options.signal, body: options.body });
      return options.keepalive ? Promise.resolve(new Response('{}')) : new Promise((_, reject) => options.signal?.addEventListener('abort', () => reject(options.signal.reason)));
    };
  });
  await at('work.0.position').fill('First version');
  await page.waitForFunction(() => window.puts.length === 1);
  await at('work.0.position').fill('Second version');
  const puts = await page.evaluate(() => { dispatchEvent(new Event('pagehide')); return window.puts.map(put => ({ keepalive: put.keepalive, aborted: !!put.signal?.aborted, body: put.body })); });
  assert.deepEqual(puts.map(put => [put.keepalive, put.aborted]), [[false, true], [true, false]]);
  assert.match(puts[1].body, /Second version/);
});

test('edit made inside the debounce window survives an immediate reload; unsaved/failed state warns', async () => {
  await open(fixture);
  await expand('work.0');
  page.on('dialog', (d) => d.accept());
  assert.equal(await unloadWarns(), false);
  await at('work.0.position').fill('Flushed on pagehide');
  assert.equal(await unloadWarns(), true);
  await page.reload();
  await until(async () => (await saved()).work[0].position, 'Flushed on pagehide');

  await page.reload();
  await expand('work.0');
  await page.route('**/api/resume', failing);
  await at('work.0.position').fill('Will fail');
  await page.getByRole('alert').getByText('Save failed').waitFor();
  assert.equal(await unloadWarns(), true);
  await page.unroute('**/api/resume');
  await at('work.0.position').fill('Recovered');
  await allSaved();
  assert.equal(await unloadWarns(), false);
});

test('the editor works by keyboard alone, with focus kept on what moved', async () => {
  await open(two);
  const reach = async (id) => {
    for (let i = 0; i < 90; i++) {
      if (await focused() === id) return assert.notEqual(await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle), 'none', id);
      await page.keyboard.press('Tab');
    }
    assert.fail('Not reachable: ' + id);
  };
  await reach('work.0');
  await page.keyboard.press('Enter');
  await reach('work.0.highlights.2');
  await page.keyboard.press('Alt+ArrowUp');
  await page.keyboard.press('Alt+ArrowUp');
  assert.equal(await focused(), 'work.0.highlights.0');
  assert.equal(await bullet(1).inputValue(), 'Third bullet');
  await page.getByRole('status').getByText('Bullet 2 moved to position 1 of 3.').waitFor({ state: 'attached' });
  await page.keyboard.press('Alt+ArrowUp'); // Already first.
  assert.equal(await bullet(1).inputValue(), 'Third bullet');
  await reach('work.1.handle');
  await page.keyboard.press('Alt+ArrowUp');
  assert.equal(await focused(), 'work.0.handle');
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Move down' }).waitFor();
  await until(jobs, ['Globex', 'Acme Widgets']);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await until(async () => (await saved()).work.map((w) => w.name), ['Acme Widgets', 'Globex']);
  await until(focused, 'work.1');
  await page.keyboard.press('Shift+Tab');
  assert.equal(await focused(), 'work.1.handle');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.activeElement.closest('[role=menu]'));
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await until(async () => (await saved()).work.length, 1);
  await until(focused, 'work.0');
  await reach('work.add');
  await page.keyboard.press('Enter');
  assert.equal(await focused(), 'work.1.position');
});

test('Upload JSON discards pending edits and a late stale save never overwrites the import', async () => {
  await open(fixture);
  await expand('work.0');
  const puts = [];
  page.on('request', (r) => r.method() === 'PUT' && puts.push(r.postData()));
  let release;
  const released = new Promise((resolve) => { release = resolve; });
  await page.route('**/api/import-json', async (r) => { puts.length = 0; await released; await r.continue(); });
  await upload(json('r.json', { basics: { name: 'Imported' } }));
  // Typed under the dialog, as a save that has not started yet would be.
  await page.evaluate(() => { const f = document.getElementById('work.0.position'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(f, 'Stale edit'); f.dispatchEvent(new Event('input', { bubbles: true })); });
  await replaceDialog().getByRole('button', { name: 'Replace resume' }).click();
  await page.waitForFunction(() => document.querySelector('section[aria-label=Editor] > div').inert);
  release();
  await at('basics').getByText('Imported').waitFor();
  await page.waitForTimeout(700); // negative check: a stale debounced PUT would have fired by now
  assert.deepEqual(puts, []);
  assert.equal((await saved()).basics.name, 'Imported');
});

test('Import from text after a failed initial load makes the editor usable and saves', async () => {
  await seed(fixture);
  page = await browser.newPage();
  let broken = true;
  await page.route('**/api/resume', (r) => (broken && r.request().method() === 'GET' ? r.fulfill({ status: 500, json: { error: 'corrupt' } }) : r.continue()));
  await page.route('**/api/import-text', (r) => r.fulfill({ json: { resume: { basics: { name: 'After Fail' } } } }));
  await page.goto(base + '/#/resume');
  await page.getByRole('alert').getByText('could not be read').waitFor();
  await more('Import from text');
  await page.getByLabel('Paste your existing resume').fill('x');
  await page.getByRole('button', { name: 'Build resume' }).click();
  broken = false;
  await page.getByRole('button', { name: 'Replace master resume' }).click();
  await at('basics').getByText('After Fail').waitFor();
  await at('basics.summary').fill('Editable');
  await allSaved();
  assert.deepEqual((await saved()).basics, { name: 'After Fail', summary: 'Editable' });
});

test('imported resume with non-array keywords/highlights still renders', async () => {
  await open(fixture);
  await page.route('**/api/import-text', (r) => r.fulfill({ json: { resume: { basics: { name: 'Odd', profiles: 'nope' }, work: [{ name: 'W', highlights: 'one bullet' }, 'junk'], skills: [{ name: 'S', keywords: 'Go' }], projects: [{ keywords: 5 }], education: null } } }));
  await more('Import from text');
  await page.getByLabel('Paste your existing resume').fill('x');
  await page.getByRole('button', { name: 'Build resume' }).click();
  await page.getByRole('button', { name: 'Replace master resume' }).click();
  await at('basics').getByText('Odd').waitFor();
  await expand('skills.0', 'work.0', 'work.1', 'projects.0');
  assert.equal(await group('Skill group 1').getByLabel('Keywords').inputValue(), 'Go');
  assert.equal(await bullet(1).inputValue(), 'one bullet');
  assert.deepEqual((await saved()).skills[0].keywords, ['Go']);
});

test('Downloads flush pending edits before they start', async () => {
  await open(fixture);
  await expand('work.0');
  await at('work.0.position').fill('On screen');
  let dl = page.waitForEvent('download');
  await more('Download JSON');
  assert.equal((await dl).suggestedFilename(), 'resume.json');
  assert.equal((await saved()).work[0].position, 'On screen');
  await at('work.0.position').fill('On paper');
  dl = page.waitForEvent('download');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  await dl;
  assert.equal((await saved()).work[0].position, 'On paper');
  // Nothing is downloaded while the last edit cannot be saved.
  await page.route('**/api/resume', failing);
  let downloads = 0;
  page.on('download', () => downloads++);
  await at('work.0.position').fill('Lost');
  await page.getByRole('link', { name: 'Download PDF' }).click();
  await page.getByRole('alert').getByText('Save failed').waitFor();
  assert.equal(downloads, 0);
});

test('first launch preserves partial data, saves personal details once and stays dark', async () => {
  await seed({ basics: { name: '', profiles: [] }, work: fixture.work, meta: { template: 'modern' } });
  await visit('/', { colorScheme: 'light' });
  await page.getByRole('heading', { name: 'Start with your CV' }).waitFor();
  assert.equal(await editor().count(), 0);
  await page.getByRole('button', {name:'Start from scratch'}).click();
  await page.getByRole('button', {name:'Save personal details'}).click();
  assert.equal(await page.getByLabel('Full name').evaluate((e) => e.validity.valid), false);
  await page.getByLabel('Full name').fill('Ada Doe');
  await page.getByLabel('City').fill('Delhi');
  await page.getByLabel('Professional title').fill('Engineer');
  await page.getByRole('button', {name:'Save personal details'}).click();
  await editor().waitFor();
  assert.deepEqual((await saved()).work, fixture.work);
  assert.equal((await saved()).basics.location.city, 'Delhi');
  const stale = await api('/api/profile',{method:'POST',body:JSON.stringify({name:'Stale'})});
  assert.equal(stale.status,409);
  // Every start with a resume opens Today.
  await page.goto('about:blank');
  await page.goto(base + '/');
  await page.getByRole('heading', { name: 'Today', level: 1 }).waitFor();
  await page.getByRole('link', { name: 'Resume' }).click();
  await editor().waitFor();
  await at('basics').getByText('Ada Doe').waitFor();
  assert.equal(await page.getByText('Start with your CV').count(),0);
  assert.equal(await page.locator('html').evaluate(e => getComputedStyle(e).colorScheme),'dark');
  assert.match(await frame().locator('.page').evaluate(e=>getComputedStyle(e).backgroundImage),/rgb\(255, 255, 255\)/);
  assert.equal(await page.getByRole('button', {name:/light mode|dark mode/}).count(), 0);
});

test('CV import reads PDF and DOCX locally, previews before saving, and handles bad files', async () => {
  const { zipSync, strToU8 } = await import('fflate');
  await seed({});
  page = await browser.newPage();
  page.setDefaultTimeout(6000);
  const requests = [];
  await page.route('**/api/import-text', route => {
    requests.push(route.request().postDataJSON());
    return route.fulfill({ json: { resume: fixture } });
  });
  await page.goto(base);
  const chooseFile = async (name, buffer) => {
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', {name:'Import CV', exact:true}).click();
    await (await chooser).setFiles({name, mimeType:'application/octet-stream', buffer});
  };
  const found = page.getByLabel(/^Text found in/);
  const cancel = page.getByRole('button', {name:'Cancel'});
  const drop = (...names) => page.getByRole('group',{name:'Drop your CV'}).evaluate((zone, names) => {
    const dataTransfer = new DataTransfer();
    for (const name of names) dataTransfer.items.add(new File(['invalid'],name));
    zone.dispatchEvent(new DragEvent('drop',{dataTransfer,bubbles:true,cancelable:true}));
  }, names);
  await page.getByRole('heading', { name: 'Start with your CV' }).waitFor();
  await drop('damaged.pdf');
  await page.getByRole('alert').getByText('Choose a PDF or Word document (.docx).').waitFor();
  await cancel.click();
  await drop('a.pdf','b.pdf');
  await page.getByRole('alert').getByText('Choose one CV at a time.').waitFor();
  await cancel.click();
  const source = await browser.newPage();
  await source.setContent('<p>Avery Quill</p><p>Software engineer</p><a href="https://example.org/project">Project</a>');
  const pdf = await source.pdf();
  await source.close();
  await chooseFile('resume.pdf',pdf);
  await found.waitFor();
  assert.equal(requests.length,0);
  assert.match(await found.inputValue(), /Avery Quill/);
  assert.match(await found.inputValue(), /https:\/\/example.org\/project/);
  await page.getByRole('radio',{name:'Codex'}).check();
  await page.getByRole('button',{name:'Build resume'}).click();
  await page.frameLocator('iframe[title="Imported resume preview"]').getByText('Avery Quill').waitFor();
  assert.equal(requests[0].provider,'codex');
  assert.deepEqual(await saved(),{});
  await cancel.click();
  assert.deepEqual(await saved(),{});
  const xml = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:p><w:r><w:t>Avery Quill</w:t></w:r></w:p><w:p><w:r><w:t>Engineer</w:t></w:r></w:p></w:body></w:document>';
  await chooseFile('resume.docx',Buffer.from(zipSync({'word/document.xml':strToU8(xml)})));
  await page.getByRole('button',{name:'Build resume'}).click();
  await page.getByRole('button',{name:'Save master resume'}).waitFor();
  assert.equal(requests[1].text,'Avery Quill\nEngineer');
  await page.getByRole('button',{name:'Save master resume'}).click();
  await at('basics').getByText('Avery Quill').waitFor();
  const stale = await api('/api/import-json', { method:'POST', headers:{'if-none-match':'*'}, body:JSON.stringify({basics:{name:'Other'}}) });
  assert.equal(stale.status,412);
  assert.deepEqual(await saved(), fixture);
});

test('the preview counts and breaks pages exactly like the PDF', async () => {
  await open(fixture);
  const print = await browser.newPage();
  const pdfPages = (pdf) => Buffer.from(pdf).toString('latin1').match(/\/Type \/Page\b(?!s)/g).length;
  const counted = () => page.getByRole('region', { name: 'Preview' }).locator('p').first().innerText();
  const show = async (resume) => { await seed(resume); await page.reload(); await editor().waitFor(); await frame().getByText('Avery Quill').waitFor(); };
  const long = (n) => ({ ...fixture, work: Array.from({ length: n }, (_, i) => ({ ...fixture.work[0], name: 'Company ' + i, highlights: [...fixture.work[0].highlights, 'Wrote a longer line '.repeat(1 + i % 9)] })) });
  const seen = new Set();
  // The download itself, for one, two and three pages.
  for (const [n, text] of [[1, '1 page'], [14, '2 pages'], [26, '3 pages']]) {
    await show(long(n));
    const pages = pdfPages(await (await api('/api/export.pdf')).arrayBuffer());
    assert.equal(`${pages} page${pages > 1 ? 's' : ''}`, text);
    assert.ok((await counted()).startsWith(text), await counted());
    seen.add(pages);
  }
  assert.deepEqual([...seen], [1, 2, 3]);
  // A header that wraps, and projects that lack a description, technologies or bullets.
  const odd = (n) => ({ ...long(n), basics: { ...fixture.basics, name: 'Avery Quill ' + 'Montgomery-Featherstonehaugh '.repeat(3),
    profiles: Array.from({ length: 9 }, (_, i) => ({ network: 'Profile network number ' + i, url: 'https://example.com/' + i })) },
  projects: Array.from({ length: 9 }, (_, i) => ({ ...fixture.projects[0], name: 'Queue ' + i, ...i % 3 === 0 && { description: '' }, ...i % 3 === 1 && { keywords: [] }, ...i % 4 === 0 && { highlights: [] } })) });
  for (const n of [2, 4, 6, 14]) {
    await show(odd(n));
    await print.setContent(render(odd(n)));
    assert.equal(parseInt(await counted()), pdfPages(await print.pdf({ preferCSSPageSize: true })), `${n} roles with a long header`);
  }
  // Lines that fit the printed width and would wrap in a narrower box.
  const wide = { ...fixture, work: [{ ...fixture.work[0], highlights: Array.from({ length: 35 }, () => 'W'.repeat(52)) }] };
  await show(wide);
  await print.setContent(render(wide));
  assert.equal(pdfPages(await print.pdf({ preferCSSPageSize: true })), 1);
  assert.match(await counted(), /^1 page$/);
  // The editor shows the count for a long master, and asks for no cuts.
  await show(long(14));
  assert.equal(await page.getByText(/prints on \d/).count(), 0);
  // Around each page boundary, with the same print settings as the download.
  for (const n of [7, 8, 9, 10, 21, 22, 23, 24]) {
    await show(long(n));
    await print.setContent(render(long(n)));
    const pages = pdfPages(await print.pdf({ preferCSSPageSize: true }));
    assert.equal(parseInt(await counted()), pages, `${n} roles`);
    if (pages > 1) assert.match(await counted(), /^\d pages\. About \d+ lines? runs? past the first page\.$/);
  }
  await print.close();
});

test('typing keeps the preview in place, without reloading it', async () => {
  await open({ ...fixture, work: Array.from({ length: 16 }, () => fixture.work[0]) });
  await frame().locator('.job').nth(15).waitFor();
  const scroller = page.getByRole('region', { name: 'Preview' }).locator('.overflow-y-auto');
  await scroller.evaluate((e) => { e.scrollTop = 500; });
  await frame().locator('body').evaluate(() => { window.same = true; });
  await at('basics.summary').fill('Shorter.');
  await frame().getByText('Shorter.').waitFor();
  await allSaved();
  assert.equal(await scroller.evaluate((e) => e.scrollTop), 500);
  assert.equal(await frame().locator('body').evaluate(() => window.same), true);
  // A click on a printed line opens and focuses its field.
  await frame().locator('.job').nth(7).locator('li').nth(1).click();
  assert.equal(await focused(), 'work.7.highlights.1');
});

test('a bullet gets one quiet hint, tied to its field, and its text is never changed', async () => {
  await open(fixture);
  await expand('work.0');
  assert.equal(await group('Role 1').locator('[id$=".hint"]').count(), 1);
  assert.equal(await at('work.0.highlights.1.hint').innerText(), 'No result yet. What changed because of this?');
  assert.match(await bullet(2).getAttribute('aria-describedby'), /^work\.0\.highlights\.1\.hint /);
  await bullet(2).fill('Mentored four junior engineers, which cut review time by 30%');
  assert.equal(await group('Role 1').locator('[id$=".hint"]').count(), 0);
  await until(async () => (await saved()).work[0].highlights[1], 'Mentored four junior engineers, which cut review time by 30%');
});

test('New copy makes a separate resume, and its editor links back to the application', async () => {
  await open(fixture);
  await at('basics.summary').fill('Unsaved when copied');
  await more('New copy');
  await page.getByRole('dialog', { name: 'New copy' }).getByLabel('Name').fill('Platform');
  await page.getByRole('button', { name: 'Create copy' }).click();
  await page.waitForURL('**/#/resume/platform');
  await page.getByRole('heading', { name: 'Platform', level: 1 }).waitFor();
  await editor().waitFor();
  assert.equal(await at('basics.summary').inputValue(), 'Unsaved when copied');
  await at('basics.summary').fill('Only here');
  await allSaved();
  assert.equal((await saved()).basics.summary, 'Unsaved when copied');
  assert.equal((await (await api('/api/variants/platform')).json()).resume.basics.summary, 'Only here');
  assert.equal(await page.getByRole('link', { name: 'Download PDF' }).getAttribute('href'), '/api/variants/platform/export.pdf');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Download JSON' }).waitFor();
  assert.equal(await page.getByRole('menuitem', { name: /Import|Upload/ }).count(), 0);
  await page.keyboard.press('Escape');
  await page.getByRole('link', { name: 'Back to application' }).click();
  await page.waitForURL('**/#/applications/platform/resume');
  await page.goto(base + '/#/resume/nothing-here');
  await page.getByRole('heading', { name: 'Resume not found' }).waitFor();
});

test('the editor and imports keep 4.5:1 text contrast', async () => {
  const check = async (name) => {
    await page.waitForTimeout(250);
    const { checked, found } = await page.evaluate(lowContrast);
    assert.ok(checked > 8, name);
    assert.deepEqual(found, [], name);
  };
  await open(two);
  await expand('basics', 'skills.0', 'work.0');
  await check('editor');
  await choose('Engineer', 'Remove');
  await check('removed');
  await page.getByRole('button', { name: 'More actions' }).click();
  await check('menu');
  await page.getByRole('menuitem', { name: 'Import from text' }).click();
  await check('import');
  await page.getByRole('button', { name: 'Cancel' }).click();
  await more('New copy');
  await check('new copy');
  await page.context().setOffline(true);
  await page.close();
  await seed({});
  await visit('/');
  await page.getByRole('heading', { name: 'Start with your CV' }).waitFor();
  await check('first run');
});

test('at 375px the editor and preview take turns and nothing overflows', async () => {
  await open({ ...two, basics: { ...two.basics, summary: 'unbroken'.repeat(30) } }, { viewport: { width: 375, height: 812 } });
  const fits = (name) => page.evaluate(() => [...document.querySelectorAll('html, main, main *')].filter((e) => e.clientWidth && getComputedStyle(e).overflowX !== 'hidden' && e.scrollWidth > e.clientWidth + 1 && !e.closest('.sr-only, button')).map((e) => e.tagName + '.' + e.className))
    .then((wide) => assert.deepEqual(wide, [], name));
  const preview = page.getByRole('region', { name: 'Preview' });
  assert.equal(await preview.isVisible(), false);
  await fits('closed');
  await expand('basics', 'work.0');
  await fits('open');
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await preview.getByText('1 page', { exact: true }).waitFor();
  assert.equal(await editor().isVisible(), false);
  await until(async () => { const sheet = await page.locator('iframe[title="Resume preview"]').boundingBox(); return sheet.x >= 0 && sheet.x + sheet.width <= 375; }, true);
  await fits('preview');
  await frame().locator('.job li').first().click();
  assert.equal(await focused(), 'work.0.highlights.0');
  assert.equal(await preview.isVisible(), false);
  for (const name of ['Ask the builder', 'Download PDF']) assert.ok(await page.getByRole('link', { name }).isVisible());
});

test('Gmail setup, review, cancellation and explicit send with simulated Google account', async () => {
  const post = body => ({method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(body)});
  assert.equal((await api('/api/gmail/send', post({id:'invalid'}))).status, 403);
  const {slug} = await (await api('/api/variants', post({title:'Engineering', company:'Mail', resume:fixture}))).json();
  page = await browser.newPage({viewport:{width:390,height:844}, colorScheme:'dark'});
  page.setDefaultTimeout(5000);
  let email = '', sends = 0, reviews = 0;
  await page.route('**/api/gmail', route => route.fulfill({json:{configured:false,email}}));
  await page.route('**/api/gmail/**', async route => {
    const {id} = route.request().postDataJSON();
    const to = 'founder@example.org';
    if (route.request().url().endsWith('/preview')) {
      const {meta} = await (await api('/api/variants/' + slug)).json();
      assert.equal(meta.recipient, to);
      assert.equal(meta.outreach, 'Subject: Hello\n\nHi Ada,');
      return route.fulfill({json:{id:String(++reviews), from:email, to, subject:'Hello', text:'Hi Ada,', filename:'resume.pdf', pdf:'JVBERg==' }});
    }
    assert.equal(id,'2');
    sends++;
    return route.fulfill({json:{receipt:{to,at:new Date().toISOString()}}});
  });
  await page.goto(base + '/?gmail=1');
  assert.equal(page.url(), base + '/');
  assert.equal(await page.getByRole('dialog').count(), 0);
  const settings = page.getByRole('button',{name:'Gmail settings'});
  assert.equal(await settings.isVisible(), false);
  await page.goto(base + '/?resume=' + slug + '&gmail=1');
  assert.equal(page.url(), base + '/#/applications/' + slug);
  await page.getByRole('link',{name:'Outreach'}).click();
  const step = name => page.getByRole('button',{name,expanded:false}).click();
  await step(/^4\s*Send/);
  await page.getByText('Optional direct sending',{exact:true}).waitFor();
  assert.equal(await settings.isVisible(), false);
  assert.equal(await page.getByRole('button',{name:'Review and send with PDF'}).count(), 0);
  await page.getByText('Optional direct sending',{exact:true}).click();
  await settings.click();
  await page.getByRole('dialog',{name:'Gmail settings'}).getByText('Desktop client JSON').waitFor();
  await page.getByRole('dialog',{name:'Gmail settings'}).getByRole('button',{name:'Close'}).click();
  email = 'writer@example.org';
  await page.goto(base + '/?resume=' + slug);
  await page.getByRole('link',{name:'Outreach'}).click();
  await page.fill('#recipient','founder@example.org');
  await step(/The email/);
  await step(/^4\s*Send/);
  await page.getByLabel('Subject').fill('Hello');
  await page.getByRole('textbox',{name:'Message'}).fill('Hi Ada,');
  const review = page.getByRole('dialog',{name:'Review email'});
  await page.getByRole('button',{name:'Review and send with PDF'}).click();
  await review.waitFor();
  assert.match(await review.getByRole('link',{name:/View attachment, resume\.pdf/}).getAttribute('href'), /^blob:/);
  for (const shown of [email,'founder@example.org','Hello','Hi Ada,']) assert.ok((await review.innerText()).includes(shown), shown);
  await review.getByRole('button',{name:'Back to edit'}).click();
  await review.waitFor({state:'detached'});
  assert.equal(sends,0);
  await page.getByRole('button',{name:'Review and send with PDF'}).click();
  await review.getByRole('button',{name:'Send with Gmail'}).click();
  await page.waitForSelector('#receipt:not(:empty)');
  assert.equal(sends,1);
});

test('Confirm flagged claims before opening Gmail without OAuth, sending or a receipt', async () => {
  const body = JSON.stringify({title:'Engineer',company:'Compose',resume:fixture});
  const {slug} = await (await api('/api/variants',{method:'POST',body})).json();
  page = await browser.newPage();
  page.setDefaultTimeout(6000);
  await page.route('**/api/gmail', route => route.fulfill({json:{configured:false,email:''}}));
  const requests = [];
  await page.route('**/api/gmail/**', route => {
    requests.push(new URL(route.request().url()).pathname);
    return route.request().url().endsWith('/compose') ? route.continue() : route.abort();
  });
  await page.context().route('https://mail.google.com/**', route => route.fulfill({body:'Mock Gmail'}));
  await page.goto(base + '/?resume=' + slug);
  await page.getByRole('link',{name:'Outreach'}).click();
  const compose = page.getByRole('button',{name:'Open in Gmail'});
  await page.getByRole('button',{name:/^4\s*Send/}).click();
  await compose.click();
  await page.getByRole('alert').getByText(/recipient/).waitFor();
  assert.equal(await page.getByRole('button',{name:'Review and send with PDF'}).count(),0);
  const to = 'ada+work@example.org', su = 'A&B — AI?', text = 'Hi Ada,\n\nC++ & a link https://example.org/?a=b&bcc=ignore#test';
  await page.fill('#recipient',to);
  await page.getByRole('button',{name:/The email/,expanded:false}).click();
  await page.getByLabel('Subject').fill(su);
  await page.getByRole('textbox',{name:'Message'}).fill(text);
  const confirmButton = page.getByRole('button',{name:/^I can support this/});
  await confirmButton.first().waitFor();
  assert.match(await page.getByRole('group',{name:'Claims to check in message'}).innerText(),/This link is not in your resume or the posting/);
  // The server refuses the draft while any claim is open.
  assert.equal((await api('/api/gmail/compose',{method:'POST',headers:{'content-type':'application/json',origin:base},body:JSON.stringify({slug,recipient:to,outreach:`Subject: ${su}\n\n${text}`})})).status,409);
  for (let left = await confirmButton.count(); left; left--) {
    await confirmButton.first().click();
    await page.waitForFunction(n => document.querySelectorAll('[aria-label^="I can support this"]').length < n, left);
  }
  const popup = page.waitForEvent('popup');
  await compose.click();
  const gmail = await popup;
  await gmail.waitForURL('https://mail.google.com/**',{timeout:6000});
  assert.deepEqual(Object.fromEntries(new URL(gmail.url()).searchParams),{view:'cm',fs:'1',to,su,body:text});
  assert.deepEqual(requests,['/api/gmail/compose']);
  assert.equal((await (await api('/api/variants/'+slug)).json()).meta.lastSent,undefined);
  await gmail.close();
  const download = page.waitForEvent('download');
  await page.getByRole('link',{name:'Download resume PDF'}).click();
  assert.match((await download).url(),new RegExp('/'+slug+'/export.pdf$'));
});
