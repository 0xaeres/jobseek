import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { normalize } from './sources.js';
import { readPay } from './pay.js';
import { decode, htmlToText } from './jobfetch.js';
import { getListing, keepPosting, listings, relevant, remember } from './listings.js';
import { roleKinds, storedJobs } from './jobs.js';
import { atomicWrite, dir, HttpError } from './store.js';

const DIRECTORY = 'https://yc-oss.github.io/api/companies/hiring.json';
const TTL = 86400000, MAX_PAGE = 5_000_000, MAX_STREAK = 4, MAX_WAIT = 60000;
// MAX_TEXT bounds what is stored. It is more than an assistant is sent, so a late line that excludes India still counts.
// Less than MIN_TEXT is too little to be a posting.
const MAX_TEXT = 50000, MIN_TEXT = 200, RETRY = 600000, OPEN_WAIT = 4000;

const cachePath = () => join(dir(), 'yc-cache.json');
function loadCache() {
  try { return JSON.parse(readFileSync(cachePath(), 'utf8')); }
  catch { return { pages: {} }; }
}

const get = url => fetch(url, { signal: AbortSignal.timeout(12000), redirect: 'error' });

function indian(company) {
  return company?.regions?.includes('India') || /\bIndia\b/.test(company?.all_locations);
}

async function companies(asOf) {
  let list;
  try {
    const response = await get(DIRECTORY);
    if (response.ok) list = await response.json();
  } catch { /* reported below */ }
  if (!Array.isArray(list)) throw new HttpError(502, 'The YC company directory is unavailable. Try again later.');
  const year = new Date(asOf).getUTCFullYear();
  const recentRemote = c => c?.regions?.some(r => /remote/i.test(r)) && Number(/\d{4}$/.exec(c.batch)?.[0]) >= year - 1;
  // India first, so a partial run holds the most useful pages.
  return [...list.filter(indian), ...list.filter(c => !indian(c) && recentRemote(c))]
    .filter(c => /^[a-z0-9][\w.-]{0,79}$/i.test(c.slug));
}

function pageProps(html) {
  const data = /data-page="([^"]*)"/.exec(html);
  return data && JSON.parse(decode(data[1])).props;
}

function parse(html, company, asOf) {
  const records = pageProps(html)?.jobPostings;
  if (!Array.isArray(records)) throw new Error('Page format changed');
  const employerType = { Early: 'startup', Growth: 'scale-up' }[company.stage];
  const jobs = records.flatMap(record => {
    if (typeof record?.url !== 'string' || !record.url.startsWith('/companies/')) return [];
    const years = /^\d{1,2}\+? years?/.exec(record.minExperience)?.[0];
    const skills = Array.isArray(record.skills) ? record.skills.filter(s => typeof s === 'string') : [];
    // The page's visa field is a US form default on India roles too, so it is not read.
    const job = normalize('yc', company.slug, {
      title: record.title,
      jobUrl: 'https://www.ycombinator.com' + record.url,
      // "IN" closing a place is the country; "IN, US" is Indiana and stays.
      location: typeof record.location === 'string'
        ? record.location.replace(/\bIN\b(?=\s*(?:[/;)]|$))/g, 'India') : '',
      descriptionPlain: [skills.length && 'Skills: ' + skills.join(', '), years && years + ' of experience']
        .filter(Boolean).join('\n')
    });
    if (!job) return [];
    const ycBatch = typeof record.companyBatchName === 'string' && record.companyBatchName || company.batch;
    const pay = readPay(record.salaryRange);
    return [{ ...job, summary: job.description, ycBatch, ...employerType && { employerType }, ...pay && { pay }, verifiedAt: new Date(asOf).toISOString() }];
  });
  if (records.length && !jobs.length) throw new Error('No usable postings');
  return jobs;
}

function retryAfter(value) {
  const ms = /^\d+$/.test(value) ? value * 1000 : Date.parse(value) - Date.now();
  return ms >= 0 ? ms : 5000;
}

function store(jobs, asOf, boards) {
  // Pages cached before the summary was kept have it only as the description.
  remember(jobs.filter(j => j.eligibility).map(j => ({ summary: j.description, ...j })), asOf,
    new Set(jobs.filter(j => !j.eligibility).map(j => j.id)), roleKinds(), boards);
}

// The pause YC asked for is kept in the cache file, so a restart honours it.
const paused = () => Date.now() < loadCache().retryAt;
const pause = until => {
  const cache = loadCache();
  atomicWrite(cachePath(), { ...cache, retryAt: Math.max(until, cache.retryAt ?? 0) });
};

// Both the run and an opened role wait out a short 429. A longer one is a pause.
let resumeAt = 0;
function backOff(wait) {
  if (wait > MAX_WAIT) pause(Date.now() + wait);
  else resumeAt = Math.max(resumeAt, Date.now() + wait);
}

const reading = new Map(), failedAt = new Map();
const failedLately = id => Date.now() - failedAt.get(id) < RETRY;

// Resolves to the wait YC asked for, or to nothing. A role already being read is not asked for twice.
function readPosting(job) {
  if (!reading.has(job.id)) reading.set(job.id, requestPosting(job).finally(() => reading.delete(job.id)));
  return reading.get(job.id);
}

