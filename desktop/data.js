import fs from 'node:fs';
import { homedir } from 'node:os';
import { join, relative } from 'node:path';

// A downloaded app carries its own PDF browser. Playwright reads this once, when it is first imported.
if (fs.existsSync(new URL('../node_modules/playwright-core/.local-browsers', import.meta.url))) process.env.PLAYWRIGHT_BROWSERS_PATH = '0';

export const dataDir = process.env.JOBSEEK_DATA || join(homedir(), 'Library/Application Support/Jobseek');

export function seedData(source, target) {
  if (fs.existsSync(join(target, 'resume.json')) || !fs.existsSync(source)) return;
  const entries = fs.readdirSync(source, { recursive: true, withFileTypes: true });
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  const work = fs.mkdtempSync(join(target, '.seed-'));
  const staged = join(work, 'file');
  function publish(path) {
    const destination = join(target, path);
    if (fs.existsSync(destination)) return;
    fs.copyFileSync(join(source, path), staged);
    // Link the finished copy atomically without replacing a concurrent save.
    try { fs.linkSync(staged, destination); }
    catch (error) { if (error.code !== 'EEXIST') throw error; }
    fs.unlinkSync(staged);
  }
  try {
    for (const entry of entries) {
      const path = relative(source, join(entry.parentPath, entry.name));
      if (entry.isDirectory()) fs.mkdirSync(join(target, path), { recursive: true });
      else if (!entry.isFile()) throw new Error(`Cannot copy non-regular file: ${path}`);
      else if (path !== 'resume.json') publish(path);
    }
    if (fs.existsSync(join(source, 'resume.json'))) publish('resume.json');
  } finally {
    fs.rmSync(work, { recursive: true, force: true });
  }
}
