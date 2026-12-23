import childProcess from 'node:child_process';
import { installApp, packageApp } from '../desktop/install.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs, { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:http';
import { once, EventEmitter } from 'node:events';
import { openInGmail } from '../ui/gmail.js';
import { FAKE, withFake } from '../fixtures/fake-helper.js';
import { askBuilder, askClaude } from '../lib/claude.js';
import { cli } from '../lib/cli.js';
import { start } from '../desktop/shell.js';
import { seedData } from '../desktop/data.js';

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), 'jobseek-desktop-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('minimal GUI PATH finds a local CLI and its Node runtime', async t => {
  const home = temporary(t);
  const bin = join(home, '.local/bin');
  mkdirSync(bin, { recursive: true });
  copyFileSync(FAKE, join(bin, 'claude'));
  chmodSync(join(bin, 'claude'), 0o755);
  symlinkSync(process.execPath, join(bin, 'node'));
  const original = process.env;
  process.env = { ...original, HOME: home, PATH: '/usr/bin:/bin', CLAUDE_BIN: '',
    FAKE_CLAUDE_MODE: 'ok', FAKE_CLAUDE_DIR: home };
  try {
    assert.equal(cli('claude').bin, join(bin, 'claude'));
    const result = await askClaude({ prompt: 'test', schema: {} });
    assert.equal(result.basics.name, 'Ada');
  } finally { process.env = original; }
});

test('no CLI installed reports the missing binary', t => {
  assert.throws(() => cli('missing-jobseek-cli', { HOME: temporary(t), PATH: '' }), /Cannot find missing-jobseek-cli/);
});

test('newest NVM version wins when PATH has no CLI', t => {
  const home = temporary(t);
  for (const version of ['v24.9.0', 'v24.10.0']) {
    const dir = join(home, '.nvm/versions/node', version, 'bin');
    mkdirSync(dir, { recursive: true });
    symlinkSync(process.execPath, join(dir, 'fake-provider'));
  }
  const env = { HOME: home, PATH: '/usr/bin:/bin' };
  assert.equal(cli('fake-provider', env).bin, join(home, '.nvm/versions/node/v24.10.0/bin/fake-provider'));
});

test('second launch quits before starting another server', async () => {
  let quit = false;
  await start({ app: { requestSingleInstanceLock: () => false, quit: () => { quit = true; } } });
  assert.ok(quit);
});

test('port in use shows a dialog and quits', async t => {
  const busy = createServer().listen(0, '127.0.0.1');
  t.after(() => busy.close());
  await once(busy, 'listening');
  const { port } = busy.address();
  const app = new EventEmitter();
  let message, quit;
  app.requestSingleInstanceLock = () => true;
  app.whenReady = async () => {};
  app.quit = () => { quit = true; };
  await start({ app, dialog: { showErrorBox: (_, text) => { message = text; } } }, port);
  assert.match(message, new RegExp(port + '.*in use'));
  assert.ok(quit);
});

async function launch(t, dialog) {
  const app = new EventEmitter();
  app.requestSingleInstanceLock = () => true;
  app.whenReady = async () => {};
  t.after(() => app.emit('will-quit'));
  const contents = new EventEmitter();
  let popup, origin, preferences;
  contents.setWindowOpenHandler = handler => { popup = handler; };
  let window;
  class BrowserWindow extends EventEmitter {
    webContents = contents;
    constructor(options) { super(); window = this; preferences = options.webPreferences; }
    loadURL(url) { origin = url; }
  }
  const opened = [];
  await start({ app, dialog, BrowserWindow, shell: { openExternal: async url => opened.push(url) } }, 0);
  return { app, window, contents, origin, popup, preferences, opened };
}

test('keep editing preserves pending saves until will-quit', async t => {
  const dir = temporary(t);
  const original = process.env;
  process.env = { ...original, JOBSEEK_DATA: dir };
  t.after(() => { process.env = original; });
  let choice = 0, prompt;
  const { app, contents, origin } = await launch(t, {
    showMessageBoxSync(_, options) { prompt = options; return choice; }
  });
  app.emit('before-quit');
  contents.emit('will-prevent-unload', { preventDefault: assert.fail });
  assert.deepEqual(prompt.buttons, ['Keep Editing', 'Quit Without Saving']);
  assert.equal(prompt.defaultId, 0);
  assert.equal(prompt.cancelId, 0);
  const response = await fetch(origin + '/api/resume', {
    method: 'PUT', headers: { origin, 'content-type': 'application/json' },
    body: JSON.stringify({ basics: { name: 'Edited' } })
  });
  assert.ok(response.ok);
  assert.equal(JSON.parse(readFileSync(join(dir, 'resume.json'))).basics.name, 'Edited');
  choice = 1;
  let discarded = false;
  contents.emit('will-prevent-unload', { preventDefault() { discarded = true; } });
  assert.ok(discarded);
  app.emit('will-quit');
  await assert.rejects(fetch(origin + '/api/resume'));
});

