import { listings, remember, relevant } from './listings.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWrite, dir, HttpError } from './store.js';
import { postings, boardKey, starterBoards } from './sources.js';
import { defaults, rank } from './rank.js';
export { eligible } from './sources.js';

export function preferences() {
  try { return JSON.parse(readFileSync(join(dir(), 'preferences.json'), 'utf8')); }
  catch (error) {
    if (error.code !== 'ENOENT') throw error;
    return { ...defaults, boards: starterBoards, chosen: false };
  }
}

function settings(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Check your search fields');
  const prefs = preferences();
  for (const key of [...Object.keys(defaults), 'boards']) {
    if (Object.hasOwn(input, key)) prefs[key] = input[key];
  }
  if (typeof prefs.boards === 'string') prefs.boards = prefs.boards.split(/[,\s]+/).filter(Boolean);
  for (const key of ['boards', 'locations', 'roleFamilies', 'excludedCompanies']) {
    const values = prefs[key];
    if (!Array.isArray(values) || values.length > 100 || !values.every(s => typeof s === 'string' && s.trim() && s.length <= 100))
      throw new HttpError(400, 'Check ' + key);
    prefs[key] = [...new Set(values.map(s => key === 'boards' ? boardKey(s.trim()) : s.trim()))];
  }
  if (!prefs.boards.length) prefs.boards = starterBoards;
  if (!['balanced','startup','scale-up','multinational'].includes(prefs.employerType) ||
      !['any','remote','hybrid','onsite'].includes(prefs.workplace) ||
      typeof prefs.roles !== 'string' || prefs.roles.length > 300 ||
      typeof prefs.preferYC !== 'boolean' || typeof prefs.preferRecentlyFunded !== 'boolean' ||
      !Number.isSafeInteger(prefs.fundingWindowDays) || prefs.fundingWindowDays < 1)
    throw new HttpError(400, 'Check your search preferences');
  return prefs;
}

export function savePreferences(input) {
  const prefs = settings(input);
  if (Object.hasOwn(input, 'employerType')) prefs.chosen = true;
  atomicWrite(join(dir(), 'preferences.json'), prefs);
  return prefs;
}

export async function search(input, resume) {
  return discover(settings(input), resume, Date.now(), remember);
}

export async function discover(preferences, resume = {}, asOf = Date.now(), persist) {
  const failed = [], unique = [], blocked = new Set();
  const urls = new Set(), positions = new Set();
  const names = [...new Set(preferences.boards)];
  const boards = await Promise.allSettled(names.map(postings));
  for (const [index, response] of boards.entries()) {
    if (response.status === 'rejected') {
      failed.push(names[index]);
      continue;
    }
    for (const job of response.value) {
      if (!job.eligibility) {
        blocked.add(job.id);
        continue;
      }
      if (urls.has(job.url)) continue;
      urls.add(job.url);
      const position = JSON.stringify([job.company, job.title, job.location].map(s => s.trim().toLowerCase()));
      if (positions.has(position)) continue;
      positions.add(position);
      unique.push(job);
    }
  }
  const allowed = unique.filter(job => !blocked.has(job.id));
  const missing = new Map(names.map(name => [boardKey(name), failed.includes(name) ? 'unknown' : 'closed']));
  const kept = persist ? persist(allowed, asOf, blocked, preferences.roleFamilies, missing)
    : allowed.filter(job => relevant(job, preferences.roleFamilies));
  return { failed, hidden: allowed.length - kept.length,
    results: ranked(kept.filter(job => !job.dismissed), resume, preferences, asOf) };
}

export function storedJobs(resume) {
  const prefs = preferences();
  return ranked(listings().filter(job => relevant(job, prefs.roleFamilies)), resume, prefs, Date.now());
}

function ranked(jobs, resume, preferences, asOf) {
  const results = [];
  for (const job of jobs) {
    const fit = rank(job, resume, preferences, asOf);
    const { description, ...summary } = job;
    if (fit) results.push({ ...summary, ...fit });
  }
  return results.sort((a,b) => b.score - a.score);
}
