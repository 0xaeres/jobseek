import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CircleAlert, Minus } from 'lucide-react'
import { Badge } from './components/badge'
import { Button } from './components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/card'
import { Input } from './components/input'
import { Textarea } from './components/textarea'
import { applyEdits, elsewhere, place, plain, wordDiff } from './edits'
import { Length } from './pages'
import { Ask, Choice, ExternalLink, Loading, Monogram, Offline, Page, Problem, TaskStatus } from './parts'
import { ask, basis, begin, check, dropHeld, edit, end, goTo, review, save, started, takeHeld, useReview } from './review'
import { cn } from './utils'
import { quoted } from './profiles'
import { api, applications, navigate, ownerOf, preferences, profileOf, providers, useProvider, useResource, useTask } from './state'
import { and, companyName, count, whereabouts } from './text'
import { EmailEditor, explain, Unchecked, Writing } from './writing'

const Section = ({ title, help, children }) => <Card as="section" aria-label={title}>
  <CardHeader><CardTitle>{title}</CardTitle>{help && <CardDescription>{help}</CardDescription>}</CardHeader>
  {children && <CardContent>{children}</CardContent>}
</Card>

const Labelled = ({ label, children }) => <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>

export function Requirements({ requirements, resume }) {
  return <ul className="-my-3 divide-y">{requirements.map(({ requirement, gap, quote, path }, i) => <li key={i} className="flex gap-3 py-3.5 wrap-anywhere">
    <span className={cn('mt-px grid size-5 shrink-0 place-items-center rounded-full', gap ? 'bg-caution-wash text-caution' : 'bg-wash text-good')}>{gap ? <Minus size={12} strokeWidth={3}/> : <Check size={12} strokeWidth={3}/>}</span>
    <div className="min-w-0"><p className="font-medium">{requirement}</p>
      {gap ? <p className="mt-1 text-sm text-caution">Gap. No line of your resume shows this.</p>
        : <p className="mt-1 text-sm text-muted-foreground"><span>“{quote}”</span> <span>{place(path, resume)}</span></p>}</div>
  </li>)}</ul>
}

export function Diff({ before, after }) {
  const parts = wordDiff(plain(before), plain(after))
  // Only a cut leaves nothing behind, so it shows as one removed line.
  if (!plain(after)) return <dl className="grid gap-x-4 wrap-anywhere sm:grid-cols-[4rem_minmax(0,1fr)]">
    <dt className="text-muted-foreground">Cut</dt>
    <dd className="max-w-[80ch]"><del className="text-muted-foreground decoration-destructive decoration-2">{plain(before)}</del></dd>
  </dl>
  return <dl className="grid gap-x-4 gap-y-1.5 wrap-anywhere sm:grid-cols-[4rem_minmax(0,1fr)]">
    <dt className="text-muted-foreground">Before</dt>
    <dd className="max-w-[80ch]">{plain(before) ? parts.map(([kind, text], i) => kind === 'gone' ? <del key={i} className="text-muted-foreground decoration-destructive decoration-2">{text}</del> : kind === 'same' && text) : 'Nothing written yet.'}</dd>
    <dt className="text-muted-foreground">After</dt>
    <dd className="max-w-[80ch]">{parts.map(([kind, text], i) => kind === 'new' ? <ins key={i} className="font-semibold decoration-primary decoration-2 underline-offset-3">{text}</ins> : kind === 'same' && text)}</dd>
  </dl>
}

function Evidence({ evidence }) {
  return <dl className="mt-2 grid grid-cols-[minmax(7rem,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">{[['outcome', 'Outcome'], ['measure', 'Measure or scale'], ['contribution', 'Your contribution']].map(([key, name]) =>
    <div key={key} className="contents"><dt className="text-muted-foreground">{name}</dt><dd>{evidence[key] ? `“${evidence[key]}”` : 'No supporting quote'}</dd></div>)}</dl>
}

const actions = { new: 'Save application', master: 'Apply to master resume' }

