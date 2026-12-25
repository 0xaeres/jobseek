import { useEffect, useRef, useState } from 'react'
import { ArrowRight, Check, ChevronDown, CircleAlert, CircleCheck, Copy, Paperclip, Search, Sparkles } from 'lucide-react'
import { dateChange } from './applications'
import { Button } from './components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/card'
import { Dialog } from './components/dialog'
import { Input } from './components/input'
import { Textarea } from './components/textarea'
import { openGmailSettings } from './connection'
import { splitEmail } from './edits'
import { openInGmail } from './gmail'
import { TooLong } from './pages'
import { Download, ExternalLink, Offline, Problem, TaskStatus } from './parts'
import { api, createStore, forget, gmail, preferences, providers, run, useProvider, useResource, useStore, useTask } from './state'
import { day, followUp, httpsUrl, inDays } from './text'
import { cn } from './utils'
import { EmailEditor, Unchecked } from './writing'

// One step of the page. A closed step says what it holds, so only the one in hand takes room.
function Step({ n, title, help, summary, done, open, toggle, next, children }) {
  return <Card as="section" aria-label={title}>
    <h2><button type="button" id={'step-' + (n - 1)} aria-expanded={open} onClick={toggle} className="flex w-full items-center gap-3.5 rounded-xl px-5 py-4 text-left -outline-offset-2! hover:bg-raised/50">
      <span className={cn('grid size-7 shrink-0 place-items-center rounded-full text-sm font-semibold', done ? 'bg-wash text-good' : open ? 'bg-primary text-primary-foreground' : 'bg-raised text-muted-foreground')}>{done ? <Check size={14} strokeWidth={3} aria-label="Done"/> : n}</span>
      <span className="min-w-0 flex-1"><span className="block text-lg leading-snug font-semibold">{title}</span>{!open && summary && <span className="block truncate text-sm text-muted-foreground">{summary}</span>}</span>
      <ChevronDown size={18} aria-hidden="true" className={cn('shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')}/>
    </button></h2>
    {open && <div className="grid grid-cols-[minmax(0,1fr)] gap-5 px-5 pt-1 pb-5">
      {help && <p className="max-w-[68ch] text-muted-foreground">{help}</p>}{children}
      {next && <Button variant={done ? 'default' : 'ghost'} className="justify-self-start" onClick={next}>{done ? 'Continue' : 'Skip for now'}<ArrowRight/></Button>}
    </div>}
  </Card>
}
const site = url => httpsUrl(url) ? new URL(url).hostname.replace(/^www\./, '') : ''
const Source = ({ href, date }) => <><ExternalLink href={href}>{site(href)}</ExternalLink>{date && `, ${day(date)}`}</>
// An address counts only with the page that publishes it.
const published = person => person.email && httpsUrl(person.emailSource)
const when = at => new Date(at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })
// By application: the second read of the last email draft did not finish. Only one that does clears it.
const unread = createStore({})
// The same name the server gives the attachment.
const attachment = name => (name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60) || 'candidate') + '-resume.pdf'

export function Outreach({ app, doc, resume, noContact, update }) {
  if (noContact) return <Card as="section" aria-label="Outreach">
    <CardHeader><CardTitle>This posting asks applicants not to make direct contact</CardTitle>
      <CardDescription>Writing anyway could count against you, so Jobseek does not research contacts, draft an email or send one for this role. Apply through the posting instead.</CardDescription></CardHeader>
    <CardContent><ExternalLink href={app.jobUrl}>Open the original posting</ExternalLink></CardContent>
  </Card>
  return <Steps app={app} doc={doc} resume={resume} update={update}/>
}

