import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { read, write, importResume, HttpError } from './lib/store.js';
import { render } from './lib/render.js';
import { importText } from './lib/import.js';
import { toPdf } from './lib/pdf.js';

const MAX_BODY = 1_000_000;

const send = (res, status, type, body) => {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
};
const json = (res, status, obj) => send(res, status, 'application/json', JSON.stringify(obj));

async function body(req) {
  let size = 0;
  const chunks = [];
  for await (const c of req) {
    if ((size += c.length) > MAX_BODY) throw new HttpError(413, 'Body too large');
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
  catch { throw new HttpError(400, 'Body is not valid JSON'); }
}

const STATIC = { '/app.js': 'text/javascript; charset=utf-8', '/style.css': 'text/css; charset=utf-8' };

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const server = createServer(async (req, res) => {
  try {
    if (!LOCAL.test(req.headers.host ?? "")) throw new HttpError(403, "Forbidden host");
    let pathname;
    try { pathname = new URL(req.url, "http://x").pathname; } catch { throw new HttpError(400, "Malformed URL"); }
    if (pathname === '/api/resume' && req.method === 'GET') return json(res, 200, read());
    if (pathname === '/api/resume' && req.method === 'PUT') {
      write(await body(req));
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/import-text' && req.method === 'POST') return json(res, 200, { resume: await importText((await body(req))?.text) });
    if (pathname === '/api/export.pdf' && req.method === 'GET') {
      const r = read();
      const slug = String(r.basics?.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      const pdf = await toPdf(render(r));
      res.setHeader('content-disposition', `attachment; filename="${slug || 'resume'}.pdf"`);
      return send(res, 200, 'application/pdf', pdf);
    }
    if (pathname === '/api/export.json' && req.method === 'GET') {
      res.setHeader('content-disposition', 'attachment; filename="resume.json"');
      return send(res, 200, 'application/json', JSON.stringify(read(), null, 2));
    }
    if (pathname === '/api/import-json' && req.method === 'POST') {
      importResume(await body(req));
      return json(res, 200, { ok: true });
    }
    if (pathname === '/preview' && req.method === 'GET') return send(res, 200, 'text/html; charset=utf-8', render(read()));
    if (pathname === '/' && req.method === 'GET')
      return send(res, 200, 'text/html; charset=utf-8', readFileSync(new URL('./public/index.html', import.meta.url)));
    if (Object.hasOwn(STATIC, pathname) && req.method === 'GET')
      return send(res, 200, STATIC[pathname], readFileSync(new URL(`./public${pathname}`, import.meta.url)));
    json(res, 404, { error: 'Not found' });
  } catch (e) {
    const known = e instanceof HttpError;
    if (!known) console.error(e);
    json(res, known ? e.status : 500, { error: known ? e.message : "Internal error" });
  }
});

server.listen(process.env.PORT ?? 3000, '127.0.0.1', () =>
  console.log(`jobseek listening on http://127.0.0.1:${server.address().port}`));
