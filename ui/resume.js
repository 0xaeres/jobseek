// Pure helpers for the resume being edited. Changes copy what they touch, so earlier versions stay whole for undo.
const lists = ['work', 'projects', 'education', 'awards', 'skills']
const object = value => value && typeof value === 'object' && !Array.isArray(value) ? value : {}
const strings = value => Array.isArray(value) ? value.map(String) : typeof value === 'string' && value ? [value] : []
const each = (item, keys, change) => ({ ...item, ...Object.fromEntries(keys.filter(key => key in item).map(key => [key, change(item[key])])) })

// Imported data may be malformed. This fixes only the shapes the editor and the server rely on.
export function tidy(value) {
  const items = list => (Array.isArray(list) ? list : []).map(item => each(object(item), ['highlights', 'keywords'], strings))
  const profile = item => each(object(item), ['network', 'username', 'url'], text => typeof text === 'object' ? '' : String(text))
  return each({ ...each(object(value), ['basics'], basics => each(each(each(object(basics), ['location'], object),
    ['profiles'], list => (Array.isArray(list) ? list : []).map(profile)), ['name'], name => String(name ?? ''))) }, lists, items)
}

// What is written to the file: no blank bullets or keywords, and always a name.
export function filled(resume) {
  const items = list => list.map(item => each(item, ['highlights', 'keywords'], lines => lines.filter(Boolean)))
  return each(each(resume, ['basics'], basics => ({ ...basics, name: basics.name ?? '' })), lists, items)
}

// Entries keep one identity through edits, moves and undo, so React and the open rows follow them.
const keys = new WeakMap()
let last = 0
export function keyOf(entry) {
  if (!keys.has(entry)) keys.set(entry, 'entry-' + ++last)
  return keys.get(entry)
}

export const valueAt = (resume, path) => path.split('.').reduce((value, key) => value?.[key], resume)

// Sets what a dotted path names. No value removes it.
export function assign(target, path, value) {
  const [key, ...rest] = path.split('.')
  const next = Array.isArray(target) ? [...target] : { ...target }
  if (rest.length) next[key] = assign(target?.[key], rest.join('.'), value)
  else if (value === undefined) delete next[key]
  else next[key] = value
  if (target) keys.set(next, keyOf(target))
  return next
}

// Bold print is stored beside the bullets by their exact text, so it moves to the new wording while its phrase survives.
export function rewrite(entry, index, text) {
  const before = entry.highlights[index]
  const next = { ...entry, highlights: entry.highlights.with(index, text) }
  if (Array.isArray(entry.emphasis)) next.emphasis = entry.emphasis.flatMap(mark => mark?.line !== before || !text.includes(mark.phrase) ? [mark]
    : [...next.highlights.includes(before) ? [mark] : [], { ...mark, line: text }])
  keys.set(next, keyOf(entry))
  return next
}

const outcome = /\b(?:cut|cuts|reduc|improv|increas|decreas|sav(?:e|ed|es|ing)\b|grew|grow|rais|lower|doubl|tripl|halv|faster|fewer|boost|eliminat|remov|prevent|enabl|launch|ship|deliver|won|achiev|from .+ to )/i
// One fixed-rule prompt for a bullet, or nothing. It never suggests wording.
export function hint(text) {
  if (text.length > 230) return 'Longer than two printed lines.'
  if (text.trim().split(/\s+/).length < 4 || /\d/.test(text)) return ''
  return outcome.test(text) ? 'No measure. By how much, or for how many?' : 'No result yet. What changed because of this?'
}

// The first part an employer would miss, in the order they read. Each path is a field or a section of the editor.
export function missing(resume) {
  const has = key => resume[key]?.length > 0, basics = resume.basics ?? {}
  return [
    [!basics.email?.trim() && !basics.phone?.trim(), 'basics.email', 'Add a way to reach you', 'Employers need an email address or a phone number.'],
    [!has('work') && !has('projects'), 'work.add', 'Add your work experience', 'Roles are ranked against it, and every application draws on it.'],
    [!has('skills'), 'skills.add', 'Add your skills', 'They decide how well a role matches.'],
    [!basics.summary?.trim(), 'basics.summary', 'Add a professional summary', 'Two or three lines on what you do best.']
  ].filter(([gap]) => gap).map(([, path, title, why]) => ({ path, title, why }))[0]
}
