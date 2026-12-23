import { createHash } from 'node:crypto';
import { decode, htmlToText } from './jobfetch.js';
import { HttpError } from './store.js';

const cache = new Map();

export function boardKey(name) {
  if (typeof name !== 'string' || !/^(?:(greenhouse|lever|ashby):)?[\w.-]{1,60}$/.test(name) || /(^|:)\.{1,2}$/.test(name))
    throw new HttpError(400, 'Invalid job board name');
  return name.includes(':') ? name : 'ashby:' + name;
}

const india = /\b(india|bengaluru|bangalore|mumbai|delhi|noida|gurugram|gurgaon|hyderabad|pune|chennai|ahmedabad|kolkata|kochi|trivandrum|jaipur|indore|coimbatore)\b/i;
const foreign = /\b(?:USA?|united states|canada|north america|UK|united kingdom|europe|EU|EMEA|australia|singapore|latam|americas|brazil|pakistan|germany|france|japan)\b/i;

function restriction(text) {
  const plain = text.replace(/U\.S\.(?:A\.?)?/gi, 'USA').replace(/\s+/g, ' ')
    .replace(/\bus only\b/g, '')
    .replace(/\bIN\b(?=\s*[,).;]|$)/g, 'India');
  const negative = /\b(?:not (?:currently |yet |able to )?(?:accept\w*|hir\w*|consider\w*)|cannot hire|can't hire|unable to hire|no (?:hiring|candidates|applicants|applications)|(?:job|role|position|hiring|location|applicants?|candidates?) (?:is |are )?not (?:available|eligible|open|supported)|not (?:available|open) to (?:applicants|candidates))\b[^.!?;]{0,75}\bindia\b/i;
  const excluded = /\b(?:exclud(?:e[sd]?|ing)|except(?: for)?|other than)\b(?:(?!\bincluding\b)[^.!?;]){0,65}\bindia\b/i;
  const denied = /\bindia\b[^.!?;]{0,55}\b(excluded|ineligible|unavailable|not (?:currently )?(?:eligible|allowed|supported|accepted|considered|available|included|permitted|hiring|a supported location)|cannot apply|need not apply)\b/i;
  const outside = /(?:^|[.!;]\s*|\b(?:(?:candidates?|applicants?) (?:must be |are )?(?:based |located )?|reside |live |must be (?:based |located )?|remote |hiring ))outside (?:of )?india\b/i;
  if (negative.test(plain) || excluded.test(plain) || denied.test(plain) || outside.test(plain)) return 'excluded';
  const region = /\b(?:must (?:be (?:based|located|resident) in|reside (?:in|within)|live in)|authorized to work in|(?:hiring|location|role|position|applicants?) (?:is |are )?(?:restricted|limited) to|only (?:open to|available (?:to|in)|hir(?:e|ing) in|(?:applicants|candidates) (?:based |located )?(?:from|in))|(?:open|available) only (?:to|in)) ([^.!?;]{1,120})/gi;
  for (const [, place] of plain.matchAll(region)) {
    if (foreign.test(place) && !/^(?:the )?[^,;]{0,45}\b(?:or|and)\s+india\b/i.test(place) && !/^india\b/i.test(place)) return 'foreign';
  }
  if (/\b(?:USA?|united states|canada|north america|uk|united kingdom|europe|eu|emea|australia|singapore|latam|americas)(?: residents?| citizens?)?[ -]+only\b(?! if)|\b(?:must be (?:a )?(?:USA?|united states) citizen|USA?-based|remote \(USA?\))/i.test(plain)) return 'foreign';
}

export function excludesIndia(text) {
  return Boolean(restriction(text));
}

function indiaLocation(job) {
  const locations = [job, ...(job.secondaryLocations || [])];
  const limits = [job.title, job.descriptionPlain, ...locations.map(x => x.location)].filter(Boolean).map(restriction);
  if (limits.includes('excluded')) return;
  const local = locations.find(x => /^(IN|India)$/i.test(x.address?.postalAddress?.addressCountry) ||
    (india.test(x.location) && !/\b(?:Delhi,\s*NY|Hyderabad,\s*Pakistan)\b/i.test(x.location)));
  if (limits.includes('foreign')) {
    if (local === job) return { location: local.location || 'India', eligibility: 'uncertain' };
    return;
  }
  if (local) return { location: local.location || 'India', eligibility: 'confirmed' };
  const global = locations.find(x => /\b(worldwide|anywhere|global|apac|asia)\b/i.test(x.location));
  if (global && (job.isRemote || /remote/i.test(job.workplaceType + ' ' + global.location)))
    return { location: global.location, eligibility: 'uncertain' };
}

export function eligible(job) {
  const match = indiaLocation(job);
  if (match) return match.location + (match.eligibility === 'uncertain' ? ' · Verify India eligibility' : '');
}

