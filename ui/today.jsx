import { ArrowRight, BellRing, BookOpenText, CalendarClock, Compass, FilePenLine, HandCoins, MessagesSquare, Search, Send, ShieldQuestion, Sparkles } from 'lucide-react'
import { names, openStatuses } from './applications'
import { buttonVariants } from './components/button'
import { Card } from './components/card'
import { Badge } from './components/badge'
import { Loading, Monogram, Page, Problem, Score } from './parts'
import { Activity } from './jobs'
import { applicationStep, today } from './next'
import { Switcher, useCurrentRanking } from './profiles'
import { useReview } from './review'
import { applications, useJobs, useResource } from './state'
import { companyName, followUp, whereabouts } from './text'
import { cn } from './utils'

const icons = { review: Sparkles, preferences: Compass, followUp: BellRing, offer: HandCoins, claims: ShieldQuestion, letter: FilePenLine, apply: Send, prepare: MessagesSquare, date: CalendarClock, tailor: Sparkles, read: BookOpenText, search: Search }

export function Today() {
  const { prefs, error, state } = useJobs()
  useCurrentRanking(prefs?.active)
  const { data: apps, error: unread } = useResource(applications)
  const item = useReview('new')
  const problem = !prefs && error || !apps && unread
  // The search is quick to start and slow to finish. Stored roles are enough to decide.
  const ready = prefs && apps && (!prefs.chosen || state.rows || state.search.error)
  if (problem) return <Page title="Today"><Problem retry={() => location.reload()}>{problem}</Problem></Page>
  // The key and Hero are the same as below, so React keeps the switcher, and what it has open, when loading ends.
  if (!ready) return <main className="page pb-20"><div key="next"><Hero/></div></main>
  const { steps: [first, ...rest], best } = today({ draft: item?.proposal && item, prefs, apps, roles: state.latest ?? [] })
  const bestLabel = best[0]?.senior ? 'Senior roles' : best[0]?.focus ? 'Best matches' : 'General titles'
  const searching = state.search.running && !state.rows?.length
  const live = apps.filter(app => openStatuses.includes(app.status))
  const saved = (state.latest ?? []).filter(job => job.saved && !job.applied).length
  return <main className="page cols min-h-full py-4">
    <h1 className="sr-only">Today</h1>
    <div key="next" className={cn('flex flex-col gap-(--gutter)', best.length > 1 && 'lg:col-span-7')}>
      <Hero step={first && !(searching && first.kind === 'search') ? first : searching
        ? { title: 'Reading the job boards', why: 'Your first roles appear here in about a minute.' }
        : { title: 'Nothing needs you right now', why: 'Jobseek shows the next step here when a follow-up is due or a new role fits.' }} state={prefs.chosen && state} short={live.length > 0}/>
      {rest.length > 0 && <Card as="section" aria-label="After that" className="animate-settle px-3 pt-6 pb-3 [animation-delay:50ms]">
        <h2 className="mb-2 px-3 text-lg font-semibold">After that</h2>
        <ul className="divide-y">{rest.slice(0, 4).map(step => <Step key={step.key} step={step}/>)}</ul>
        {rest.length > 4 && <p className="px-3 py-3 text-sm text-muted-foreground">{rest.length - 4} more in <a href="#/applications" className="link">Applications</a> and <a href="#/jobs" className="link">Jobs</a>.</p>}
      </Card>}
      <Pipeline apps={live} saved={saved}/>
    </div>
    {best.length > 1 && <Card as="section" aria-label={bestLabel} className="lg:col-span-5 animate-settle px-3 pt-6 pb-3 [animation-delay:100ms]">
        <h2 className="mb-2 px-3 text-lg font-semibold">{bestLabel}</h2>
        <ul className="divide-y">{best.map(job => <li key={job.id} className="nth-[n+9]:[@media(max-height:1100px)]:hidden"><a href={'#/jobs/' + job.id} className="flex items-center gap-4 rounded-lg px-3 py-3.5 -outline-offset-2! transition-colors hover:bg-muted">
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{job.title}</span><span className="block truncate text-sm text-muted-foreground">{[best[0].focus && !job.focus && 'General title', companyName(job.company), whereabouts(job.location)].filter(Boolean).join(', ')}</span></span>
          <Score job={job}/></a></li>)}</ul>
        <a href="#/jobs" className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'mt-2 text-muted-foreground' })}>See every role<ArrowRight/></a>
      </Card>}
  </main>
}

