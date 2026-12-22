import { Bookmark, CircleCheck, Keyboard, RefreshCw, SlidersHorizontal, X } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from './components/button'
import { Dialog } from './components/dialog'
import { Input } from './components/input'
import { Popover, PopoverContent, PopoverTrigger } from './components/popover'
import { Select } from './components/select'
import { Loading, Offline, Problem, Skeleton } from './parts'
import { FirstVisit, PreferencesForm } from './preferences'
import { Reader, tailor } from './reader'
import { Startups } from './startups'
import { applications, changeJob, jobs, navigate, preferences, refreshJobs, showWaiting, useResource, useStore } from './state'
import { age, and, companyName, count } from './text'
import { cn } from './utils'

const bands = { strong: 'Strong', possible: 'Possible', stretch: 'Stretch' }

export function Jobs({ detail }) {
  const { data: prefs, error } = useResource(preferences)
  const state = useStore(jobs)
  const startups = detail === 'startups'
  useEffect(() => { if (prefs?.chosen && !jobs.get().search.done) refreshJobs() }, [prefs?.chosen])
  return <main className="flex h-full flex-col">
    <header className="flex h-14 shrink-0 items-center gap-4 border-b px-4 sm:px-5">
      <h1 className="text-xl font-semibold tracking-tight">Jobs</h1>
      <nav aria-label="Jobs" className="flex h-full gap-4">
        {[['jobs', 'Roles', !startups], ['jobs/startups', 'Find startups', startups]].map(([path, label, here]) =>
          <a key={path} href={'#/' + path} aria-current={here ? 'page' : undefined}
            className={cn('flex items-center border-b-2 pt-0.5 text-base transition-colors', here ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{label}</a>)}
      </nav>
      {prefs?.chosen && <Activity state={state}/>}
    </header>
    {startups ? <Startups/>
      : error && !prefs ? <div className="p-6"><Problem retry={preferences.load}>{error}</Problem></div>
      : !prefs ? <div className="w-full max-w-[380px] p-4"><Loading label="Loading roles" className="h-14"/></div>
      : prefs.chosen ? <Roles prefs={prefs} state={state} selected={detail}/>
      : <div className="overflow-y-auto"><FirstVisit prefs={prefs}/></div>}
  </main>
}

function Activity({ state: { search, yc } }) {
  let text = ''
  if (yc.running) text = yc.total ? `Read ${yc.read} of ${yc.total} startup pages` : 'Reading startup pages'
  else if (search.running) text = 'Checking job boards'
  else if (yc.stopped) text = `${count(yc.notRead, 'startup page')} left for later. YC asked for a pause.`
  else if (yc.error) text = 'Startup pages could not be read. Refresh to try again.'
  else if (search.done) text = 'Up to date'
  return <div className="ml-auto flex min-w-0 items-center gap-1">
    <span role="status" className="truncate text-sm text-muted-foreground tabular-nums max-sm:sr-only">{text}</span>
    <Button variant="ghost" size="icon" aria-label="Refresh roles" title="Refresh roles" disabled={search.running} onClick={() => refreshJobs()}>
      <RefreshCw className={cn((search.running || yc.running) && 'motion-safe:animate-spin')}/>
    </Button>
  </div>
}

const Row = memo(function Row({ job, selected, onOpen }) {
  const labels = [job.ycBatch && 'YC ' + job.ycBatch, job.funding && 'Funded ' + new Date(job.funding.date).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })].filter(Boolean)
  const gone = job.status === 'closed' ? 'No longer listed' : job.status === 'unknown' ? 'May no longer be open' : ''
  return <div role="option" id={'job-' + job.id} aria-selected={selected} onClick={() => onOpen(job.id)}
    className={cn('lazy-row cursor-default border-b px-4 py-2.5', selected ? 'bg-wash' : 'hover:bg-muted')}>
    <div className="flex items-baseline gap-3">
      <span className={cn('min-w-0 flex-1 truncate text-base font-medium', selected && 'text-primary')}>{job.title}</span>
      <span className="shrink-0 text-sm tabular-nums"><span className={job.band === 'strong' ? 'font-semibold' : 'text-muted-foreground'}>{bands[job.band]}</span> {job.score}</span>
    </div>
    <div className="flex items-baseline gap-3 text-sm text-muted-foreground">
      <span className="min-w-0 flex-1 truncate"><span className="text-foreground">{companyName(job.company)}</span>, {job.location || 'location not given'}</span>
      <span className="shrink-0 tabular-nums">{age(job.date)}</span>
    </div>
    {(labels.length > 0 || gone || job.saved || job.applied) && <div className="mt-0.5 flex gap-3 overflow-hidden text-xs whitespace-nowrap text-muted-foreground">
      {job.applied ? <span className="flex items-center gap-1 text-foreground"><CircleCheck size={16}/>Applied</span>
        : job.saved && <span className="flex items-center gap-1 text-foreground"><Bookmark size={16}/>Saved</span>}
      {gone && <span className="text-caution">{gone}</span>}
      {labels.map(label => <span key={label}>{label}</span>)}
    </div>}
  </div>
})