function Steps({ app, doc, resume, update }) {
  const { slug, claims = [], findings, chosenFinding = null, recipient = '', founder = '', angle = '', outreach = '' } = app
  const provider = useProvider()
  const { data: account } = useResource(gmail)
  const about = useStore(preferences).data?.aboutMe
  const finding = useTask('research:' + slug), writing = useTask('email:' + slug)
  const people = findings?.people ?? [], facts = findings?.facts ?? []
  const { subject, body } = splitEmail(outreach)
  const [copied, setCopied] = useState('')
  const verified = people.find(person => published(person) && person.email === recipient)
  const name = resume.basics?.name ?? ''
  const done = [!!recipient, chosenFinding !== null || !!angle.trim(), !!(subject.trim() && body.trim()), !!app.lastSent]
  // Opens at the first unfinished step. The reason to write is optional once an email exists. Finishing a step never closes it by itself.
  const [open, setOpen] = useState(() => { const first = done[3] ? followUp(app.followUpAt)?.due ? 2 : 3 : done.findIndex((ready, i) => !ready && !(i === 1 && done[2])); return new Set([first < 0 ? 3 : first]) })
  // Opening a step from another one takes the focus along, because the button that was pressed goes away.
  const to = useRef(null)
  useEffect(() => { if (to.current !== null) document.getElementById('step-' + to.current)?.focus(); to.current = null }, [open])
  const move = (i, others = []) => { to.current = i; setOpen(new Set([...others, i])) }
  const step = i => ({ n: i + 1, done: done[i], open: open.has(i), toggle: () => setOpen(now => { const next = new Set(now); next.delete(i) || next.add(i); return next }),
    ...i < 3 && { next: () => move(i + 1) } })

  const research = provider => run('research:' + slug, provider, async provider => {
    const found = await api('/api/research', { company: app.company, role: app.title, jobText: (app.jobText ?? '').slice(0, 16000), provider })
    doc.change({ findings: found, chosenFinding: null })
    return true
  })
  const choose = person => doc.change({ founder: person.name.trim().split(/\s+/)[0].slice(0, 80), recipient: published(person) ? person.email : '' })
  const missed = useStore(unread)[slug]
  const draft = provider => run('email:' + slug, provider, async provider => {
    await doc.flush()
    const { outreach, unsupported, unchecked } = await api('/api/gmail/draft', { slug, provider })
    unread.set({ ...unread.get(), [slug]: unchecked.length > 0 })
    // Marks are kept even if the draft is not: one applies only while its sentence is in the email.
    if (unsupported.length) doc.change({ unsupported: [...doc.get().meta.unsupported ?? [], ...unsupported] })
    const now = splitEmail(doc.get().meta.outreach)
    // Anything already written, before or during the wait, is replaced only by choice.
    if (now.subject.trim() || now.body.trim()) return { outreach }
    doc.change({ outreach })
    return {}
  })
  const offered = !writing.running && writing.value?.outreach
  async function copy() {
    try { await navigator.clipboard.writeText(outreach); setCopied('Copied.') } catch { setCopied('Select the text and press Cmd or Ctrl and C to copy.') }
  }

  return <div className="cols items-start">
    <div className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:col-span-7">
      {missed && <Unchecked/>}
      <Step {...step(0)} title="Who to write to" summary={recipient || 'No address yet'} help="A founder who hires at a small company, or the hiring manager at a larger one.">
        <div className="grid justify-items-start gap-2">
          <Button variant="outline" disabled={finding.running} className="h-auto min-h-9 max-w-full py-1.5 whitespace-normal" onClick={() => research(provider)}><Search/>Research company and contacts with {providers[provider]}</Button>
          <p className="max-w-[68ch] text-sm text-muted-foreground">It searches the web once with the company, role and posting. Your resume is not sent.</p>
          <Offline>Research needs a connection.</Offline>
          <TaskStatus task={finding} doing="Researching the company and contacts" start={research}/>
        </div>
        {findings && (people.length ? <ul aria-label="People" className="divide-y rounded-lg border">{people.map((person, i) => {
          const chosen = founder && person.name.startsWith(founder) && (published(person) ? person.email : '') === recipient
          return <li key={i} className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 p-4 wrap-anywhere">
            <div className="min-w-0 flex-1 basis-64"><p className="font-medium">{person.name}</p><p>{person.role}. <span className="text-muted-foreground">Found on <Source href={person.source} date={person.date}/></span></p>
              {published(person) ? <p className="mt-1 flex gap-1.5"><CircleCheck size={16} className="mt-0.5 shrink-0 text-good"/><span>{person.email}, published on <ExternalLink href={person.emailSource}>{person.emailSource.replace(/^https:\/\//, '')}</ExternalLink></span></p>
                : <p className="mt-1 flex gap-1.5 text-caution"><CircleAlert size={16} className="mt-0.5 shrink-0"/>{person.email ? 'An address was suggested, but no page confirms it, so it is not shown.' : 'No published address found. Jobseek does not guess one.'}</p>}</div>
            <Button variant="outline" size="sm" aria-pressed={!!chosen} className="aria-pressed:border-primary aria-pressed:bg-wash" aria-label={`Write to ${person.name}`} onClick={() => choose(person)}>{chosen ? 'Chosen' : 'Write to this person'}</Button>
          </li>
        })}</ul> : <p>No contact with a public source was found. Look at the company’s team page, or apply through the posting.</p>)}
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,10rem)]">
          <label className="grid gap-1.5 text-sm font-medium">Email address
            <Input id="recipient" type="email" maxLength={254} autoComplete="off" value={recipient} onChange={e => doc.change({ recipient: e.target.value })} aria-describedby="recipient-note"/></label>
          <label className="grid gap-1.5 text-sm font-medium">First name<Input maxLength={80} placeholder="Optional" value={founder} onChange={e => doc.change({ founder: e.target.value })}/></label>
          <p id="recipient-note" className={'text-sm sm:col-span-2 ' + (recipient && !verified ? 'text-caution' : 'text-muted-foreground')}>{verified ? <>Published on <ExternalLink href={verified.emailSource}>{site(verified.emailSource)}</ExternalLink>.</>
            : recipient ? 'Jobseek has not verified this address. Check it yourself before you write.' : 'No address yet. Enter one you have verified.'}</p>
        </div>
      </Step>

      <Step {...step(1)} title="Why them" summary={facts[chosenFinding]?.fact || angle || 'Optional. One detail makes the email specific'} help="Open with one fact about their product, or your own note.">
        {facts.length > 0 && <fieldset><legend className="sr-only">Opening fact</legend><div className="divide-y rounded-lg border">
          {[...facts.entries(), [null, null]].map(([i, fact]) => <label key={i} className="flex gap-3 px-4 py-3 wrap-anywhere has-checked:lit">
            <input type="radio" name="fact" className="mt-1 shrink-0" checked={chosenFinding === i} onChange={() => doc.change({ chosenFinding: i })}/>
            <span>{fact ? <>{fact.fact} <span className="text-muted-foreground"><Source href={fact.source} date={fact.date}/></span></> : 'No fact. Use my note or the posting.'}</span></label>)}
        </div></fieldset>}
        {findings && !facts.length && <p>No dated fact with a public source was found. Write a note instead.</p>}
        <label className="grid gap-1.5 text-sm font-medium">What caught your attention?<Textarea rows={3} maxLength={1500} value={angle} onChange={e => doc.change({ angle: e.target.value })}
          placeholder="A product decision, a recent launch or a detail from the posting"/></label>
      </Step>

      <Step {...step(2)} title="The email" summary={subject || 'Not written yet'}>
        <div className="grid justify-items-start gap-2">
          <Button variant="outline" disabled={writing.running} onClick={() => draft(provider)}><Sparkles/>Draft email with {providers[provider]}</Button>
          <p className="max-w-[68ch] text-sm text-muted-foreground">It receives the posting, your name, title and location, work and projects from this copy, the first name, {about ? 'the fact or note, and your About me note' : 'and the fact or note'}. It does not receive the address. It then checks the draft against this copy’s resume without contact details{about ? ', your follow-up answers and your About me note' : ' and your follow-up answers'}.</p>
          <TaskStatus task={writing} doing="Drafting the email" start={draft}/>
        </div>
        {offered && <div role="status" className="rounded-lg bg-raised p-4">
          <h3 className="font-medium">New draft</h3><p className="mt-1 text-muted-foreground">Your current email is unchanged.</p>
          <p className="mt-2 max-w-[68ch] whitespace-pre-wrap wrap-anywhere">{offered}</p>
          <div className="mt-3 flex flex-wrap gap-2"><Button size="sm" onClick={() => { doc.change({ outreach: offered }); forget('email:' + slug) }}>Replace my email</Button>
            <Button size="sm" variant="outline" onClick={() => forget('email:' + slug)}>Keep my email</Button></div>
        </div>}
        <EmailEditor value={outreach} onChange={outreach => { setCopied(''); doc.change({ outreach }) }} claims={claims.filter(claim => claim.document === 'outreach')} onConfirm={claim => doc.confirm(claim)}/>
        <div className="flex items-center gap-2"><Button variant="outline" size="sm" onClick={copy}><Copy/>Copy email</Button><span role="status" className="text-sm text-muted-foreground">{copied}</span></div>
      </Step>

      <Send step={step(3)} fix={i => move(i, open)} app={app} doc={doc} resume={resume} account={account} update={update} subject={subject} body={body}/>
    </div>
    <aside aria-label="Email preview" className="lg:col-span-5 lg:sticky lg:top-6 lg:self-start">
      <h2 className="mb-3 text-lg font-semibold">As they will see it</h2>
      <Email from={account?.email || 'The Gmail account you send from'} to={recipient || 'No address yet'} subject={subject || 'No subject yet'} text={body || 'Your message appears here.'}
        file={account?.email ? attachment(name) : null}/>
      {!account?.email && <p className="mt-2 text-sm text-muted-foreground">Open in Gmail does not attach files. Download the resume PDF and attach it there.</p>}
    </aside>
  </div>
}

