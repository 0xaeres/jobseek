import { useEffect, useId, useMemo, useState } from 'react'
import { ArrowLeft, ArrowRight, BellRing, Circle, CircleAlert, CircleCheck, CircleDashed, Clock, Copy, ExternalLink as Out, PencilLine, Sparkles, Trash2 } from 'lucide-react'
import { changeApplication, dateChange, FollowUp, Said, since, Status, statusChange, undoDate } from './applications'
import { Badge } from './components/badge'
import { Button, buttonVariants } from './components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/card'
import { openDocument, useDocument } from './document'
import { splitEmail, words } from './edits'
import { applicationStep } from './next'
import { Outreach } from './outreach'
import { TooLong, useTooLong } from './pages'
import { Ask, Download, ExternalLink, Loading, Page, Problem, SaveFailed, Tabs } from './parts'
import { blocks } from './posting'
import { Blocks } from './reader'
import { Builder, Diff, Requirements } from './reviewing'
import { end } from './review'
import { applications, navigate, ownerOf, preferences, useResource, useStore } from './state'
import { and, count, httpsUrl, inDays } from './text'
import { cn } from './utils'
import { Writing } from './writing'

const letterLength = [170, 240]
const short = letter => words(letter) < letterLength[0]
const tabs = { '': 'Overview', resume: 'Resume', letter: 'Cover letter', outreach: 'Outreach' }
const states = { editing: 'Editing', saving: 'Saving', saved: 'Saved' }

export function Application({ slug, tab }) {
  const doc = openDocument(slug)
  const { resume, meta, noContact, state, error, problem, missing, version, held } = useDocument(slug)
  const [message, setMessage] = useState({})
  const [asking, setAsking] = useState(false)
  useEffect(() => { doc.load() }, [doc])
  // The resume of a search profile is not an application, so an address that treats it as one leads to its editor.
  const own = !!ownerOf(useResource(preferences).data, slug)
  useEffect(() => { if (own) navigate((tab === 'review' ? 'review/' : 'resume/') + slug, true) }, [own, slug, tab])
  const app = { slug, ...meta }
  async function update(changes, text) {
    const undo = undoDate(app, changes, update)
    setMessage({})
    try { await changeApplication(app, changes); await doc.load(); setMessage({ text, undo }) }
    catch (error) { setMessage({ error: `${meta.title} was not changed. ${error.message}` }) }
  }
  async function remove() {
    await doc.remove()
    end('copy:' + slug)
    applications.load()
    navigate('applications', true)
  }
  const back = <a href="#/applications" className="link inline-flex items-center gap-1.5 text-sm"><ArrowLeft size={16}/>All applications</a>
  if (own) return null
  if (missing) return <Page title="Application not found"><p className="mb-4 text-muted-foreground">It may have been deleted.</p>{back}</Page>
  if (!resume) return <Page title="Application">{problem ? <Problem retry={doc.load}>{problem}</Problem> : <Loading label="Loading the application" className="h-16"/>}</Page>
  const part = parts(meta, noContact)
  const shown = tab === 'review' ? 'resume' : tab in tabs ? tab : ''
  return <main inert={held} className={cn('page pt-5 pb-20', tab === 'review' && '[--page:60rem]')}>
    <div className="flex justify-between gap-4">{back}<span role="status" className="text-sm text-muted-foreground">{states[state]}</span></div>
    <header className="mt-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
      <div className="min-w-0 wrap-anywhere"><h1 className="text-2xl leading-tight font-semibold tracking-tight text-balance">{meta.title || slug}</h1>
        <p className="mt-1.5 text-muted-foreground tabular-nums">{[meta.company, since(app)].filter(Boolean).join(' · ')} <ExternalLink href={meta.jobUrl} className="ml-2">Original posting</ExternalLink></p></div>
      <div className="flex flex-wrap items-center gap-2">
        <FollowUp app={app} className="max-sm:-ml-2.5" setDate={date => update(...dateChange(date))}/>
        <Status app={app} setStatus={status => update(...statusChange(app, status))} className="w-34"/>
        <Button variant="ghost" size="icon" aria-label="Delete application" title="Delete application" onClick={() => setAsking(true)}><Trash2/></Button>
      </div>
    </header>
    <Tabs label="Application" className="mt-7 w-fit max-w-full overflow-x-auto" items={Object.entries(tabs).map(([key, label]) => ['applications/' + slug + (key && '/' + key), label, shown === key, key && <Mark state={part[key]}/>])}/>
    {message.error && <div className="mt-3"><Problem>{message.error}</Problem></div>}
    {state === 'failed' && <div className="mt-3"><SaveFailed doc={doc} error={error}/></div>}
    {problem && <div className="mt-3"><Problem retry={doc.load}>{problem}</Problem></div>}
    <div className="mt-7">
      {tab === 'review' ? <Review slug={slug} meta={meta}/> : shown === 'resume' ? <Resume slug={slug} meta={meta} doc={doc} resume={resume} version={version}/>
        : shown === 'letter' ? <Letter slug={slug} meta={meta} doc={doc} version={version} noContact={noContact}/>
        : shown === 'outreach' ? <Outreach app={app} doc={doc} resume={resume} noContact={noContact} update={update}/>
        : <Overview app={app} doc={doc} resume={resume} noContact={noContact} update={update}/>}
    </div>
    <Said message={message} close={() => setMessage({})}/>
    <Ask open={asking} onClose={() => setAsking(false)} title="Delete this application?" action="Delete application" run={remove}>
      The resume copy, cover letter, email and sent receipt for {[meta.title, meta.company].filter(Boolean).join(' at ')} are deleted permanently. Your master resume stays.</Ask>
  </main>
}

