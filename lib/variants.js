import { reviewClaims, exactEvidence } from './impact.js';
import { readFileSync, readdirSync, existsSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { aboutMe, dir, validate, atomicWrite, HttpError } from './store.js';

const MAX_VARIANTS = 200;
const MAX_JOBTEXT = 50 * 1024;
const SLUG = /^[a-z0-9-]{1,64}$/;

const vdir = () => join(dir(), 'variants');
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const score = (s) => s === null || (isObj(s) && Number.isFinite(s.matched) && Number.isFinite(s.total));
const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

// Every route funnels through here: a bad slug is just "not found", before any disk access.
function path(slug) {
  if (!SLUG.test(slug)) throw new HttpError(404, 'Variant not found');
  return join(vdir(), `${slug}.json`);
}

function load(slug) {
  const f = path(slug);
  let text;
  try { text = readFileSync(f, 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') throw new HttpError(404, 'Variant not found'); throw e; }
  try {
    const v = JSON.parse(text);
    if (!isObj(v) || !isObj(v.meta) || !isObj(v.resume)) throw 0;
    v.meta.status ??= 'draft';
    v.meta.statusAt ??= v.meta.createdAt || null;
    v.meta.followUpAt ??= null;
    recheck(v.resume,v.meta);
    return v;
  } catch { throw new HttpError(500, 'Corrupt variant file on disk; delete it'); }
}

const files = () => { try { return readdirSync(vdir()).filter((f) => f.endsWith('.json')); } catch { return []; } };

let last = 0;
const stamp = () => new Date((last = Math.max(Date.now(), last + 1))).toISOString();

function documents({ letter = '', outreach = '', jobUrl = '', recipient = '', founder = '', angle = '' }) {
  if (![letter, outreach, jobUrl, recipient, founder, angle].every(x => typeof x === 'string' && x.length <= 50000))
    throw new HttpError(400, 'Invalid application documents');
  if (recipient.length > 254 || founder.length > 80 || angle.length > 1500)
    throw new HttpError(400, 'Shorten the recipient or company note.');
  return { letter, outreach, jobUrl, recipient, founder, angle };
}

function recheck(resume,meta,confirmClaims) {
  // The note is read for the check and never stored with the application.
  const evidence = {...meta, aboutMe: aboutMe()};
  meta.claims = reviewClaims(resume,evidence);
  // Only a claim exactly as the reader saw it is confirmed.
  const confirms = claim => Array.isArray(confirmClaims) &&
    confirmClaims.some(c => ['document','text','warning'].every(key => c?.[key] === claim[key]));
  const agreed = meta.claims.filter(claim => claim.warning && confirms(claim));
  for (const claim of agreed) {
    meta.confirmed ??= {};
    (meta.confirmed[claim.document] ??= []).push(claim.text+'\n'+claim.warning);
  }
  // Checked again, so a second problem with a confirmed sentence shows at once.
  if (agreed.length) meta.claims = reviewClaims(resume,{...evidence,confirmed:meta.confirmed});
  for (const requirement of meta.requirements || [])
    requirement.gap = !exactEvidence(requirement,resume,meta.answers);
}

// Second read marks are only ever added here. The owner's confirmation is what clears one.
function addMarks(meta, marks) {
  if (!Array.isArray(marks) || marks.length > 2000 || !marks.every(u => ['letter','outreach'].includes(u?.document) &&
      typeof u.text === 'string' && u.text && u.text.length <= 50000))
    throw new HttpError(400, 'Invalid second read marks.');
  const all = [...new Map([...meta.unsupported || [], ...marks].map(({document,text}) => [document+' '+text, {document,text}])).values()];
  // Past 200, the oldest marks whose words are gone make room. One still in its document stays.
  let spare = all.length - 200;
  meta.unsupported = all.filter(u => spare <= 0 || meta[u.document]?.includes(u.text) || !spare--);
}

function writing(resume, meta, input = {}) {
  const {status = meta.status || 'draft', followUpAt = meta.followUpAt ?? null} = input;
  if (!['draft','applied','interviewing','offer','rejected','closed'].includes(status) ||
      (followUpAt !== null && (typeof followUpAt !== 'string' || !Number.isFinite(Date.parse(followUpAt)))))
    throw new HttpError(400, 'Invalid status or follow-up date.');
  if (status !== meta.status) meta.statusAt = meta.status ? stamp() : meta.createdAt;
  Object.assign(meta,{status,followUpAt});
  const {edits, answers, requirements, confirmClaims, findings, chosenFinding, unsupported} = input;
  if (unsupported !== undefined) addMarks(meta,unsupported);
  if (answers !== undefined) {
    if (!Array.isArray(answers) || answers.some(a => typeof a?.answer !== 'string' || typeof a.question !== 'string'))
      throw new HttpError(400, 'Invalid follow-up answers.');
    meta.answers = answers;
  }
  if (edits !== undefined) {
    if (!Array.isArray(edits) || edits.some(e=>typeof e?.field !== 'string' || typeof e.after !== 'string' && !Array.isArray(e.after)))
      throw new HttpError(400, 'Invalid edits.');
    // Positions move up after a cut, so a kept cut is replaced only by the same bullet, never by another at its old place.
    const replaced = (old,e) => e.field === old.field && !(old.cut && old.decision === 'accepted' && e.before !== old.before);
    meta.edits = [...(meta.edits || []).filter(old=>!edits.some(e=>replaced(old,e))),...edits];
  }
  if (requirements !== undefined) {
    if (!Array.isArray(requirements) || requirements.some(r => !isObj(r) || typeof r.requirement !== 'string'))
      throw new HttpError(400, 'Invalid requirements.');
    meta.requirements = requirements;
  }
  if (edits && meta.requirements) {
    meta.requirements = meta.requirements.map(r=>{
      const edit = edits.find(e=>e.decision === 'accepted' && e.field === r.path);
      if (edit && typeof edit.before === 'string' && r.quote && edit.before.includes(r.quote) &&
          !exactEvidence(r,resume,answers) && exactEvidence({...r,quote:edit.after},resume,answers))
        return {...r,quote:edit.after};
      return r;
    });
  }
  if (findings !== undefined) {
    if (!Array.isArray(findings?.facts) || findings.facts.some(f=>typeof f?.fact !== 'string'))
      throw new HttpError(400, 'Invalid findings.');
    if (JSON.stringify(findings) !== JSON.stringify(meta.findings)) meta.chosenFinding = null;
    meta.findings = findings;
  }
  if (chosenFinding !== undefined) {
    if (chosenFinding !== null && (!Number.isInteger(chosenFinding) || !meta.findings?.facts[chosenFinding]))
      throw new HttpError(400, 'Invalid finding selection.');
    meta.chosenFinding = chosenFinding;
  }
  if (edits) dropCut(resume,meta,edits);
  recheck(resume,meta,confirmClaims);
}

// A kept cut is applied as a blank bullet so that other positions hold. The stored copy has none, and requirements move up with their lines.
function dropCut(resume, meta, edits) {
  for (const entry of new Set(edits.filter(e => e.cut && e.decision === 'accepted').map(e => e.field.split('.').slice(0,2).join('.')))) {
    const [section, index] = entry.split('.'), item = resume[section]?.[index];
    if (!item?.highlights) continue;
    const old = item.highlights, prefix = entry + '.highlights.';
    meta.requirements = meta.requirements?.map(r => {
      if (!r.path?.startsWith(prefix)) return r;
      const at = Number(r.path.slice(prefix.length));
      return old[at] ? {...r, path: prefix + old.slice(0,at).filter(Boolean).length} : {...r, path:'', quote:''};
    });
    item.highlights = old.filter(Boolean);
  }
}

function draft(b) {
  if (!isObj(b)) throw new HttpError(400, 'Body must be a JSON object');
  const { title, company, resume, keywords = [], scoreBefore = null, scoreAfter = null, jobText = '' } = b;
  if (typeof title !== 'string' || typeof company !== 'string') throw new HttpError(400, 'title and company must be strings');
  if (!Array.isArray(keywords) || !keywords.every((k) => typeof k === 'string')) throw new HttpError(400, 'keywords must be an array of strings');
  if (!score(scoreBefore) || !score(scoreAfter)) throw new HttpError(400, 'scoreBefore and scoreAfter must be {matched, total} or null');
  if (typeof jobText !== 'string' || Buffer.byteLength(jobText) > MAX_JOBTEXT) throw new HttpError(400, 'jobText must be a string of at most 50 KB');
  validate(resume);
  const meta = { title, company, createdAt: stamp(), ...documents(b), keywords, scoreBefore, scoreAfter, jobText };
  writing(resume,meta,{...b,confirmClaims:undefined});
  return {resume,meta};
}

// `taken` are slugs still linked to a profile, even when their file is gone. Reusing one would hide the new application.
export function create(b, taken = []) {
  const {resume,meta} = draft(b);
  const {title,company} = meta;
  if (files().length >= MAX_VARIANTS) throw new HttpError(409, `Variant limit reached (${MAX_VARIANTS}); delete one first`);
  const base = slugify(`${company} ${title}`).slice(0, 60).replace(/-$/, '') || 'variant';
  let slug = base;
  // #/applications/new is the page that starts an application.
  for (let n = 2; slug === 'new' || taken.includes(slug) || existsSync(path(slug)); n++) slug = `${base}-${n}`;
  atomicWrite(path(slug), {meta,resume});
  return slug;
}

// `except` are the slugs of profile resumes, which are not applications.
export function list(except = []) {
  const out = [];
  for (const f of files()) {
    if (except.includes(f.slice(0, -5))) continue;
    try {
      const { jobText, letter, outreach, recipient, founder, angle, lastSent, claims, answers, requirements, decisions, tracked, confirmed, unsupported, edits, findings, chosenFinding, ...meta } = load(f.slice(0, -5)).meta;
      const open = name => (Array.isArray(claims) ? claims : []).filter(claim => claim?.document === name && claim.warning).length;
      out.push({ slug: f.slice(0, -5), ...meta, progress: { letter: !!letter?.trim(), letterClaims: open('letter'), emailClaims: open('outreach'), sent: !!lastSent } });
    } catch { /* corrupt or foreign file: skip, do not break the list */ }
  }
  return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

export const get = load;

function merge(slug, resume, docs) {
  const v = load(slug);
  if (resume === undefined && docs) resume = v.resume;
  validate(resume);
  if (docs) Object.assign(v.meta,documents({...v.meta,...docs}));
  writing(resume,v.meta,docs);
  return { meta: v.meta, resume };
}

export function put(slug, resume, docs) {
  atomicWrite(path(slug), merge(slug,resume,docs));
}

// What saving this draft would flag. Nothing is written.
export function check(input) {
  const {meta} = typeof input?.slug === 'string' ? merge(input.slug,input.resume,{...input,confirmClaims:undefined}) : draft(input);
  return {claims:meta.claims, requirements:meta.requirements || []};
}

export function remove(slug) {
  try { unlinkSync(path(slug)); }
  catch (e) { if (e.code === 'ENOENT') throw new HttpError(404, 'Variant not found'); throw e; }
}

export function recordSent(slug, receipt) {
  const variant = load(slug);
  variant.meta.lastSent = receipt;
  atomicWrite(path(slug), variant);
}
