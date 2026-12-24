import { Bookmark, CircleCheck, RefreshCw, SlidersHorizontal } from 'lucide-react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Button } from './components/button'
import { Dialog } from './components/dialog'
import { Input } from './components/input'
import { Popover, PopoverContent, PopoverTrigger } from './components/popover'
import { Select } from './components/select'
import { Loading, Monogram, Notice, Offline, Problem, Score, Segments, Skeleton, Tabs } from './parts'
import { FirstVisit, PreferencesForm } from './preferences'
import { Switcher, useCurrentRanking } from './profiles'
import { Reader } from './reader'
import { Startups } from './startups'
import { applications, changeJob, held, listed, navigate, preferences, refreshJobs, shortcutsOpen, showWaiting, useJobs, useResource, useStore } from './state'
import { age, and, companyName, count, payLabel, whereabouts } from './text'
import { cn } from './utils'

const bands = { strong: 'Strong', possible: 'Possible', stretch: 'Stretch' }

export function Jobs({ detail }) {
  const { prefs, error, state } = useJobs()
  const startups = detail === 'startups'
  return <main className="flex h-full flex-col">
    <header className="page flex min-h-17 shrink-0 items-center gap-x-4 gap-y-3 max-sm:flex-wrap max-sm:py-3.5">
      <h1 className="text-xl font-semibold tracking-tight">Jobs</h1>
      <Switcher className="max-sm:order-last max-sm:w-full"/>
      <Tabs label="Jobs" items={[['jobs', 'Roles', !startups], ['jobs/startups', 'Find startups', startups]]}/>
      {prefs?.chosen && <Activity state={state} told={!startups && state.rows}/>}
    </header>
    {startups ? <Startups profile={prefs?.active}/>
      : error && !prefs ? <div className="page py-6"><Problem retry={preferences.load}>{error}</Problem></div>
      : !prefs ? <div className="page py-4"><Loading label="Loading roles" className="h-14"/></div>
      : prefs.chosen ? <Roles key={prefs.active} prefs={prefs} state={state} selected={detail}/>
      : <div className="overflow-y-auto"><FirstVisit prefs={prefs}/></div>}
  </main>
}

export function Activity({ state: { search, yc }, told }) {
  let text = ''
  if (yc.running && yc.postings) text = `Read ${yc.postingsRead} of ${count(yc.postings, 'startup posting')}`
  else if (yc.running) text = yc.total ? `Read ${yc.read} of ${yc.total} startup pages` : 'Reading startup pages'
  else if (search.running) text = 'Checking job boards'
  else if (search.offline) text = told ? '' : 'No job board could be reached'
  else if (yc.stopped) text = `${yc.notRead || !yc.postings ? count(yc.notRead, 'startup page') : count(yc.postings - yc.postingsRead, 'startup posting')} left for later. YC asked for a pause.`
  else if (yc.error) text = 'Startup pages could not be read. Refresh to try again.'
  else if (search.done) text = 'Up to date' + (search.failed?.length ? `, except ${count(search.failed.length, 'job board')}` : '')
  return <div className="ml-auto flex min-w-0 items-center gap-1">
    <span role="status" title={text} className="truncate text-sm text-muted-foreground tabular-nums max-sm:sr-only">{text}</span>
    <Button variant="ghost" size="icon" aria-label="Refresh roles" title="Refresh roles" disabled={search.running} onClick={() => refreshJobs()}>
      <RefreshCw className={cn((search.running || yc.running) && 'motion-safe:animate-spin')}/>
    </Button>
  </div>
}

