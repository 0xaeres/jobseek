import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { HttpError } from './store.js';

const MAX_PAGE = 2_000_000, HOPS = 3, MIN_TEXT = 200;
const MAX_TEXT = 16_000;  // chars; at most 3 bytes each, so always under the 50 KB tailor limit
const paste = (why) => new HttpError(422, `Could not read the job link (${why}). Paste the job description instead.`);

// True for anything that is not a public unicast address (or not an IP at all).
export function isPrivate(addr) {
  const v = net.isIP(addr);
  if (v === 4) {
    const [a, b] = addr.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168);
  }
  if (v !== 6) return true;
  const x = addr.toLowerCase();
  const dotted = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(x), hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(x);
  if (dotted) return isPrivate(dotted[1]);
  if (hex) { const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16); return isPrivate([n >>> 24, (n >> 16) & 255, (n >> 8) & 255, n & 255].join('.')); }
  return !/^[23][a-f0-9]{3}:/.test(x) || x.startsWith('2002:') || x.startsWith('2001:0:') || x.startsWith('::') || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || x.startsWith('64:ff9b:');
}

// --- HTML to text. Every scan moves forward only, so hostile pages cost linear time. ---
const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decode = (s) => s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w{2,6}));/gi, (m, d, h, n) => {
  if (n) return ENT[n.toLowerCase()] ?? m;
  const c = d ? +d : parseInt(h, 16);
  return c <= 0x10ffff ? String.fromCodePoint(c) : m;
});
const tidy = (s) => decode(s).replace(/[ \t\r\f\v ]+/g, ' ').split('\n').map((l) => l.trim()).filter(Boolean).join('\n');

// Yields each <name ...>inner</name> (unclosed runs to the end of the page) with its offsets.
function* blocks(html, names) {
  const open = new RegExp(`<(${names})\\b`, 'gi');
  let m;
  while ((m = open.exec(html))) {
    const gt = html.indexOf('>', open.lastIndex);
    if (gt < 0) return;
    const close = new RegExp(`</${m[1]}\\s*>`, 'gi');
    close.lastIndex = gt + 1;
    const c = close.exec(html);
    const end = c ? close.lastIndex : html.length;
    yield { tag: html.slice(m.index, gt + 1), inner: html.slice(gt + 1, c ? c.index : html.length), start: m.index, end };
    open.lastIndex = end;
  }
}

const BREAK = /^<\/?(?:p|br|div|li|ul|ol|tr|h[1-6]|section|article|table)\b/i;
function stripTags(html) {
  let out = '', i = 0;
  while (i < html.length) {
    const lt = html.indexOf('<', i);
    if (lt < 0) { out += html.slice(i); break; }
    out += html.slice(i, lt);
    const gt = html.indexOf('>', lt);
    if (gt < 0) { out += html.slice(lt); break; }
    out += BREAK.test(html.slice(lt, lt + 12)) ? '\n' : ' ';
    i = gt + 1;
  }
  return out;
}

function jobPosting(html) {
  for (const b of blocks(html, 'script')) {
    if (!/ld\+json/i.test(b.tag)) continue;
    let data;
    try { data = JSON.parse(b.inner); } catch { continue; }
    const stack = [data];
    for (let n = 0; stack.length && n < 1000; n++) {
      const v = stack.pop();
      if (Array.isArray(v)) stack.push(...v);
      else if (v && typeof v === 'object') {
        if ([v['@type']].flat().includes('JobPosting') && typeof v.description === 'string') return [v.title, v.hiringOrganization?.name, v.description].filter(Boolean).join('\n');
        if (Array.isArray(v['@graph'])) stack.push(...v['@graph']);
      }
    }
  }
}

export function htmlToText(html) {
  const ld = jobPosting(html);
  if (ld) { const t = tidy(stripTags(decode(ld))); if (t.length >= MIN_TEXT) return t; }
  let kept = '', at = 0;
  for (const b of blocks(html, 'script|style|nav|header|footer')) { kept += html.slice(at, b.start); at = b.end; }
  return tidy(stripTags(kept + html.slice(at)).replace(/<!--[\s\S]*?-->/g, ''));
}

// --- fetch ---
async function checked(host, lookup, blocked) {
  const h = host.replace(/^\[|\]$/g, '');
  const addrs = net.isIP(h) ? [h] : (await lookup(h, { all: true })).map((a) => a.address);
  if (!addrs.length || addrs.some(blocked)) throw paste('that address is not allowed');
  return addrs;
}