function Review({ slug, meta }) {
  // The note goes only with a letter or email to revise.
  const about = useStore(preferences).data?.aboutMe && (meta.letter?.trim() || meta.outreach?.trim())
  return <><div className="mb-4 flex flex-wrap items-center gap-3"><h2 className="text-lg font-semibold">Ask the builder</h2><a className="link text-sm" href={`#/applications/${slug}/resume`}>Back to resume</a></div>
    <Builder id={'copy:' + slug} what={'this resume copy, its posting, letter, email' + (about ? ', saved company research and your About me note' : ' and saved company research')}/></>
}

const flagged = (app, name) => (app.claims ?? []).filter(claim => claim.document === name && claim.warning).length
const written = app => { const { subject, body } = splitEmail(app.outreach); return [subject.trim(), body.trim()] }
// Where each document stands, for the tabs.
function parts(app, noContact) {
  const email = written(app).every(Boolean)
  return { resume: 'ready', letter: flagged(app, 'letter') ? 'check' : app.letter?.trim() ? short(app.letter) ? 'short' : 'ready' : 'open',
    outreach: noContact || app.lastSent ? 'ready' : flagged(app, 'outreach') ? 'check' : email && app.recipient ? 'ready' : 'open' }
}
const marks = { ready: [CircleCheck, 'text-good', 'Ready'], check: [CircleAlert, 'text-caution', 'Needs attention'], short: [CircleDashed, 'text-muted-foreground', 'Shorter than usual'], open: [Circle, 'text-muted-foreground', 'Not started'] }
function Mark({ state }) {
  const [Icon, colour] = marks[state]
  return <Icon size={14} aria-hidden="true" className={'shrink-0 ' + colour}/>
}

// The one thing to do now, with what is needed to do it.
function Next({ app, doc, noContact, update }) {
  const step = applicationStep({ ...app, progress: { letter: !!app.letter?.trim(), letterClaims: flagged(app, 'letter'), emailClaims: noContact ? 0 : flagged(app, 'outreach'), sent: !!app.lastSent } })
  const files = <><Download href={`/api/variants/${app.slug}/export.pdf`} before={doc}>Resume PDF</Download><Download href={`/api/variants/${app.slug}/letter.pdf`} before={doc}>Letter PDF</Download></>
  const posting = httpsUrl(app.jobUrl)
  const actions = {
    apply: <>{posting && <a href={posting} target="_blank" rel="noreferrer" className={buttonVariants()}><Out/>Open the posting</a>}{files}
      <Button variant={posting ? 'outline' : 'default'} onClick={() => update(...statusChange(app, 'applied'))}><CircleCheck/>I have applied</Button></>,
    followUp: <>{!noContact && <a href={`#/applications/${app.slug}/outreach`} className={buttonVariants()}>Write to them<ArrowRight/></a>}
      <Button variant={noContact ? 'default' : 'outline'} onClick={() => update(...dateChange(inDays(7)))}>Done, remind me in 7 days</Button></>,
    date: <Button onClick={() => update(...dateChange(inDays(7)))}>Remind me in 7 days</Button>
  }
  const linked = ['letter', 'claims'].includes(step.kind) && <a href={'#/' + step.href} className={buttonVariants()}>{step.action}<ArrowRight/></a>
  const Icon = step.resting ? Clock : step.urgent ? BellRing : ArrowRight
  return <section aria-label="Next step"><Card><CardContent className="flex items-start gap-4">
    <span className={cn('grid size-9 shrink-0 place-items-center rounded-lg max-sm:hidden', step.resting ? 'bg-raised text-muted-foreground' : 'bg-raised')}><Icon size={18}/></span>
    <div className="min-w-0 flex-1 wrap-anywhere"><CardTitle>{step.title}</CardTitle><p className="mt-1 max-w-[64ch] text-foreground/80">{step.why}</p>
      <div className="mt-4 flex flex-wrap gap-2 empty:hidden">{actions[step.kind] ?? linked}</div></div>
  </CardContent></Card></section>
}

