import { Autocomplete } from '@base-ui/react/autocomplete'
import { BriefcaseBusiness, ChartNoAxesColumn, CircleAlert, CircleCheck, FileText, Files, Keyboard, ListChecks, LoaderCircle, Search, Settings as Gear } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Dialog } from './components/dialog'
import { Application } from './application'
import { Applications } from './applications'
import { GmailSettings } from './connection'
import { openDocument } from './document'
import { Editor } from './editor'
import { Insights } from './insights'
import { Jobs } from './jobs'
import { NewApplication, ResumeReview } from './reviewing'
import { Settings } from './settings'
import { reviewAddress } from './review'
import { allTasks, applications, navigate, ownerOf, preferences, reading, refreshJobs, shortcutsOpen, start, useResource, useRoute, useStore } from './state'
import { Today } from './today'
import { cn } from './utils'

const ApplicationViews = ({ detail, tab }) => !detail ? <Applications/> : detail === 'new' ? <NewApplication jobId={tab}/> : <Application slug={detail} tab={tab}/>
const views = {
  today: ['Today', ListChecks, Today],
  jobs: ['Jobs', BriefcaseBusiness, Jobs], applications: ['Applications', Files, ApplicationViews], resume: ['Resume', FileText, Editor],
  insights: ['Skill insights', ChartNoAxesColumn, Insights], settings: ['Settings', Gear, Settings]
}

export const Logo = props => <svg viewBox="0 0 64 64" aria-hidden="true" {...props}><rect x="1" y="1" width="62" height="62" rx="15" fill="var(--wash)" stroke="var(--accent)" strokeOpacity=".35" strokeWidth="2"/>
  <g transform="translate(19 17)" fill="var(--accent)"><path d="M1 1h23v17a11 11 0 0 1-22 0h6a5 5 0 0 0 10 0V7H1z"/><path d="M1 10h12v4H1z"/></g></svg>

