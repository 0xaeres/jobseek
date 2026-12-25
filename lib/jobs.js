import { listings, remember, relevant } from './listings.js';
import { createHash, randomUUID } from 'node:crypto';
import { constants, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { atomicWrite, dir, HttpError, noteOf, read, validate } from './store.js';
import * as variants from './variants.js';
import { postings, boardKey, starterBoards } from './sources.js';
import { closeKind, defaults, rank, readyKinds, roleFit } from './rank.js';
import { ABOUT_MAX, MOST, named } from './profiles.js';
import { payError } from './pay.js';
export { eligible } from './sources.js';

const path = () => join(dir(), 'preferences.json');
// Boards, companies to leave out and the About me note are shared. Every other field belongs to one search profile.
const { excludedCompanies: noCompanies, ...ranking } = defaults;
// `focus` is what to lead with in an application. It does not affect ranking.
const own = { ...ranking, focus: '' };

function load() {
  let text = '', stored;
  try { text = readFileSync(path(), 'utf8').trim(); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  try { stored = JSON.parse(text || '{}'); } catch { /* reported below */ }
  if (!stored || typeof stored !== 'object' || Array.isArray(stored) || stored.profiles !== undefined &&
      !(Array.isArray(stored.profiles) && stored.profiles.length && stored.profiles.every(p => typeof p?.id === 'string' && typeof p.name === 'string') &&
        new Set(stored.profiles.map(p => p.id)).size === stored.profiles.length))
    throw new HttpError(500, 'Your search preferences file is damaged, so nothing was changed. Repair or remove preferences.json in the Jobseek data folder.');
  const { boards = starterBoards, excludedCompanies = noCompanies, chosen = false, aboutMe, active, profiles, ...flat } = stored;
  // A file from before search profiles is one flat set of fields.
  const all = (profiles ?? [{ ...flat, id: 'main', name: named(flat.roleFamilies ?? own.roleFamilies) }]).map(p => ({ ...own, ...p }));
  return { boards, excludedCompanies, chosen, aboutMe, active: all.some(p => p.id === active) ? active : all[0].id, profiles: all };
}

function save(state) {
  try {
    if (!JSON.parse(readFileSync(path(), 'utf8').trim() || '{}').profiles)
      copyFileSync(path(), join(dir(), 'preferences.v1.json'), constants.COPYFILE_EXCL);
  } catch (error) { if (!['ENOENT', 'EEXIST'].includes(error.code)) throw error; }
  atomicWrite(path(), state);
}

function find(profiles, id) {
  const profile = profiles.find(p => p.id === id);
  if (!profile) throw new HttpError(410, 'This search profile was deleted. Choose another one.');
  return profile;
}

// One profile's fields beside the shared ones. `active` is the profile they belong to.
export function preferences(id) {
  const { profiles, aboutMe, ...shared } = load(), note = noteOf(aboutMe);
  const { id: active, checked, ...fields } = find(profiles, id ?? shared.active);
  return { ...shared, ...note && { aboutMe: note }, ...fields, active, profiles: profiles.map(({ id, name }) => ({ id, name })) };
}

// What storage keeps: the role kinds of every profile.
export const roleKinds = () => [...new Set(load().profiles.flatMap(p => p.roleFamilies))];

function settings(input, id) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Check your search fields');
  const prefs = preferences(id);
  for (const key of [...Object.keys(defaults), 'boards', 'focus']) {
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
  if (Object.hasOwn(input, 'roleFamilies') && !prefs.roleFamilies.length) throw new HttpError(400, 'Name at least one kind of role.');
  if (!['balanced','startup','scale-up','multinational'].includes(prefs.employerType) ||
      !['any','remote','hybrid','onsite'].includes(prefs.workplace) ||
      typeof prefs.roles !== 'string' || prefs.roles.length > 300 ||
      typeof prefs.focus !== 'string' || prefs.focus.length > 500 ||
      typeof prefs.preferYC !== 'boolean' || typeof prefs.preferRecentlyFunded !== 'boolean' ||
      !Number.isSafeInteger(prefs.fundingWindowDays) || prefs.fundingWindowDays < 1)
    throw new HttpError(400, 'Check your search preferences');
  const problem = payError(prefs.pay);
  if (problem) throw new HttpError(400, problem);
  if (prefs.pay) {
    const { currency, min, max } = prefs.pay;
    prefs.pay = { currency, min, max };
  }
  return prefs;
}

function naming(name, others) {
  const text = typeof name === 'string' ? name.trim().replace(/\s+/g, ' ') : '';
  if (!text || text.length > 40) throw new HttpError(400, 'Give the search profile a name of up to 40 characters.');
  if (others.some(p => p.name.toLowerCase() === text.toLowerCase())) throw new HttpError(400, `You already have a search profile called ${text}.`);
  return text;
}

const fieldsOf = prefs => Object.fromEntries(Object.keys(own).map(key => [key, prefs[key]]));

export function savePreferences(input, id) {
  const prefs = settings(input, id), state = load();
  if (Object.hasOwn(input, 'aboutMe')) {
    const note = typeof input.aboutMe === 'string' ? input.aboutMe.trim() : null;
    if (note === null || note.length > ABOUT_MAX)
      throw new HttpError(400, 'The About me note must be text of up to 2,000 characters. Nothing was saved.');
    state.aboutMe = note || undefined;
  }
  const profile = find(state.profiles, prefs.active);
  if (Object.hasOwn(input, 'name')) profile.name = naming(input.name, state.profiles.filter(p => p !== profile));
  Object.assign(profile, fieldsOf(prefs));
  save({ ...state, boards: prefs.boards, excludedCompanies: prefs.excludedCompanies, chosen: state.chosen || Object.hasOwn(input, 'employerType') });
  return preferences(profile.id);
}

// The new profile starts with the other settings of the profile `from`, but not with its resume or its note.
export function createProfile(input, from) {
  const { roleFamilies, employerType } = input ?? {};
  const prefs = settings({ roleFamilies, ...employerType !== undefined && { employerType } }, from), state = load();
  if (state.profiles.length >= MOST) throw new HttpError(409, `Jobseek keeps up to ${MOST} search profiles. Delete one to add another.`);
  const profile = { id: randomUUID(), name: naming(input.name, state.profiles), ...fieldsOf(prefs), focus: '' };
  save({ ...state, active: profile.id, profiles: [...state.profiles, profile] });
  return preferences();
}

// Gives kinds of role a profile of their own. This one keeps the kinds in `keep`, its resume and note, and its name unless `name` is given. `drop` is in neither.
// Together they must be the kinds stored now, so a change made in another window is never lost.
export function splitProfile(id, input) {
  const state = load(), profile = find(state.profiles, id);
  const { profiles: parts, keep, drop = [] } = input ?? {};
  if (![parts, keep, drop].every(Array.isArray) || !parts.length || !keep.length) throw new HttpError(400, 'Choose which kinds of role get their own profile.');
  const sorted = kinds => JSON.stringify([...kinds].sort());
  if (sorted([...keep, ...drop, ...parts.map(part => part?.kind)]) !== sorted(new Set(profile.roleFamilies)))
    throw new HttpError(409, 'The kinds of role of this profile have changed, so nothing was split. Check them and try again.');
  if (state.profiles.length + parts.length > MOST) throw new HttpError(409, `Jobseek keeps up to ${MOST} search profiles. Give fewer kinds their own.`);
  const others = fieldsOf(profile);
  if (input.name !== undefined) profile.name = naming(input.name, state.profiles.filter(p => p !== profile));
  for (const { name, kind } of parts)
    state.profiles.push({ id: randomUUID(), name: naming(name, state.profiles), ...others, roleFamilies: [kind], focus: '' });
  profile.roleFamilies = keep;
  save(state);
  return preferences(id);
}

export function openProfile(id) {
  const state = load();
  save({ ...state, active: find(state.profiles, id).id });
  return preferences();
}

// Only the search settings go. Stored roles, applications and the profile's resume file are not touched.
export function deleteProfile(id) {
  const state = load(), profile = find(state.profiles, id);
  if (state.profiles.length === 1) throw new HttpError(409, 'This is your only search profile, so it cannot be deleted.');
  const profiles = state.profiles.filter(p => p !== profile);
  save({ ...state, profiles, active: state.active === id ? profiles[0].id : state.active });
  return preferences();
}

// The same content gives the same hash, however its fields are ordered and its empty ones are written.
function content(value) {
  if (Array.isArray(value)) value = value.map(content).filter(item => item !== undefined);
  else if (value && typeof value === 'object')
    value = Object.keys(value).sort().map(key => [key, content(value[key])]).filter(([, item]) => item !== undefined);
  return value === null || value === '' || Array.isArray(value) && !value.length ? undefined : value;
}
export const contentHash = value => createHash('sha256').update(JSON.stringify(content(value)) ?? '').digest('hex');

const SECTIONS = ['contact', 'basics', 'work', 'projects', 'skills', 'education', 'awards'];
function sectionHashes(resume) {
  const { name, email, phone, url, location, profiles, ...basics } = resume.basics ?? {};
  const parts = { ...resume, basics, contact: { name, email, phone, url, location, profiles } };
  return Object.fromEntries(SECTIONS.map(key => [key, contentHash(parts[key])]));
}

// The profile's own resume, or undefined when it has none or the file is gone.
function linkedResume({ name, resume: slug }) {
  if (!slug) return;
  try { return validate(variants.get(slug).resume); }
  catch (error) {
    if (error.status === 404) return;
    throw new HttpError(500, `The resume of “${name}” could not be read. Repair ${slug}.json in the variants folder of the Jobseek data folder, or choose the master resume for this profile in Settings.`);
  }
}

// The one place that decides which resume a profile uses.
export function resumeOf(id) {
  const { active, profiles } = load();
  return linkedResume(find(profiles, id ?? active)) ?? read();
}

export const linkedSlugs = () => load().profiles.map(p => p.resume).filter(Boolean);

// Copies the master resume for a profile. A profile that already has a resume keeps it.
export function makeResume(id) {
  const state = load(), profile = find(state.profiles, id);
  if (!linkedResume(profile)) {
    const master = read();
    if (!master.basics?.name?.trim()) throw new HttpError(400, 'Add your name and experience to the master resume first.');
    profile.resume = variants.create({ title: profile.name, company: '', resume: master }, linkedSlugs());
    profile.checked = sectionHashes(master);
    try { save(state); }
    catch (error) { variants.remove(profile.resume); throw error; }
  }
  return preferences(id);
}

// Only the link goes. The file stays as an ordinary copy.
export function unlinkResume(id) {
  const state = load(), profile = find(state.profiles, id);
  delete profile.resume;
  delete profile.checked;
  save(state);
  return preferences(id);
}

// `seen` holds the hashes the notice was shown for, so a later change to the master is still named.
export function checkResume(id, seen) {
  const state = load(), profile = find(state.profiles, id);
  if (!seen || typeof seen !== 'object' || Array.isArray(seen) ||
      !Object.entries(seen).every(([key, hash]) => SECTIONS.includes(key) && typeof hash === 'string'))
    throw new HttpError(400, 'Check the sections marked as checked.');
  profile.checked = { ...profile.checked, ...seen };
  save(state);
  return preferences(id);
}

// Preferences for the interface. Each profile names the resume in use ('' is the master), what is wrong with its own,
// and the hashes of master sections changed since that was made or checked.
export function withResumes(prefs) {
  let master = {};
  try { master = sectionHashes(read()); } catch { /* the Resume page explains an unreadable master */ }
  const profiles = load().profiles.map(profile => {
    const { id, name, roleFamilies, focus, resume = '', checked } = profile;
    let problem = '';
    try { if (resume && !linkedResume(profile)) problem = 'missing'; } catch { problem = 'unreadable'; }
    const changed = resume && checked && !problem ? Object.entries(master).filter(([key, hash]) => checked[key] !== hash) : [];
    return { id, name, roleFamilies, focus, resume: problem === 'missing' ? '' : resume, problem, changed: Object.fromEntries(changed) };
  });
  return { ...prefs, profiles, readyKinds: Object.keys(readyKinds) };
}

const lower = text => text.toLowerCase();
// The kinds of role the boards were last read for.
// shortcut: forgotten when Jobseek closes, which is right again after the search every start makes. Store it if that search goes.
let searched = new Set();

// How many stored roles a list with these kinds would show as focused, together and one by one. Reads no board.
// `searched` is false when a low count says little, because roles are only kept for kinds a profile asks for.
export function matches(input) {
  const { roleFamilies, excludedCompanies } = settings({ roleFamilies: input?.roleFamilies });
  const now = Date.now(), asked = roleKinds().map(lower);
  const shown = listings().filter(job => !job.dismissed && (job.status !== 'closed' || job.saved || job.applied));
  const count = kinds => shown.filter(job => roleFit(job, kinds)?.by && rank(job, {}, { roleFamilies: kinds, excludedCompanies }, now)).length;
  return { count: count(roleFamilies), kinds: roleFamilies.map(kind => {
    const n = count([kind]);
    return { kind, count: n, searched: asked.includes(lower(kind)) && (n > 0 || searched.has(lower(kind))), ...!n && { close: closeKind(kind, roleFamilies) } };
  }) };
}

export async function search(input, resume, id) {
  return discover(settings(input, id), resume, Date.now(), remember);
}

export async function discover(preferences, resume = {}, asOf = Date.now(), persist) {
  const failed = [], unique = [], blocked = new Set();
  const urls = new Set(), positions = new Set();
  const names = [...new Set(preferences.boards)];
  const boards = await Promise.allSettled(names.map(postings));
  const verifiedAt = new Date(asOf).toISOString();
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
      unique.push({ ...job, verifiedAt });
    }
  }
  const allowed = unique.filter(job => !blocked.has(job.id));
  const missing = new Map(names.map(name => [boardKey(name), failed.includes(name) ? 'unknown' : 'closed']));
  const kinds = persist && roleKinds();
  if (persist && failed.length < names.length) searched = new Set(kinds.map(lower));
  const kept = (persist ? persist(allowed, asOf, blocked, kinds, missing) : allowed)
    .filter(job => relevant(job, preferences.roleFamilies));
  return { failed, hidden: allowed.length - kept.length,
    results: ranked(kept.filter(job => !job.dismissed), resume, preferences, asOf) };
}

// The roles of one profile, and every saved or applied role.
export function storedJobs(resume, prefs = preferences()) {
  return ranked(listings().filter(job => relevant(job, prefs.roleFamilies)), resume, prefs, Date.now());
}

function ranked(jobs, resume, preferences, asOf) {
  const results = [];
  for (const job of jobs) {
    const fit = rank(job, resume, preferences, asOf);
    const { description, ...summary } = job;
    if (fit) results.push({ ...summary, ...fit, inProfile: fit.focus !== null });
  }
  return results.sort((a,b) => b.score - a.score);
}