function Email({ from, to, subject, text, file }) {
  return <div className="glass rounded-xl p-5 wrap-anywhere sm:p-6">
    <h3 className="text-xl font-semibold">{subject}</h3>
    <dl className="mt-3 grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-0.5 border-b pb-3 text-sm"><dt className="text-muted-foreground">From</dt><dd>{from}</dd><dt className="text-muted-foreground">To</dt><dd>{to}</dd></dl>
    <p className="max-w-[68ch] py-4 leading-[1.6] whitespace-pre-wrap">{text}</p>
    {file && <p className="flex items-center gap-1.5 border-t pt-3 text-sm"><Paperclip size={16} className="shrink-0"/>{file}</p>}
  </div>
}

const unconfirmed = 'Delivery unconfirmed. Check Gmail Sent before trying again.'
function Send({ step, fix, app, doc, resume, account, update, subject, body }) {
  const { slug, lastSent, followUpAt, recipient = '' } = app
  const [state, setState] = useState({})
  const [message, setMessage] = useState(null)
  const here = useRef(true)
  useEffect(() => { here.current = true; return () => { here.current = false } }, [])
  const flagged = (app.claims ?? []).filter(claim => claim.document === 'outreach' && claim.warning).length

  function complete() {
    const field = Object.assign(document.createElement('input'), { type: 'email', value: recipient })
    if (!recipient.trim() || !field.checkValidity()) { fix(0); throw new Error('Enter one verified recipient email address.') }
    if (!subject.trim() || !body.trim()) { fix(2); throw new Error('Add a subject and a message.') }
  }
  // Saves the draft and hands exactly that text on. Anything typed meanwhile stops it.
  async function saved(next, moved) {
    const text = { recipient: doc.get().meta.recipient, outreach: doc.get().meta.outreach }
    await doc.flush()
    const result = await next(text)
    const now = doc.get().meta
    if (!here.current || now.recipient !== text.recipient || now.outreach !== text.outreach) throw new Error(moved)
    return result
  }
  async function attempt(busy, work) {
    setState({ busy })
    try { await work(); setState({}) }
    catch (error) { setState({ error: error.message }) }
  }
  const compose = () => attempt('compose', async () => {
    complete()
    await openInGmail(async () => (await saved(text => api('/api/gmail/compose', { slug, ...text }), 'Draft changed. Open Gmail again.')).url)
  })
  const review = () => attempt('review', async () => {
    await gmail.load()
    if (!gmail.get().data?.email) throw new Error('Gmail disconnected. Use Open in Gmail.')
    complete()
    setMessage(await saved(() => api('/api/gmail/preview', { slug }), 'Your draft changed. Review again.'))
  })
  return <Step {...step} title="Send" summary={lastSent ? `Sent to ${lastSent.to}` : 'You confirm before anything is sent'}>
    {lastSent && <div className="grid justify-items-start gap-2"><p id="receipt" role="status" className="flex gap-1.5"><CircleCheck size={16} className="mt-0.5 shrink-0 text-good"/>Sent to {lastSent.to} on {when(lastSent.at)}.</p>
      {!followUpAt && <Button variant="outline" size="sm" onClick={() => update(...dateChange(inDays(7)))}>Set a follow-up for {day(inDays(7))}</Button>}</div>}
    {flagged > 0 && <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg bg-caution-wash px-3 py-2 text-caution"><p className="flex gap-2"><CircleAlert size={16} className="mt-0.5 shrink-0"/>Rewrite or confirm the flagged claims in the email first.</p>
      <Button variant="outline" size="sm" onClick={() => fix(2)}>Check email</Button></div>}
    {lastSent && followUp(followUpAt)?.due && <p className="text-caution">The email below is the one you already sent. Rewrite it as a follow-up first.</p>}
    <TooLong resume={resume}/>
    <div className="flex flex-wrap gap-2">
      <Button disabled={!!state.busy} onClick={compose}>{state.busy === 'compose' ? 'Saving…' : 'Open in Gmail'}</Button>
      <Download href={`/api/variants/${slug}/export.pdf`} before={doc}>Download resume PDF</Download>
      {account?.email && <Button variant="outline" disabled={!!state.busy} onClick={review}>{state.busy === 'review' ? 'Preparing PDF…' : 'Review and send with PDF'}</Button>}
    </div>
    {state.error && <Problem>{state.error}</Problem>}
    <p className="max-w-[68ch] text-sm text-muted-foreground">Gmail opens with the address, subject and message filled in, and you send it there. Jobseek cannot see whether you did.{account?.email && ` Review and send uses ${account.email} and attaches the PDF. Nothing is sent before you confirm.`}</p>
    {account && !account.email && <details><summary className="text-sm">Optional direct sending</summary><div className="mt-2 grid justify-items-start gap-2"><p className="max-w-[68ch] text-muted-foreground">Connect Gmail to send from here with the PDF attached, after a review.</p>
      <Button variant="outline" onClick={openGmailSettings}>Gmail settings</Button></div></details>}
    {message && <Confirm message={message} close={() => setMessage(null)} sent={(receipt, warning) => { setMessage(null); doc.sent(receipt); setState(warning ? { error: warning } : {}) }}/>}
  </Step>
}

