import { join } from 'node:path';
import { readFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';
import { normalize } from './sources.js';
import { readPay } from './pay.js';
import { decode } from './jobfetch.js';
import { remember } from './listings.js';
import { roleKinds, storedJobs } from './jobs.js';
import { atomicWrite, dir, HttpError } from './store.js';

const DIRECTORY = 'https://yc-oss.github.io/api/companies/hiring.json';
const TTL = 86400000, MAX_PAGE = 5_000_000, MAX_STREAK = 4, MAX_WAIT = 60000;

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

function parse(html, company, asOf) {
  const data = /data-page="([^"]*)"/.exec(html);
  const records = data && JSON.parse(decode(data[1])).props?.jobPostings;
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
    return [{ ...job, ycBatch, ...employerType && { employerType }, ...pay && { pay }, verifiedAt: new Date(asOf).toISOString() }];
  });
  if (records.length && !jobs.length) throw new Error('No usable postings');
  return jobs;
}

function retryAfter(value) {
  const ms = /^\d+$/.test(value) ? value * 1000 : Date.parse(value) - Date.now();
  return ms >= 0 ? ms : 5000;
}

function store(jobs, asOf, boards) {
  remember(jobs, asOf, new Set(jobs.filter(j => !j.eligibility).map(j => j.id)),
    roleKinds(), boards);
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
  store(cached.filter(j => j.eligibility), asOf, closed);
  const save = () => atomicWrite(cachePath(), { retryAt: cache.retryAt, pages });
  let streak = 0, resumeAt = 0;
  async function worker() {
    while (queue.length && !state.stopped) {
      if (resumeAt > Date.now()) {
        await sleep(resumeAt - Date.now());
        continue;
      }
      const company = queue.shift(), board = 'yc:' + company.slug;
      try {
        const response = await get(`https://www.ycombinator.com/companies/${company.slug}/jobs`);
        if (response.status === 429) {
          const wait = retryAfter(response.headers.get('retry-after'));
          queue.unshift(company);
          resumeAt = Math.max(resumeAt, Date.now() + wait);
          if (++streak >= MAX_STREAK || wait > MAX_WAIT) {
            state.stopped = true;
            cache.retryAt = Date.now() + Math.max(wait, MAX_WAIT);
            save();
          }
          continue;
        }
        streak = 0;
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
    }
  }
  await Promise.all([worker(), worker()]);
  // A profile made during the run also wants the pages read before it.
  store(Object.values(pages).flatMap(page => page.jobs).filter(j => j.eligibility), asOf, new Map());
}

let running;

export async function searchYC(resume, { asOf = Date.now(), waitMs = 10000 } = {}) {
  if (!running) {
    const state = { total: 0, read: 0, failed: 0, stopped: false };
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
