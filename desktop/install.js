import childProcess from 'node:child_process';
import { packager } from '@electron/packager';
import fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dataDir, seedData } from './data.js';

export async function packageApp(dir, out, pack = packager) {
  const [build] = await pack({
    dir, out, name: 'Jobseek', appVersion: '1.0.0', platform: 'darwin', arch: 'arm64',
    icon: fileURLToPath(new URL('./icon.icns', import.meta.url)),
    asar: false, prune: true,
    ignore: /^\/(?!(desktop|lib|public|node_modules)(\/|$)|server\.js$|package\.json$|LICENSE\.md$)/
  });
  const bundle = join(build, 'Jobseek.app');
  for (const name of ['playwright', 'playwright-core']) {
    fs.accessSync(join(bundle, 'Contents/Resources/app/node_modules', name, 'package.json'));
  }
  return bundle;
}

function requireStopped() {
  const { status } = childProcess.spawnSync('/usr/bin/pgrep', ['-x', 'Jobseek']);
  if (status === 0) throw new Error('Quit Jobseek before installing the update.');
  if (status !== 1) throw new Error('Could not check whether Jobseek is running. Installation canceled.');
}

export async function installApp(applications, prepare) {
  requireStopped();
  const target = join(applications, 'Jobseek.app');
  fs.mkdirSync(applications, { recursive: true });
  const work = fs.mkdtempSync(join(applications, '.jobseek-'));
  let installed = false;
  const previous = join(work, 'previous.app');
  try {
    const bundle = await prepare(work);
    requireStopped();
    if (fs.existsSync(target)) fs.renameSync(target, previous);
    try {
      fs.renameSync(bundle, target);
      installed = true;
    } catch (error) {
      if (fs.existsSync(previous)) fs.renameSync(previous, target);
      throw error;
    }
  } finally {
    if (installed || !fs.existsSync(previous)) fs.rmSync(work, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await installApp(join(homedir(), 'Applications'), async work => {
    const bundle = await packageApp(process.cwd(), work);
    seedData('data', dataDir);
    return bundle;
  });
}
