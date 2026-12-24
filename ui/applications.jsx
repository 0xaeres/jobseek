import { useState } from 'react'
import { ArrowRight, CalendarClock, ChevronRight, Files, Plus } from 'lucide-react'
import { Badge } from './components/badge'
import { Button, buttonVariants } from './components/button'
import { Card } from './components/card'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from './components/popover'
import { Input } from './components/input'
import { Select } from './components/select'
import { applicationStep } from './next'
import { Empty, Loading, Monogram, Notice, Page, Problem } from './parts'
import { api, applications, changeJob, jobs, useResource, useStore } from './state'
import { companyName, day, followUp, inDays } from './text'
import { cn } from './utils'

const open = { draft: 'Draft', applied: 'Applied', interviewing: 'Interviewing', offer: 'Offer' }
const closed = { rejected: 'Rejected', closed: 'Closed' }
export const openStatuses = Object.keys(open)
export const names = { ...open, ...closed }
// Further along is stronger, so progress reads without a legend.
const looks = { draft: 'outline', applied: 'secondary', interviewing: 'default', offer: 'solid', rejected: 'outline', closed: 'outline' }
export const StatusBadge = ({ status }) => <Badge variant={looks[status]}>{names[status]}</Badge>
const verbs = { draft: 'Drafted', applied: 'Applied', interviewing: 'Interviewing since', offer: 'Offer on', rejected: 'Rejected', closed: 'Closed' }

export async function changeApplication(app, changes) {
  await api('/api/variants/' + encodeURIComponent(app.slug) + '/documents', changes, 'PUT')
  await applications.load()
  if (changes.status && app.jobUrl) {
    // The role may belong to any search profile, so it is found by its address.
    const [job] = await api('/api/jobs?url=' + encodeURIComponent(app.jobUrl))
    if (job) await changeJob(job.id, { applied: changes.status !== 'draft' })
  }
}
// The change a new status or date makes, and what to say about it. Applying suggests a follow-up.
export function statusChange(app, status) {
  const suggest = status === 'applied' && !app.followUpAt
  const followUpAt = suggest ? inDays(7) : app.followUpAt
  return [{ status, followUpAt }, `${app.title} moved to ${names[status].toLowerCase()}.` +
    (suggest ? ` Follow-up set for ${day(followUpAt)}. Choose the date to change or clear it.` : '')]
}
export const dateChange = followUpAt => [{ followUpAt }, followUpAt ? `Follow-up set for ${day(followUpAt)}.` : 'Follow-up cleared.']
export const since = app => `${verbs[app.status]} ${day(app.statusAt)}`

// A changed date can be put back exactly. A status cannot, because each change records its own day.
export const undoDate = (app, changes, update) => 'status' in changes ? undefined : () => update(...dateChange(app.followUpAt ?? null))
// What the last change did, where it stays in view.
export const Said = ({ message: { text, undo }, close }) => text ? <div className="sticky bottom-4 z-10 mx-auto mt-6 w-fit max-w-full"><Notice undo={undo} close={close}>{text}</Notice></div> : null

