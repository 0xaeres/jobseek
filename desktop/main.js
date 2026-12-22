import { app, BrowserWindow, dialog, shell } from 'electron';
import { mkdirSync } from 'node:fs';
import { dataDir } from './data.js';
import { start } from './shell.js';

async function launch() {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  app.setPath('userData', dataDir);
  process.env.JOBSEEK_DATA = dataDir;
  await start({ app, BrowserWindow, dialog, shell });
}

launch().catch(error => {
  dialog.showErrorBox('Jobseek could not start', error.message);
  app.quit();
});
