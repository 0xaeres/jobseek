import { createHash } from 'node:crypto';
import { roleMatch } from './rank.js';
import { assessFit } from './fit.js';
import { normalize } from './sources.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWrite, dir, HttpError } from './store.js';

const path = () => join(dir(), 'listings.json');

function load() {
  try { return JSON.parse(readFileSync(path(), 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return {};
  }
}

function view({ listing, state, lastSeen, status = 'open' }) {
  // A record read more than a day ago can no longer be called open.
  if (status === 'open' && Date.now() - Date.parse(listing.verifiedAt) > 86400000) status = 'unknown';
  return { ...listing, ...state, lastSeen, status, ...listing.source === 'yc' && { summaryOnly: summaryOnly(listing) } };
}

// A YC company page gives skills and years. The posting itself is read separately.
const summaryOnly = ({ summary, description }) => summary === undefined || description === summary;

// The rules that judged the summary judge the full posting. A saved or applied role is never hidden.
function judged(listing, state) {
  const { company, title, url, location, workplace, description } = listing;
  const found = normalize('yc', company, { title, jobUrl: url, location, workplaceType: workplace, descriptionPlain: description });
  if (found?.eligibility) return { listing: { ...listing, location: found.location, eligibility: found.eligibility } };
  if (state.saved || state.applied) return { listing: { ...listing, eligibility: 'uncertain' } };
  return { listing, blocked: true };
}

// `summary` is the one the posting was read for.
export function keepPosting(id, summary, text) {
  const entries = load(), entry = entries[id];
  // Gone, taken over by the company's board, or given a new summary while it was read.
  if (!entry || (entry.listing.summary ?? entry.listing.description) !== summary) return;
  Object.assign(entry, judged({ ...entry.listing, summary, description: [summary, text].filter(Boolean).join('\n') }, entry.state));
  atomicWrite(path(), entries);
}

const position = listing => JSON.stringify([listing.company, listing.title, listing.location]
  .map(s => String(s).trim().toLowerCase()));

export function listings() {
  return Object.values(load()).filter(entry => !entry.blocked).map(view);
}

export function relevant(job, families, state = job) {
  return state.saved || state.applied || roleMatch(job, families) !== null;
}

// A dismissed role is kept until it expires, so it cannot come back as new when its profile is made again.
const worthKeeping = (job, families, state) => state?.dismissed || relevant(job, families, state);

// `families` are the role kinds of every search profile, read when this runs. Anything else is deleted.
export function remember(results, asOf = Date.now(), blocked = new Set(), families, boards = new Map()) {
  const entries = load();
  const lastSeen = +new Date(asOf);
  const seen = new Set();
  for (const id of blocked) {
    const entry = entries[id];
    if (!entry) continue;
    if (entry.listing.source !== 'yc') entry.blocked = true;
    // A YC role outside India is not kept, unless the candidate saved it or applied.
    else if (entry.state.saved || entry.state.applied) seen.add(id);
    else delete entries[id];
  }
  const jobs = [];
  const fromBoards = new Map(), fromYC = new Map();
  for (const [id, { listing }] of Object.entries(entries))
    (listing.source === 'yc' ? fromYC : fromBoards).set(position(listing), id);
  for (let listing of results) {
    let dismissed = false, hidden;
    const stored = entries[listing.id];
    // The same summary again keeps the full posting read for it.
    if (listing.source === 'yc' && stored && !summaryOnly(stored.listing) && stored.listing.summary === listing.summary)
      ({ listing, blocked: hidden } = judged({ ...listing, description: stored.listing.description }, stored.state));
    if (!worthKeeping(listing, families, entries[listing.id]?.state)) {
      delete entries[listing.id];
      continue;
    }
    // One role can come from both YC and the company's board; the board record wins.
    if (listing.source === 'yc') {
      const twin = entries[fromBoards.get(position(listing))];
      if (twin) {
        twin.listing.ycBatch ??= listing.ycBatch;
        twin.listing.employerType ??= listing.employerType;
        // YC is the only source of pay, so its latest posting decides, also for its own saved record.
        for (const entry of [twin, entries[listing.id]]) if (entry) entry.listing.pay = listing.pay;
        twin.state.dismissed ||= !!entries[listing.id]?.state.dismissed;
        if (!entries[listing.id]?.state.saved && !entries[listing.id]?.state.applied) delete entries[listing.id];
        continue;
      }
    } else {
      const id = fromYC.get(position(listing)), twin = entries[id];
      if (twin) {
        const { ycBatch, employerType, pay } = twin.listing;
        listing = { ycBatch, ...employerType && { employerType }, pay, ...listing };
        dismissed = twin.state.dismissed;
        if (!twin.state.saved && !twin.state.applied) delete entries[id];
      }
      fromBoards.set(position(listing), listing.id);
    }
    seen.add(listing.id);
    const previous = entries[listing.id];
    if (previous) {
      const { employerType, ycBatch, funding, pay } = previous.listing;
      listing = { employerType, ycBatch, funding, ...listing.source !== 'yc' && { pay }, ...listing };
    }
    const state = previous?.state ?? { saved: false, dismissed, applied: false };
    entries[listing.id] = { listing, state, lastSeen, assessments: previous?.assessments, ...hidden && { blocked: true } };
    jobs.push(view(entries[listing.id]));
  }
  const onYC = new Set(results.filter(listing => listing.source === 'yc').map(position));
  for (const [id, entry] of Object.entries(entries)) {
    if (seen.has(id)) continue;
    const { listing, state } = entry;
    // YC's page for the company was read and no longer has this role, so nothing states its pay.
    if (listing.source !== 'yc' && boards.get('yc:' + String(listing.company).toLowerCase()) === 'closed' && !onYC.has(position(listing))) delete listing.pay;
    const board = listing.source + ':' + listing.company;
    if (boards.has(board)) entry.status = boards.get(board);
    if (!state.saved && !state.applied && (lastSeen - entry.lastSeen >= 60 * 86400000 ||
        // Stored by an older version. A role outside India is never shown.
        listing.source === 'yc' && !listing.eligibility ||
        !worthKeeping(listing, families, state))) delete entries[id];
  }
  atomicWrite(path(), entries);
  return jobs;
}

function find(entries, id) {
  if (!Object.hasOwn(entries, id) || entries[id].blocked) throw new HttpError(404, 'Listing not found');
  return entries[id];
}

export function getListing(id) {
  return view(find(load(), id));
}

export function updateListing(id, changes) {
  const entries = load();
  const entry = find(entries, id);
  if (!changes || !Object.keys(changes).length ||
      Object.keys(changes).some(key => !Object.hasOwn(entry.state, key) || typeof changes[key] !== 'boolean'))
    throw new HttpError(400, 'Check the listing state');
  Object.assign(entry.state, changes);
  atomicWrite(path(), entries);
  return view(entry);
}

const running = new Map();

export async function assessListing(id, resume, provider) {
  const entry = find(load(), id);
  const { company, title, location, description, url, workplace, date } = entry.listing;
  if (entry.listing.source === 'yc' && summaryOnly(entry.listing))
    throw new HttpError(422, 'A fit check needs the full posting, and Jobseek could not read it. Open the original posting to read it.');
  const key = createHash('sha256').update(JSON.stringify([
    company, title, location, description, url, workplace, date, resume, provider
  ])).digest('hex');
  if (entry.assessments?.[provider]?.key === key) return entry.assessments[provider].value;
  if (running.has(key)) return running.get(key);
  const request = assessFit(entry.listing, resume, provider).then(value => {
    // Re-read after the provider call to preserve concurrent state changes.
    const entries = load();
    if (entries[id]) {
      entries[id].assessments ??= {};
      entries[id].assessments[provider] = { key, value };
      atomicWrite(path(), entries);
    }
    return value;
  }).finally(() => running.delete(key));
  running.set(key, request);
  return request;
}
