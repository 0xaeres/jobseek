// Pure helpers for reviewed resume edits.
export const plain = value => Array.isArray(value) ? value.join(', ') : String(value ?? '')

const at = (resume, field) => field.split('.').reduce((value, key) => value?.[key], resume)
// A missing value, an empty string and an empty list are all nothing.
const known = value => value?.length ? JSON.stringify(value) : ''

// Edits whose original wording is no longer in the resume, so applying them would undo newer work.
export const outdated = (resume, edits) => edits.filter(({ field, before }) => known(at(resume, field)) !== known(before))

export function applyEdits(resume, edits) {
  const next = structuredClone(resume)
  for (const { field, before, after, bold } of edits) {
    const keys = field.split('.')
    const last = keys.pop()
    if (keys.at(-1) === 'highlights') {
      const entry = next[keys[0]][keys[1]]
      entry.highlights ??= []
      const marks = (Array.isArray(entry.emphasis) ? entry.emphasis : []).filter(mark => mark?.line !== before && entry.highlights.includes(mark?.line))
      if (bold) marks.push({ line: after, phrase: bold })
      if (marks.length) entry.emphasis = marks
      else delete entry.emphasis
    }
    keys.reduce((value, key) => value[key], next)[last] = after
  }
  return next
}

// Where a dotted path points, in words.
export function place(path, resume) {
  const [section, index, key, line] = path.split('.')
  if (section === 'answers') return 'Your answer'
  if (section === 'basics') return { summary: 'Professional summary', label: 'Professional title' }[index] ?? 'Personal details'
  const entry = resume[section]?.[index]
  const name = entry?.name || entry?.title || entry?.position || entry?.institution || section
  return key === 'highlights' ? `${name}, bullet ${Number(line) + 1}` : key === 'keywords' ? `${name}, skills` : key ? `${name}, ${key}` : name
}

// Longest common run of words. Returns [kind, text] parts, where kind is same, gone or new.
export function wordDiff(before, after) {
  const a = before.match(/\s*\S+/g) ?? [], b = after.match(/\s*\S+/g) ?? []
  const size = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1))
  const equal = (i, j) => a[i].trim() === b[j].trim()
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--)
    size[i][j] = equal(i, j) ? size[i + 1][j + 1] + 1 : Math.max(size[i + 1][j], size[i][j + 1])
  const parts = []
  const add = (kind, text) => { parts.at(-1)?.[0] === kind ? parts.at(-1)[1] += text : parts.push([kind, text]) }
  let i = 0, j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && equal(i, j)) { add('same', b[j++]); i++ }
    else if (j === b.length || i < a.length && size[i + 1][j] >= size[i][j + 1]) add('gone', a[i++])
    else add('new', b[j++])
  }
  return parts
}

// An email is stored as "Subject: ...", a blank line and the body.
export function splitEmail(text = '') {
  const first = /^Subject:[ \t]*([^\r\n]*)(?:\r?\n|$)/i.exec(text)
  return first ? { subject: first[1], body: text.slice(first[0].length).replace(/^\r?\n/, '') } : { subject: '', body: text }
}
export const joinEmail = ({ subject, body }) => subject || body ? `Subject: ${subject}\n\n${body}` : ''
export const words = text => text.match(/\S+/g)?.length ?? 0

// Terms an edit adds that the resume already uses elsewhere, to make the decision quicker. The edit still needs one.
export function elsewhere(warning, resume) {
  const text = JSON.stringify(resume)
  return (/Check terminology \((.+?)\)/.exec(warning)?.[1].split(', ') ?? []).filter(term => new RegExp(`(?<![\\p{L}\\p{N}])${RegExp.escape(term)}(?![\\p{L}\\p{N}])`, 'u').test(text))
}
