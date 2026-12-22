import { createHash } from 'node:crypto';
import { roleMatch } from './rank.js';
import { assessFit } from './fit.js';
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

const view = entry => ({ ...entry.listing, ...entry.state, lastSeen: entry.lastSeen, status: entry.status ?? 'open' });

export function listings() {
  return Object.values(load()).filter(entry => !entry.blocked).map(view);
}

export function relevant(job, families, state = job) {
  return state.saved || state.applied || roleMatch(job, families) !== null;
}

export function remember(results, asOf = Date.now(), blocked = new Set(), families, boards = new Map()) {
  const entries = load();
  const lastSeen = +new Date(asOf);
  for (const id of blocked) {
    if (entries[id]) entries[id].blocked = true;
  }
  const seen = new Set();
  const jobs = [];
  for (let listing of results) {
    if (!relevant(listing, families, entries[listing.id]?.state)) {
      delete entries[listing.id];
      continue;
    }
    seen.add(listing.id);
    const previous = entries[listing.id];
    if (previous) {
      const { employerType, ycBatch, funding } = previous.listing;
      listing = { employerType, ycBatch, funding, ...listing };
    }
    const state = previous?.state ?? { saved: false, dismissed: false, applied: false };
    entries[listing.id] = { listing, state, lastSeen, assessments: previous?.assessments };
    jobs.push(view(entries[listing.id]));
  }
  for (const [id, entry] of Object.entries(entries)) {
    if (seen.has(id)) continue;
    const { listing, state } = entry;
    const board = listing.source + ':' + listing.company;
    if (boards.has(board)) entry.status = boards.get(board);
    if (!state.saved && !state.applied && (lastSeen - entry.lastSeen >= 60 * 86400000 ||
        !relevant(listing, families, state))) delete entries[id];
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
