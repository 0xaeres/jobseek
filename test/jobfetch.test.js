import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { jobTextFromUrl, isPrivate } from '../lib/jobfetch.js';

const LONG = 'We are hiring a backend engineer to build reliable services with Node.js and SQL. '.repeat(5);
let srv, base, hits;
const pages = {
  '/html': ['text/html; charset=utf-8', `<html><head><title>T</title><style>.x{color:red}</style><script>var secret=1</script></head><body><nav>MENUTEXT</nav><header>HEADERTEXT</header><h1>Engineer</h1><p>${LONG} &amp; &lt;b&gt; caf&#233; &#x41; &#99999999999;</p><footer>FOOTERTEXT</footer></body></html>`],
  '/text': ['text/plain', LONG],
  '/ld': ['text/html', `<html><body><p>BODYONLY ${LONG}</p><script type="application/ld+json">{"@context":"https://schema.org","@graph":[{"@type":"WebSite"},{"@type":["JobPosting"],"description":"&lt;p&gt;JSONLD description &lt;b&gt;here&lt;/b&gt; ${LONG}&lt;/p&gt;"}]}</script></body></html>`],
  '/ld-bad': ['text/html', `<script type="application/ld+json">{not json</script><p>${LONG}</p>`],
  '/short': ['text/html', '<p>too short</p>'],
  '/scripts': ['text/html', `<html><body><div id="root"></div><script>${'x'.repeat(5000)}</script><script src="a.js"></script></body></html>`],
  '/json': ['application/json', JSON.stringify({ text: LONG })],
};
before(async () => {
  hits = [];
  srv = http.createServer((req, res) => {
    hits.push(req.url);
    const u = new URL(req.url, 'http://x');
    if (pages[u.pathname]) { res.writeHead(200, { 'content-type': pages[u.pathname][0] }); return res.end(pages[u.pathname][1]); }
    if (u.pathname === '/hop4') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end(LONG); }
    const n = /^\/hop(\d)$/.exec(u.pathname);
    if (n) { res.writeHead(302, { location: `/hop${+n[1] + 1}` }); return res.end(); }
    if (u.pathname === '/to-private') { res.writeHead(302, { location: 'http://10.0.0.1/x' }); return res.end(); }
    if (u.pathname === '/to-file') { res.writeHead(302, { location: 'file:///etc/passwd' }); return res.end(); }
    if (u.pathname === '/to-host') { res.writeHead(302, { location: `http://second.test:${srv.address().port}/text` }); return res.end(); }
    if (u.pathname === '/no-location') { res.writeHead(302); return res.end(); }
    if (u.pathname === '/404') { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(LONG); }
    if (u.pathname === '/big') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('a'.repeat(3_000_000)); }
    if (u.pathname === '/hang') return;
    if (u.pathname === '/bomb1') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<script'.repeat(280_000)); }
    if (u.pathname === '/bomb2') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<'.repeat(1_900_000)); }
    if (u.pathname === '/bomb3') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<a '.repeat(600_000)); }
    if (u.pathname === '/bomb4') { res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<script type="application/ld+json">'.repeat(50_000)); }
    res.writeHead(404); res.end();
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${srv.address().port}`;
});
after(() => { srv.closeAllConnections?.(); srv.close(); });

// Test-only escape hatch: allow loopback, block only 10.x, so a local server can play "the internet".
const lookup = async (h) => [{ address: h === 'second.test' ? '10.0.0.1' : '127.0.0.1', family: 4 }];
const opts = (extra = {}) => ({ lookup, blocked: (a) => a.startsWith('10.'), ...extra });
const fetchPage = (path, o) => jobTextFromUrl(`http://first.test:${srv.address().port}${path}`, opts(o));
const refused = (e) => e.status === 422 && /Paste the job description/.test(e.message);

test('isPrivate: loopback, private, link-local, unique-local, mapped, multicast, junk', () => {
  for (const a of ['127.0.0.1', '127.1.2.3', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1',
    '::1', '::', 'fd00::1', 'fc00::1', 'fe80::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '::ffff:10.0.0.1', '::7f00:1', '64:ff9b::7f00:1', 'not-an-ip', ''])
    assert.equal(isPrivate(a), true, a);
  for (const a of ['8.8.8.8', '93.184.216.34', '172.15.0.1', '172.32.0.1', '2606:4700::1111', '::ffff:8.8.8.8']) assert.equal(isPrivate(a), false, a);
});

test('default guard refuses every private literal and localhost, without sending a request', async () => {
  const p = srv.address().port;
  const before = hits.length;
  for (const u of [`http://127.0.0.1:${p}/text`, `http://localhost:${p}/text`, `http://[::1]:${p}/text`, 'http://10.0.0.5/', 'http://169.254.169.254/latest/meta-data',
    'http://[fd00::1]/', 'http://[::ffff:127.0.0.1]/', `http://0.0.0.0:${p}/text`, `http://2130706433:${p}/text`, `http://0x7f.1:${p}/text`, 'http://192.168.0.1/'])
    await assert.rejects(jobTextFromUrl(u), refused, u);
  assert.equal(hits.length, before);
});

test('non-http schemes and junk are 400, never fetched', async () => {
  for (const u of ['file:///etc/passwd', 'ftp://example.com/x', 'javascript:alert(1)', 'data:text/html,hi', 'gopher://x', 'abc', '', '//example.com'])
    await assert.rejects(jobTextFromUrl(u), (e) => e.status === 400, u);
  for (const u of [undefined, null, 5, {}, ['http://a']]) await assert.rejects(jobTextFromUrl(u), (e) => e.status === 400);
});

test('hostname resolving to a private address is refused; one private among several is enough', async () => {
  const before = hits.length;
  const priv = async () => [{ address: '10.0.0.9', family: 4 }];
  const mixed = async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }];
  const v6 = async () => [{ address: 'fe80::1', family: 6 }];
  for (const l of [priv, mixed, v6]) await assert.rejects(jobTextFromUrl(`http://evil.test:${srv.address().port}/text`, { lookup: l }), refused);
  assert.equal(hits.length, before);
});

test('redirect hop to a private address, a private hostname, or a non-http scheme is refused', async () => {
  for (const p of ['/to-private', '/to-file', '/to-host']) await assert.rejects(fetchPage(p), refused, p);
  const real = jobTextFromUrl(`http://127.0.0.1:${srv.address().port}/text`);  // default guard on the first hop too
  await assert.rejects(real, refused);
});

test('at most 3 redirects: hop0..hop3 chain works, a 4th redirect is refused; missing location refused', async () => {
  assert.match(await fetchPage('/hop1'), /backend engineer/);
  await assert.rejects(fetchPage('/hop0'), refused);
  await assert.rejects(fetchPage('/no-location'), refused);
});

test('DNS is resolved once per hop and the connection is pinned to the checked address', async () => {
  let n = 0;
  const flip = async () => (n++ === 0 ? [{ address: '127.0.0.1', family: 4 }] : [{ address: '10.0.0.1', family: 4 }]);
  assert.match(await jobTextFromUrl(`http://rebind.test:${srv.address().port}/text`, { lookup: flip, blocked: (a) => a.startsWith('10.') }), /backend engineer/);
  assert.equal(n, 1);
});

test('html: script, style, nav, header, footer dropped; entities decoded; bad numeric entity safe', async () => {
  const t = await fetchPage('/html');
  assert.match(t, /Engineer/);
  assert.match(t, /backend engineer to build reliable services with Node\.js and SQL\. .*& <b> café A/s);
  for (const w of ['MENUTEXT', 'HEADERTEXT', 'FOOTERTEXT', 'secret', 'color:red', '<p>']) assert.ok(!t.includes(w), w);
  assert.ok(!/ {2}|\n\n\n/.test(t), 'whitespace collapsed');
});

test('JSON-LD JobPosting description is preferred (tags and entities cleaned); broken JSON-LD falls back to body', async () => {
  const t = await fetchPage('/ld');
  assert.match(t, /JSONLD description here/);
  assert.ok(!t.includes('BODYONLY') && !t.includes('<'));
  assert.match(await fetchPage('/ld-bad'), /backend engineer/);
});

test('text/plain accepted; json and other types refused', async () => {
  assert.match(await fetchPage('/text'), /backend engineer/);
  await assert.rejects(fetchPage('/json'), refused);
});

test('too little text, script-only page, 404, oversized page, hang: paste fallback error', async () => {
  for (const p of ['/short', '/scripts', '/404', '/big', '/nothing']) await assert.rejects(fetchPage(p), refused, p);
  await assert.rejects(fetchPage('/hang', { timeoutMs: 400 }), (e) => refused(e) && /timed out/.test(e.message));
});

test('unreachable host: paste fallback, error does not leak internals', async () => {
  await assert.rejects(jobTextFromUrl('http://gone.test:1/', { lookup: async () => { throw new Error('ENOTFOUND /Users/secret/path'); } }),
    (e) => refused(e) && !/ENOTFOUND|Users/.test(e.message));
  await assert.rejects(jobTextFromUrl('http://127.0.0.1:1/', opts({ lookup: async () => [{ address: '127.0.0.1', family: 4 }] })), (e) => refused(e) && !/ECONNREFUSED/.test(e.message));
});

test('pathological html is converted in linear time', async () => {
  for (const p of ['/bomb1', '/bomb2', '/bomb3', '/bomb4']) {
    const t0 = Date.now();
    await fetchPage(p).catch((e) => assert.ok(refused(e), p));  // junk may convert or be refused; it must not hang
    assert.ok(Date.now() - t0 < 3000, `${p} took ${Date.now() - t0} ms`);
  }
});

test('result is capped so it always fits the tailor limit', async () => {
  srv.removeAllListeners('request');
  srv.on('request', (_, res) => { res.writeHead(200, { 'content-type': 'text/plain' }); res.end('é'.repeat(100_000)); });
  const t = await fetchPage('/x');
  assert.ok(Buffer.byteLength(t) <= 50_000);
});