function Overview({ app, doc, resume, noContact, update }) {
  const posting = useMemo(() => blocks(app.jobText), [app.jobText])
  const inLetter = flagged(app, 'letter'), inEmail = noContact ? 0 : flagged(app, 'outreach')
  const letter = app.letter?.trim(), [subject, body] = written(app)
  const email = subject && body
  const gaps = app.requirements?.filter(r => r.gap || !r.quote).length ?? 0
  const tooLong = useTooLong(resume)
  const list = [
    ...tooLong ? [['check', tooLong, 'resume']] : [],
    letter ? [short(letter) ? 'short' : 'ready', `Cover letter written, ${count(words(letter), 'word')}`, 'letter'] : ['open', 'No cover letter yet', 'letter'],
    ...inLetter + inEmail ? [['check', `${count(inLetter + inEmail, 'claim')} to check: ${and([inLetter && `${inLetter} in the letter`, inEmail && `${inEmail} in the email`].filter(Boolean))}`, inLetter ? 'letter' : 'outreach']] : [],
    ...noContact ? [['ready', 'No email needed. This posting asks applicants not to make direct contact', 'outreach']] : [
      app.recipient ? ['ready', `Recipient: ${app.recipient}`, 'outreach'] : ['open', 'No recipient yet', 'outreach'],
      email ? ['ready', `Email written: ${subject}`, 'outreach'] : ['open', subject || body ? 'Email needs a subject and a message' : 'No email yet', 'outreach'],
      app.lastSent ? ['ready', `Sent to ${app.lastSent.to} on ${new Date(app.lastSent.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}`, 'outreach'] : ['open', 'No email sent from Jobseek', 'outreach']]
  ]
  return <div className="cols">
    <Next app={app} doc={doc} noContact={noContact} update={update}/>
    <div className="cols items-start">
      <Card as="section" aria-label="Checklist" className="lg:col-span-4 lg:col-start-9 lg:row-start-1">
        <CardHeader className="sm:px-5"><CardTitle>Checklist</CardTitle></CardHeader>
        <ul className="px-2 py-3">{list.map(([state, text, tab]) => {
          const [Icon, colour, name] = marks[state]
          return <li key={text}><a href={`#/applications/${app.slug}/${tab}`} className="flex gap-3 rounded-lg px-3 py-2 transition-colors wrap-anywhere hover:bg-raised">
            <Icon size={16} className={'mt-0.5 shrink-0 ' + colour}/><span className="min-w-0">{text}<span className="sr-only">, {name}</span></span></a></li>
        })}</ul>
      </Card>
      <div className="grid gap-(--gutter) lg:col-span-8 lg:row-start-1">
        <Card as="section" aria-label="Requirements and evidence">
          <CardHeader><div className="flex flex-wrap items-center justify-between gap-2"><CardTitle>Requirements and evidence</CardTitle>
            {app.requirements?.length > 0 && <span className="flex gap-2"><Badge>{app.requirements.length - gaps} met</Badge>{gaps > 0 && <Badge variant="caution">{count(gaps, 'gap')}</Badge>}</span>}</div></CardHeader>
          <CardContent>{app.requirements?.length ? <Requirements requirements={app.requirements} resume={resume}/>
            : <><p className="text-muted-foreground">No requirements were compared for this copy yet.</p><a className={buttonVariants({ variant: 'outline', className: 'mt-4' })} href={`#/applications/${app.slug}/review`}><Sparkles/>Compare with the posting</a></>}</CardContent></Card>
        <Card as="section" aria-label="Posting">
          <CardHeader><CardTitle>Posting</CardTitle></CardHeader>
          <CardContent className="max-w-[76ch] text-[0.9375rem] leading-[1.6] wrap-anywhere">{posting.length ? <Blocks posting={posting}/> : <p className="text-muted-foreground">No posting text is stored with this application.</p>}</CardContent></Card>
      </div>
    </div>
  </div>
}

