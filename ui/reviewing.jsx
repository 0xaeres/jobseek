import { useEffect, useState } from 'react'
import { Check, CircleAlert, Minus } from 'lucide-react'
import { Button } from './components/button'
import { Input } from './components/input'
import { Textarea } from './components/textarea'
import { elsewhere, place, plain, wordDiff } from './edits'
import { Ask, Choice, ExternalLink, Loading, Offline, Page, Problem, TaskStatus } from './parts'
import { ask, begin, check, dropHeld, edit, end, save, started, takeHeld, useReview } from './review'
import { api, applications, navigate, providers, useProvider, useTask } from './state'
import { and, companyName, count, whereabouts } from './text'
import { EmailEditor, explain, Writing } from './writing'

const Section = ({ title, help, children }) => <section aria-label={title} className="mt-10">
  <h2 className="text-lg font-semibold">{title}</h2>
  {help && <p className="mt-1 max-w-[68ch] text-muted-foreground">{help}</p>}
  <div className="mt-3">{children}</div>
</section>

const Labelled = ({ label, children }) => <label className="grid gap-1 text-sm font-medium">{label}{children}</label>

export function Requirements({ requirements, resume }) {
  return <ul className="border-t">{requirements.map(({ requirement, gap, quote, path }, i) => <li key={i} className="grid gap-x-8 gap-y-1 border-b py-2.5 wrap-anywhere sm:grid-cols-2">
    <p className="font-medium">{requirement}</p>
    {gap ? <p className="flex gap-1.5 text-caution"><Minus size={16} className="mt-0.5 shrink-0"/>Gap. No line of your resume shows this.</p>
      : <div className="flex gap-1.5"><Check size={16} className="mt-0.5 shrink-0 text-good"/><p>“{quote}” <span className="text-muted-foreground">{place(path, resume)}</span></p></div>}
  </li>)}</ul>
}