export function Applications() {
  const { data, error } = useResource(applications)
  // The list is ranked, so the first saved role is the strongest.
  const kept = useStore(jobs).latest?.find(job => job.saved && !job.applied && job.status !== 'closed')
  const [message, setMessage] = useState({})
  async function update(app, changes, text) {
    const undo = undoDate(app, changes, (...change) => update(app, ...change))
    setMessage({})
    try { await changeApplication(app, changes); setMessage({ text, undo }) }
    catch (err) { setMessage({ error: `${app.title} was not changed. ${err.message}` }) }
  }
  const rank = app => followUp(app.followUpAt)?.due ? app.followUpAt : '9999'
  const group = status => (data ?? []).filter(app => app.status === status)
    .sort((a, b) => rank(a).localeCompare(rank(b)) || String(b.statusAt).localeCompare(String(a.statusAt)))
  const finished = [...group('rejected'), ...group('closed')]
  const rows = list => <Card as="ul" className="mt-3 divide-y">{list.map(app => <Row key={app.slug} app={app} setStatus={status => update(app, ...statusChange(app, status))}
    setDate={date => update(app, ...dateChange(date))}/>)}</Card>
  return <Page title="Applications" actions={<a href="#/applications/new" className={buttonVariants({ variant: data?.length === 0 ? 'outline' : 'default' })}><Plus/>New application</a>}>
    {message.error && <div className="mb-4"><Problem>{message.error}</Problem></div>}
    {error && <div className="mb-6"><Problem retry={applications.load}>{error}</Problem></div>}
    {!data ? !error && <Loading label="Loading applications" className="h-14"/>
      : data.length === 0 ? <Empty icon={Files} title={kept ? `Start with ${kept.title} at ${companyName(kept.company)}` : 'No applications yet'}
        action={<a href={kept ? '#/applications/new/' + kept.id : '#/jobs'} className={buttonVariants()}>{kept ? 'Tailor application' : 'Go to Jobs'}<ArrowRight/></a>}>
        {kept ? 'It is the strongest role you saved.' : 'Open a role in Jobs and choose Tailor application.'} Jobseek drafts a resume copy, a cover letter and an email for you to review.</Empty>
      : <div className="cols items-start gap-y-10">
        {Object.entries(open).map(([status, label]) => {
          const list = group(status)
          return list.length > 0 && <section key={status} aria-label={label} className="wide:not-only:col-span-6">
            <h2 className="flex items-center gap-2 text-lg font-semibold">{label} <span className="font-normal text-muted-foreground tabular-nums">{list.length}</span></h2>{rows(list)}
          </section>
        })}
        {finished.length > 0 && <details className="wide:not-only:col-span-6"><summary className="text-lg font-semibold">Rejected and closed <span className="font-normal text-muted-foreground tabular-nums">{finished.length}</span></summary>{rows(finished)}</details>}
      </div>}
    <Said message={message} close={() => setMessage({})}/>
  </Page>
}

function Row({ app, setStatus, setDate }) {
  const step = applicationStep(app)
  return <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-3 px-4 py-4 sm:px-5 md:grid-cols-[minmax(0,1fr)_auto_9rem]">
    <a href={'#/applications/' + app.slug} className="group/link flex min-w-0 items-center gap-3.5">
      <Monogram name={app.company || app.title}/>
      <span className="min-w-0"><span className="block truncate text-base font-medium group-hover/link:underline">{app.title || app.slug}</span>
        <span className="block text-sm wrap-anywhere text-muted-foreground">{app.company || 'No company'}, {since(app)[0].toLowerCase() + since(app).slice(1)}</span></span>
    </a>
    {/* A due follow-up says so on its own button. */}
    <span className="flex flex-wrap items-center gap-x-1 max-md:order-3 max-md:col-span-2 max-md:-ml-3 empty:hidden">
      {!step.resting && !step.urgent && step.kind !== 'date' && <a href={'#/' + step.href} className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'text-primary hover:text-primary' })}>{step.short}<ChevronRight/></a>}
      {(app.status !== 'draft' || app.followUpAt) && <FollowUp app={app} setDate={setDate}/>}</span>
    <Status app={app} setStatus={setStatus} className="max-md:w-32"/>
  </li>
}

export function FollowUp({ app, setDate, className }) {
  const next = followUp(app.followUpAt)
  return app.status in open && <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="sm" aria-label={`${next?.text ?? 'Add follow-up'}, ${app.title}`}
      className={cn('tabular-nums', next?.due ? 'bg-caution-wash font-semibold text-caution hover:text-caution' : 'font-normal text-muted-foreground', className)}/>}><CalendarClock/>{next?.text ?? 'Add follow-up'}</PopoverTrigger>
    <PopoverContent title="Follow-up date" align="start">
      <form className="grid gap-3" onSubmit={e => { e.preventDefault(); setDate(new FormData(e.target).get('date')) }}>
        <Input type="date" name="date" aria-label="Follow-up date" required defaultValue={app.followUpAt?.slice(0, 10) ?? inDays(7)}/>
        <div className="flex gap-2">
          <Button type="submit">Set date</Button>
          {app.followUpAt && <PopoverClose render={<Button variant="outline"/>} onClick={() => setDate(null)}>Clear</PopoverClose>}
        </div>
      </form>
    </PopoverContent>
  </Popover>
}

export function Status({ app, setStatus, className }) {
  return <Select aria-label={`Status of ${app.title}${app.company ? ' at ' + app.company : ''}`} value={app.status} onChange={e => setStatus(e.target.value)} className={className}>
    {Object.entries(names).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </Select>
}
