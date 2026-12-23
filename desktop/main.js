import { app, BrowserWindow, dialog, nativeTheme, shell } from 'electron';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dataDir } from './data.js';
import { start } from './shell.js';

async function launch() {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  app.setPath('userData', dataDir);
  process.env.JOBSEEK_DATA = dataDir;
  // Jobseek is dark only, so its title bar and dialogs are too.
  nativeTheme.themeSource = 'dark';
  // The installed app has its own icon. A development run would show Electron's.
  if (!app.isPackaged) app.whenReady().then(() => app.dock?.setIcon(fileURLToPath(new URL('./icon.png', import.meta.url))));
  await start({ app, BrowserWindow, dialog, shell });
}

launch().catch(error => {
  dialog.showErrorBox('Jobseek could not start', error.message);
  app.quit();
});
