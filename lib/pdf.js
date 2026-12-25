const TIMEOUT = 30_000;

// A page that runs no script and reaches no network. With `wait` the browser closes after that long, which fails whatever still runs in it.
async function offline(use, wait) {
  // Loaded for the first PDF. It takes about 70 MB that most sessions never need.
  const { chromium } = await import('playwright');
  const start = Date.now(), browser = await chromium.launch({ timeout: wait ?? TIMEOUT });
  const timer = wait && setTimeout(() => browser.close().catch(() => {}), Math.max(1, start + wait - Date.now()));
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route((u) => !/^(data|about):/.test(u.protocol), (r) => r.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT);
    return await use(page);
  } finally { clearTimeout(timer); await browser.close(); }
}

export const toPdf = html => offline(async page => {
  await page.setContent(html);
  return page.pdf({ preferCSSPageSize: true });
});

// A4 less the margins of lib/render.js is 704 by 1047 pixels, and a line of body text is about 15.5.
// Returns how many lines run past page one. 0 also means it could not be measured, so a draft never waits on this.
export async function linesOver(html, wait = 10_000) {
  try {
    const tall = await offline(async page => {
      await page.emulateMedia({ media: 'print' });
      await page.setViewportSize({ width: 704, height: 1047 });
      await page.setContent(html);
      return page.evaluate(() => document.querySelector('.page').getBoundingClientRect().height);
    }, wait);
    return tall > 1047 ? Math.max(1, Math.round((tall - 1047) / 15.5)) : 0;
  } catch { return 0; }
}