const shortcuts = [['j or down arrow', 'Next role'], ['k or up arrow', 'Previous role'], ['Enter', 'Open the role'], ['s', 'Save or unsave'],
  ['x', 'Dismiss'], ['t', 'Tailor an application'], ['/', 'Filter roles'], ['?', 'Show these shortcuts'], ['Cmd or Ctrl + K', 'Command menu']]

function Roles({ prefs, state, selected }) {
  const [text, setText] = useState(sessionStorage.filter || '')
  const [show, setShow] = useState('all')
  const [band, setBand] = useState('any')
  const [undo, setUndo] = useState(null)
  const [help, setHelp] = useState(false)
  const [adjusting, setAdjusting] = useState(false)
  const filter = useRef(null), list = useRef(null), reader = useRef(null)
  const { data: saved = [] } = useResource(applications)
  const { rows, waiting, search } = state
  sessionStorage.filter = text

  const sent = useMemo(() => new Set(saved.filter(a => a.status !== 'draft' && a.jobUrl).map(a => a.jobUrl)), [saved])
  const present = useMemo(() => (rows ?? []).filter(job => !job.dismissed)
    .map(job => !job.applied && sent.has(job.url) ? { ...job, applied: true } : job), [rows, sent])
  const matching = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    return present.filter(job => {
      const line = [job.title, companyName(job.company), job.location].join(' ').toLowerCase()
      return words.every(word => line.includes(word))
    })
  }, [present, text])
  const groups = { all: matching, saved: matching.filter(j => j.saved), applied: matching.filter(j => j.applied) }
  const inGroup = groups[show]
  const visible = useMemo(() => band === 'any' ? inGroup : inGroup.filter(j => j.band === band), [matching, show, band])
  const id = selected || visible[0]?.id
  const job = present.find(j => j.id === id)

  const open = useCallback(id => navigate('jobs/' + id, matchMedia('(min-width: 56.25rem)').matches), [])
  const toggle = async job => {
    try { await changeJob(job.id, { saved: !job.saved }) } catch (error) { setUndo({ error: error.message }) }
  }
  const dismiss = async job => {
    const at = visible.findIndex(j => j.id === job.id)
    const next = visible[at + 1] ?? visible[at - 1]
    try {
      await changeJob(job.id, { dismissed: true })
      setUndo({ job })
      navigate(next && matchMedia('(min-width: 56.25rem)').matches ? 'jobs/' + next.id : 'jobs', true)
    } catch (error) { setUndo({ error: error.message }) }
  }
  const restore = async () => {
    try {
      await changeJob(undo.job.id, { dismissed: false })
      navigate('jobs/' + undo.job.id, true)
      setUndo(null)
      list.current?.focus()
    } catch (error) { setUndo({ error: error.message }) }
  }

  const act = useRef()
  act.current = e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || help || adjusting ||
        e.target.closest('input, textarea, select, [contenteditable], [role=dialog], dialog') || document.querySelector('dialog[open], [role=dialog]')) return
    const control = e.target.closest('button, a, summary')
    const at = visible.findIndex(j => j.id === id)
    const step = { j: 1, ArrowDown: 1, k: -1, ArrowUp: -1 }[e.key]
    if (step) {
      // Arrow keys keep scrolling the posting while it has focus.
      if (e.key.startsWith('Arrow') && reader.current?.contains(e.target)) return
      const next = visible[Math.max(0, Math.min(visible.length - 1, at + step))]
      if (next) {
        navigate('jobs/' + next.id, true)
        document.getElementById('job-' + next.id)?.scrollIntoView({ block: 'nearest' })
      }
    } else if (e.key === 'Enter') {
      if (control || !job) return
      open(job.id)
      reader.current?.focus()
    } else if (e.key === 's' && job) toggle(job)
    else if (e.key === 'x' && job) dismiss(job)
    else if (e.key === 't' && job) tailor(job.id).catch(error => setUndo({ error: error.message }))
    else if (e.key === '/') filter.current.focus()
    else if (e.key === '?') setHelp(true)
    else return
    e.preventDefault()
  }
  useEffect(() => {
    const onKey = e => act.current(e)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const loading = !rows && !search.error
  const empty = rows?.length === 0 && search.running
  return <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] rail:grid-cols-[minmax(300px,380px)_minmax(0,1fr)]">
    <section aria-label="Role list" className={cn('relative flex min-h-0 flex-col rail:border-r', selected && 'max-rail:hidden')}>
      <div className="grid shrink-0 gap-2 border-b px-4 py-3">
        <div className="flex gap-2">
          <Input ref={filter} type="search" aria-label="Filter roles" placeholder="Filter by role, company or place" value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); list.current.focus() } }}/>
          <Popover open={adjusting} onOpenChange={setAdjusting}>
            <PopoverTrigger render={<Button variant="outline" size="icon" aria-label="Search preferences" title="Search preferences"/>}><SlidersHorizontal/></PopoverTrigger>
            <PopoverContent title="Search preferences" align="start" className="w-[380px]"><PreferencesForm prefs={prefs} onSaved={() => setAdjusting(false)}/></PopoverContent>
          </Popover>
          <Button variant="ghost" size="icon" className="max-rail:hidden" aria-label="Keyboard shortcuts" title="Keyboard shortcuts" onClick={() => setHelp(true)}><Keyboard/></Button>
        </div>
        <div className="flex items-center justify-between gap-2">
          <div role="group" aria-label="Show" className="flex gap-0.5">
            {Object.entries({ all: 'All', saved: 'Saved', applied: 'Applied' }).map(([key, label]) =>
              <Button key={key} variant="ghost" size="sm" aria-pressed={show === key} onClick={() => setShow(key)}
                className="px-2 aria-pressed:bg-wash aria-pressed:text-primary">{label} <span className="font-normal tabular-nums">{groups[key].length}</span></Button>)}
          </div>
          <Select aria-label="Strength" value={band} onChange={e => setBand(e.target.value)} className="w-32">
            <option value="any">Any strength</option>
            {Object.entries(bands).map(([key, label]) => <option key={key} value={key}>{label} ({inGroup.filter(j => j.band === key).length})</option>)}
          </Select>
        </div>
      </div>
      {!rows?.length && <Notices state={state}/>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={list} role="listbox" aria-label="Roles" tabIndex={0} aria-activedescendant={job && visible.includes(job) ? 'job-' + id : undefined}
          aria-busy={loading || empty} className="min-h-0 flex-1 overflow-y-auto -outline-offset-2!">
          {loading || empty ? Array.from({ length: 9 }, (_, i) => <div key={i} role="presentation" className="grid h-[62px] content-center gap-2 border-b px-4">
            <Skeleton className="h-3.5 w-4/5"/><Skeleton className="h-3 w-1/2"/></div>)
            : visible.map(job => <Row key={job.id} job={job} selected={job.id === id} onOpen={open}/>)}
        </div>
        {!loading && !empty && visible.length === 0 && !(search.error && !rows) && <Empty rows={present} show={show} clear={() => { setText(''); setBand('any'); setShow('all') }}/>}
        {waiting && <Button className="absolute bottom-4 left-1/2 -translate-x-1/2 shadow-float" onClick={() => { showWaiting(); list.current.scrollTop = 0 }}>
          Show {count(waiting.added, 'new role')}</Button>}
      </div>
      {rows?.length > 0 && <Notices state={state} hasRows/>}
      {undo && <div role={undo.error ? 'alert' : 'status'} className="flex shrink-0 items-center gap-2 border-t bg-card py-2 pr-2 pl-4 text-sm">
        <span className="min-w-0 flex-1 truncate">{undo.error ?? `Dismissed ${undo.job.title}`}</span>
        {undo.job && <Button variant="outline" size="sm" onClick={restore}>Undo</Button>}
        <Button variant="ghost" size="icon-sm" aria-label="Close message" onClick={() => setUndo(null)}><X/></Button>
      </div>}
    </section>
    <section ref={reader} aria-label="Role" tabIndex={-1} className={cn('min-h-0 overflow-y-auto -outline-offset-2!', !selected && 'max-rail:hidden')}>
      {id ? <Reader key={id} id={id} job={job ?? rows?.find(j => j.id === id)} onSave={toggle} onDismiss={dismiss}/>
        : loading || empty ? <div className="p-8"><Loading label="Loading the role" className="h-20" rows={4}/></div>
        : <p className="p-8 text-muted-foreground">Choose a role to read it here.</p>}
    </section>
    <Dialog open={help} onOpenChange={setHelp} title="Keyboard shortcuts" className="p-5">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">{shortcuts.map(([keys, label]) =>
        <div key={keys} className="contents"><dt className="font-medium">{keys}</dt><dd className="text-muted-foreground">{label}</dd></div>)}</dl>
      <Button variant="outline" className="mt-5" onClick={() => setHelp(false)}>Close</Button>
    </Dialog>
  </div>
}

