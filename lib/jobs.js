import { HttpError } from './store.js';

const india = /\b(india|bengaluru|bangalore|mumbai|delhi|noida|gurugram|gurgaon|hyderabad|pune|chennai|ahmedabad|kolkata|kochi)\b/i;
const cache = new Map();

export async function board(name) {
  if (!/^[\w.-]{1,60}$/.test(name) || name === '.' || name === '..') throw new HttpError(400, 'Invalid Ashby board name');
  const entry = cache.get(name);
  if (entry?.until > Date.now()) return entry.jobs;
  const response = await fetch('https://api.ashbyhq.com/posting-api/job-board/' + name, {
    signal: AbortSignal.timeout(12000), redirect: 'error'
  });
  if (!response.ok) throw new Error('Board unavailable');
  const { jobs } = await response.json();
  if (!Array.isArray(jobs)) throw new Error('Invalid board');
  if (cache.size >= 16) cache.delete(cache.keys().next().value);
  cache.set(name, { until: Date.now() + 900000, jobs });
  return jobs;
}

export function eligible(job) {
  const locations = [job, ...(job.secondaryLocations || [])];
  const geography = [...locations.map(x => x.location), job.descriptionPlain].join(' ');
  if (/\b(exclud(?:es|ing|ed)?|except|outside|not (?:available |hiring )?(?:in|from)|excluding candidates (?:in|from))\s+india\b|\bindia (?:is )?(?:excluded|ineligible)\b/i.test(geography)) return;
  const local = locations.find(x => india.test(x.location) || /^(IN|India)$/i.test(x.address?.postalAddress?.addressCountry));
  if (local) return local.location || 'India';
  const global = locations.find(x => /\b(worldwide|anywhere|global|apac|asia)\b/i.test(x.location));
  if (global && (job.isRemote || /remote/i.test(job.workplaceType + ' ' + global.location)))
    return global.location + ' · Verify India eligibility';
}

export async function discover({ boards, roles }, source = board) {
  if (typeof boards !== 'string' || typeof roles !== 'string' || roles.length > 300)
    throw new HttpError(400, 'Check your search fields');
  const names = [...new Set(boards.split(/[,\s]+/).filter(Boolean))];
  if (!names.length || names.length > 10) throw new HttpError(400, 'Enter 1 to 10 Ashby boards');
  const terms = roles.toLowerCase().split(',').map(s => s.trim()).filter(Boolean);
  const failed = [], results = [];
  await Promise.all(names.map(async company => {
    try {
      for (const job of await source(company)) {
        if (job.isListed === false || !/^https:\/\/jobs\.ashbyhq\.com\//.test(job.jobUrl)) continue;
        if (terms.length && !terms.some(term => job.title.toLowerCase().includes(term))) continue;
        const location = eligible(job);
        if (location) results.push({ company, title: job.title, location, url: job.jobUrl, date: job.publishedAt });
      }
    } catch { failed.push(company); }
  }));
  return { failed, results: results.sort((a,b) => Date.parse(b.date) - Date.parse(a.date)) };
}
