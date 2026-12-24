import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FAKE } from './fake-helper.js';

const stub = new URL('./stub-network.js', import.meta.url).href;
const root = fileURLToPath(new URL('..', import.meta.url));

export const resume = JSON.parse(readFileSync(new URL('./resume.json', import.meta.url), 'utf8'));
resume.work[0].highlights.push('Added latency telemetry to every service');

// A server with fixture data, stubbed boards and YC, and two fake assistants whose mode a test can change.
export async function workspace(t, browser, { prefs = {}, env = {}, page: options = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'jobseek-workspace-'));
  const data = join(dir, 'data');
  mkdirSync(data);
  writeFileSync(join(data, 'resume.json'), JSON.stringify(resume));
  writeFileSync(join(data, 'preferences.json'), JSON.stringify({ roleFamilies: ['applied AI', 'backend'], locations: ['Bengaluru'],
    workplace: 'any', employerType: 'balanced', preferYC: true, preferRecentlyFunded: true, fundingWindowDays: 180, excludedCompanies: [],
    roles: '', boards: ['sarvam', 'atlan', 'ema', 'kong', 'harvey'].map(b => 'ashby:' + b), chosen: true, ...prefs }));
  const assistant = (name, mode, reply) => {
    writeFileSync(join(dir, name + '-mode'), mode);
    if (reply) writeFileSync(join(dir, 'reply.json'), JSON.stringify(reply));
  };
  for (const name of ['claude', 'codex']) {
    assistant(name, 'reply');
    writeFileSync(join(dir, name), `#!/bin/sh\nFAKE_CLAUDE_MODE=$(cat "${dir}/${name}-mode") FAKE_CLAUDE_DIR="${dir}" exec "${process.execPath}" "${FAKE}" "$@"\n`, { mode: 0o755 });
  }
  const server = spawn(process.execPath, ['--import', stub, 'server.js'], { cwd: root, stdio: ['ignore', 'pipe', 'inherit'],
    env: { ...process.env, PORT: '0', JOBSEEK_DATA: data, CLAUDE_BIN: join(dir, 'claude'), CODEX_BIN: join(dir, 'codex'), ...env } });
  const base = String((await once(server.stdout, 'data'))[0]).trim().split(' ').pop();
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, ...options });
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  t.after(async () => {
    // A reply still being changed by a test when it ends is not a failure.
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await context.close();
    server.kill();
    await once(server, 'exit');
    rmSync(dir, { recursive: true });
  });
  const api = async (path, body, method = 'POST') => (await fetch(base + path, body && { method,
    headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })).json();
  return { base, page, api, assistant, errors, dir };
}

// Runs in the page. Returns visible text whose computed colour is under 4.5:1 against what is painted behind it.
export function lowContrast() {
  const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true });
  const over = (layers) => {
    context.clearRect(0, 0, 1, 1);
    for (const layer of layers) { context.fillStyle = layer; context.fillRect(0, 0, 1, 1); }
    return [...context.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const luminance = rgb => rgb.map(v => v / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
    .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i], 0);
  const found = [];
  let checked = 0;
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) {
    const element = walker.currentNode.parentElement;
    if (!walker.currentNode.data.trim() || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
        element.closest('script, style, option, :disabled, .sr-only, .mirror')) continue;
    const layers = [];
    for (let e = element; e; e = e.parentElement) layers.unshift(getComputedStyle(e).backgroundColor);
    const back = over(['white', ...layers]), front = over(['white', ...layers, getComputedStyle(element).color]);
    const [light, dark] = [luminance(back), luminance(front)].sort((a, b) => b - a);
    const ratio = (light + 0.05) / (dark + 0.05);
    checked++;
    if (ratio < 4.5) found.push(`${walker.currentNode.data.trim().slice(0, 40)} ${ratio.toFixed(2)}`);
  }
  return { checked, found };
}
