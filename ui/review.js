import { openDocument } from './document'
import { applyEdits, outdated, place } from './edits'
import { about, api, createStore, forget, preferences, profileOf, run, unsaved, useStore } from './state'

// A review in progress: 'new' for a new application, 'master' for the master resume, or 'copy:<slug>'.
// `profile` is the search profile a new application was started for, and `own` marks a copy that is a profile's resume.
// It is kept until it is saved, discarded or the app closes. Nothing is written before that.
const reviews = createStore({})
export const useReview = key => useStore(reviews)[key]
export const review = key => reviews.get()[key]
const put = (key, changes) => { if (review(key)) reviews.set({ ...reviews.get(), [key]: { ...review(key), ...changes } }) }
let turns = 0
export function begin(key, start = {}) {
  end(key)
  reviews.set({ ...reviews.get(), [key]: { id: ++turns, url: '', text: '', instruction: '', answer: '', answers: [],
    letter: '', outreach: '', company: '', title: '', unsupported: [], unchecked: {}, use: { letter: true, outreach: true }, held: {}, ...start } })
}
export function end(key) {
  if (!review(key)) return
  forget('build:' + review(key).id)
  const { [key]: _, ...rest } = reviews.get()
  reviews.set(rest)
}
// Where the review with this number is read.
export function reviewAddress(id) {
  const [key, item] = Object.entries(reviews.get()).find(([, item]) => String(item.id) === id) ?? []
  const slug = key && slugOf(key)
  return slug ? item.own ? 'review/' + slug : `applications/${slug}/review` : key === 'new' ? 'applications/new' : key && 'review'
}
// Something here would be lost: typed text, a running request or a reply.
export const started = item => !!(item?.started || item?.asking)
unsaved.add(() => Object.values(reviews.get()).some(started))

const timers = {}
export function edit(key, changes) {
  put(key, { ...changes, started: true })
  if (!review(key)?.proposal) return
  // A choice is checked at once, typing after a pause.
  clearTimeout(timers[key])
  timers[key] = setTimeout(check, 'keep' in changes || 'use' in changes ? 0 : 300, key)
}

// The step being looked at is kept with the review, so leaving and coming back returns to it.
export const goTo = (key, step) => put(key, { step })

const slugOf = key => key.startsWith('copy:') && key.slice(5)
const kept = item => item.proposal.edits.filter((_, i) => item.keep[i])
function documents(key) {
  const item = review(key)
  const { proposal, answers, saved } = item
  const text = name => saved && !(item[name] && item.use[name]) ? saved[name] : item[name]
  return {
    edits: proposal.edits.map((edit, i) => ({ ...edit, decision: item.keep[i] ? 'accepted' : 'rejected' })), answers,
    ...proposal.requirements.length && { requirements: proposal.requirements },
    letter: text('letter'), outreach: text('outreach'), unsupported: item.unsupported
  }
}
const whole = item => ({ title: item.title.trim() || 'Application', company: item.company.trim(), jobText: item.proposal.jobText, jobUrl: item.url.trim() })

export async function check(key) {
  const item = review(key)
  if (!item?.proposal) return
  const turn = ++turns
  put(key, { turn })
  const slug = slugOf(key)
  try {
    const result = await api('/api/claims', { ...slug ? { slug } : whole(item), ...documents(key), resume: applyEdits(item.base, kept(item)) })
    if (review(key)?.turn === turn) put(key, { claims: result.claims, checkError: '' })
  } catch (error) {
    if (review(key)?.turn === turn) put(key, { checkError: error.message })
  }
}

