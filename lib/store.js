import { mkdirSync, readFileSync, writeFileSync, renameSync } from 'node:fs';
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

const dir = () => process.env.JOBSEEK_DATA || fileURLToPath(new URL("../data", import.meta.url));
const file = () => join(dir(), 'resume.json');

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const strings = (v) => v === undefined || (Array.isArray(v) && v.every((s) => typeof s === 'string'));

export function validate(r) {
  if (!isObj(r)) throw new HttpError(400, 'Resume must be a JSON object');
  if (r.basics !== undefined && (!isObj(r.basics) || typeof r.basics.name !== 'string'))
    throw new HttpError(400, 'basics must be an object with a string name');
  for (const k of ['work', 'projects', 'education', 'awards', 'skills']) {
    if (r[k] === undefined) continue;
    if (!Array.isArray(r[k]) || !r[k].every(isObj)) throw new HttpError(400, `${k} must be an array of objects`);
    for (const item of r[k])
      if (!strings(item.highlights) || !strings(item.keywords)) throw new HttpError(400, `${k}: highlights and keywords must be arrays of strings`);
  }
  const prof = r.basics?.profiles;
  if (prof !== undefined && (!Array.isArray(prof) || !prof.every((p) => isObj(p) && [p.network, p.username, p.url].every((s) => s === undefined || typeof s === "string"))))
    throw new HttpError(400, "basics.profiles must be an array of objects with string network, username, url");
  return r;
}

export function read() {
  let text;
  try { text = readFileSync(file(), 'utf8'); }
  catch (e) { if (e.code === 'ENOENT') return {}; throw e; }
  try { return JSON.parse(text); }
  catch { throw new HttpError(500, `Corrupt resume file on disk; fix or delete data/resume.json`); }
}

export function write(resume) {
  validate(resume);
  mkdirSync(dir(), { recursive: true });
  const tmp = file() + '.tmp';
  writeFileSync(tmp, JSON.stringify(resume, null, 2));
  renameSync(tmp, file());
}

export function importResume(r) {
  validate(r);
  if (!['basics', 'work', 'projects', 'education', 'awards', 'skills'].some((k) => k in r))
    throw new HttpError(400, 'Not a JSON Resume: expected at least one of basics, work, projects, education, awards, skills');
  write(r);
}