export function Diff({ before, after }) {
  const parts = wordDiff(plain(before), plain(after))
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

// The assistant's reply. Order: summary, requirements, question, resume edits, then the letter and email.
function Reply({ id, item }) {
  const provider = useProvider()
  const task = useTask('build:' + item.id)
  const { proposal: { requirements, edits, feedback, question, noContact }, keep, claims = [], base } = item
  const flagged = claims.filter(claim => claim.warning)
  const met = requirements.filter(r => !r.gap).length
  const advice = feedback.filter(f => !edits.some(e => e.field === f.field))
  const documents = [['letter', 'Cover letter'], ['outreach', 'Email']].filter(([name]) => id === 'new' ? name === 'letter' || !noContact : id !== 'master' && item[name])
  const inUse = flagged.filter(claim => documents.some(([name]) => name === claim.document) && item.use[claim.document])
  return <div inert={item.saving}>
    <p role="status" className="max-w-[68ch] text-lg">{[requirements.length && `${met} of ${count(requirements.length, 'requirement')} supported, ${count(requirements.length - met, 'gap')}`,
      `${keep.filter(Boolean).length} of ${count(edits.length, 'change')} kept`, documents.length > 0 && (item.checkError ? 'claims not checked' : `${count(inUse.length, 'claim')} to check`)].filter(Boolean).join(', ')}.</p>
    {item.checkError && <div className="mt-3"><Problem retry={() => check(id)}>The letter and email could not be checked against these choices. {item.checkError}</Problem></div>}

    {requirements.length > 0 && <Section title="Requirements and evidence" help="Each quote is an exact line from your master resume or your answers."><Requirements requirements={requirements} resume={base}/></Section>}

    <Section title={question ? 'One question for you' : 'Ask for changes'}>
      <form className="grid max-w-[68ch] gap-3" onSubmit={e => { e.preventDefault(); ask(id, provider) }}>
        {question && <><p id="question" className="text-lg whitespace-pre-wrap wrap-anywhere">{question}</p>
          <Labelled label="Your answer"><Textarea rows={2} maxLength={1500} aria-describedby="question" value={item.answer} onChange={e => edit(id, { answer: e.target.value })}
            placeholder="Add the fact, or say that you do not know it."/></Labelled></>}
        <Labelled label="Focus or extra facts (optional)"><Textarea rows={2} maxLength={4000} value={item.instruction} onChange={e => edit(id, { instruction: e.target.value })}/></Labelled>
        <Button type="submit" variant="outline" className="justify-self-start" disabled={task.running}>Revise with {providers[provider]}</Button>
        <TaskStatus task={task} doing="Revising the draft" start={provider => ask(id, provider)}/>
      </form>
    </Section>

    <Section title="Resume edits" help={edits.length ? 'Struck words go, underlined words are new. Leaving an edit out checks the letter and email again.' : 'No text changes proposed.'}>
      {edits.length > 0 && <ul className="border-t">{edits.map(({ field, label, before, after, warning, reason, bold }, i) => {
        const found = feedback.find(f => f.field === field)
        return <li key={field} aria-label={label} className="border-b py-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-medium wrap-anywhere">{label}</h3>
            <Choice label={`Decision for ${label}`} options={{ keep: 'Keep', leave: 'Leave out' }} value={keep[i] ? 'keep' : 'leave'}
              onChange={choice => edit(id, { keep: keep.map((value, n) => n === i ? choice === 'keep' : value) })}/>
          </div>
          <Diff before={before} after={after}/>
          {bold && <p className="mt-1.5 text-muted-foreground">Bold in print: <b className="font-semibold text-foreground">{bold}</b></p>}
          {warning && <p className="mt-2 flex gap-1.5 text-caution"><CircleAlert size={16} className="mt-0.5 shrink-0"/><span>{keep[i] ? 'You kept this, so be sure you can support it. ' : 'Left out until you check it. '}{explain(warning)}{elsewhere(warning, base).length > 0 && ` Your resume already uses ${and(elsewhere(warning, base))} elsewhere.`}</span></p>}
          {reason && <p className="mt-2 max-w-[80ch] wrap-anywhere"><span className="text-muted-foreground">Reason:</span> {reason}</p>}
          {found && <details className="mt-2 text-sm"><summary className="text-muted-foreground">What the original line shows</summary><Evidence evidence={found.evidence}/></details>}
        </li>
      })}</ul>}
      {advice.length > 0 && <div className="mt-6"><h3 className="font-medium">Advice without a rewrite</h3>
        <ul>{advice.map(({ field, label, source, evidence, reason }) => <li key={field} className="border-b py-3 wrap-anywhere">
          <p className="font-medium">{label}</p>{source && <blockquote className="mt-1 text-muted-foreground">{source}</blockquote>}
          <div className="text-sm"><Evidence evidence={evidence}/></div><p className="mt-2 max-w-[80ch]">{reason}</p></li>)}</ul></div>}
    </Section>

    {documents.map(([name, title]) => <Section key={name} title={title}
      help={flagged.some(c => c.document === name) ? id === 'new' ? 'Rewrite the marked sentences, or save and confirm the ones you can support.' : 'Rewrite the marked sentences, or confirm them on the application after saving.' : undefined}>
      {id !== 'new' && <div className="mb-3"><Choice label={`Use the new ${title.toLowerCase()}`} options={{ use: 'Replace the saved one', leave: 'Keep the saved one' }}
        value={item.use[name] ? 'use' : 'leave'} onChange={choice => edit(id, { use: { ...item.use, [name]: choice === 'use' } })}/></div>}
      {item.held[name] && <div role="status" className="mb-4 rounded-md border p-3">
        <p>You edited this while the assistant was working, so your version was kept.</p>
        <details className="mt-1"><summary>Read the new version</summary><p className="mt-2 max-w-[68ch] whitespace-pre-wrap wrap-anywhere">{item.held[name]}</p></details>
        <div className="mt-3 flex gap-2"><Button variant="outline" size="sm" onClick={() => takeHeld(id, name)}>Use the new version</Button><Button variant="outline" size="sm" onClick={() => dropHeld(id, name)}>Keep mine</Button></div>
      </div>}
      {name === 'letter' ? <Writing label="Cover letter" value={item.letter} onChange={letter => edit(id, { letter })} claims={claims.filter(c => c.document === 'letter')} target={[180, 240]}/>
        : <EmailEditor value={item.outreach} onChange={outreach => edit(id, { outreach })} claims={claims.filter(c => c.document === 'outreach')}/>}
    </Section>)}
    {id === 'new' && noContact && <Section title="Email" help="This posting asks applicants not to make direct contact, so no email was drafted. Apply through the posting."/>}
  </div>
}

const actions = { new: 'Save application', master: 'Apply to master resume' }
function Finish({ id, item }) {
  const task = useTask('build:' + item.id)
  const [state, setState] = useState({})
  const [asking, setAsking] = useState(false)
  async function finish() {
    setState({ busy: true })
    const here = location.hash
    try {
      const next = await save(id)
      applications.load()
      if (location.hash === here) navigate(next, true)
    } catch (error) { setState({ error: error.message }) }
  }
  return <>
    {id === 'new' && <Section title="Save as" help="The name this application has in your list.">
      <div className="grid max-w-[68ch] gap-3 sm:grid-cols-2">
        <Labelled label="Job title"><Input value={item.title} maxLength={200} onChange={e => edit(id, { title: e.target.value })}/></Labelled>
        <Labelled label="Company"><Input value={item.company} maxLength={200} onChange={e => edit(id, { company: e.target.value })}/></Labelled>
      </div></Section>}
    <div className="sticky bottom-0 z-10 -mx-1 mt-10 border-t bg-background px-1 py-3">
      {state.error && <div className="mb-3"><Problem>{state.error}</Problem></div>}
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={state.busy || task.running} onClick={finish}>{state.busy ? 'Saving…' : actions[id] ?? 'Apply to this application'}</Button>
        <Button variant="outline" disabled={state.busy} onClick={() => setAsking(true)}>Discard</Button>
        <span className="text-sm text-muted-foreground">{task.running ? 'Wait for the revision before saving.' : 'Nothing is saved yet.'}</span>
      </div>
    </div>
    <Ask open={asking} onClose={() => setAsking(false)} title="Discard this draft?" action="Discard draft" run={async () => end(id)}>The proposed edits and any text you changed here are lost. Your saved resume and applications stay as they are.</Ask>
  </>
}

// Asks the assistant about an existing resume: the master, or one application's copy.
export function Builder({ id, what }) {
  const item = useReview(id)
  const provider = useProvider()
  const task = useTask('build:' + item?.id)
  useEffect(() => { if (!item) begin(id) }, [id, item])
  if (!item) return null
  if (item.proposal) return <div className="mt-6"><Reply id={id} item={item}/><Finish id={id} item={item}/></div>
  return <form className="grid max-w-[68ch] gap-4" onSubmit={e => { e.preventDefault(); ask(id, provider) }}>
    <Labelled label="Focus or extra facts (optional)"><Textarea rows={4} maxLength={4000} value={item.instruction} onChange={e => edit(id, { instruction: e.target.value })}
      placeholder="Target applied AI roles. Focus on retrieval quality and latency."/></Labelled>
    <p className="text-sm text-muted-foreground">Leave this blank for a general review of what changed, how you measured it and what you did yourself. {providers[provider]} receives {what}, including your name. It does not receive your email, phone or links in your contact details.</p>
    <Button type="submit" disabled={task.running} className="justify-self-start">Review with {providers[provider]}</Button>
    <Offline>The assistant needs a connection.</Offline>
    <TaskStatus task={task} doing="Reviewing your resume" start={provider => ask(id, provider)}/>
  </form>
}

export const MasterReview = () => <Page title="Ask the builder" actions={<a className="link text-sm" href="#/resume">Back to master resume</a>}><Builder id="master" what="your master resume"/></Page>

export function NewApplication({ jobId }) {
  const item = useReview('new')
  const provider = useProvider()
  const task = useTask('build:' + item?.id)
  const [error, setError] = useState('')
  const mine = item && (!jobId || item.jobId === jobId)
  const other = item && !mine && started(item)
  function load(replace) {
    setError('')
    if (mine || other && !replace) return
    if (!jobId) return begin('new')
    let current = true
    api('/api/jobs/' + jobId).then(({ url, company, title, location, description }) => current && begin('new', { jobId, url, company: companyName(company), title, location,
      text: [companyName(company), title, location, description].join('\n').slice(0, 16000) }), err => current && setError(err.message))
    return () => { current = false }
  }
  useEffect(() => load(), [jobId, mine])
  const title = item?.proposal ? 'Review your application' : 'New application'
  if (error) return <Page title={title}><Problem retry={() => load()}>{error === 'Listing not found' ? 'This role is no longer stored. Go back to Jobs and choose another.' : error}</Problem></Page>
  if (other) return <Page title="You have an unsaved draft">
    <p className="max-w-[60ch] text-muted-foreground">{[item.title, item.company].filter(Boolean).join(' at ') || 'Another application'} is not saved yet. Starting this role discards it.</p>
    <div className="mt-5 flex flex-wrap gap-2"><Button onClick={() => navigate('applications/new', true)}>Continue that draft</Button>
      <Button variant="destructive" onClick={() => load(true)}>Discard it and start this role</Button></div>
  </Page>
  if (!item || !mine) return <Page title={title}><Loading label="Loading the role" rows={3} className="h-16"/></Page>
  const role = <>{item.jobId && <p className="text-lg">{item.title}, {item.company}</p>}{item.jobId && item.location && <p className="text-muted-foreground">{whereabouts(item.location)}</p>}</>
  if (item.proposal) return <Page title={title}>
    {!item.jobId && item.title && <p className="-mt-4 mb-6 text-muted-foreground wrap-anywhere">{[item.title, item.company].filter(Boolean).join(', ')}</p>}
    {item.jobId && <div className="-mt-4 mb-6">{role}</div>}
    <Reply id="new" item={item}/><Finish id="new" item={item}/>
  </Page>
  const posting = <Labelled label={item.jobId ? 'Posting text' : 'Or paste the job description'}><Textarea rows={item.jobId ? 14 : 8} maxLength={16000} value={item.text} onChange={e => edit('new', { text: e.target.value })}/></Labelled>
  return <Page title={title}>
    <form className="grid max-w-[68ch] gap-5" onSubmit={e => { e.preventDefault(); ask('new', provider) }}>
      {item.jobId ? <div className="wrap-anywhere">{role}
        <p className="mt-1"><ExternalLink href={item.url}>Original posting</ExternalLink></p>
        <details className="mt-3"><summary className="text-sm">Read or edit the posting text</summary><div className="mt-2">{posting}</div></details></div>
        : <><Labelled label="Job link"><Input type="url" placeholder="https://…" maxLength={3000} value={item.url} onChange={e => edit('new', { url: e.target.value })}/></Labelled>{posting}</>}
      <Labelled label="Focus or extra facts (optional)"><Textarea rows={3} maxLength={4000} value={item.instruction} onChange={e => edit('new', { instruction: e.target.value })}
        placeholder="Lead with the retrieval work. I can start in March."/></Labelled>
      <p className="text-sm text-muted-foreground">{providers[provider]} receives the posting, this focus and your master resume, including your name, work, projects, skills and education. It does not receive your email, phone or links in your contact details. It drafts resume edits, a cover letter and an email for you to review. <a className="link" href="#/settings">Change assistant</a></p>
      <Button type="submit" disabled={task.running} className="justify-self-start">Draft with {providers[provider]}</Button>
      <Offline>The assistant needs a connection.</Offline>
      <TaskStatus task={task} doing="Drafting your application" start={provider => ask('new', provider)}/>
    </form>
  </Page>
}
