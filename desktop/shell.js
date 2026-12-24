import { stopProviders } from '../lib/claude.js';
import { once } from 'node:events';
import { server } from '../server.js';

export async function start({ app, dialog, BrowserWindow, shell }, port = 43127) {
  if (!app.requestSingleInstanceLock()) return app.quit();
  await app.whenReady();
  try {
    await once(server.listen(port, '127.0.0.1'), 'listening');
  } catch (error) {
    dialog.showErrorBox('Jobseek could not start', error.code === 'EADDRINUSE'
      ? `Port ${port} is already in use. Close the other app and try again.` : error.message);
    return app.quit();
  }
  app.once('will-quit', () => {
    server.close();
    stopProviders();
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  const window = new BrowserWindow({
    width: 1360, height: 880, minWidth: 420, minHeight: 560,
    // Shown until the page paints, so the window never flashes white.
    backgroundColor: '#0d1020',
    // The colour field fills the whole window on a Mac. The page leaves room for the window buttons.
    ...process.platform === 'darwin' && { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 32, y: 32 } },
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true }
  });
  function focus() {
    if (window.isMinimized()) window.restore();
    window.focus();
  }
  app.on('second-instance', focus);
  window.once('closed', () => {
    app.off('second-instance', focus);
    app.quit();
  });

  window.webContents.on('will-prevent-unload', event => {
    const choice = dialog.showMessageBoxSync(window, {
      type: 'warning', message: 'Quit Jobseek without saving your changes?',
      buttons: ['Keep Editing', 'Quit Without Saving'], defaultId: 0, cancelId: 0
    });
    // Electron treats preventDefault here as permission to ignore the page's veto.
    if (choice === 1) event.preventDefault();
  });
  guard(window.webContents, origin, shell, dialog);
  let quitting = false;
  app.once('before-quit', () => { quitting = true; });
  try { await window.loadURL(origin); }
  catch (error) {
    // Quitting during startup cancels the load, which is not a failure to report.
    if (!quitting && !window.isDestroyed()) throw error;
  }
}

function guard(contents, origin, shell, dialog) {
  const external = url => {
    if (URL.parse(url)?.protocol === 'https:') {
      shell.openExternal(url).catch(error => dialog.showErrorBox('Cannot open link', error.message));
    }
  };
  contents.on('will-navigate', event => {
    if (URL.parse(event.url)?.origin === origin) return;
    event.preventDefault();
    external(event.url);
  });
  contents.on('will-frame-navigate', event => {
    if (event.isMainFrame || event.url === 'about:srcdoc' || event.url === 'about:blank') return;
    if (URL.parse(event.url)?.origin !== origin) event.preventDefault();
  });
  contents.on('will-redirect', event => {
    if (URL.parse(event.url)?.origin !== origin) event.preventDefault();
  });
  contents.setWindowOpenHandler(({ url }) => {
    // The Gmail review opens its local PDF attachment in a separate window.
    if (url.startsWith('blob:') && URL.parse(url)?.origin === origin) return { action: 'allow' };
    external(url);
    return { action: 'deny' };
  });
  contents.on('did-create-window', child => guard(child.webContents, origin, shell, dialog));
}
