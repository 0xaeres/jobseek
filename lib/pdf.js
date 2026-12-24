const TIMEOUT = 30_000;

export async function toPdf(html) {
  // Loaded for the first PDF. It takes about 70 MB that most sessions never need.
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ javaScriptEnabled: false });
    await context.route((u) => !/^(data|about):/.test(u.protocol), (r) => r.abort());
    const page = await context.newPage();
    page.setDefaultTimeout(TIMEOUT);
    await page.setContent(html);
    return await page.pdf({ preferCSSPageSize: true });
  } finally { await browser.close(); }
}
