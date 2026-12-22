import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowLeft, Circle, CircleAlert, CircleCheck, Copy, PencilLine, Sparkles, Trash2 } from 'lucide-react'
import { changeApplication, dateChange, FollowUp, since, Status, statusChange } from './applications'
import { Button, buttonVariants } from './components/button'
import { openDocument, useDocument } from './document'
import { splitEmail, words } from './edits'
import { Outreach } from './outreach'
import { Ask, Download, ExternalLink, Loading, Page, Problem, Tabs } from './parts'
import { blocks } from './posting'
import { Blocks } from './reader'
import { Builder, Diff, Requirements } from './reviewing'
import { end } from './review'
import { applications, navigate } from './state'
import { and, count } from './text'
import { cn } from './utils'
import { Writing } from './writing'

const tabs = { '': 'Overview', resume: 'Resume', letter: 'Cover letter', outreach: 'Outreach' }
const states = { editing: 'Editing', saving: 'Saving', saved: 'Saved' }

export function Application({ slug, tab }) {
  const doc = openDocument(slug)
  const { resume, meta, noContact, state, error, problem, missing, version } = useDocument(slug)
  const [message, setMessage] = useState({})
  const [asking, setAsking] = useState(false)
  useEffect(() => { doc.load() }, [doc])
  const app = { slug, ...meta }
  async function update(changes, text) {
    setMessage({})
    try { await changeApplication(app, changes); await doc.load(); setMessage({ text }) }
    catch (error) { setMessage({ error: `${meta.title} was not changed. ${error.message}` }) }
  }
  async function remove() {
    await doc.remove()
    end('copy:' + slug)
    applications.load()
    navigate('applications', true)
  }
  const back = <a href="#/applications" className="link inline-flex items-center gap-1.5 text-sm"><ArrowLeft size={16}/>All applications</a>
  if (missing) return <Page title="Application not found"><p className="mb-4 text-muted-foreground">It may have been deleted.</p>{back}</Page>
  if (!resume) return <Page title="Application">{problem ? <Problem retry={doc.load}>{problem}</Problem> : <Loading label="Loading the application" className="h-16"/>}</Page>
  const shown = tab === 'review' ? 'resume' : tab in tabs ? tab : ''
  return <main className="mx-auto w-full max-w-[1240px] px-5 pt-5 pb-16 sm:px-8">
    <div className="flex justify-between gap-4">{back}<span role="status" className="text-sm text-muted-foreground">{states[state]}</span></div>
    <header className="mt-3 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 wrap-anywhere"><h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance">{meta.title || slug}</h1>
        <p className="mt-1 text-muted-foreground tabular-nums">{[meta.company, since(app)].filter(Boolean).join(' · ')} <ExternalLink href={meta.jobUrl} className="ml-2">Original posting</ExternalLink></p></div>
      <div className="flex flex-wrap items-center gap-2">
        <FollowUp app={app} setDate={date => update(...dateChange(date))}/>
        <Status app={app} setStatus={status => update(...statusChange(app, status))} className="w-34"/>
        <Button variant="ghost" size="icon" aria-label="Delete application" title="Delete application" onClick={() => setAsking(true)}><Trash2/></Button>
      </div>
    </header>
    <div className="mt-4 border-b">
      <Tabs label="Application" className="h-10 overflow-x-auto" items={Object.entries(tabs).map(([key, label]) => ['applications/' + slug + (key && '/' + key), label, shown === key])}/>
    </div>
    <div className="mt-3 empty:hidden">{message.error ? <Problem>{message.error}</Problem> : message.text && <p role="status" className="text-sm text-muted-foreground">{message.text}</p>}</div>
    {state === 'failed' && <div className="mt-3"><Problem retry={() => doc.flush().catch(() => {})}>Save failed: {error} Your text is kept here, and Jobseek tries again every few seconds.</Problem></div>}
    {problem && <div className="mt-3"><Problem retry={doc.load}>{problem}</Problem></div>}
    <div className="mt-6">
      {tab === 'review' ? <Review slug={slug}/> : shown === 'resume' ? <Resume slug={slug} meta={meta} doc={doc} version={version}/>
        : shown === 'letter' ? <Letter slug={slug} meta={meta} doc={doc} version={version}/>
        : shown === 'outreach' ? <Outreach app={app} doc={doc} resume={resume} noContact={noContact} update={update}/>
        : <Overview app={app} resume={resume} noContact={noContact}/>}
    </div>
    <Ask open={asking} onClose={() => setAsking(false)} title="Delete this application?" action="Delete application" run={remove}>
      The resume copy, cover letter, email and sent receipt for {[meta.title, meta.company].filter(Boolean).join(' at ')} are deleted permanently. Your master resume stays.</Ask>
  </main>
}

function Review({ slug }) {
  return <><div className="mb-4 flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold">Ask the builder</h2><a className="link text-sm" href={`#/applications/${slug}/resume`}>Back to resume</a></div>
    <Builder id={'copy:' + slug} what="this resume copy, its posting, letter and email"/></>
}

