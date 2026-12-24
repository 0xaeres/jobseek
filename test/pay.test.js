import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { comparePay, fullPay, payError, payText, readPay, typedPay } from '../lib/pay.js';
import { rank } from '../lib/rank.js';
import { listings, remember, updateListing } from '../lib/listings.js';
import { createProfile, preferences, savePreferences, splitProfile } from '../lib/jobs.js';
import { searchYC } from '../lib/yc.js';
import { payLabel } from '../ui/text.js';
import { company, page, posting } from '../fixtures/yc.js';

const rupees = (min, max = null) => ({ currency: 'INR', min, max }), dollars = (min, max = null) => ({ currency: 'USD', min, max });

test('Published pay is read only when every figure says thousands or millions', () => {
  for (const [text, pay] of [
    ['₹1.5M - ₹2.5M INR', rupees(1500000, 2500000)], ['₹800K - ₹2M INR', rupees(800000, 2000000)],
    ['$30K - $60K', dollars(30000, 60000)], ['$150K', dollars(150000, 150000)], ['$1.1M', dollars(1100000, 1100000)],
    // A reversed range still names both ends.
    ['$60K - $30K', dollars(30000, 60000)], ['$90K - $120K CAD', { currency: 'CAD', min: 90000, max: 120000 }],
    ['', null], ['$25 - $40', null], ['₹25 - ₹40 INR', null], ['₹40 INR', null], ['₹1 INR', null], ['$25 - $40K', null], ['$25K - $40', null],
    ['$0K - $0K', null], ['₹1M USD', null], ['$50K MXN', null], ['$30K - ₹2M', null], ['Up to $60K', null], [undefined, null], [60000, null]
  ]) assert.deepEqual(readPay(text), pay, String(text));
});

test('Published pay is shown in its own currency with nothing rounded away', () => {
  for (const [pay, text] of [[rupees(1500000, 2500000), '₹15 lakh to ₹25 lakh a year'], [rupees(875000, 875000), '₹8.75 lakh a year'],
    [dollars(30000, 60000), '$30K to $60K a year'], [dollars(62500, 1250000), '$62.5K to $1.25M a year']]) assert.equal(payText(pay), text);
  assert.equal(fullPay(rupees(3000000, 4500000)), '₹30,00,000 to ₹45,00,000 a year');
  assert.equal(fullPay(dollars(60000)), '$60,000 a year or more');
});

test('A range is below, in or above only when it lies wholly outside, in one currency', () => {
  const place = (min, max, expected) => comparePay({ currency: 'INR', min, max }, expected).place;
  const expected = rupees(3000000, 4500000);
  assert.equal(place(1000000, 2999999, expected), 'below');
  assert.equal(place(1000000, 3000000, expected), 'in');
  assert.equal(place(4500000, 9000000, expected), 'in');
  assert.equal(place(4500001, 9000000, expected), 'above');
  assert.equal(place(1000000, 9000000, expected), 'in');
  assert.equal(place(99000000, 99000000, rupees(3000000)), 'in');
  assert.deepEqual(comparePay(undefined, expected), { place: 'unknown' });
  assert.equal(comparePay(rupees(1, 2), null), undefined);
  assert.equal(comparePay(rupees(1000000, 2000000), expected).about, undefined);
});

test('A range in another currency is converted, marked as about, and given 10%', () => {
  // The dirham is fixed at 3.6725 to the dollar, so $100,000 is AED 367,250.
  const place = (top, expected) => comparePay(dollars(top, top), expected).place;
  const dirhams = (min, max = null) => ({ currency: 'AED', min, max });
  // 367,250 is 90% of 408,055.6 and 110% of 333,863.6.
  assert.equal(place(100000, dirhams(408055)), 'in');
  assert.equal(place(100000, dirhams(408057)), 'below');
  assert.equal(place(100000, dirhams(1, 333864)), 'in');
  assert.equal(place(100000, dirhams(1, 333863)), 'above');
  assert.deepEqual(comparePay(dollars(100000, 100000), dirhams(1)).about, { currency: 'AED', min: 367250, max: 367250 });
  // 99.1975 rupees and 1.0690 dollars are both one euro, so $30,000 is about ₹27.8 lakh.
  const { about } = comparePay(dollars(30000, 60000), rupees(3000000));
  assert.equal('about ' + payText(about, true), 'about ₹27.8 lakh to ₹55.7 lakh a year');
});

