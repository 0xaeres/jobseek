import { Autocomplete } from '@base-ui/react/autocomplete'
import { BriefcaseBusiness, ChartNoAxesColumn, FileText, Files, Moon, Search, Settings as Gear, Sun } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { Button } from './components/button'
import { Dialog } from './components/dialog'
import { Application } from './application'
import { Applications } from './applications'
import { Insights } from './insights'
import { Jobs } from './jobs'
import { MasterReview, NewApplication } from './reviewing'
import { Settings } from './settings'
import { applications, isDark, navigate, refreshJobs, setTheme, useResource, useRoute, useTheme } from './state'
import { cn } from './utils'

const ApplicationViews = ({ detail, tab }) => !detail ? <Applications/> : detail === 'new' ? <NewApplication jobId={tab}/> : <Application slug={detail} tab={tab}/>
const views = {
  jobs: ['Jobs', BriefcaseBusiness, Jobs], applications: ['Applications', Files, ApplicationViews], resume: ['Resume', FileText],
  insights: ['Skill insights', ChartNoAxesColumn, Insights], settings: ['Settings', Gear, Settings]
}

function Rail({ current }) {
  const dark = isDark(useTheme())
  const title = dark ? 'Switch to light mode' : 'Switch to dark mode'
  return <div className="flex shrink-0 bg-rail max-sm:order-2 max-sm:h-14 max-sm:border-t sm:w-14 sm:flex-col sm:border-r sm:p-2 rail:w-52 rail:p-3">
    <div className="mb-5 flex h-8 items-center gap-2 px-2 text-lg font-semibold tracking-tight max-sm:hidden max-rail:justify-center">
      <svg width="16" height="18" viewBox="0 0 26 30" aria-hidden="true"><path fill="currentColor" d="M1 1h23v17a11 11 0 0 1-22 0h6a5 5 0 0 0 10 0V7H1z"/><path stroke="currentColor" strokeWidth="4" d="M1 12h12"/></svg>
      <span className="max-rail:sr-only">Jobseek</span>
    </div>
    <nav aria-label="Main" className="flex flex-1 max-sm:justify-around sm:flex-col sm:gap-0.5">
      {Object.entries(views).map(([key, [label, Icon]]) => <a key={key} href={'#/' + key} title={label}
        aria-current={current === key ? 'page' : undefined}
        className={cn('flex items-center gap-2.5 rounded-md text-base transition-colors max-sm:my-1.5 max-sm:w-14 max-rail:justify-center sm:h-8 rail:px-2',
          key === 'settings' && 'sm:mt-auto', current === key ? 'bg-wash font-medium text-primary' : 'text-foreground hover:bg-muted')}>
        <Icon size={16}/><span className="max-rail:sr-only">{label}</span>
      </a>)}
    </nav>
    <div className="mt-1 max-sm:hidden max-rail:flex max-rail:justify-center">
      <Button variant="ghost" className="rail:w-full rail:justify-start rail:gap-2.5 rail:px-2 rail:text-base rail:font-normal max-rail:w-10" title={title} aria-label={title}
        onClick={() => setTheme(dark ? 'light' : 'dark')}>{dark ? <Sun/> : <Moon/>}<span className="max-rail:hidden">{dark ? 'Light mode' : 'Dark mode'}</span></Button>
    </div>
  </div>
}

function CommandMenu({ open, setOpen }) {
  return <Dialog open={open} onOpenChange={setOpen} title="Command menu" hideTitle>{open && <Commands close={() => setOpen(false)}/>}</Dialog>
}
function Commands({ close }) {
  const { data = [] } = useResource(applications)
  const dark = isDark(useTheme())
  const groups = [
    { value: 'Go to', items: Object.entries(views).map(([key, [label, icon]]) => ({ value: key, label, icon, run: () => navigate(key) })) },
    { value: 'Actions', items: [
      { value: 'find', label: 'Find jobs', icon: Search, run: () => { navigate('jobs'); refreshJobs() } },
      { value: 'new', label: 'New application', icon: FileText, run: () => navigate('applications/new') },
      { value: 'theme', label: dark ? 'Use light mode' : 'Use dark mode', icon: dark ? Sun : Moon, run: () => setTheme(dark ? 'light' : 'dark') }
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

// The editor is plain DOM code that finds its elements by id, so it moves in once and stays.
const adopt = node => { node?.append(document.getElementById('resume-view')) }

export function App() {
  const { view, detail, tab } = useRoute()
  const [menu, setMenu] = useState(false)
  const page = useRef(null)
  const View = view === 'review' ? MasterReview : views[view][2]
  const current = view === 'review' ? 'resume' : view === 'resume' && detail ? 'applications' : view
  useEffect(() => { document.title = views[current][0] + ' · Jobseek' }, [current])
  useEffect(() => { page.current?.scrollTo(0, 0) }, [view, detail, tab])
  // The editor holds its resume only while it is on screen. See public/app.js.
  const copy = view === 'resume' ? detail : null
  useEffect(() => {
    if (copy === null) window.releaseEditor?.().catch(() => { /* The editor shows its own save error and retries. */ })
    else window.openEditor?.(copy)
  }, [copy])
  useEffect(() => {
    const onKey = e => {
      if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey || document.querySelector('dialog[open]')) return
      e.preventDefault()
      setMenu(open => !open)
    }
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])
  return <div className="isolate flex h-dvh max-sm:flex-col">
    <Rail current={current}/>
    <div className="relative min-h-0 min-w-0 flex-1">
      <div hidden={view !== 'resume'} ref={adopt} className="h-full overflow-y-auto"/>
      {View && <div ref={page} className="relative h-full overflow-y-auto" key={view === 'applications' ? view + detail : view}><View detail={detail} tab={tab}/></div>}
    </div>
    <CommandMenu open={menu} setOpen={setMenu}/>
  </div>
}