export function ask(key, provider) {
  const { id } = review(key)
  put(key, { asking: true })
  return run('build:' + id, provider, async provider => {
    try { await revise(key, id, provider) }
    // A request that failed with nothing typed leaves nothing to lose.
    finally { if (review(key)?.id === id) put(key, { asking: false }) }
  })
}
// The resume a new application starts from. Its profile may have been deleted since, which leaves the master.
export function basis({ profile }, prefs = preferences.get().data) {
  const found = profileOf(prefs, profile)
  return { gone: !!prefs && !!profile && !found, slug: found?.resume ?? '', name: found?.name }
}
async function baseOf(item) {
  const { gone, slug } = basis(item)
  await openDocument(slug).flush()
  if (gone) return item.base ?? api('/api/resume')
  try { return await api(about('/api/resume', item.profile)) }
  catch (error) {
    if (error.status !== 410) throw error
    // Another window deleted the profile. The text already sent once may be sent again, but no other resume without saying so.
    if (item.base) return item.base
    // Kept even with nothing typed, so the page can say what happened.
    put('new', { started: true })
    throw new Error(`The search profile “${item.profileName}” was deleted, so nothing was sent. Try again to use your master resume.`)
  }
}
async function revise(key, id, provider) {
  const sent = review(key), slug = slugOf(key)
  let base, saved = null, jobText = sent.text, facts
  if (slug) {
    await openDocument(slug).flush()
    const { resume, meta } = await api('/api/variants/' + slug)
    base = resume
    jobText = meta.jobText ?? ''
    facts = meta.findings?.facts
    // A rewrite already under review is still measured against the text it started from.
    const start = name => sent[name] ? sent.saved[name] : meta[name] ?? ''
    saved = { letter: start('letter'), outreach: start('outreach'), answers: meta.answers ?? [] }
  } else if (key === 'new') base = await baseOf(sent)
  else {
    await openDocument('').flush()
    base = await api('/api/resume')
  }
  const answers = [...sent.proposal || !saved ? sent.answers : saved.answers]
  if (sent.proposal?.question && sent.answer.trim()) answers.push({ question: sent.proposal.question, answer: sent.answer.trim() })
  const data = await api('/api/build', { provider, resume: base, application: key === 'new', instruction: sent.instruction.trim(), answers,
    jobUrl: key === 'new' ? sent.url.trim() : '', jobText, facts, slug: slug || undefined,
    letter: sent.letter || saved?.letter || '', outreach: sent.outreach || saved?.outreach || '' })
  // The resume of a profile has no letter or email.
  if (sent.own) data.letter = data.outreach = ''
  // Discarded, or replaced by another role, while the assistant was working.
  if (review(key)?.id !== id) return
  const now = review(key)
  // What was typed in the meantime stays, and the new version waits beside it.
  const fresh = {}, held = {}
  for (const name of ['letter', 'outreach']) if (data[name] && data[name] !== saved?.[name]) (now[name] === sent[name] ? fresh : held)[name] = data[name]
  // Every mark is kept, because one applies only while its sentence is in the text.
  const unsupported = [...now.unsupported, ...data.unsupported]
  // A draft left unread stays noted until a later read of that document succeeds.
  const unchecked = { ...now.unchecked }
  for (const name of ['letter', 'outreach']) if (data[name]) {
    if (!data.unchecked.includes(name)) delete unchecked[name]
    else if (data[name] !== saved?.[name]) unchecked[name] = true
  }
  const keep = data.edits.map(edit => {
    // Every cut of a field has the same new text, so it also has to remove the same words. A cut waits to be chosen.
    const before = now.proposal?.edits.findIndex(old => old.field === edit.field && JSON.stringify(old.after) === JSON.stringify(edit.after) &&
      (!edit.cut || old.before === edit.before)) ?? -1
    return before < 0 ? !edit.warning && !edit.cut : now.keep[before]
  })
  put(key, { started: true, base, saved, proposal: data, keep, held, unsupported, unchecked, answers: data.answers, claims: data.claims, ...fresh,
    ...now.answer === sent.answer && { answer: '' },
    ...now.company === sent.company && { company: data.company || now.company },
    ...now.title === sent.title && { title: data.title || now.title } })
  await check(key)
}

export function takeHeld(key, name) {
  const { [name]: text, ...held } = review(key).held
  edit(key, { [name]: text, held })
}
export function dropHeld(key, name) {
  const { [name]: _, ...held } = review(key).held
  put(key, { held })
}

const changed = names => new Error(`${names} changed after this review. Leave that out, or revise to review the current wording.`)

// Returns the page to open afterwards. The review takes no edits while it is being written.
export async function save(key) {
  put(key, { saving: true })
  try { return await write(key) } finally { put(key, { saving: false }) }
}
async function write(key) {
  const item = review(key), slug = slugOf(key), edits = kept(item)
  if (key === 'new') {
    if (!item.letter.trim()) throw new Error('Add a cover letter, or answer the question and choose Revise.')
    const { slug } = await api('/api/variants', { ...whole(item), ...documents(key), resume: applyEdits(item.base, edits) })
    end(key)
    return 'applications/' + slug
  }
  await openDocument(slug || '').write(async () => {
    const path = slug ? '/api/variants/' + slug : '/api/resume'
    const current = await api(path)
    const resume = slug ? current.resume : current
    const late = outdated(resume, edits)
    if (late.length) throw changed(place(late[0].field, resume))
    const next = applyEdits(resume, edits)
    if (!slug) return api(path, next, 'PUT')
    const body = documents(key), generated = ['letter', 'outreach'].filter(name => item[name] && item.use[name])
    for (const name of ['letter', 'outreach']) {
      if (!generated.includes(name)) delete body[name]
      else if ((current.meta[name] ?? '') !== item.saved[name]) throw changed(name === 'letter' ? 'The cover letter' : 'The email')
    }
    await api(path + '/documents', { ...body, resume: next }, 'PUT')
  })
  end(key)
  return !slug ? 'resume' : item.own ? 'resume/' + slug : `applications/${slug}/resume`
}