const marks = { ready: [CircleCheck, 'text-good', 'Ready'], check: [CircleAlert, 'text-caution', 'Needs attention'], open: [Circle, 'text-muted-foreground', 'Not started'] }
function Overview({ app, resume, noContact }) {
  const posting = useMemo(() => blocks(app.jobText), [app.jobText])
  const flagged = name => (app.claims ?? []).filter(claim => claim.document === name && claim.warning).length
  const inLetter = flagged('letter'), inEmail = noContact ? 0 : flagged('outreach')
  const letter = app.letter?.trim(), { subject, body } = splitEmail(app.outreach)
  const email = subject.trim() && body.trim()
  const list = [
    letter ? ['ready', `Cover letter written, ${count(words(letter), 'word')}`, 'letter'] : ['open', 'No cover letter yet', 'letter'],
    ...inLetter + inEmail ? [['check', `${count(inLetter + inEmail, 'claim')} to check: ${and([inLetter && `${inLetter} in the letter`, inEmail && `${inEmail} in the email`].filter(Boolean))}`, inLetter ? 'letter' : 'outreach']]
      : letter || email ? [['ready', 'No open claims in the letter or email', 'letter']] : [],
    ...noContact ? [['ready', 'No email needed. This posting asks applicants not to make direct contact', 'outreach']] : [
      app.recipient ? ['ready', `Recipient: ${app.recipient}`, 'outreach'] : ['open', 'No recipient yet', 'outreach'],
      email ? ['ready', `Email written: ${subject}`, 'outreach'] : ['open', subject.trim() || body.trim() ? 'Email needs a subject and a message' : 'No email yet', 'outreach'],
      app.lastSent ? ['ready', `Sent to ${app.lastSent.to} on ${new Date(app.lastSent.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`, 'outreach'] : ['open', 'No email sent from Jobseek', 'outreach']]
  ]
  return <div className="grid gap-10 lg:grid-cols-[minmax(0,1fr)_340px]">
    <section aria-label="Checklist" className="lg:col-start-2 lg:row-start-1">
      <h2 className="text-lg font-semibold">Checklist</h2>
      <ul className="mt-2 border-t">{list.map(([state, text, tab]) => {
        const [Icon, colour, name] = marks[state]
        return <li key={text} className="border-b"><a href={`#/applications/${app.slug}/${tab}`} className="group/link flex gap-2 py-2.5 wrap-anywhere">
          <Icon size={16} className={'mt-0.5 shrink-0 ' + colour}/><span className="min-w-0"><span className="block group-hover/link:underline">{text}</span><span className={'text-sm ' + colour}>{name}</span></span></a></li>
      })}</ul>
    </section>
    <div className="min-w-0">
      <section aria-label="Requirements and evidence"><h2 className="mb-2 text-lg font-semibold">Requirements and evidence</h2>
        {app.requirements?.length ? <Requirements requirements={app.requirements} resume={resume}/>
          : <p className="text-muted-foreground">No requirements were compared for this copy. <a className="link" href={`#/applications/${app.slug}/review`}>Ask the builder</a> to compare it with the posting.</p>}</section>
      <section aria-label="Posting" className="mt-10 max-w-[68ch] text-[0.9375rem] leading-[1.6] wrap-anywhere"><h2 className="mb-2 text-lg font-semibold">Posting</h2>
        {posting.length ? <Blocks posting={posting}/> : <p className="text-muted-foreground">No posting text is stored with this application.</p>}</section>
    </div>
  </div>
}

// A new frame for each version, because changing an address in place would add a step to the Back button.
const Paper = ({ src, title, version }) => <div className="bg-(--sheet) shadow-float"><iframe key={version} src={src} title={title} className="block aspect-[210/297] w-full"/></div>

function Resume({ slug, meta, doc, version }) {
  const edits = meta.edits ?? []
  const group = (title, list, empty) => <section aria-label={title} className="mt-8"><h2 className="text-lg font-semibold">{title} <span className="font-normal text-muted-foreground tabular-nums">{list.length}</span></h2>
    {list.length ? <ul className="mt-2 border-t">{list.map(({ field, label, before, after, reason }) => <li key={field} className="border-b py-3">
      <h3 className="mb-1.5 font-medium wrap-anywhere">{label ?? field}</h3><Diff before={before} after={after}/>{reason && <p className="mt-1.5 text-muted-foreground wrap-anywhere">{reason}</p>}</li>)}</ul>
      : <p className="mt-1 text-muted-foreground">{empty}</p>}</section>
  return <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,520px)]">
    <div className="min-w-0">
      <div className="flex flex-wrap gap-2">
        <a href={'#/resume/' + slug} className={buttonVariants()}><PencilLine/>Edit resume</a>
        <a href={`#/applications/${slug}/review`} className={cn(buttonVariants({ variant: 'outline' }))}><Sparkles/>Ask the builder</a>
        <Download href={`/api/variants/${slug}/export.pdf`} before={doc}>Download PDF</Download>
      </div>
      {group('Edits you kept', edits.filter(e => e.decision === 'accepted'), 'This copy matches the resume it was made from, apart from changes you typed yourself.')}
      {group('Edits you left out', edits.filter(e => e.decision !== 'accepted'), 'None.')}
    </div>
    <Paper src={'/preview?variant=' + slug} title="Resume preview" version={version}/>
  </div>
}

function Letter({ slug, meta, doc, version }) {
  const id = useId()
  const [copied, setCopied] = useState('')
  const claims = (meta.claims ?? []).filter(claim => claim.document === 'letter')
  async function copy() {
    try { await navigator.clipboard.writeText(meta.letter ?? ''); setCopied('Copied.') }
    catch { document.getElementById(id).select(); setCopied('Press Cmd or Ctrl and C to copy.') }
  }
  return <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,42%)]">
    <div className="min-w-0">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Button variant="outline" onClick={copy}><Copy/>Copy</Button>
        <Download href={`/api/variants/${slug}/letter.pdf`} before={doc}>Download PDF</Download>
        <span role="status" className="text-sm text-muted-foreground">{copied}</span>
      </div>
      <Writing id={id} label="Cover letter" rows={16} value={meta.letter ?? ''} onChange={letter => { setCopied(''); doc.change({ letter }) }} claims={claims} onConfirm={claim => doc.confirm(claim)} target={[180, 240]}/>
    </div>
    <Paper src={`/api/variants/${slug}/letter`} title="Cover letter preview" version={version}/>
  </div>
}
