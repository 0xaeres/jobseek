import { useState } from 'react'
import { Plus } from 'lucide-react'
import { Button, buttonVariants } from './components/button'
import { Popover, PopoverClose, PopoverContent, PopoverTrigger } from './components/popover'
import { Input } from './components/input'
import { Select } from './components/select'
import { Loading, Page, Problem } from './parts'
import { api, applications, changeJob, useResource } from './state'
import { day, followUp, inDays } from './text'
import { cn } from './utils'

const open = { draft: 'Draft', applied: 'Applied', interviewing: 'Interviewing', offer: 'Offer' }
const closed = { rejected: 'Rejected', closed: 'Closed' }
const names = { ...open, ...closed }
const verbs = { draft: 'Drafted', applied: 'Applied', interviewing: 'Interviewing since', offer: 'Offer on', rejected: 'Rejected', closed: 'Closed' }

export async function changeApplication(app, changes) {
  await api('/api/variants/' + encodeURIComponent(app.slug) + '/documents', changes, 'PUT')
  await applications.load()
  if (changes.status && app.jobUrl) {
    const job = (await api('/api/jobs')).find(job => job.url === app.jobUrl)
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

export function Applications() {
  const { data, error } = useResource(applications)
  const [message, setMessage] = useState({})
  async function update(app, changes, text) {
    setMessage({})
    try { await changeApplication(app, changes); setMessage({ text }) }
    catch (err) { setMessage({ error: `${app.title} was not changed. ${err.message}` }) }
  }
  const rank = app => followUp(app.followUpAt)?.due ? app.followUpAt : '9999'
  const group = status => (data ?? []).filter(app => app.status === status)
    .sort((a, b) => rank(a).localeCompare(rank(b)) || String(b.statusAt).localeCompare(String(a.statusAt)))
  const finished = [...group('rejected'), ...group('closed')]
  const rows = list => <ul>{list.map(app => <Row key={app.slug} app={app} setStatus={status => update(app, ...statusChange(app, status))}
    setDate={date => update(app, ...dateChange(date))}/>)}</ul>
  return <Page title="Applications" actions={<a href="#/applications/new" className={buttonVariants()}><Plus/>New application</a>}>
    <div className="-mt-2 mb-3 min-h-5 text-sm text-muted-foreground">
      {message.error ? <Problem>{message.error}</Problem> : <p role="status">{message.text}</p>}
    </div>
    {error && <div className="mb-6"><Problem retry={applications.load}>{error}</Problem></div>}
    {!data ? !error && <Loading label="Loading applications" className="h-14"/>
      : data.length === 0 ? <div className="max-w-[60ch]">
        <h2 className="text-lg font-semibold">No applications yet</h2>
        <p className="mt-2 text-muted-foreground">Open a role in Jobs and choose Tailor application. Jobseek drafts a copy of your resume, a cover letter and an email for that role. Each one you save appears here, with its status and the date to follow up.</p>
        <a href="#/jobs" className={buttonVariants({ className: 'mt-4' })}>Go to Jobs</a>
      </div>
      : <div className="grid gap-8">
        {Object.entries(open).map(([status, label]) => {
          const list = group(status)
          return list.length > 0 && <section key={status} aria-label={label}>
            <h2 className="border-b pb-2 text-base font-semibold">{label} <span className="font-normal text-muted-foreground tabular-nums">{list.length}</span></h2>{rows(list)}
          </section>
        })}
        {finished.length > 0 && <details><summary className="border-b pb-2 text-base font-semibold">Rejected and closed <span className="font-normal text-muted-foreground tabular-nums">{finished.length}</span></summary>{rows(finished)}</details>}
      </div>}
  </Page>
}

function Row({ app, setStatus, setDate }) {
  return <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-5 gap-y-1 border-b py-2.5 md:grid-cols-[minmax(0,1fr)_10.5rem_11.5rem_8.5rem]">
    <a href={'#/applications/' + app.slug} className="group/link min-w-0">
      <span className="block truncate text-base font-medium group-hover/link:underline">{app.title || app.slug}</span>
      <span className="block truncate text-sm text-muted-foreground">{app.company || 'No company'}</span>
    </a>
    <span className="text-sm text-muted-foreground tabular-nums max-md:order-3">{since(app)}</span>
    <span className="max-md:order-4 max-md:justify-self-end"><FollowUp app={app} setDate={setDate} className="-ml-2.5"/></span>
    <Status app={app} setStatus={setStatus} className="max-md:order-2 max-md:w-34 max-md:justify-self-end"/>
  </li>
}

export function FollowUp({ app, setDate, className }) {
  const next = followUp(app.followUpAt)
  return app.status in open && <Popover>
    <PopoverTrigger render={<Button variant="ghost" size="sm" aria-label={`${next?.text ?? 'Add follow-up'}, ${app.title}`}
      className={cn('tabular-nums', next?.due ? 'font-semibold text-caution' : 'font-normal text-muted-foreground', className)}/>}>{next?.text ?? 'Add follow-up'}</PopoverTrigger>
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