// One GET, connected only to the already-checked addresses (so DNS cannot change between check and connect).
function get(url, addrs, signal) {
  return new Promise((resolve, reject) => {
    const req = (url.protocol === 'https:' ? https : http).request({
      host: url.hostname.replace(/^\[|\]$/g, ''), port: url.port || undefined, path: url.pathname + url.search, method: 'GET', agent: false, signal,
      headers: { accept: 'text/html,text/plain;q=0.9', 'user-agent': 'jobseek/1.0' },
      lookup: (_h, o, cb) => (o?.all ? cb(null, addrs.map((address) => ({ address, family: net.isIP(address) }))) : cb(null, addrs[0], net.isIP(addrs[0]))),
    }, (res) => {
      const status = res.statusCode, type = res.headers['content-type'] ?? '';
      if (status >= 300 && status < 400) { res.destroy(); return resolve({ status, location: res.headers.location }); }
      if (status < 200 || status >= 300) { res.destroy(); return reject(paste(`the site answered HTTP ${status}`)); }
      if (!/^text\/(html|plain)\b/i.test(type)) { res.destroy(); return reject(paste('the link is not a web page')); }
      const chunks = []; let size = 0;
      res.on('data', (d) => { if ((size += d.length) > MAX_PAGE) { res.destroy(); reject(paste('the page is too large')); } else chunks.push(d); });
      res.on('end', () => resolve({ status, type, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('close', () => reject(paste('the connection dropped')));
    });
    req.on('error', () => reject(paste(signal.aborted ? 'the site timed out' : 'the site is unreachable')));
    req.end();
  });
}

// `lookup` and `blocked` exist so tests can point this at a local server; the routes never pass them.
export async function jobTextFromUrl(raw, { httpsOnly = false, lookup = dns.lookup, blocked = isPrivate, timeoutMs = 10_000 } = {}) {
  if (typeof raw !== 'string') throw new HttpError(400, 'jobUrl must be a string');
  let url;
  try { url = new URL(raw.trim()); } catch { throw new HttpError(400, 'Job link is not a valid URL'); }
  const source = {
    'jobs.ashbyhq.com': 'ashby', 'jobs.lever.co': 'lever',
    'boards.greenhouse.io': 'greenhouse', 'job-boards.greenhouse.io': 'greenhouse'
  }[url.hostname];
  const path = source === 'greenhouse' ? /^\/([\w.-]+)\/jobs\/(\d+)\/?$/ : /^\/([\w.-]+)\/([\w-]+)\/?$/;
  const match = path.exec(url.pathname);
  if (!httpsOnly && source && url.protocol === 'https:' && match) {
    const { postings } = await import('./sources.js');
    const jobs = await postings(source + ':' + match[1]).catch(() => []);
    const job = jobs.find(j => (j.postingId ?? path.exec(new URL(j.url).pathname)?.[2]) === match[2]);
    if (job?.description) return [job.company, job.title, job.location, job.description].join('\n').slice(0, MAX_TEXT);
  }
  const res = await fetchPage(url, { lookup, blocked, timeoutMs, protocols: httpsOnly ? /^https:$/ : /^https?:$/ });
  const text = /^text\/plain/i.test(res.type) ? tidy(res.body) : htmlToText(res.body);
  if (text.length < MIN_TEXT) throw paste('the page has too little text; it may need JavaScript');
  return text.slice(0, MAX_TEXT);
}

// Guarded GET that follows redirects and returns the final address with the raw page.
export async function fetchPage(url, { lookup = dns.lookup, blocked = isPrivate, timeoutMs = 10_000, protocols = /^https:$/ } = {}) {
  const signal = AbortSignal.timeout(timeoutMs);
  try {
    for (let hop = 0; ; hop++) {
      if (!protocols.test(url.protocol)) throw hop ? paste('redirect to an unsupported link') : new HttpError(400, 'Job link must start with http:// or https://');
      const res = await get(url, await checked(url.hostname, lookup, blocked), signal);
      if (res.status >= 300) {
        if (hop >= HOPS || !res.location) throw paste('too many redirects');
        url = new URL(res.location, url);
        continue;
      }
      return { url: url.href, type: res.type, body: res.body };
    }
  } catch (e) {
    throw e instanceof HttpError ? e : paste('the site is unreachable');
  }
}
