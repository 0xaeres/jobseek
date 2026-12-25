import { gmailConnection } from './lib/gmail.js';
import { insights, studyPlan } from './lib/insights.js';
import { delivery, gmailCompose, noContact, writeOutreach } from './lib/outreach.js';
import { research } from './lib/research.js';
import { build } from './lib/builder.js';
import { readNow } from './lib/yc.js';
import { assessListing, getListing, listings, updateListing } from './lib/listings.js';
import { checkResume, contentHash, createProfile, deleteProfile, linkedSlugs, makeResume, openProfile, preferences, resumeOf, matches, savePreferences, search, splitProfile, storedJobs, unlinkResume, withResumes } from './lib/jobs.js';
import { runDiscovery, leads } from './lib/discover.js';
import { renderLetter } from './lib/render.js';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { aboutMe, read, write, validate, importResume, HttpError } from './lib/store.js';
import { render } from './lib/render.js';
import { importText } from './lib/import.js';
import { toPdf } from './lib/pdf.js';
import * as variants from './lib/variants.js';

const gmail = gmailConnection();
const mail = delivery(gmail);
const MAX_BODY = 1_000_000;

const send = (res, status, type, body) => {
  res.writeHead(status, { 'content-type': type });
  res.end(body);
};
const json = (res, status, obj) => send(res, status, 'application/json', JSON.stringify(obj));
const settings = (res, prefs, status = 200) => json(res, status, withResumes(prefs));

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