test('Typed pay is in lakhs for rupees and thousands otherwise, and each mistake is explained', () => {
  const typed = (min, max = '', currency = 'INR') => typedPay({ currency, min, max });
  assert.deepEqual(typed('7.5', '12'), { pay: rupees(750000, 1200000) });
  assert.deepEqual(typed(' 60 ', '', 'USD'), { pay: dollars(60000) });
  assert.deepEqual(typed(' ', ''), { pay: null });
  assert.match(typed('', '45').error, /minimum/);
  for (const bad of ['abc', '-5', '7,5', '1e3', '.']) assert.match(typed(bad).error, /digits/, bad);
  assert.match(typed('0').error, /more than zero/);
  assert.match(typed('45', '30').error, /maximum is under the minimum/);
  assert.match(typed('3000000').error, /in lakhs/);
  assert.match(typed('60000', '', 'USD').error, /in thousands/);
  assert.deepEqual(typed('30', '30'), { pay: rupees(3000000, 3000000) });
});

test('Expected pay that did not come from the form is checked too', () => {
  for (const good of [null, rupees(3000000), rupees(3000000, 100000000), dollars(1, 10000000)]) assert.equal(payError(good), undefined);
  for (const bad of ['30', [], {}, 5, { currency: 'XYZ', min: 1, max: null }, { currency: 'toString', min: 1, max: null }, rupees(0), rupees(-1), rupees(1.5), rupees('30'),
    rupees(null, 5), rupees(5, 4), rupees(5, 0), rupees(5, '9'), rupees(100000001), rupees(1, 100000001), dollars(10000001), rupees(Infinity)]) assert.ok(payError(bad), JSON.stringify(bad));
});

const resume = JSON.parse(readFileSync('fixtures/resume.json')), now = Date.now();
function store(t, prefs) {
  const before = process.env.JOBSEEK_DATA, dir = mkdtempSync(join(tmpdir(), 'jobseek-pay-'));
  process.env.JOBSEEK_DATA = dir;
  if (prefs) writeFileSync(join(dir, 'preferences.json'), JSON.stringify(prefs));
  t.after(() => {
    before === undefined ? delete process.env.JOBSEEK_DATA : process.env.JOBSEEK_DATA = before;
    rmSync(dir, { recursive: true });
  });
  return dir;
}
const role = (id, source, extra = {}) => ({ id, source, company: 'acme', title: 'Backend Engineer', location: 'Pune, India', eligibility: 'confirmed',
  url: 'https://example.com/' + id, description: '', verifiedAt: new Date(now).toISOString(), ...extra });
const read = (...jobs) => remember(jobs, now, new Set(), ['backend']);
const stored = () => Object.fromEntries(listings().map(job => [job.id, job.pay]));

test('Pay from YC follows its latest posting, also on the same role from the company’s board', t => {
  const pay = rupees(1500000, 2500000), next = rupees(1000000, 1200000), paid = role('bb', 'yc', { pay }), board = role('aa', 'greenhouse');
  store(t);
  read(paid);
  assert.deepEqual(stored(), { bb: pay });
  read(role('bb', 'yc'));
  assert.deepEqual(stored(), { bb: undefined }, 'a posting that stops stating it');
  read(paid); read(board);
  assert.deepEqual(stored(), { aa: pay }, 'YC first, then the board');
  read(board);
  assert.deepEqual(stored(), { aa: pay }, 'only the board again');
  read({ ...paid, pay: next });
  assert.deepEqual(stored(), { aa: next }, 'the board first, then YC');
  read(role('bb', 'yc'));
  assert.deepEqual(stored(), { aa: undefined });
  read(board);
  assert.deepEqual(stored(), { aa: undefined });
});

test('Pay goes from a role on the board once YC no longer lists it, but not when YC could not be read', t => {
  store(t);
  const pay = rupees(1500000, 2500000), page = status => remember([], now, new Set(), ['backend'], new Map([['yc:acme', status]]));
  read(role('bb', 'yc', { pay })); read(role('aa', 'greenhouse'));
  page('unknown');
  assert.deepEqual(stored(), { aa: pay });
  remember([role('bb', 'yc', { pay })], now, new Set(), ['backend'], new Map([['yc:acme', 'closed']]));
  assert.deepEqual(stored(), { aa: pay });
  page('closed');
  assert.deepEqual(stored(), { aa: undefined });
});

test('A saved YC role beside its twin does not bring old pay back', t => {
  store(t);
  const pay = rupees(1500000, 2500000), board = role('aa', 'greenhouse');
  read(role('bb', 'yc', { pay }));
  updateListing('bb', { saved: true });
  read(board);
  assert.deepEqual(stored(), { aa: pay, bb: pay });
  read(role('bb', 'yc'));
  read(board);
  assert.deepEqual(stored(), { aa: undefined, bb: undefined });
});