function Notices({ state: { search }, hasRows }) {
  const failed = search.failed ?? []
  const message = search.error ? <Problem retry={() => refreshJobs()}>{search.error}{hasRows && ' These are the roles from last time.'}</Problem>
    : search.offline ? <Problem retry={() => refreshJobs()}>No job board could be reached. Check your internet connection.{hasRows && ' These are the roles from last time.'}</Problem>
    : failed.length > 0 && <details className="text-sm text-muted-foreground"><summary>{count(failed.length, 'job board')} could not be read</summary>
      <p className="mt-1">{and(failed.map(board => companyName(board.split(':').pop())))}. Refresh to try again, or remove them in <a className="link" href="#/settings">Settings</a>.</p></details>
  return <>
    <div className="px-4 not-empty:border-t not-empty:py-2"><Offline>Stored roles still work.</Offline></div>
    {message && <div className="border-t px-4 py-2.5">{message}</div>}
  </>
}

function Empty({ rows, show, clear }) {
  return <div className="absolute inset-x-0 top-8 grid justify-items-start gap-3 px-6">
    {rows.length === 0 ? <><p className="font-medium">No matching roles yet</p>
      <p className="text-muted-foreground">Add job boards or widen the kinds of role you want in <a className="link" href="#/settings">Settings</a>. You can also <a className="link" href="#/jobs/startups">look for startups</a>.</p></>
      : <><p className="font-medium">{show === 'saved' ? 'No saved roles here' : show === 'applied' ? 'No applied roles here' : 'No role matches these filters'}</p>
        <p className="text-muted-foreground">{show === 'saved' ? 'Press s on a role to keep it here.' : show === 'applied' ? 'Roles appear here when you mark their application as applied.' : 'Try fewer words or any strength.'}</p>
        <Button variant="outline" onClick={clear}>Show all roles</Button></>}
  </div>
}