// The assistant's reply, one step at a time: requirements and the question, resume edits, letter, email, then the name to save under.
function Reply({ id, item }) {
  const provider = useProvider()
  const task = useTask('build:' + item.id)
  const [state, setState] = useState({})
  const [asking, setAsking] = useState(false)
  const top = useRef(null)
  const { proposal: { requirements, edits, feedback, question, noContact, onePage }, keep, claims = [], base } = item
  // The resume as these choices leave it. Only an application has to fit one page.
  const printed = useMemo(() => onePage ? applyEdits(base, edits.filter((_, i) => keep[i])) : null, [base, edits, keep, onePage])
  const flagged = claims.filter(claim => claim.warning)
  const met = requirements.filter(r => !r.gap).length
  const advice = feedback.filter(f => !edits.some(e => e.field === f.field))
  const documents = [['letter', 'Cover letter'], ['outreach', 'Email']].filter(([name]) => id === 'new' ? name === 'letter' || !noContact : id !== 'master' && item[name])
  const inUse = flagged.filter(claim => documents.some(([name]) => name === claim.document) && item.use[claim.document])
  const steps = [['edits', 'Resume edits', edits.length], ...documents.map(([name, title]) => [name, title, inUse.filter(claim => claim.document === name).length, 'caution']), ...id === 'new' ? [['save', 'Save']] : []]
  if (requirements.length || question) steps.unshift(['fit', requirements.length ? 'Your fit' : 'Question', requirements.length - met, 'caution'])
  const at = Math.max(0, steps.findIndex(([key]) => key === item.step)), [current] = steps[at], last = at === steps.length - 1
  function go(to) {
    goTo(id, steps[to][0])
    // The new step starts at its top, and a keyboard or screen reader continues from there.
    top.current.scrollIntoView({ block: 'nearest' })
    top.current.focus({ preventScroll: true })
  }
  async function finish() {
    setState({ busy: true })
    const here = location.hash
    try {
      const next = await save(id)
      applications.load()
      if (location.hash === here) navigate(next, true)
    } catch (error) { setState({ error: error.message }) }
  }

  const revise = <Section title={question ? 'One question for you' : 'Ask for changes'}>
    <form className="grid max-w-[68ch] gap-4" onSubmit={e => { e.preventDefault(); ask(id, provider) }}>
      {question && <><p id="question" className="text-lg whitespace-pre-wrap wrap-anywhere">{question}</p>
        <Labelled label="Your answer"><Textarea rows={2} maxLength={1500} aria-describedby="question" value={item.answer} onChange={e => edit(id, { answer: e.target.value })}
          placeholder="Add the fact, or say that you do not know it."/></Labelled></>}
      <Labelled label="Focus or extra facts (optional)"><Textarea rows={2} maxLength={4000} value={item.instruction} onChange={e => edit(id, { instruction: e.target.value })}/></Labelled>
      <Button type="submit" variant="outline" className="justify-self-start" disabled={task.running}>Revise with {providers[provider]}</Button>
    </form>
  </Section>

  return <div inert={item.saving}>
    <p role="status" className="max-w-[68ch] text-muted-foreground">{[requirements.length && `${met} of ${count(requirements.length, 'requirement')} supported, ${count(requirements.length - met, 'gap')}`,
      `${keep.filter(Boolean).length} of ${count(edits.length, 'change')} kept`, documents.length > 0 && (item.checkError ? 'claims not checked' : `${count(inUse.length, 'claim')} to check`)].filter(Boolean).join(', ')}.</p>
    {documents.some(([name]) => item.unchecked[name]) && <div className="mt-4"><Unchecked/></div>}
    <div ref={top} tabIndex={-1} aria-label={`Step ${at + 1} of ${steps.length}, ${steps[at][1]}`} role="group" className="scroll-mt-4 outline-none!">
    {steps.length > 1 && <nav aria-label="Review steps" className="-mx-1 mt-5 overflow-x-auto px-1 py-1"><ol className="flex min-w-max gap-2">{steps.map(([key, label, n, look], i) => <li key={key}>
      <button type="button" aria-current={i === at ? 'step' : undefined} onClick={() => go(i)} className={cn('flex h-10 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors', i === at ? 'border-primary/50 bg-wash text-foreground' : 'text-muted-foreground hover:bg-raised hover:text-foreground')}>
        <span className={cn('grid size-5 place-items-center rounded-full text-xs tabular-nums', i === at ? 'bg-primary text-primary-foreground' : i < at ? 'bg-wash text-good' : 'bg-raised')}>{i < at ? <Check size={12} strokeWidth={3} aria-label="Seen"/> : i + 1}</span>
        {label}{n > 0 && <Badge variant={look ?? 'secondary'} className="h-5 px-2">{n}</Badge>}</button></li>)}</ol></nav>}
    {item.checkError && <div className="mt-5"><Problem retry={() => check(id)}>The letter and email could not be checked against these choices. {item.checkError}</Problem></div>}
    <div className="mt-5 empty:hidden"><TaskStatus task={task} doing="Revising the draft" start={provider => ask(id, provider)}/></div>

    <div className="mt-5 grid gap-6">
    {current === 'fit' && <>
      {requirements.length > 0 && <Section title="Requirements and evidence" help="Each quote is an exact line from your resume or your answers."><Requirements requirements={requirements} resume={base}/></Section>}
      {revise}
    </>}

    {current === 'edits' && <><Section title="Resume edits" help={!edits.length ? 'No text changes proposed.' : edits.some(e => e.cut) ? 'Struck words go, underlined words are new. A cut removes a whole bullet, and only if you choose Cut it. Each choice checks the letter and email again.'
      : 'Struck words go, underlined words are new. Leaving an edit out checks the letter and email again.'}>
      {edits.length > 0 && <ul className="-my-5 divide-y">{edits.map(({ field, label, before, after, warning, reason, bold, cut }, i) => {
        const found = feedback.find(f => f.field === field)
        return <li key={field} aria-label={label} className="py-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-medium wrap-anywhere">{label}</h3>
            <Choice label={`Decision for ${label}`} options={cut ? { keep: 'Cut it', leave: 'Leave it in' } : { keep: 'Keep', leave: 'Leave out' }} value={keep[i] ? 'keep' : 'leave'}
              onChange={choice => edit(id, { keep: keep.map((value, n) => n === i ? choice === 'keep' : value) })}/>
          </div>
          <Diff before={before} after={after}/>
          {bold && <p className="mt-2 text-muted-foreground">Bold in print: <b className="font-semibold text-foreground">{bold}</b></p>}
          {warning && <p className="mt-3 flex gap-2 rounded-lg bg-caution-wash px-3 py-2 text-caution"><CircleAlert size={16} className="mt-0.5 shrink-0"/><span>{keep[i] ? 'You kept this, so be sure you can support it. ' : 'Left out until you check it. '}{explain(warning)}{elsewhere(warning, base).length > 0 && ` Your resume already uses ${and(elsewhere(warning, base))} elsewhere.`}</span></p>}
          {reason && <p className="mt-3 max-w-[80ch] text-muted-foreground wrap-anywhere">{reason}</p>}
          {found && <details className="mt-2 text-sm"><summary className="w-fit text-muted-foreground">What the original line shows</summary><Evidence evidence={found.evidence}/></details>}
        </li>
      })}</ul>}
    </Section>
    {advice.length > 0 && <Section title="Advice without a rewrite">
      <ul className="-my-4 divide-y">{advice.map(({ field, label, source, evidence, reason }) => <li key={field} className="py-4 wrap-anywhere">
        <p className="font-medium">{label}</p>{source && <blockquote className="mt-1 text-muted-foreground">{source}</blockquote>}
        <div className="text-sm"><Evidence evidence={evidence}/></div><p className="mt-2 max-w-[80ch]">{reason}</p></li>)}</ul></Section>}
    {steps[0][0] !== 'fit' && revise}
    </>}

    {documents.filter(([name]) => name === current).map(([name, title]) => <Section key={name} title={title}
      help={flagged.some(c => c.document === name) ? id === 'new' ? 'Rewrite the marked sentences, or save and confirm the ones you can support.' : 'Rewrite the marked sentences, or confirm them on the application after saving.' : undefined}>
      {id !== 'new' && <div className="mb-4"><Choice label={`Use the new ${title.toLowerCase()}`} options={{ use: 'Replace the saved one', leave: 'Keep the saved one' }}
        value={item.use[name] ? 'use' : 'leave'} onChange={choice => edit(id, { use: { ...item.use, [name]: choice === 'use' } })}/></div>}
      {item.held[name] && <div role="status" className="mb-5 rounded-lg bg-raised p-4">
        <p>You edited this while the assistant was working, so your version was kept.</p>
        <details className="mt-1"><summary>Read the new version</summary><p className="mt-2 max-w-[68ch] whitespace-pre-wrap wrap-anywhere">{item.held[name]}</p></details>
        <div className="mt-3 flex gap-2"><Button variant="outline" size="sm" onClick={() => takeHeld(id, name)}>Use the new version</Button><Button variant="outline" size="sm" onClick={() => dropHeld(id, name)}>Keep mine</Button></div>
      </div>}
      {name === 'letter' ? <Writing label="Cover letter" value={item.letter} onChange={letter => edit(id, { letter })} claims={claims.filter(c => c.document === 'letter')} target={[170, 240]}/>
        : <EmailEditor value={item.outreach} onChange={outreach => edit(id, { outreach })} claims={claims.filter(c => c.document === 'outreach')}/>}
    </Section>)}

    {current === 'save' && <>
      {noContact && <Section title="Email" help="This posting asks applicants not to make direct contact, so no email was drafted. Apply through the posting."/>}
      <Section title="Save as" help="The name this application has in your list. After saving, Jobseek walks you through applying.">
        <div className="grid max-w-[68ch] gap-4 sm:grid-cols-2">
          <Labelled label="Job title"><Input value={item.title} maxLength={200} onChange={e => edit(id, { title: e.target.value })}/></Labelled>
          <Labelled label="Company"><Input value={item.company} maxLength={200} onChange={e => edit(id, { company: e.target.value })}/></Labelled>
        </div></Section>
    </>}
    </div>
    </div>

    <div className="sticky bottom-0 z-10 glass-float rounded-t-xl border-b-0 px-5 py-4 mt-8">
      {state.error && <div className="mb-3"><Problem>{state.error}</Problem></div>}
      {current === 'edits' && printed && <div className="mb-3"><Length resume={printed}/></div>}
      {question && item.answer.trim() && !task.running && <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-caution"><p>Your answer is not in the draft yet.</p><Button variant="outline" size="sm" onClick={() => ask(id, provider)}>Use my answer</Button></div>}
      <div className="flex flex-wrap items-center gap-2">
        {!last && <Button onClick={() => go(at + 1)}>Next: {steps[at + 1][1].toLowerCase()}<ArrowRight/></Button>}
        <Button variant={last ? 'default' : 'outline'} disabled={state.busy || task.running} onClick={finish}>{state.busy ? 'Saving…' : actions[id] ?? (item.own ? 'Apply to this resume' : 'Apply to this application')}</Button>
        {at > 0 && <Button variant="ghost" className="max-sm:hidden" onClick={() => go(at - 1)}><ArrowLeft/>Back</Button>}
        <span className="ml-auto text-sm text-muted-foreground max-sm:hidden">{task.running ? 'Wait for the revision before saving.' : 'Nothing is saved yet.'}</span>
        <Button variant="ghost" className="text-muted-foreground" disabled={state.busy} onClick={() => setAsking(true)}>Discard</Button>
      </div>
    </div>
    <Ask open={asking} onClose={() => setAsking(false)} title="Discard this draft?" action="Discard draft" run={async () => end(id)}>The proposed edits and any text you changed here are lost. Your saved resume and applications stay as they are.</Ask>
  </div>
}

// Asks the assistant about an existing resume: the master, an application's copy or a profile's resume. `start` fills in a new review.
export function Builder({ id, what, start }) {
  const item = useReview(id)
  const provider = useProvider()
  const task = useTask('build:' + item?.id)
  // Text filled in by Jobseek is replaced when it is out of date. Text typed by the reader is kept.
  const instruction = start?.instruction ?? ''
  useEffect(() => { if (!item || !started(item) && item.instruction !== instruction) begin(id, start) }, [id, item, instruction])
  if (!item) return null
  if (item.proposal) return <Reply id={id} item={item}/>
  return <Card><CardContent><form className="grid gap-5" onSubmit={e => { e.preventDefault(); ask(id, provider) }}>
    <Labelled label="Focus or extra facts (optional)"><Textarea rows={4} maxLength={4000} value={item.instruction} onChange={e => edit(id, { instruction: e.target.value })}
      placeholder="Target applied AI roles. Focus on retrieval quality and latency."/></Labelled>
    <p className="text-sm text-muted-foreground wrap-anywhere">Leave this blank for a general review of what changed, how you measured it and what you did yourself. {providers[provider]} receives {what}, including your name. It does not receive your email, phone or links in your contact details.</p>
    <Button type="submit" disabled={task.running} className="justify-self-start">Review with {providers[provider]}</Button>
    <Offline>The assistant needs a connection.</Offline>
    <TaskStatus task={task} doing="Reviewing your resume" start={provider => ask(id, provider)}/>
  </form></CardContent></Card>
}

const reviewHelp = 'The builder suggests edits to your resume. You decide on each one before anything changes.'
export const ResumeReview = ({ detail }) => detail ? <ProfileReview key={detail} slug={detail}/>
  : <Page narrow title="Ask the builder" help={reviewHelp} actions={<a className="link text-sm" href="#/resume">Back to master resume</a>}><Builder id="master" what="your master resume"/></Page>

// The first review of a profile's resume starts from what its profile looks for. Nothing is sent until the reader asks.
function ProfileReview({ slug }) {
  const { data: prefs, error } = useResource(preferences)
  const owner = ownerOf(prefs, slug)
  // Once unlinked it is an ordinary copy, whose review has its own page.
  const other = prefs && !owner
  useEffect(() => { if (other) navigate(`applications/${slug}/review`, true) }, [other, slug])
  if (!owner) return <Page narrow title="Ask the builder">{error && !prefs ? <Problem retry={preferences.load}>{error}</Problem> : <Loading label="Loading the resume" rows={3} className="h-16"/>}</Page>
  const instruction = [`Aim this resume at these kinds of role: ${owner.roleFamilies.join(', ').slice(0, 3000)}.`, owner.focus && `What to lead with: ${owner.focus}`].filter(Boolean).join('\n')
  return <Page narrow title={<span className="wrap-anywhere">Resume for {owner.name}</span>} help={reviewHelp} actions={<a className="link text-sm" href={'#/resume/' + slug}>Edit it yourself</a>}>
    <Builder id={'copy:' + slug} what={`your ${quoted(owner.name)} resume`} start={{ own: true, instruction }}/></Page>
}

export function NewApplication({ jobId }) {
  const { data: prefs, error: unread } = useResource(preferences)
  const current = profileOf(prefs)
  const item = useReview('new')
  const provider = useProvider()
  const task = useTask('build:' + item?.id)
  const [error, setError] = useState('')
  // A draft with nothing typed yet follows the profile on screen. Any other keeps the one it was started for.
  const stale = item && current && !started(item) && (item.profile !== current.id || item.instruction !== current.focus)
  const mine = item && !stale && (!jobId || item.jobId === jobId)
  const other = item && !stale && !mine && started(item)
  function load(replace) {
    setError('')
    if (mine || other && !replace) return
    if (!current) return
    const start = { profile: current.id, profileName: current.name, instruction: current.focus }
    if (!jobId) return begin('new', start)
    let here = true
    // A summary is not a posting, so the text is left for the reader to paste.
    api('/api/jobs/' + jobId).then(({ url, company, title, location, description, summaryOnly }) => here && begin('new', { ...start, jobId, url, company: companyName(company), title, location, summaryOnly,
      text: summaryOnly ? '' : [companyName(company), title, location, description].join('\n').slice(0, 16000) }), err => here && setError(err.message))
    return () => { here = false }
  }
  // An untouched draft without its posting is started again, so the posting is tried again.
  useEffect(() => { const draft = review('new'); if (jobId && draft?.summaryOnly && !started(draft)) end('new') }, [jobId])
  useEffect(() => load(), [jobId, mine, current?.id, current?.focus])
  const title = item?.proposal ? 'Review your application' : 'New application'
  if (error) return <Page narrow title={title}><Problem retry={() => load()}>{error === 'Listing not found' ? 'This role is no longer stored. Go back to Jobs and choose another.' : error}</Problem></Page>
  if (other) return <Page narrow title="You have an unsaved draft">
    <p className="max-w-[60ch] text-muted-foreground">{[item.title, item.company].filter(Boolean).join(' at ') || 'Another application'} is not saved yet. Starting this role discards it.</p>
    <div className="mt-5 flex flex-wrap gap-2"><Button onClick={() => navigate('applications/new', true)}>Continue that draft</Button>
      <Button variant="destructive" onClick={() => load(true)}>Discard it and start this role</Button></div>
  </Page>
  if (!item && !prefs && unread) return <Page narrow title={title}><Problem retry={preferences.load}>{unread}</Problem></Page>
  if (!item || !mine) return <Page narrow title={title}><Loading label="Loading the role" rows={3} className="h-16"/></Page>
  const role = <div className="flex items-center gap-3.5"><Monogram name={item.company} className="size-10"/><div className="min-w-0"><p className="text-lg font-medium">{item.title}, {item.company}</p><p className="text-muted-foreground">{item.location && <>{whereabouts(item.location)} · </>}<ExternalLink href={item.url}>Original posting</ExternalLink></p></div></div>
  const { gone, slug, name } = basis(item, prefs)
  const deleted = gone && <p role="status" className="mb-6 flex max-w-[76ch] gap-2 rounded-lg bg-caution-wash px-4 py-3 text-caution wrap-anywhere"><CircleAlert size={16} className="mt-0.5 shrink-0"/><span>The search profile {quoted(item.profileName)} was deleted. {item.base
    ? 'This draft keeps the resume it started with, so you can still revise and save it.' : 'This application now starts from your master resume.'}</span></p>
  if (item.proposal) return <Page narrow title={title}>
    {deleted}
    {!item.jobId && item.title && <p className="-mt-6 mb-2 text-muted-foreground wrap-anywhere">{[item.title, item.company].filter(Boolean).join(', ')}</p>}
    {item.jobId && <div className="-mt-4 mb-5">{role}</div>}
    <Reply id="new" item={item}/>
  </Page>
  const posting = <Labelled label={item.jobId ? 'Posting text' : 'Or paste the job description'}><Textarea rows={item.jobId ? 14 : 8} maxLength={16000} required={item.summaryOnly} aria-describedby={item.summaryOnly ? 'unread' : undefined} value={item.text} onChange={e => edit('new', { text: e.target.value })}/></Labelled>
  return <Page narrow title={title} help="An assistant drafts resume edits, a cover letter and an email. You review each one before anything is saved.">
    {deleted}
    <Card><CardContent><form className="grid gap-6" onSubmit={e => { e.preventDefault(); ask('new', provider) }}>
      {item.jobId ? <div className="wrap-anywhere">{role}
        {item.summaryOnly ? <div className="mt-4 grid gap-3"><p id="unread" className="text-caution">Jobseek could not read this posting. Paste it here.</p>{posting}</div> : <details className="mt-4"><summary className="w-fit text-sm text-muted-foreground">Read or edit the posting text</summary><div className="mt-3">{posting}</div></details>}</div>
        : <><Labelled label="Job link"><Input type="url" placeholder="https://…" maxLength={3000} value={item.url} onChange={e => edit('new', { url: e.target.value })}/></Labelled>{posting}</>}
      <Labelled label="Focus or extra facts (optional)"><Textarea rows={3} maxLength={4000} value={item.instruction} onChange={e => edit('new', { instruction: e.target.value })}
        placeholder="Lead with the retrieval work. I can start in March."/></Labelled>
      <div className="flex flex-wrap items-center gap-3"><Button type="submit" size="lg" disabled={task.running}>Draft with {providers[provider]}</Button><a className="link text-sm" href="#/settings">Change assistant</a></div>
      <Offline>The assistant needs a connection.</Offline>
      <TaskStatus task={task} doing="Drafting your application" start={provider => ask('new', provider)}/>
      <p className="border-t pt-4 text-sm text-muted-foreground wrap-anywhere">{providers[provider]} receives the posting, this focus{prefs?.aboutMe && ', your About me note'} and your {slug ? quoted(name) : 'master'} resume, including your name, work, projects, skills and education. It does not receive your email, phone or links in your contact details.</p>
    </form></CardContent></Card>
  </Page>
}