function Rail({ current }) {
  const keys = Object.keys(views), at = keys.indexOf(current)
  return <div className="glass window-buttons flex shrink-0 rounded-xl max-sm:order-2 max-sm:h-15 sm:my-4 sm:ml-4 sm:w-16 sm:flex-col sm:p-3 rail:w-54 rail:pt-5">
    <div className="drag mb-5 flex h-9 items-center gap-2.5 px-1.5 text-xl font-semibold tracking-tight max-sm:hidden max-rail:justify-center">
      <Logo className="size-7 shrink-0"/>
      <span className="max-rail:sr-only">Jobseek</span>
    </div>
    <nav aria-label="Main" className="relative flex flex-1 max-sm:justify-around sm:flex-col sm:gap-1">
      {/* One light moves between the views. Settings stands apart at the bottom and has its own. */}
      {at >= 0 && current !== 'settings' && <span aria-hidden="true" className="absolute inset-x-0 top-0 h-10 rounded-lg bg-wash transition-transform duration-200 max-sm:hidden" style={{ transform: `translateY(${at * 44}px)` }}/>}
      {Object.entries(views).map(([key, [label, Icon]]) => <a key={key} href={'#/' + key} title={label}
        aria-current={current === key ? 'page' : undefined}
        className={cn('relative flex items-center gap-3 rounded-lg text-base transition-colors max-sm:my-2 max-sm:w-13 max-rail:justify-center sm:h-10 rail:px-3',
          key === 'settings' && 'sm:mt-auto', current === key ? cn('font-semibold text-foreground', key === 'settings' ? 'bg-wash' : 'max-sm:bg-wash') : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
        <Icon size={18}/><span className="max-rail:sr-only">{label}</span>
      </a>)}
    </nav>
    <Working/>
  </div>
}

// Work an assistant does for another screen: what runs, and what finished and has not been seen yet.
const places = [
  [/^fit:(.+):[^:]*$/, 'Checking your fit', 'Fit check', id => 'jobs/' + id],
  [/^plan:/, 'Planning next steps', 'Next steps', () => 'insights'],
  [/^startups:/, 'Searching for startups', 'Startup search', () => 'jobs/startups'],
  [/^research:(.+)/, 'Looking for a contact', 'Contact search', slug => `applications/${slug}/outreach`],
  [/^email:(.+)/, 'Writing your email', 'Email', slug => `applications/${slug}/outreach`],
  [/^import:/, 'Reading your CV', 'CV import', () => 'resume'],
  [/^build:(.+)/, 'Drafting', 'Draft', reviewAddress]
]
function Working() {
  const tasks = useStore(allTasks), { view, detail, tab } = useRoute()
  const role = useStore(reading)
  const [seen, setSeen] = useState([])
  const here = [view, detail, tab].filter(Boolean).join('/')
  const items = Object.entries(tasks).flatMap(([key, task]) => {
    const [pattern, doing, done, address] = places.find(([pattern]) => pattern.test(key)) ?? []
    const href = address?.(pattern.exec(key)[1])
    return href ? [{ key, task, doing, done, href, open: (here + '/').startsWith(href + '/') || href === 'jobs/' + role }] : []
  })
  const read = items.filter(item => item.open && !item.task.running && !seen.includes(item.task))
  useEffect(() => { if (read.length) setSeen([...seen, ...read.map(item => item.task)]) })
  return <div role="status" className="mt-3 grid gap-1 empty:hidden max-sm:hidden">{items.filter(({ open, task }) => !open && !seen.includes(task)).map(({ key, task, doing, done, href }) => {
    const text = task.running ? doing : done + (task.error ? ' failed' : ' ready')
    const Icon = task.running ? LoaderCircle : task.error ? CircleAlert : CircleCheck
    return <a key={key} href={'#/' + href} title={text} className="flex h-10 animate-reveal items-center gap-2.5 rounded-lg bg-well text-sm transition-colors hover:bg-wash max-rail:justify-center rail:px-3">
      <Icon size={16} className={cn('shrink-0', task.running ? 'text-muted-foreground motion-safe:animate-spin' : task.error ? 'text-destructive' : 'text-good')}/><span className="truncate max-rail:sr-only">{text}</span></a>
  })}</div>
}

function CommandMenu({ open, setOpen }) {
  return <Dialog open={open} onOpenChange={setOpen} title="Command menu" hideTitle>{open && <Commands close={() => setOpen(false)}/>}</Dialog>
}
function Commands({ close }) {
  const { data = [] } = useResource(applications)
  const groups = [
    { value: 'Go to', items: Object.entries(views).map(([key, [label, icon]]) => ({ value: key, label, icon, run: () => navigate(key) })) },
    { value: 'Actions', items: [
      { value: 'find', label: 'Find jobs', icon: Search, run: () => { navigate('jobs'); refreshJobs() } },
      { value: 'new', label: 'New application', icon: FileText, run: () => navigate('applications/new') },
      { value: 'shortcuts', label: 'Keyboard shortcuts in Jobs', icon: Keyboard, run: () => { navigate('jobs'); shortcutsOpen.set(true) } }
    ] },
    { value: 'Recent applications', items: data.slice(0, 6).map(({ slug, title, company }) =>
      ({ value: slug, label: [title, company].filter(Boolean).join(', ') || slug, icon: Files, run: () => navigate('applications/' + slug) })) }
  ].filter(group => group.items.length)
  return <Autocomplete.Root items={groups} open inline autoHighlight="always" keepHighlight itemToStringValue={item => item.label}>
    <div className="flex items-center gap-2.5 border-b px-4">
      <Search size={16} className="shrink-0 text-muted-foreground"/>
      <Autocomplete.Input aria-label="Search commands" placeholder="Go to a view, application or action" className="h-12 w-full bg-transparent text-base outline-none!"/>
    </div>
    <Autocomplete.Empty><p className="p-4 text-sm text-muted-foreground empty:hidden">Nothing matches. Try a view, a company or a role.</p></Autocomplete.Empty>
    <Autocomplete.List className="max-h-[calc(72vh-48px)] overflow-y-auto p-2 data-empty:hidden">
      {group => <Autocomplete.Group key={group.value} items={group.items} className="pb-2 last:pb-0">
        <Autocomplete.GroupLabel className="px-2 py-1.5 text-xs text-muted-foreground">{group.value}</Autocomplete.GroupLabel>
        <Autocomplete.Collection>
          {item => <Autocomplete.Item key={item.value} value={item} onClick={() => { close(); item.run() }}
            className="flex h-9 cursor-default items-center gap-2.5 rounded-md px-2 text-base data-highlighted:bg-wash">
            <item.icon size={16} className="shrink-0"/><span className="truncate">{item.label}</span>
          </Autocomplete.Item>}
        </Autocomplete.Collection>
      </Autocomplete.Group>}
    </Autocomplete.List>
  </Autocomplete.Root>
}

export function App() {
  const { view, detail, tab } = useRoute()
  const [menu, setMenu] = useState(false)
  const page = useRef(null)
  const own = ownerOf(useStore(preferences).data, detail)
  const View = view === 'review' ? ResumeReview : views[view]?.[2]
  const current = view === 'review' ? 'resume' : view === 'resume' && detail && !own ? 'applications' : view
  useEffect(() => {
    const master = openDocument('')
    // An unreadable resume is not a missing one. The editor explains it.
    master.load().then(() => start(!!master.get().resume?.basics?.name?.trim()))
  }, [])
  useEffect(() => { if (current) document.title = views[current][0] + ' · Jobseek' }, [current])
  useEffect(() => { page.current?.scrollTo(0, 0) }, [view, detail, tab])
  useEffect(() => {
    const onKey = e => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return
      e.preventDefault()
      setMenu(open => !open)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  return <div className="isolate flex h-dvh max-sm:flex-col">
    <div aria-hidden="true" className="drag absolute inset-x-0 top-0 h-4 max-sm:hidden"/>
    <Rail current={current}/>
    <div className="relative min-h-0 min-w-0 flex-1">
      {View && <div ref={page} className="relative h-full animate-reveal overflow-y-auto" key={view === 'applications' || view === 'resume' ? view + detail : view}><View detail={detail} tab={tab}/></div>}
    </div>
    <GmailSettings/>
    <CommandMenu open={menu} setOpen={setMenu}/>
  </div>
}
