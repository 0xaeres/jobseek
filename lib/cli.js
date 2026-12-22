import { HttpError } from './store.js';
import { accessSync, constants, globSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';

export function cli(name, env = process.env) {
  const override = env[name.toUpperCase() + '_BIN'];
  const path = (env.PATH || '').split(':').filter(Boolean);
  const home = env.HOME || homedir();
  const dirs = [...path, join(home, '.local/bin'), '/opt/homebrew/bin', '/usr/local/bin'];
  const newest = globSync('v*/bin', { cwd: join(home, '.nvm/versions/node') })
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).at(-1);
  if (newest) dirs.push(join(home, '.nvm/versions/node', newest));
  const bin = override || dirs.map(dir => join(dir, name)).find(file => {
    try {
      accessSync(file, constants.X_OK);
      return statSync(file).isFile();
    } catch { return false; }
  });
  if (!bin) throw new HttpError(502, 'Cannot find ' + name + '. Check your CLI installation.');
  const command = bin.includes('/') ? resolve(bin) : bin;
  if (command.includes('/')) path.unshift(dirname(command));
  return { bin: command, env: { ...env, PATH: [...new Set(path)].join(':') } };
}