async function pdfResponse(res, r) {
  const slug = String(r.basics?.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const pdf = await toPdf(render(r));
  res.setHeader('content-disposition', `attachment; filename="${slug || 'resume'}.pdf"`);
  return send(res, 200, 'application/pdf', pdf);
}

const READERS = {
  '/pdf.mjs': 'pdfjs-dist/build/pdf.min.mjs',
  '/pdf.worker.mjs': 'pdfjs-dist/build/pdf.worker.min.mjs'
};
const STATIC = { '/studio.js': 'text/javascript; charset=utf-8', '/theme.css': 'text/css; charset=utf-8', '/icon.svg': 'image/svg+xml' };

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;

const server = createServer(async (req, res) => {
  try {
    if (!LOCAL.test(req.headers.host ?? "")) throw new HttpError(403, "Forbidden host");
    if (req.headers.origin && req.headers.origin !== 'http://' + req.headers.host) throw new HttpError(403, 'Forbidden origin');
    res.setHeader('Cache-Control', 'no-store');
    let pathname, searchParams;
    try { ({ pathname, searchParams } = new URL(req.url, "http://x")); } catch { throw new HttpError(400, "Malformed URL"); }
    // The search profile a request is about. Without one it is the profile opened last.
    const profile = searchParams.get('profile') ?? undefined;
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    if (pathname === '/oauth/google' && req.method === 'GET') {
      try {
        await gmail.callback(new URL(req.url, 'http://localhost').searchParams);
        return send(res, 200, 'text/plain; charset=utf-8', 'Gmail connected. Close this tab and return to Jobseek.');
      } catch (error) {
        return send(res, 400, 'text/plain; charset=utf-8', error instanceof HttpError ? error.message : 'Could not connect Gmail.');
      }
    }
    if (pathname === '/api/gmail' && req.method === 'GET') return json(res, 200, gmail.status());
    if (pathname.startsWith('/api/gmail/') && req.method === 'POST') {
      if (req.headers.origin !== 'http://' + req.headers.host || req.headers['content-type'] !== 'application/json')
        throw new HttpError(403, 'Open Jobseek locally to manage Gmail.');
      const input = await body(req);
      if (pathname === '/api/gmail/connect') return json(res, 200, await gmail.connect(input?.installed, server.address().port));
      if (pathname === '/api/gmail/disconnect') return json(res, 200, await gmail.disconnect());
      if (pathname === '/api/gmail/send') return json(res, 200, await mail.send(input?.id));
      if (!input || typeof input.slug !== 'string') throw new HttpError(400, 'Open a saved application.');
      if (pathname === '/api/gmail/compose') {
        const {meta} = variants.get(input.slug);
        if (meta.recipient !== input.recipient || meta.outreach !== input.outreach)
          throw new HttpError(409, 'Saved draft changed. Reload and review the email.');
        return json(res, 200, gmailCompose(meta));
      }
      if (pathname === '/api/gmail/preview') return json(res, 200, await mail.preview(input.slug));
      if (pathname === '/api/gmail/draft') return json(res, 200, await writeOutreach(variants.get(input.slug), input.provider, aboutMe()));
    }
    if (req.method === 'GET' && Object.hasOwn(READERS, pathname))
      return send(res, 200, 'text/javascript', readFileSync(new URL('./node_modules/' + READERS[pathname], import.meta.url)));
    if (pathname === '/api/import-preview' && req.method === 'POST')
      return send(res, 200, 'text/html; charset=utf-8', render(validate(await body(req))));
    if (pathname === '/api/research' && req.method === 'POST') return json(res, 200, await research(await body(req)));
    if (pathname === '/api/build' && req.method === 'POST') {
      const input = await body(req);
      // Without its text the builder would draft from the web page of a role whose posting could not be read.
      if (input?.application && !String(input.jobText ?? '').trim() && listings().some(job => job.summaryOnly && job.url === input.jobUrl))
        throw new HttpError(422, 'Paste the job description. Jobseek could not read this posting.');
      // Only an application resume has to fit one page: a new application, or a saved copy that no profile uses.
      const onePage = input?.application === true ||
        typeof input?.slug === 'string' && !linkedSlugs().includes(input.slug) && !!variants.get(input.slug);
      // The note comes from disk, whatever the request says.
      return json(res, 200, await build({ ...input, onePage, aboutMe: aboutMe() }));
    }
    if (pathname === '/api/preferences' && req.method === 'GET') return settings(res, preferences(profile));
    if (pathname === '/api/preferences' && req.method === 'PUT') return settings(res, savePreferences(await body(req), profile));
    if (pathname === '/api/search-profiles' && req.method === 'POST') return settings(res, createProfile(await body(req), profile), 201);
    const own = /^\/api\/search-profiles\/([\w-]+)(?:\/(open|resume|split))?$/.exec(pathname);
    if (own?.[2] === 'open' && req.method === 'POST') return settings(res, openProfile(own[1]));
    if (own?.[2] === 'split' && req.method === 'POST') return settings(res, splitProfile(own[1], await body(req)));
    if (own?.[2] === 'resume' && req.method === 'POST') return settings(res, makeResume(own[1]));
    if (own?.[2] === 'resume' && req.method === 'PUT') return settings(res, checkResume(own[1], (await body(req))?.changed));
    if (own?.[2] === 'resume' && req.method === 'DELETE') return settings(res, unlinkResume(own[1]));
    if (own && !own[2] && req.method === 'DELETE') return settings(res, deleteProfile(own[1]));
    if (pathname === '/api/matches' && req.method === 'POST') return json(res, 200, matches(await body(req)));
    if (pathname === '/api/jobs' && req.method === 'POST') return json(res, 200, await search(await body(req), resumeOf(profile), profile));
    // A posting's address finds its role whichever profile it belongs to.
    if (pathname === '/api/jobs' && req.method === 'GET' && searchParams.has('url'))
      return json(res, 200, listings().filter(job => job.url === searchParams.get('url')));
    if (pathname === '/api/jobs' && req.method === 'GET') return json(res, 200, storedJobs(resumeOf(profile), preferences(profile)));
    if (pathname === '/api/insights' && (req.method === 'GET' || req.method === 'POST')) {
      const resume = resumeOf(profile), report = insights(listings(), resume, preferences(profile));
      return json(res, 200, req.method === 'GET' ? report : await studyPlan(report, resume, await body(req)));
    }
    if (pathname === '/api/discover' && req.method === 'POST') return json(res, 200, await runDiscovery(await body(req), resumeOf(profile), { profile }));
    if (pathname === '/api/leads' && req.method === 'GET') return json(res, 200, leads());
    const job = /^\/api\/jobs\/([a-f0-9]+)(\/assess)?$/.exec(pathname);
    // `resume` identifies the text a fit result belongs to, so a result is never shown for another one.
    if (job && !job[2] && req.method === 'GET') {
      await readNow(job[1]);
      let resume = null;
      try { resume = contentHash(resumeOf(profile)); } catch { /* the posting can still be read */ }
      return json(res, 200, { ...getListing(job[1]), resume });
    }
    if (job?.[2] && req.method === 'POST') {
      const { provider } = await body(req) ?? {};
      await readNow(job[1]);
      const resume = resumeOf(profile);
      return json(res, 200, { ...await assessListing(job[1], resume, provider), resume: contentHash(resume) });
    }
    if (job && !job[2] && req.method === 'PUT') return json(res, 200, updateListing(job[1], await body(req)));
    const doc = /^\/api\/variants\/([a-z0-9-]+)\/(documents|letter\.pdf|letter)$/.exec(pathname);
    if (doc && doc[2] === 'documents' && req.method === 'PUT') {
      const data = await body(req);
      variants.put(doc[1], data?.resume, data);
      return json(res, 200, { ok: true });
    }
    if (doc && doc[2] !== 'documents' && req.method === 'GET') {
      const { resume, meta } = variants.get(doc[1]);
      const html = renderLetter(resume, meta.letter);
      if (doc[2] === 'letter') return send(res, 200, 'text/html; charset=utf-8', html);
      res.setHeader('content-disposition', `attachment; filename="${doc[1]}-letter.pdf"`);
      return send(res, 200, 'application/pdf', await toPdf(html));
    }
    if (pathname === '/api/profile' && req.method === 'POST') {
      const { name, label = '', email = '', city = '' } = await body(req) ?? {};
      if (![name,label,email,city].every(v => typeof v === 'string') || !name.trim())
        throw new HttpError(400, 'Enter your full name.');
      const resume = read();
      if (resume.basics?.name?.trim()) throw new HttpError(409, 'You already have a master resume. Reload to open it.');
      const basics = resume.basics ??= {};
      Object.assign(basics, { name: name.trim(), label, email, location: { ...basics.location, city } });
      write(resume);
      return json(res, 201, resume);
    }
    // With a profile this is the resume that profile uses, which may be its own copy.
    if (pathname === '/api/resume' && req.method === 'GET') return json(res, 200, profile === undefined ? read() : resumeOf(profile));
    if (pathname === '/api/resume' && req.method === 'PUT') {
      write(await body(req));
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/import-text' && req.method === 'POST') {
      const input = await body(req);
      return json(res, 200, { resume: await importText(input?.text, input?.provider) });
    }
    if (pathname === '/api/export.pdf' && req.method === 'GET') return await pdfResponse(res, read());
    if (pathname === '/api/export.json' && req.method === 'GET') {
      res.setHeader('content-disposition', 'attachment; filename="resume.json"');
      return send(res, 200, 'application/json', JSON.stringify(read(), null, 2));
    }
    if (pathname === '/api/import-json' && req.method === 'POST') {
      const incoming = await body(req);
      if (req.headers['if-none-match'] === '*' && read().basics?.name?.trim())
        throw new HttpError(412, 'A resume was created in another tab. Reload before importing.');
      importResume(incoming);
      return json(res, 200, { ok: true });
    }
    if (pathname === '/api/claims' && req.method === 'POST') return json(res, 200, variants.check(await body(req)));
    if (pathname === '/api/variants' && req.method === 'GET') return json(res, 200, variants.list(linkedSlugs()));
    if (pathname === '/api/variants' && req.method === 'POST') return json(res, 200, { slug: variants.create(await body(req), linkedSlugs()) });
    const vm = /^\/api\/variants\/([^/]*?)(\/export\.(pdf|json))?$/.exec(pathname);
    if (vm) {
      const [, slug, , ext] = vm;
      if (!ext && req.method === 'GET') {
        const variant = variants.get(slug);
        return json(res, 200, { ...variant, noContact: noContact(variant.meta.jobText) });
      }
      if (!ext && req.method === 'PUT') { variants.put(slug, await body(req)); return json(res, 200, { ok: true }); }
      if (!ext && req.method === 'DELETE') { variants.remove(slug); return json(res, 200, { ok: true }); }
      if (ext === 'pdf' && req.method === 'GET') return await pdfResponse(res, variants.get(slug).resume);
      if (ext === 'json' && req.method === 'GET') {
        const r = variants.get(slug).resume;
        res.setHeader('content-disposition', 'attachment; filename="resume.json"');
        return send(res, 200, 'application/json', JSON.stringify(r, null, 2));
      }
    }
    if (pathname === '/preview' && req.method === 'GET') {
      const v = new URL(req.url, 'http://x').searchParams.get('variant');
      return send(res, 200, 'text/html; charset=utf-8', render(v === null ? read() : variants.get(v).resume));
    }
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

export { server };

if (import.meta.main) {
  server.listen(process.env.PORT ?? 3000, '127.0.0.1', () =>
    console.log(`jobseek listening on http://127.0.0.1:${server.address().port}`));
}