function safeLink(raw, source, company) {
  if (typeof raw !== 'string' || raw.length > 3000 || !/^https:\/\//.test(raw) || /[\s\\]/.test(raw)) return false;
  const url = URL.parse(raw);
  if (!url || url.username || url.password || url.port) return false;
  if (source === 'ashby') return url.hostname === 'jobs.ashbyhq.com';
  if (source === 'lever') return url.hostname === 'jobs.lever.co';
  if (source === 'yc') return url.hostname === 'www.ycombinator.com' && url.pathname.startsWith('/companies/');
  if (/^(boards|job-boards)\.greenhouse\.io$/.test(url.hostname)) return true;
  // Some Greenhouse boards publish links on the employer's own domain.
  const domain = url.hostname.match(/(?:^|\.)([a-z0-9-]+)\.((?:co\.)?[a-z]{2,})$/);
  if (!domain) return false;
  const name = company.toLowerCase().replace(/[-_.]/g, '');
  return name && (domain[1].replaceAll('-', '').includes(name) || domain[1] + domain[2] === name);
}

export function normalize(source, company, job) {
  if (!job || job.isListed === false) return;
  let { title, jobUrl: url, publishedAt: date, descriptionPlain: description = '', workplaceType: workplace = '' } = job;
  let places = job;
  if (source === 'greenhouse') {
    url = job.absolute_url;
    date = job.first_published;
    description = htmlToText(decode(job.content || ''));
    places = { location: job.location?.name, descriptionPlain: description };
  } else if (source === 'lever') {
    title = job.text;
    url = job.hostedUrl;
    date = Number.isFinite(job.createdAt) && Math.abs(job.createdAt) <= 8.64e15 ? new Date(job.createdAt).toISOString() : '';
    description = [description, ...(job.lists || []).flatMap(list => [list.text, htmlToText(list.content || '')]),
      job.additionalPlain].filter(Boolean).join('\n');
    places = { location: job.categories?.location, workplaceType: workplace, descriptionPlain: description,
      address: { postalAddress: { addressCountry: job.country } },
      secondaryLocations: job.categories?.allLocations?.map(location => ({ location })) };
  }
  if (typeof title !== 'string' || !title.trim() || !safeLink(url, source, company)) return;
  const { location = places.location || '', eligibility } = indiaLocation({ ...places, title }) || {};
  workplace = workplace.toLowerCase();
  if (workplace === 'on-site') workplace = 'onsite';
  if (workplace === 'unspecified') workplace = 'unknown';
  if (!workplace) workplace = job.isRemote || /remote/i.test(location) ? 'remote' : /hybrid/i.test(location) ? 'hybrid' : 'unknown';
  if (typeof date !== 'string' || !Number.isFinite(Date.parse(date))) date = '';
  if (typeof location !== 'string' || typeof description !== 'string') return;
  const id = createHash('sha256').update(url).digest('hex');
  const postingId = source === 'greenhouse' && job.id != null ? String(job.id) : undefined;
  return { id, postingId, source, company, title, location, eligibility, workplace, url, date, description };
}

const pending = new Map(), waiting = [];
let active = 0;

async function limitedRead(key) {
  if (active >= 8) await new Promise(resolve => waiting.push(resolve));
  else active++;
  try { return await fetchBoard(key); }
  finally {
    pending.delete(key);
    if (waiting.length) waiting.shift()();
    else active--;
  }
}

export async function postings(name) {
  const key = boardKey(name);
  const entry = cache.get(key);
  if (entry?.until > Date.now()) return entry.jobs;
  if (!pending.has(key)) pending.set(key, limitedRead(key));
  return pending.get(key);
}

async function fetchBoard(key) {
  const [source, company] = key.split(':');
  const url = {
    greenhouse: `https://boards-api.greenhouse.io/v1/boards/${company}/jobs?content=true`,
    lever: `https://api.lever.co/v0/postings/${company}?mode=json`,
    ashby: `https://api.ashbyhq.com/posting-api/job-board/${company}`
  }[source];
  const response = await fetch(url, { signal: AbortSignal.timeout(12000), redirect: 'error' });
  if (!response.ok) throw new Error('Board unavailable');
  const data = await response.json();
  const records = source === 'lever' ? data : data.jobs;
  const jobs = records.map(job => {
    try { return normalize(source, company, job); }
    catch { return undefined; }
  }).filter(Boolean);
  if (!jobs.length && records.some(job => job?.isListed !== false))
    throw new Error('No usable postings');
  if (cache.size >= 64) cache.delete(cache.keys().next().value);
  cache.set(key, { until: Date.now() + 900000, jobs });
  return jobs;
}

// Company types of the starter boards, set by hand on 2026-12-23. Every other starter board is a scale-up.
const large = new Set('databricks rubrik stripe mongodb gitlab inmobi coinbase newrelic okta zscaler purestorage netskope twilio toast samsara commvault roku snowflake openai paytm meesho cred'.split(' '));
const small = new Set('smallest ema fampay sarvam'.split(' '));

export const starterBoards = [
  // Lever responds slowest, so its boards start first and share the wait.
  ...'cred meesho paytm zeta hevodata fampay mindtickle jumpcloud'.split(' ').map(s => 'lever:' + s),
  ...'databricks gleanwork rubrik togetherai stripe mongodb gitlab sumologic observeai turing inmobi coinbase druva newrelic okta zscaler purestorage netskope sigmoid twilio toast samsara commvault roku'.split(' ').map(s => 'greenhouse:' + s),
  ...'sarvam elevenlabs deepgram supabase openai atlan ema harvey snowflake smallest clickhouse kong'.split(' ').map(s => 'ashby:' + s)
];
const boardTypes = new Map(starterBoards.map(board => {
  const company = board.split(':')[1];
  return [board, large.has(company) ? 'multinational' : small.has(company) ? 'startup' : 'scale-up'];
}));

// A type read from YC wins. Undefined when the company's size is unknown.
export const companyType = ({ employerType, source, company }) => employerType ?? boardTypes.get(source + ':' + company);
