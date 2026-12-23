// Board slugs whose name a reader could not guess from the slug alone.
const names = {
  cred: 'CRED', hevodata: 'Hevo Data', fampay: 'FamPay', jumpcloud: 'JumpCloud', gleanwork: 'Glean',
  togetherai: 'Together AI', mongodb: 'MongoDB', gitlab: 'GitLab', sumologic: 'Sumo Logic', observeai: 'Observe.AI',
  inmobi: 'InMobi', newrelic: 'New Relic', purestorage: 'Pure Storage', sarvam: 'Sarvam AI', elevenlabs: 'ElevenLabs',
  openai: 'OpenAI', smallest: 'Smallest.ai', clickhouse: 'ClickHouse'
}

export function companyName(slug = '') {
  if (Object.hasOwn(names, slug)) return names[slug]
  if (/[A-Z\s]/.test(slug)) return slug
  return slug.replace(/-\d+$/, '').split(/[-_.]+/).filter(Boolean)
    .map(word => /^(?:ai|ml|hq|io)$/.test(word) ? word.toUpperCase() : word[0].toUpperCase() + word.slice(1)).join(' ') || slug
}

export function companySlug(name) {
  const wanted = name.trim().toLowerCase()
  return Object.keys(names).find(slug => names[slug].toLowerCase() === wanted) ?? name.trim()
}

// Boards write one place in several ways. This is for reading only; stored locations and matching keep the original.
export function whereabouts(location = '') {
  const places = []
  const city = name => name.toLowerCase().replace('bangalore', 'bengaluru')
  for (let place of location.split(/\s*;\s*|\s+\/\s+|(?<=\w{3})\/(?=\w{3})/)) {
    place = place.trim().replace(/^IN-([A-Za-z ]+)(?:-[A-Z]+)?$/, '$1, India')
    if (place === place.toLowerCase()) place = place.replace(/\b\p{L}/gu, letter => letter.toUpperCase())
    const parts = place.split(/\s*,\s*/).filter((part, i, all) => part && part !== all[i - 1])
    if (!parts.length) continue
    // The same city with less detail, or with the state spelled another way.
    const same = other => city(other[0]) === city(parts[0]) && (other.at(-1) === parts.at(-1) || !/^remote/i.test(parts[0]) && (other.length === 1 || parts.length === 1))
    const at = places.findIndex(same)
    if (at < 0) places.push(parts)
    else if (parts.join().length > places[at].join().length) places[at] = parts
  }
  return places.map(parts => parts.join(', ')).join(' / ')
}

export const and = items => new Intl.ListFormat('en-GB').format(items)
export const count = (n, one, many = one + 's') => `${n} ${n === 1 ? one : many}`

const same = (one, other) => one.toLowerCase() === other.toLowerCase()
export const hasKind = (kinds, name) => kinds.some(kind => same(kind, name))
// Kinds of role with the ones typed by hand added. A ready-made kind keeps its own spelling.
export function addKinds(kinds, text, ready) {
  for (const typed of text.split(',').map(s => s.trim()).filter(Boolean))
    if (!hasKind(kinds, typed)) kinds = [...kinds, ready.find(name => same(name, typed)) ?? typed]
  return kinds
}

// What the roles already read say about the chosen kinds. A kind no board was read for is named, because its count says little.
export function matchSummary({ count: n, kinds }) {
  const unread = kinds.filter(kind => !kind.searched).map(({ kind }) => kind)
  return [n > 0 && `${count(n, 'role')} already read ${n === 1 ? 'matches' : 'match'}.`,
    unread.length > 0 && `Boards have not been searched for ${and(unread)} yet. That happens after you save${n ? ', so more may turn up' : ''}.`,
    ...kinds.filter(kind => kind.searched && !kind.count).map(({ kind, close }) => `No posting in the list names “${kind}”${close ? `, but ${close} is close` : ''}.`)
  ].filter(Boolean).join(' ')
}

// What each company type is called, and what it means for the work.
export const companyTypes = {
  startup: ['Startup', 'Small and early, often under 100 people. Broad work and fast decisions, with more risk. Pay may include equity.'],
  'scale-up': ['Scale-up', 'The product works and the company is growing fast, often 100 to 1,000 people. More structure, still changing quickly.'],
  multinational: ['Large company or MNC', 'An established company, often in many countries (a multinational). Clearer levels, steadier pay and benefits, slower change.'],
  balanced: ['No preference', 'Company size does not affect the ranking.']
}

