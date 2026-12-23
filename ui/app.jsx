import { Autocomplete } from '@base-ui/react/autocomplete'
import { BriefcaseBusiness, ChartNoAxesColumn, FileText, Files, Keyboard, ListChecks, Search, Settings as Gear } from 'lucide-react'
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
import { applications, navigate, ownerOf, preferences, refreshJobs, shortcutsOpen, start, useResource, useRoute, useStore } from './state'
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
  return <div className="flex shrink-0 bg-rail max-sm:order-2 max-sm:h-15 max-sm:border-t sm:w-16 sm:flex-col sm:border-r sm:p-3 rail:w-56 rail:p-4">
    <div className="mb-7 flex h-9 items-center gap-2.5 px-1 text-lg font-semibold tracking-tight max-sm:hidden max-rail:justify-center">
      <Logo className="size-7 shrink-0"/>
      <span className="max-rail:sr-only">Jobseek</span>
    </div>
    <nav aria-label="Main" className="flex flex-1 max-sm:justify-around sm:flex-col sm:gap-1">
      {Object.entries(views).map(([key, [label, Icon]]) => <a key={key} href={'#/' + key} title={label}
        aria-current={current === key ? 'page' : undefined}
        className={cn('flex items-center gap-3 rounded-lg text-base transition-colors max-sm:my-2 max-sm:w-13 max-rail:justify-center sm:h-9 rail:px-3',
          key === 'settings' && 'sm:mt-auto', current === key ? 'bg-wash font-medium text-primary' : 'text-muted-foreground hover:bg-muted hover:text-foreground')}>
        <Icon size={18}/><span className="max-rail:sr-only">{label}</span>
      </a>)}
    </nav>
  </div>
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
            className="flex h-9 cursor-default items-center gap-2.5 rounded-md px-2 text-base data-highlighted:bg-wash data-highlighted:text-primary">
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
    <Rail current={current}/>
    <div className="relative min-h-0 min-w-0 flex-1">
      {View && <div ref={page} className="relative h-full overflow-y-auto" key={view === 'applications' || view === 'resume' ? view + detail : view}><View detail={detail} tab={tab}/></div>}
    </div>
    <GmailSettings/>
    <CommandMenu open={menu} setOpen={setMenu}/>
  </div>
}