// The one thing to do now. Its button is the only white one on the screen. Without a step it is loading and looks like any other page.
function Hero({ step, state, short }) {
  const [due, ...why] = step?.why.split(/(?<=\.) /) ?? []
  // Not a Card, which would be glass while loading too.
  return <section aria-label={step && 'Next step'} className={cn(step && 'glass rounded-xl text-card-foreground @container flex min-h-[340px] flex-1 animate-settle flex-col p-6 sm:p-8', short && '[@media(min-height:1100px)]:min-h-[520px]')}>
    <header className={step ? 'mb-10 flex items-center gap-3' : 'flex min-h-17 flex-wrap items-center justify-between gap-x-6 gap-y-3 py-2'}>
      {!step && <h1 className="min-w-0 text-xl font-semibold tracking-tight text-balance">Today</h1>}<Switcher/>{state && <Activity state={state}/>}</header>
    {!step ? <Loading label="Working out your next step" rows={3} className="h-28"/> : <div className="mt-auto min-w-0 wrap-anywhere">
      <h2 className="max-w-[15em] text-3xl font-semibold tracking-[-0.03em] text-balance @max-[460px]:text-[2.25rem]">{step.title}</h2>
      {step.about && <p className="mt-4 text-lg font-medium">{step.about}</p>}
      <p className="mt-2 max-w-[52ch] text-lg text-muted-foreground">{step.urgent ? <><span className="text-caution">{due}</span> {why.join(' ')}</> : step.why}</p>
      {step.href && <a href={'#/' + step.href} className={buttonVariants({ size: 'lg', className: 'mt-7' })}>{step.action}<ArrowRight/></a>}
    </div>}
  </section>
}

function Step({ step }) {
  const Icon = icons[step.kind]
  return <li><a href={'#/' + step.href} className="flex items-center gap-3.5 rounded-lg px-3 py-3.5 -outline-offset-2! transition-colors hover:bg-muted">
    <Icon size={18} className={step.urgent ? 'shrink-0 text-caution' : 'shrink-0 text-muted-foreground'}/>
    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{step.title}</span>{step.about && <span className="block truncate text-sm text-muted-foreground">{step.about}</span>}</span>
    {step.urgent && <Badge variant="caution">Due</Badge>}
    <ArrowRight size={16} className="shrink-0 text-muted-foreground"/>
  </a></li>
}

// How far every application is, from saved role to offer.
function Pipeline({ apps, saved }) {
  const stages = [['Saved', saved, 'jobs'], ...openStatuses.map(status => [names[status], apps.filter(app => app.status === status).length, 'applications'])]
  return <Card as="section" aria-label="Your applications" className="[@media(min-height:1100px)]:flex-auto animate-settle px-3 pt-6 pb-4 [animation-delay:50ms]">
    <h2 className="px-3 text-lg font-semibold">Your applications</h2>
    <ul className="mt-2 grid grid-cols-5 max-sm:grid-cols-3">{stages.map(([label, n, href]) => <li key={label}><a href={'#/' + href} className="block rounded-lg px-3 py-2.5 -outline-offset-2! transition-colors hover:bg-muted">
      <span className={cn('block text-[2.25rem] leading-tight font-semibold tracking-tight tabular-nums', !n && 'font-normal text-muted-foreground')}>{n}</span> <span className="block truncate text-sm text-muted-foreground">{label}</span></a></li>)}</ul>
    {/* A tall window has room to name them. */}
    {apps.length > 0 && <ul className="mt-3 divide-y border-t [@media(max-height:1100px)]:hidden">{apps.slice(0, 6).map(app => {
      const next = followUp(app.followUpAt)
      return <li key={app.slug}><a href={'#/applications/' + app.slug} className="flex items-center gap-4 rounded-lg px-3 py-3 -outline-offset-2! transition-colors hover:bg-muted">
        <span className="min-w-0 flex-1"><span className="block truncate">{[app.title, app.company].filter(Boolean).join(', ')}</span>
          <span className="block truncate text-sm text-muted-foreground">{applicationStep(app).short}</span></span>
        <span className={cn('shrink-0 text-sm', next?.due ? 'text-caution' : 'text-muted-foreground')}>{next?.due ? next.text : names[app.status]}</span></a></li>
    })}</ul>}
  </Card>
}