// How published pay compares with the expected pay of the profile. "About" marks a comparison across currencies.
export const payLabel = ({ place, about }) => ({ below: 'Below your range', in: 'In your range', above: 'Above your range', unknown: 'Pay not given' })[place] + (about ? ' (about)' : '')

export function sentence(reason) {
  let match
  if ((match = /^Role matches (.+)/.exec(reason))) return `The role matches your ${match[1].replace(/\bai\b/i, 'AI')} focus.`
  if ((match = /^Title matches (.+)/.exec(reason))) return `The title contains “${match[1]}”, one of your preferred terms.`
  if ((match = /^Matching skills: (.+)/.exec(reason))) {
    const skills = match[1].split(', ')
    const listed = skills.filter(s => s.endsWith(' (skills list)')).map(s => s.replace(' (skills list)', ''))
    const shown = skills.filter(s => !s.endsWith(' (skills list)'))
    if (!shown.length) return `Your skills list names ${and(listed)}, but no work or project shows ${listed.length > 1 ? 'them' : 'it'}.`
    return `Your work shows ${and(shown)}.` + (listed.length ? ` Your skills list also names ${and(listed)}, without an example.` : '')
  }
  if ((match = /^([\d.]+) years of work history for (\d+) years requested/.exec(reason))) return `You have ${match[1]} years of work history. It asks for ${match[2]}.`
  if ((match = /^Seniority inferred from title: (.+)/.exec(reason))) return `The title suggests a ${match[1].toLowerCase()} level. The posting gives no years.`
  if ((match = /^(Preferred|Other) company type: (.+)/.exec(reason))) {
    const [name] = companyTypes[match[2]]
    return `It is a ${name[0].toLowerCase() + name.slice(1)}, ${match[1] === 'Other' ? 'not ' : ''}the type you prefer.`
  }
  if ((match = /^YC (.+)/.exec(reason))) return `It is a Y Combinator company, batch ${match[1]}.`
  return {
    'Verify India eligibility': 'Check that it accepts applicants in India.',
    'Preferred location': 'It is in one of your preferred locations.',
    'Location unknown': 'The posting gives no location.',
    'Company size unknown': 'The company’s size is unknown, so it does not affect the ranking.',
    'Pay below your range': 'The published pay is below your range.',
    'Converted pay below your range': 'The published pay is about 10% or more below your range after conversion to your currency.',
    'Recently funded': 'The company announced funding recently.',
    'No direct role match': 'The title does not directly match the roles you want.',
    'Outside preferred roles': 'It is outside the roles you want.',
    'No matching skills found in the resume': 'None of the skills it names appear in your resume.'
  }[reason] ?? reason.replace(/\.?$/, '.')
}

const midnight = d => new Date(d.getFullYear(), d.getMonth(), d.getDate())
const daysBetween = (from, to) => Math.round((midnight(to) - midnight(from)) / 86400000)
// A plain date is a local day, not midnight in Greenwich.
const local = value => new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? value + 'T00:00' : value)

export function day(value, now = new Date()) {
  const date = local(value)
  if (!value || isNaN(date)) return ''
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...date.getFullYear() !== now.getFullYear() && { year: 'numeric' } })
}

export function age(value, now = new Date()) {
  const date = local(value)
  if (!value || isNaN(date)) return 'Date not given'
  const days = daysBetween(date, now)
  return days <= 0 ? 'Today' : days === 1 ? 'Yesterday' : days < 30 ? days + ' days ago' : day(value, now)
}

export function inDays(n, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + n)
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-')
}

export function followUp(value, now = new Date()) {
  if (!value) return null
  const late = daysBetween(local(value), now)
  if (late === 0) return { due: true, text: 'Follow up today' }
  return late > 0 ? { due: true, text: `Follow-up ${count(late, 'day')} overdue` } : { due: false, text: 'Follow up ' + day(value, now) }
}

export function httpsUrl(value) {
  const url = typeof value === 'string' ? URL.parse(value) : null
  return url?.protocol === 'https:' ? url.href : undefined
}