const Row = memo(function Row({ job, selected, unsure, onOpen }) {
  // Most roles state no pay, so only the reader says so.
  const labels = [job.focus === '' && 'General title', job.senior && 'Senior role', job.payFit && job.payFit.place !== 'unknown' && payLabel(job.payFit), job.funding && 'Funded ' + new Date(job.funding.date).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' })].filter(Boolean)
  const gone = job.status === 'closed' ? 'No longer listed' : job.status === 'unknown' && !unsure ? 'May no longer be open' : ''
  return <div role="option" id={'job-' + job.id} aria-selected={selected} onClick={() => onOpen(job.id)}
    className={cn('lazy-row flex cursor-default gap-3 rounded-[14px] px-3 py-3 transition-colors duration-90', selected ? 'lit' : 'hover:bg-muted')}>
    <Monogram name={companyName(job.company)} className={cn(selected && 'bg-primary text-primary-foreground')}/>
    <div className="min-w-0 flex-1">
      <div className="flex items-center gap-3">
        <span className="line-clamp-2 min-w-0 flex-1 text-base leading-snug font-medium">{job.title}</span><Score job={job}/>
      </div>
      <div className="mt-0.5 flex items-baseline gap-3 text-sm text-muted-foreground">
        <span className="min-w-0 flex-1 truncate"><span className="text-foreground">{companyName(job.company)}</span>{job.ycBatch && ` (YC ${job.ycBatch})`}, {whereabouts(job.location) || 'location not given'}</span>
        <span className="shrink-0 text-xs tabular-nums">{job.date && age(job.date)}</span>
      </div>
      {(labels.length > 0 || gone || job.saved || job.applied) && <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs whitespace-nowrap text-muted-foreground">
        {job.applied ? <span className="flex items-center gap-1 text-foreground"><CircleCheck size={14}/>Applied</span>
          : job.saved && <span className="flex items-center gap-1 text-foreground"><Bookmark size={14}/>Saved</span>}
        {gone && <span className="text-caution">{gone}</span>}
        {labels.map(label => <span key={label}>{label}</span>)}
      </div>}
    </div>
  </div>
})

const shortcuts = [['j or down arrow', 'Next role'], ['k or up arrow', 'Previous role'], ['Enter', 'Open the role'], ['s', 'Save or unsave'],
  ['x', 'Dismiss'], ['t', 'Tailor an application'], ['/', 'Filter roles'], ['?', 'Show these shortcuts'], ['Cmd or Ctrl + K', 'Command menu']]

function Roles({ prefs, state, selected }) {
  useCurrentRanking(prefs.active)
  const [text, setText] = useState(sessionStorage.filter || '')
  const [show, setShow] = useState('all')
  const [band, setBand] = useState('any')
  const [general, setGeneral] = useState(sessionStorage.general === 'true')
  const [senior, setSenior] = useState(sessionStorage.senior === 'true')
  // What happened last, on top of what can still be undone before it.
  const [done, setDone] = useState([])
  const [problem, setProblem] = useState('')
  const [said, setSaid] = useState('')
  const last = done.at(-1)
  const add = (text, back) => { setProblem(''); setDone(done => [...done.filter(item => item.back), { text, back }]) }
  const help = useStore(shortcutsOpen), setHelp = shortcutsOpen.set
  const [adjusting, setAdjusting] = useState(false)
  const filter = useRef(null), pane = useRef(null), list = useRef(null), reader = useRef(null)
  const { data: saved = [] } = useResource(applications)
  const { rows, latest, waiting, search } = state
  sessionStorage.filter = text
  sessionStorage.general = general
  sessionStorage.senior = senior

  const sent = useMemo(() => new Set(saved.filter(a => a.status !== 'draft' && a.jobUrl).map(a => a.jobUrl)), [saved])
  const present = useMemo(() => (rows ?? []).filter(job => !job.dismissed)
    .map(job => !job.applied && sent.has(job.url) ? { ...job, applied: true } : job), [rows, sent])
  const matching = useMemo(() => {
    const words = text.toLowerCase().split(/\s+/).filter(Boolean)
    return present.filter(job => {
      const line = [job.title, companyName(job.company), job.location, whereabouts(job.location)].join(' ').toLowerCase()
      return words.every(word => line.includes(word))
    })
  }, [present, text])
  // Each role is in one group: a general role that is senior counts as senior.
  const mine = matching.filter(j => j.inProfile), seniors = mine.filter(j => j.senior)
  const focused = mine.filter(j => j.focus && !j.senior), generals = mine.filter(j => !j.focus && !j.senior)
  // A text search looks through general titles and senior roles too, and marks each one.
  const searching = text.trim() !== '', withGeneral = general || searching, withSenior = senior || searching
  const groups = { all: [...focused, ...withGeneral ? generals : [], ...withSenior ? seniors : seniors.filter(j => !held(j))],
    saved: matching.filter(j => j.saved), applied: matching.filter(j => j.applied) }
  const inGroup = groups[show]
  const inBand = jobs => band === 'any' ? jobs : jobs.filter(j => j.band === band)
  const visible = useMemo(() => inBand(inGroup), [matching, show, band, general, senior])
  const spare = show === 'all' && !searching ? inBand(generals).length : 0
  const older = show === 'all' && !searching ? inBand(seniors.filter(held)).length : 0
  // Says why the top of the list holds no role of the kind asked for.
  const lead = show !== 'all' || searching || present.some(j => j.focus && !held(j)) ? null
    : spare > 0 ? present.some(j => j.focus)
      ? ['Every role of the kind you want is senior', 'The general titles below may still fit. Senior roles wait under them.']
      : ['No role here names the kind you want', 'The general titles below may still fit. Read a posting to see what the work is.']
    : older > 0 && !present.some(j => j.inProfile && !held(j)) ? ['Only senior roles here', 'Nothing else fits this search profile right now.'] : null
  const id = selected || visible[0]?.id
  // Today can open a role that still waits for the list.
  const job = present.find(j => j.id === id) ?? latest?.find(j => j.id === id && !j.dismissed)

  const open = useCallback(id => navigate('jobs/' + id, matchMedia('(min-width: 56.25rem)').matches), [])
  // Another profile was opened while a change was being saved, so its list is left alone.
  const elsewhere = () => preferences.get().data?.active !== prefs.active
  const change = async (job, changes, then) => {
    try { await changeJob(job.id, changes); then(); return true } catch (error) { setProblem(error.message) }
  }
  const toggle = job => change(job, { saved: !job.saved }, () => add(`${job.saved ? 'No longer saved:' : 'Saved'} ${job.title}`,
    () => change(job, { saved: !!job.saved }, () => setSaid('Undone.'))))
  const dismiss = job => {
    const at = visible.findIndex(j => j.id === job.id)
    const next = visible[at + 1] ?? visible[at - 1]
    return change(job, { dismissed: true }, () => {
      add('Dismissed ' + job.title, () => restore(job))
      if (!elsewhere()) navigate(next && matchMedia('(min-width: 56.25rem)').matches ? 'jobs/' + next.id : 'jobs', true)
    })
  }
  const restore = job => change(job, { dismissed: false }, () => {
    setSaid(`${job.title} is back in the list.`)
    if (elsewhere()) return
    navigate('jobs/' + job.id, true)
    list.current?.focus()
  })
  // Kept until it worked, so a failed undo can be tried again.
  const undo = async () => { if (await last.back()) setDone(done => done.filter(item => item !== last)) }

  const reveal = (shown, set) => () => {
    set(!shown)
    // The button moves below the roles it shows, so the list takes the keyboard where they start.
    if (!shown) list.current.focus({ preventScroll: true })
  }
  // Counted without the filters, which the button clears.
  const arriving = waiting && waiting.added + (general ? waiting.general : 0) + (senior ? waiting.senior : 0)
  // When nothing new would appear, the button opens the hidden group that holds it.
  const only = arriving === 0 ? !general && waiting.general ? 'general' : 'senior' : null
  const showNew = () => {
    // The roles counted must not stay behind a filter.
    if (text || show !== 'all' || band !== 'any') add('Filters cleared to show the new roles.')
    setText(''); setShow('all'); setBand('any')
    if (!only) {
      showWaiting()
      pane.current.scrollTop = 0
      return
    }
    const wanted = only === 'senior' ? held : j => j.focus === '' && !j.senior
    const first = latest.find(j => listed(j) && wanted(j) && !rows.some(row => row.id === j.id))
    flushSync(() => { showWaiting(); (only === 'senior' ? setSenior : setGeneral)(true) })
    document.getElementById('job-' + first.id)?.scrollIntoView({ block: 'center' })
  }

  const act = useRef()
  act.current = e => {
    if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || help || adjusting ||
        e.target.closest('input, textarea, select, [contenteditable], [role=dialog]') || document.querySelector('[role=dialog]')) return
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
    else if (e.key === 't' && job) navigate('applications/new/' + job.id)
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

  // An outage makes every role uncertain at once. That is said once above the list, not on each row.
  const uncertain = visible.filter(j => j.status === 'unknown').length, unsure = uncertain > 5
  const loading = !rows && !search.error
  const none = show === 'all' && !present.some(j => j.inProfile)
  const empty = rows && none && search.running
  return <div className="page cols min-h-0 flex-1 grid-rows-[minmax(0,1fr)] max-sm:px-0 sm:pb-4">
    <section aria-label="Role list" className={cn('glass relative flex min-h-0 flex-col overflow-hidden rounded-xl rail:col-span-6 xl:col-span-5 2xl:col-span-4', selected && 'max-rail:hidden')}>
      <div className="grid shrink-0 gap-3 border-b px-4 py-4">
        <div className="flex gap-2">
          <Input ref={filter} type="search" aria-label="Filter roles" placeholder="Filter by role, company or place" value={text} onChange={e => setText(e.target.value)}
            onKeyDown={e => { if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); list.current.focus() } }}/>
          <Popover open={adjusting} onOpenChange={setAdjusting}>
            <PopoverTrigger render={<Button variant="outline" size="icon" aria-label="Search preferences" title="Search preferences"/>}><SlidersHorizontal/></PopoverTrigger>
            <PopoverContent title="Search preferences" align="start" className="w-[400px] p-5"><PreferencesForm prefs={prefs} onSaved={() => setAdjusting(false)}/></PopoverContent>
          </Popover>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Segments label="Show" value={show} onChange={setShow} options={Object.entries({ all: 'All', saved: 'Saved', applied: 'Applied' }).map(([key, label]) => [key, label, groups[key].length])}/>
          <Select aria-label="Strength" value={band} onChange={e => setBand(e.target.value)} className="w-32 min-w-0">
            <option value="any">Any strength</option>
            {Object.entries(bands).map(([key, label]) => <option key={key} value={key}>{label} ({inGroup.filter(j => j.band === key).length})</option>)}
          </Select>
        </div>
      </div>
      {!rows?.length && <Notices state={state}/>}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <div ref={pane} className="min-h-0 flex-1 overflow-y-auto">
        {unsure && !search.offline && <p className="px-5 pt-4 pb-1 text-sm text-caution">{uncertain === visible.length ? 'None of these roles was' : uncertain + ' of these roles were not'} confirmed in the last day. Some may be closed.</p>}
        {lead && <div className="grid gap-1 px-5 pt-5 pb-2"><p className="font-medium">{lead[0]}</p>
          <p className="text-muted-foreground">{lead[1]}</p></div>}
        <div ref={list} role="listbox" aria-label="Roles" tabIndex={0} aria-activedescendant={job && visible.includes(job) ? 'job-' + id : undefined}
          aria-busy={loading || empty} className="grid grid-cols-[minmax(0,1fr)] content-start gap-0.5 p-2 -outline-offset-2!">
          {loading || empty ? Array.from({ length: 9 }, (_, i) => <div key={i} role="presentation" className="grid h-[68px] content-center gap-2 px-3">
            <Skeleton className="h-3.5 w-4/5"/><Skeleton className="h-3 w-1/2"/></div>)
            : visible.map(job => <Row key={job.id} job={job} selected={job.id === id} unsure={unsure} onOpen={open}/>)}
        </div>
        {!loading && !empty && visible.length === 0 && !lead && !(search.error && !rows) && <Empty none={none} show={show} clear={() => { setText(''); setBand('any'); setShow('all') }}/>}
        {spare > 0 && <Held id="general-titles" noun="general title" total={spare} shown={general} onToggle={reveal(general, setGeneral)} last={waiting && !older}>
          Engineering roles whose title and duties do not name the kind you want.</Held>}
        {older > 0 && <Held id="senior-roles" noun="senior role" total={older} shown={senior} onToggle={reveal(senior, setSenior)} last={waiting}>
          Roles that ask for at least 2 more years than the resume in use shows.</Held>}
        </div>
        {waiting && <Button variant="outline" className="absolute bottom-4 left-1/2 glass-float -translate-x-1/2" onClick={showNew}>
          Show {only ? count(waiting[only], only === 'senior' ? 'new senior role' : 'new general title') : count(arriving, 'new role')}</Button>}
      </div>
      {rows?.length > 0 && <Notices state={state} hasRows/>}
      {(problem || last) && <Notice error={problem} undo={!problem && last.back && undo} close={() => problem ? setProblem('') : setDone([])}>{last?.text}</Notice>}
      <p role="status" className="sr-only">{said}</p>
    </section>
    <section ref={reader} aria-label="Role" tabIndex={-1} className={cn('glass min-h-0 overflow-y-auto rounded-xl -outline-offset-2! rail:col-span-6 xl:col-span-7 2xl:col-span-8', !selected && 'max-rail:hidden')}>
      {id ? <Reader key={id} id={id} job={job ?? rows?.find(j => j.id === id)} started={saved.find(a => a.jobUrl && a.jobUrl === job?.url)} onSave={toggle} onDismiss={dismiss}/>
        : loading || empty ? <div className="p-8"><Loading label="Loading the role" className="h-20" rows={4}/></div>
        : <p className="p-8 text-muted-foreground">Choose a role to read it here.</p>}
    </section>
    <Dialog open={help} onOpenChange={setHelp} title="Keyboard shortcuts" className="p-6">
      <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">{shortcuts.map(([keys, label]) =>
        <div key={keys} className="contents"><dt className="font-medium">{keys}</dt><dd className="text-muted-foreground">{label}</dd></div>)}</dl>
      <Button variant="outline" className="mt-5" onClick={() => setHelp(false)}>Close</Button>
    </Dialog>
  </div>
}