// A new frame for each version, because changing an address in place would add a step to the Back button.
const Paper = ({ src, title, version }) => <div className="self-start overflow-hidden rounded-lg bg-(--sheet) shadow-float lg:col-span-5"><iframe key={version} src={src} title={title} className="block aspect-[210/297] w-full"/></div>

function Resume({ slug, meta, doc, resume, version }) {
  const edits = meta.edits ?? []
  const group = (title, list, empty) => <Card as="section" aria-label={title} className="mt-6"><CardHeader><CardTitle className="flex items-center gap-2">{title} <Badge variant="secondary">{list.length}</Badge></CardTitle>{!list.length && <CardDescription>{empty}</CardDescription>}</CardHeader>
    <CardContent className={list.length ? 'py-2' : 'pt-0'}>{list.length > 0 && <ul className="divide-y">{list.map(({ field, label, before, after, reason }) => <li key={field} className="py-4">
      <h3 className="mb-2 font-medium wrap-anywhere">{label ?? field}</h3><Diff before={before} after={after}/>{reason && <p className="mt-2 text-muted-foreground wrap-anywhere">{reason}</p>}</li>)}</ul>}</CardContent></Card>
  return <div className="cols">
    <div className="lg:col-span-7">
      <div className="flex flex-wrap gap-2">
        <a href={'#/resume/' + slug} className={buttonVariants()}><PencilLine/>Edit resume</a>
        <a href={`#/applications/${slug}/review`} className={cn(buttonVariants({ variant: 'outline' }))}><Sparkles/>Ask the builder</a>
        <Download href={`/api/variants/${slug}/export.pdf`} before={doc}>Download PDF</Download>
      </div>
      <div className="mt-3 empty:hidden"><TooLong resume={resume}/></div>
      {group('Edits you kept', edits.filter(e => e.decision === 'accepted'), 'This copy matches the resume it was made from, apart from changes you typed yourself.')}
      {edits.some(e => e.decision !== 'accepted') && group('Edits you left out', edits.filter(e => e.decision !== 'accepted'))}
    </div>
    <Paper src={'/preview?variant=' + slug} title="Resume preview" version={version}/>
  </div>
}

function Letter({ slug, meta, doc, version, noContact }) {
  const step = applicationStep({ slug, ...meta, progress: { letter: !!meta.letter?.trim(), letterClaims: flagged(meta, 'letter'), emailClaims: noContact ? 0 : flagged(meta, 'outreach'), sent: !!meta.lastSent } })
  const next = step.kind === 'followUp' && !noContact ? ['/outreach', 'Write to them'] : step.kind === 'apply' ? ['', step.action] : null
  const id = useId()
  const [copied, setCopied] = useState('')
  const claims = (meta.claims ?? []).filter(claim => claim.document === 'letter')
  async function copy() {
    try { await navigator.clipboard.writeText(meta.letter ?? ''); setCopied('Copied.') }
    catch { document.getElementById(id).select(); setCopied('Press Cmd or Ctrl and C to copy.') }
  }
  return <div className="cols">
    <div className="lg:col-span-7">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {next && <a href={`#/applications/${slug}${next[0]}`} className={buttonVariants()}>{next[1]}<ArrowRight/></a>}
        <Button variant="outline" onClick={copy}><Copy/>Copy</Button>
        <Download href={`/api/variants/${slug}/letter.pdf`} before={doc}>Download PDF</Download>
        <span role="status" className="text-sm text-muted-foreground">{copied}</span>
      </div>
      <Writing id={id} label="Cover letter" rows={16} value={meta.letter ?? ''} onChange={letter => { setCopied(''); doc.change({ letter }) }} claims={claims} onConfirm={claim => doc.confirm(claim)} target={letterLength}/>
    </div>
    <Paper src={`/api/variants/${slug}/letter`} title="Cover letter preview" version={version}/>
  </div>
}