// The last step. One review allows one send, whatever the outcome.
function Confirm({ message, close, sent }) {
  const [state, setState] = useState('ready')
  const [error, setError] = useState('')
  const [file, setFile] = useState()
  useEffect(() => {
    const url = URL.createObjectURL(new Blob([Uint8Array.from(atob(message.pdf), c => c.charCodeAt(0))], { type: 'application/pdf' }))
    setFile(url)
    return () => URL.revokeObjectURL(url)
  }, [message])
  async function send() {
    if (state !== 'ready') return
    setState('sending')
    try {
      const { receipt, warning } = await api('/api/gmail/send', { id: message.id })
      if (!receipt) throw new Error(unconfirmed)
      sent(receipt, warning)
    } catch (error) {
      setState('used')
      // Without a clear answer from the server the email may have gone.
      setError(error.status && error.status !== 500 ? error.message : unconfirmed)
    }
  }
  return <Dialog open onOpenChange={next => { if (!next && state !== 'sending') close() }} title="Review email" className="max-h-[80vh] overflow-y-auto p-6">
    {message.previous && <p className="mb-3 flex gap-1.5 text-destructive"><CircleAlert size={16} className="mt-0.5 shrink-0"/>Already sent to {message.previous.to} on {when(message.previous.at)}. Check before sending again.</p>}
    <Email {...message} file={null}/>
    <p className="mt-3"><a href={file} target="_blank" rel="noopener" className="link inline-flex items-center gap-1.5"><Paperclip size={16}/>View attachment, {message.filename}</a></p>
    {error && <div className="mt-4"><Problem>{error}</Problem></div>}
    <div className="mt-5 flex flex-wrap gap-2">
      <Button variant="outline" disabled={state === 'sending'} onClick={close}>Back to edit</Button>
      <Button disabled={state !== 'ready'} onClick={send}>{state === 'sending' ? 'Sending…' : 'Send with Gmail'}</Button>
    </div>
  </Dialog>
}