// The button below the list that shows or hides one group of roles, and says what is in it.
function Held({ id, noun, total, shown, onToggle, last, children }) {
  return <div className={cn('grid justify-items-start gap-2 px-5 pt-3 pb-5', last && 'pb-16')}>
    <Button variant="outline" aria-describedby={id} onClick={onToggle}>{shown ? `Hide ${noun}s` : `Show ${count(total, noun)}`}</Button>
    <p id={id} className="text-sm text-muted-foreground">{children}</p></div>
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

function Empty({ none, show, clear }) {
  return <div className="grid justify-items-start gap-3 px-6 py-4">
    {none ? <><p className="font-medium">No matching roles yet</p>
      <p className="text-muted-foreground">Add job boards or widen the kinds of role you want in <a className="link" href="#/settings">Settings</a>. You can also <a className="link" href="#/jobs/startups">look for startups</a>.</p></>
      : <><p className="font-medium">{show === 'saved' ? 'No saved roles here' : show === 'applied' ? 'No applied roles here' : 'No role matches these filters'}</p>
        <p className="text-muted-foreground">{show === 'saved' ? 'Press s on a role to keep it here.' : show === 'applied' ? 'Roles appear here when you mark their application as applied.' : 'Try fewer words or any strength.'}</p>
        <Button variant="outline" onClick={clear}>Show all roles</Button></>}
  </div>
}