test('foreign navigation is blocked and only HTTPS opens externally', async t => {
  const { contents, origin, popup, preferences, opened } = await launch(t);
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.deepEqual(preferences, { contextIsolation: true, nodeIntegration: false, sandbox: true });
  const external = 'https://example.org/job';
  for (const url of [external, 'http://127.0.0.1:1', 'file:///etc/passwd', 'javascript:alert(1)', 'about:blank']) {
    let blocked = false;
    contents.emit('will-navigate', { url, preventDefault() { blocked = true; } });
    assert.ok(blocked);
    assert.equal(popup({ url }).action, 'deny');
  }
  contents.emit('will-navigate', { url: origin + '/preview', preventDefault: assert.fail });
  let framed = false;
  contents.emit('will-frame-navigate', { url: external, isMainFrame: false, preventDefault() { framed = true; } });
  assert.ok(framed);
  let redirected = false;
  contents.emit('will-redirect', { url: external, preventDefault() { redirected = true; } });
  assert.ok(redirected);
  assert.deepEqual(opened, [external, external]);
  assert.equal(popup({ url: 'blob:https://example.org/id' }).action, 'deny');
  assert.equal(popup({ url: 'blob:' + origin + '/attachment' }).action, 'allow');
});

test('target data already present survives reinstall', t => {
  const root = temporary(t);
  const source = join(root, 'source'), target = join(root, 'target');
  mkdirSync(source);
  writeFileSync(join(source, 'resume.json'), 'original');
  seedData(source, target);
  assert.equal(readFileSync(join(target, 'resume.json'), 'utf8'), 'original');
  writeFileSync(join(target, 'resume.json'), 'edited');
  seedData(source, target);
  assert.equal(readFileSync(join(target, 'resume.json'), 'utf8'), 'edited');
  assert.equal(readFileSync(join(source, 'resume.json'), 'utf8'), 'original');
});

test('Electron compose saves before opening only the final Gmail URL', async () => {
  const events = [];
  const url = 'https://mail.google.com/mail/';
  const prepare = async () => { events.push('saved', '/api/gmail/compose'); return url; };
  await openInGmail(prepare, { agent: 'Electron/45.8.2', open: link => { events.push(link); } });
  assert.deepEqual(events, ['saved', '/api/gmail/compose', url]);
});

test('Browser compose opens its tab first and closes it when the draft is refused', async () => {
  const events = [];
  const tab = { opener: {}, close: () => events.push('closed'), location: { replace: link => events.push(link) } };
  const open = link => { events.push(link); return tab; };
  await openInGmail(async () => { events.push('saved'); return 'https://mail.google.com/mail/'; }, { agent: 'Chrome', open });
  assert.deepEqual(events.splice(0), ['about:blank', 'saved', 'https://mail.google.com/mail/']);
  assert.equal(tab.opener, null);
  await assert.rejects(openInGmail(async () => { throw new Error('flagged'); }, { agent: 'Chrome', open }), /flagged/);
  assert.deepEqual(events, ['about:blank', 'closed']);
  await assert.rejects(openInGmail(assert.fail, { agent: 'Chrome', open: () => null }), /pop-ups/);
});

function openAttachment(contents) {
  const child = new EventEmitter();
  child.setWindowOpenHandler = handler => { child.popup = handler; };
  contents.emit('did-create-window', { webContents: child });
  return child;
}

test('attachment windows block foreign navigation and popups', async t => {
  const { contents } = await launch(t);
  const child = openAttachment(contents);
  let blocked = false;
  child.emit('will-navigate', { url: 'file:///private', preventDefault() { blocked = true; } });
  assert.ok(blocked);
  assert.equal(child.popup({ url: 'javascript:alert(1)' }).action, 'deny');
});

test('main window closure quits with attachments open and ignores relaunch', async t => {
  const { app, window, contents } = await launch(t);
  openAttachment(contents);
  let quit = false;
  app.quit = () => { quit = true; };
  window.emit('close');
  assert.equal(quit, false);
  window.emit('closed');
  assert.ok(quit);
  app.emit('second-instance');
});

test('will-quit stops both active providers', async t => {
  const { app } = await launch(t);
  await withFake('ok', async () => {
    const original = process.env;
    process.env = { ...original, CODEX_BIN: original.CLAUDE_BIN };
    try {
      const pending = Promise.allSettled(['claude', 'codex'].map(name => askBuilder(name, 'test', {})));
      app.emit('will-quit');
      assert.deepEqual((await pending).map(result => result.status), ['rejected', 'rejected']);
    } finally { process.env = original; }
  });
});