test('YC pages kept from before pay was read are read again, and new ones are not', async t => {
  const dir = store(t);
  let reads = 0;
  t.mock.method(globalThis, 'fetch', async url => {
    if (url.endsWith('/hiring.json')) return Response.json([company('acme')]);
    if (url.endsWith('/jobs')) reads++;
    return new Response(page([posting('acme', { salaryRange: '₹1.5M - ₹2.5M INR' }), posting('acme', { title: 'Backend Developer', url: '/companies/acme/jobs/two', salaryRange: '₹25 - ₹40 INR' })]));
  });
  const old = role('bb', 'yc', { url: 'https://www.ycombinator.com/companies/acme/jobs/abc-backend-engineer' });
  writeFileSync(join(dir, 'yc-cache.json'), JSON.stringify({ pages: { acme: { at: now - 1000, jobs: [old] } } }));
  const pay = async () => Object.fromEntries((await searchYC(resume, { asOf: now })).results.map(job => [job.title, job.pay]));
  const expected = { 'Backend Engineer': rupees(1500000, 2500000), 'Backend Developer': undefined };
  assert.deepEqual(await pay(), expected);
  assert.deepEqual(await pay(), expected);
  assert.equal(reads, 1);
});

test('Pay below the range costs 10 points and says so. Any other pay changes nothing', () => {
  const at = (pay, expected, title = 'Backend Engineer') => rank(role('aa', 'yc', { title, pay }), resume, { roleFamilies: ['backend'], pay: expected }, now);
  const plain = at(undefined, null), expected = rupees(3000000, 4500000);
  assert.equal(plain.payFit, undefined);
  for (const pay of [undefined, rupees(3000000, 4000000), rupees(5000000, 6000000), dollars(26000, 29200)]) {
    const { payFit, ...rest } = at(pay, expected), { payFit: none, ...before } = plain;
    assert.deepEqual(rest, before);
    assert.ok(payFit.place);
  }
  const low = at(rupees(1000000, 2000000), expected);
  assert.deepEqual([low.score, low.components.pay, low.payFit.place], [plain.score - 10, -10, 'below']);
  assert.ok(low.reasons.includes('Pay below your range'));
  assert.ok(at(dollars(10000, 20000), expected).reasons.includes('Converted pay below your range'));
  // A saved role outside the profile, whose score is held at 39.
  const outside = pay => rank(role('aa', 'yc', { title: 'Sales Manager', ycBatch: 'W21', date: new Date(now).toISOString(), pay, description: 'Requires Go and Node.js.' }), resume,
    { roleFamilies: ['backend'], locations: ['Pune'], pay: expected }, now).score;
  assert.deepEqual([outside(undefined), outside(rupees(1000000, 2000000))], [39, 29]);
  // A role that earns almost nothing.
  const worst = rank(role('aa', 'yc', { title: 'Sales Manager', workplace: 'onsite', date: '2020-01-01', pay: rupees(1, 2), employerType: 'scale-up', ycBatch: false,
    funding: { date: '2020-01-01', source: 'https://example.com' }, description: '30+ years of experience with Python, Java, Rust, SQL, Redis, MongoDB, Docker, Azure, Kafka and Scala' }),
    { skills: [{ keywords: ['Cobol'] }], work: [{ startDate: '2026-01-01' }] }, { roleFamilies: ['backend'], locations: ['Delhi'], workplace: 'remote', employerType: 'startup', pay: expected }, now);
  assert.ok(Object.values(worst.components).reduce((a, b) => a + b) < 0);
  assert.equal(worst.score, 0);
  assert.equal(payLabel({ place: 'below' }), 'Below your range');
  assert.equal(payLabel({ place: 'in' }), 'In your range');
  assert.equal(payLabel({ place: 'above' }), 'Above your range');
  assert.equal(payLabel({ place: 'unknown' }), 'Pay not given');
  assert.equal(payLabel(at(dollars(10000, 20000), expected).payFit), 'Below your range (about)');
});

test('Expected pay is stored for one profile, checked, copied to new ones and cleared', t => {
  const old = { roleFamilies: ['applied AI', 'backend'], locations: ['Pune'], boards: ['ashby:one'], chosen: true };
  const dir = store(t, old), file = join(dir, 'preferences.json'), saved = () => JSON.parse(readFileSync(file, 'utf8')).profiles;
  assert.equal(preferences().pay, null);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), old);
  const pay = rupees(3000000, 4500000);
  assert.deepEqual(savePreferences({ pay: { ...pay, note: 'x' } }).pay, pay);
  for (const bad of [rupees(5, 4), { currency: 'INR' }, 'lots', dollars(-1)]) assert.throws(() => savePreferences({ pay: bad }), { status: 400 });
  // A change of another field leaves it alone.
  assert.deepEqual(savePreferences({ workplace: 'remote' }).pay, pay);
  splitProfile('main', { profiles: [{ name: 'Server', kind: 'backend' }], keep: ['applied AI'] });
  createProfile({ name: 'Phones', roleFamilies: ['mobile'] }, 'main');
  assert.deepEqual(saved().map(p => p.pay), [pay, pay, pay]);
  assert.equal(savePreferences({ pay: null }, 'main').pay, null);
  assert.deepEqual(saved().map(p => p.pay), [null, pay, pay]);
});