async function requestPosting({ id, url, summary, description }) {
  try {
    const response = await get(url);
    if (response.status === 429) return retryAfter(response.headers.get('retry-after'));
    const html = response.ok && await response.text();
    const raw = html && html.length <= MAX_PAGE && pageProps(html)?.job?.description;
    const text = typeof raw === 'string' ? unmarked(htmlToText(raw)).slice(0, MAX_TEXT) : '';
    if (text.length < MIN_TEXT) throw new Error('Posting unavailable');
    keepPosting(id, summary ?? description, text);
    failedAt.delete(id);
  } catch { failedAt.set(id, Date.now()); }
}

// YC postings are written in Markdown, and the reader shows plain text.
const unmarked = text => text.split('\n').filter(line => !/^\s*(?:[-*_]\s*){3,}$/.test(line)).map(line => line
  .replace(/^\s*#{1,6}\s+/, '').replace(/\\$/, '')
  .replace(/\[([^\]]+)\]\([^)\s]+\)/g, '$1')
  .replace(/\*\*|__|`/g, '')
  .replace(/(?<![\w*])([*_])(?=\S)([^*_]+?)(?<=\S)\1(?![\w*])/g, '$2')
  .replace(/\\([^\w\s])/g, '$1').trim()).filter(Boolean).join('\n');

// The stored role, when it still has only its summary.
function unread(id) {
  try {
    const job = getListing(id);
    return job.summaryOnly ? job : undefined;
  } catch { /* gone or blocked; whoever asked reports that */ }
}

// For a role the candidate opens, checks or tailors. Waits a short while; a slower posting still arrives.
export async function readNow(id) {
  const job = unread(id);
  if (!job) return;
  const mine = !reading.has(id);
  if (mine && (failedLately(id) || Date.now() < resumeAt || paused())) return;
  const done = readPosting(job).then(wait => { if (mine && wait !== undefined) backOff(wait); });
  let timer;
  await Promise.race([done, new Promise(resolve => timer = setTimeout(resolve, OPEN_WAIT))])
    .finally(() => clearTimeout(timer));
}

async function crawl(state, asOf) {
  const selected = await companies(asOf);
  const cache = loadCache();
  const pages = {}, queue = [], cached = [], closed = new Map();
  for (const company of selected) {
    const page = cache.pages[company.slug];
    // Pages kept from before pay was read would show it as not given.
    if (page?.withPay && asOf - page.at < TTL) {
      pages[company.slug] = page;
      cached.push(...page.jobs);
      closed.set('yc:' + company.slug, 'closed');
    } else queue.push(company);
  }
  Object.assign(state, { total: selected.length, read: closed.size, stopped: Date.now() < cache.retryAt });
  store(cached, asOf, closed);
  const save = () => atomicWrite(cachePath(), { retryAt: loadCache().retryAt, pages });
  let streak = 0;
  // Two workers. `request` resolves to the wait of a 429, and that item is then asked for again.
  async function drain(queue, request) {
    async function worker() {
      while (queue.length && !(state.stopped ||= paused())) {
        if (resumeAt > Date.now()) {
          await sleep(resumeAt - Date.now());
          continue;
        }
        const item = queue.shift();
        const wait = await request(item);
        if (wait === undefined) {
          streak = 0;
          continue;
        }
        queue.unshift(item);
        backOff(wait);
        if (++streak >= MAX_STREAK || wait > MAX_WAIT) {
          state.stopped = true;
          pause(Date.now() + Math.max(wait, MAX_WAIT));
        }
      }
    }
    await Promise.all([worker(), worker()]);
  }
  await drain(queue, async company => {
    const board = 'yc:' + company.slug;
    try {
      const response = await get(`https://www.ycombinator.com/companies/${company.slug}/jobs`);
      if (response.status === 429) return retryAfter(response.headers.get('retry-after'));
      const html = response.ok && await response.text();
      if (!html || html.length > MAX_PAGE) throw new Error('Page unavailable');
      const jobs = parse(html, company, asOf);
      store(jobs, asOf, new Map([[board, 'closed']]));
      pages[company.slug] = { at: asOf, withPay: true, jobs };
      state.read++;
      save();
    } catch {
      state.failed++;
      store([], asOf, new Map([[board, 'unknown']]));
    }
  });
  // A profile made during the run also wants the pages read before it.
  store(Object.values(pages).flatMap(page => page.jobs), asOf, new Map());

  const kinds = roleKinds();
  const wanted = listings().filter(job => job.summaryOnly && job.eligibility && job.status === 'open' &&
    !job.dismissed && relevant(job, kinds) && !failedLately(job.id));
  state.postings = wanted.length;
  await drain(wanted.map(job => job.id), async id => {
    // It may have been opened, dismissed or closed since the list was made.
    const job = unread(id);
    const wait = job && !job.dismissed && !failedLately(id) ? await readPosting(job) : undefined;
    if (wait === undefined) state.postingsRead++;
    return wait;
  });
}

let running;

export async function searchYC(resume, { asOf = Date.now(), waitMs = 10000 } = {}) {
  if (!running) {
    const state = { total: 0, read: 0, failed: 0, stopped: false, postings: 0, postingsRead: 0 };
    const done = crawl(state, asOf).finally(() => running = undefined);
    done.catch(() => {});
    running = { state, done };
  }
  const { state, done } = running;
  let timer;
  const pending = await Promise.race([done.then(() => false),
    new Promise(resolve => timer = setTimeout(resolve, waitMs, true))]).finally(() => clearTimeout(timer));
  return { pending, ...state, notRead: state.total - state.read,
    results: storedJobs(resume).filter(job => !job.dismissed) };
}