test('interrupted seed publishes resume last and retries without overwriting applications', t => {
  const root = temporary(t);
  const source = join(root, 'source'), target = join(root, 'target');
  mkdirSync(source);
  mkdirSync(target);
  writeFileSync(join(source, 'resume.json'), 'resume');
  writeFileSync(join(source, 'saved.json'), 'original');
  writeFileSync(join(target, 'saved.json'), 'edited');
  mkdirSync(join(source, 'variants'));
  writeFileSync(join(source, 'variants/job.json'), 'application');
  writeFileSync(join(target, 'variants'), 'obstruction');
  assert.throws(() => seedData(source, target));
  assert.equal(existsSync(join(target, 'resume.json')), false);
  rmSync(join(target, 'variants'));
  seedData(source, target);
  assert.equal(readFileSync(join(target, 'variants/job.json'), 'utf8'), 'application');
  assert.equal(readFileSync(join(target, 'saved.json'), 'utf8'), 'edited');
  assert.equal(readFileSync(join(target, 'resume.json'), 'utf8'), 'resume');
  writeFileSync(join(target, 'variants/job.json'), 'changed');
  assert.equal(readFileSync(join(source, 'variants/job.json'), 'utf8'), 'application');
});

test('failed file copy leaves no partial destination', t => {
  const root = temporary(t);
  const source = join(root, 'source'), target = join(root, 'target');
  mkdirSync(source);
  writeFileSync(join(source, 'resume.json'), 'complete');
  t.mock.method(fs, 'copyFileSync', (_, path) => {
    writeFileSync(path, 'partial');
    throw new Error('disk full');
  });
  assert.throws(() => seedData(source, target), /disk full/);
  assert.equal(existsSync(join(target, 'resume.json')), false);
});

test('packageApp requires both Playwright packages in the bundle', async t => {
  const root = temporary(t);
  const bundle = join(root, 'Jobseek.app');
  let options;
  const fakePackager = async given => { options = given; return [root]; };
  const pack = () => packageApp(join(root, 'empty'), root, fakePackager);
  for (const name of ['playwright', 'playwright-core']) {
    await assert.rejects(pack(), error => error.path?.endsWith('/' + name + '/package.json'));
    const dir = join(bundle, 'Contents/Resources/app/node_modules', name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), '{}');
  }
  assert.equal(await pack(), bundle);
  assert.equal(readFileSync(options.icon).subarray(0, 4).toString(), 'icns');
});

function buildBundle(work, version = 'new') {
  const bundle = join(work, 'Jobseek.app');
  mkdirSync(bundle);
  writeFileSync(join(bundle, 'version'), version);
  return bundle;
}

for (const replacing of [false, true]) {
  test(replacing ? 'replacement removes backup' : 'first install removes staging folder', async t => {
    const apps = applications(t);
    const target = join(apps, 'Jobseek.app');
    if (replacing) buildBundle(apps, 'old');
    await installApp(apps, buildBundle);
    assert.deepEqual(fs.readdirSync(apps), ['Jobseek.app']);
    assert.equal(readFileSync(join(target, 'version'), 'utf8'), 'new');
  });
}

test('failed replacement restores previous app', async t => {
  const apps = applications(t);
  const target = buildBundle(apps, 'old');
  await assert.rejects(installApp(apps, work => join(work, 'missing.app')), { code: 'ENOENT' });
  assert.equal(readFileSync(join(target, 'version'), 'utf8'), 'old');
  assert.deepEqual(fs.readdirSync(apps), ['Jobseek.app']);
});

test('failed rollback retains the only working copy', async t => {
  const apps = applications(t);
  const target = buildBundle(apps, 'old');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (to === target) {
      mkdirSync(target, { recursive: true });
      throw new Error('rename failed');
    }
    rename(from, to);
  });
  await assert.rejects(installApp(apps, buildBundle), /rename failed/);
  const work = fs.readdirSync(apps).find(name => name.startsWith('.jobseek-'));
  assert.ok(work);
  assert.equal(readFileSync(join(apps, work, 'previous.app/version'), 'utf8'), 'old');
});

function applications(t, status = 1) {
  t.mock.method(childProcess, 'spawnSync', (command, args) => {
    assert.equal(command, '/usr/bin/pgrep');
    assert.deepEqual(args, ['-x', 'Jobseek']);
    return { status };
  });
  return temporary(t);
}

test('running Jobseek blocks packaging', async t => {
  const apps = applications(t, 0);
  await assert.rejects(installApp(apps, assert.fail), /Quit Jobseek/);
  assert.deepEqual(fs.readdirSync(apps), []);
});

test('quitting during startup is not a failure, a real load error is', async t => {
  async function open(quitFirst) {
    const app = new EventEmitter();
    app.requestSingleInstanceLock = () => true;
    app.whenReady = async () => {};
    t.after(() => app.emit('will-quit'));
    class BrowserWindow extends EventEmitter {
      webContents = Object.assign(new EventEmitter(), { setWindowOpenHandler() {} });
      isDestroyed() { return false; }
      async loadURL() {
        if (quitFirst) app.emit('before-quit');
        throw new Error('ERR_FAILED');
      }
    }
    try { await start({ app, dialog: {}, BrowserWindow, shell: {} }, 0); }
    finally {
      app.emit('will-quit');
    }
  }
  await open(true);
  await assert.rejects(open(false), /ERR_FAILED/);
});
