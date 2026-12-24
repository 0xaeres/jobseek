// What to do next, decided from what is stored. Pure, so the same answer shows on Today, in the list and on the application.
import { companyName, count, day, followUp } from './text.js'

const at = app => app.company || app.title || 'this application'

// `resting` means nothing is needed from the candidate now.
export function applicationStep(app, now = new Date()) {
  const { letter, letterClaims = 0, emailClaims = 0, sent } = app.progress ?? {}
  const page = tab => `applications/${app.slug}${tab ? '/' + tab : ''}`
  const next = followUp(app.followUpAt, now)
  // A reminder on something never sent is not a follow-up: finishing it comes first.
  if (next?.due && (app.status !== 'draft' || sent) && ['draft', 'applied', 'interviewing', 'offer'].includes(app.status)) return { kind: 'followUp', urgent: true, title: `Follow up with ${at(app)}`, short: 'Send a follow-up',
    why: `${next.text}. A short note keeps your application in view.`, action: 'Open follow-up', href: page() }
  if (app.status === 'draft') {
    if (!letter) return { kind: 'letter', title: `Write the cover letter for ${at(app)}`, short: 'Write the cover letter', why: 'It is the one part of this application still missing.', action: 'Write cover letter', href: page('letter') }
    if (letterClaims) return { kind: 'claims', title: `Check the cover letter for ${at(app)}`, short: `Check ${count(letterClaims, 'claim')} in the letter`,
      why: `Your resume does not back up ${count(letterClaims, 'sentence')} yet. Rewrite or confirm ${letterClaims === 1 ? 'it' : 'them'} before you apply.`, action: 'Check cover letter', href: page('letter') }
    if (emailClaims) return { kind: 'claims', title: `Check the email for ${at(app)}`, short: `Check ${count(emailClaims, 'claim')} in the email`,
      why: `Your resume does not back up ${count(emailClaims, 'sentence')} yet. Rewrite or confirm ${emailClaims === 1 ? 'it' : 'them'} before you send it.`, action: 'Check email', href: page('outreach') }
    return { kind: 'apply', title: `Apply to ${at(app)}`, short: 'Finish applying', why: `Your resume and cover letter are written. Read and download both, apply ${app.jobUrl ? 'on the posting' : 'where you found the role'}, then mark it as applied.`, action: 'Finish applying', href: page() }
  }
  if (app.status === 'applied') return next ? { kind: 'wait', resting: true, title: `Waiting to hear from ${at(app)}`, short: next.text, why: `Nothing to do until ${day(app.followUpAt, now)}. Jobseek reminds you then.`, href: page() }
    : { kind: 'date', title: `Set a follow-up date for ${at(app)}`, short: 'Set a follow-up date', why: 'You applied without a reminder. Pick a date so this does not go quiet.', action: 'Set a date', href: page() }
  if (app.status === 'interviewing') return { kind: 'prepare', title: `Prepare for ${at(app)}`, short: 'Prepare for the interview', why: 'Go through the requirements and the evidence you gave for each one.', action: 'Open requirements', href: page() }
  if (app.status === 'offer') return { kind: 'offer', title: `Reply to the offer from ${at(app)}`, short: 'Reply to the offer', why: 'Compare it with your other open applications before you answer.', action: 'Open application', href: page() }
  return { kind: 'closed', resting: true, title: 'This application is closed', short: 'Nothing left to do', why: 'It stays here for your records.', href: page() }
}

const order = ['review', 'preferences', 'followUp', 'offer', 'claims', 'letter', 'apply', 'prepare', 'date', 'tailor', 'read', 'elsewhere', 'general', 'search']

// Every open step, most useful first. `draft` is a review that has not been saved.
export function today({ draft, prefs, apps = [], roles = [] }, now = new Date()) {
  const steps = []
  if (draft) steps.push({ key: 'review', kind: 'review', title: `Finish your application${draft.company ? ` to ${draft.company}` : ''}`, why: 'The draft is ready but not saved. Closing Jobseek would lose it.', action: 'Continue review', href: 'applications/new', about: draft.title })
  if (prefs && !prefs.chosen) steps.push({ key: 'preferences', kind: 'preferences', title: 'Say what you are looking for', why: 'Two questions, then Jobseek reads the job boards and ranks roles against your resume.', action: 'Choose preferences', href: 'jobs' })
  for (const app of apps) {
    const step = applicationStep(app, now)
    if (!step.resting) steps.push({ key: app.slug, about: app.title, ...step })
  }
  const started = new Set(apps.map(app => app.jobUrl).filter(Boolean))
  const fresh = roles.filter(job => !job.dismissed && !job.applied && job.status !== 'closed' && !started.has(job.url))
  for (const job of fresh.filter(job => job.saved)) steps.push({ key: job.id, kind: 'tailor', place: job.inProfile ? 'tailor' : 'elsewhere', title: `Tailor an application to ${companyName(job.company)}`, about: job.title, why: 'You saved this role. Jobseek drafts the resume edits, letter and email for you to review.', action: 'Start application', href: 'applications/new/' + job.id })
  // Focused, then general, then senior. A senior role is offered only when nothing else is left.
  const tier = job => job.senior ? 2 : job.focus ? 0 : 1
  const unread = fresh.filter(job => !job.saved).sort((a, b) => tier(a) - tier(b) || !a.focus - !b.focus)
  const best = unread.filter(job => job.senior === unread[0].senior).slice(0, 14)
  const [first] = best
  if (first?.senior) steps.push({ key: 'read', kind: 'read', place: 'general', title: `Read a senior role, at ${companyName(first.company)}`, about: first.title, why: 'Only senior roles are left. This one asks for at least 2 more years than your resume shows.', action: 'Read the role', href: 'jobs/' + first.id })
  else if (first?.focus) steps.push({ key: 'read', kind: 'read', title: `Read your best match, at ${companyName(first.company)}`, about: first.title, why: 'It ranks highest against your resume and preferences. Save it, start an application or dismiss it.', action: 'Read the role', href: 'jobs/' + first.id })
  else if (first) steps.push({ key: 'read', kind: 'read', place: 'general', title: `Read a role with a general title, at ${companyName(first.company)}`, about: first.title, why: 'The posting does not name the kind of role you want, but it ranks highest of those left. Read it to see what the work is.', action: 'Read the role', href: 'jobs/' + first.id })
  else if (prefs?.chosen && !fresh.length) steps.push({ key: 'search', kind: 'search', title: 'Look for more startups', why: 'No open roles are waiting for you. Describe the kind of company you want and an assistant searches for it.', action: 'Find startups', href: 'jobs/startups' })
  const place = step => order.indexOf(step.place ?? step.kind)
  return { steps: steps.sort((a, b) => place(a) - place(b)), best }
}
