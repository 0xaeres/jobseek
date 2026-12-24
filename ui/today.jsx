import { ArrowRight, BellRing, BookOpenText, CalendarClock, CircleCheck, Compass, FilePenLine, HandCoins, MessagesSquare, Search, Send, ShieldQuestion, Sparkles } from 'lucide-react'
import { openStatuses, StatusBadge } from './applications'
import { buttonVariants } from './components/button'
import { Card, CardContent, CardTitle } from './components/card'
import { Badge } from './components/badge'
import { Loading, MatchBadge, Monogram, Page, Problem } from './parts'
import { today } from './next'
import { Switcher, useCurrentRanking } from './profiles'
import { useReview } from './review'
import { applications, useJobs, useResource } from './state'
import { companyName, whereabouts } from './text'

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
  if (!ready) return <Page title="Today" actions={<Switcher/>}><Loading label="Working out your next step" rows={3} className="h-28"/></Page>
  const { steps: [first, ...rest], best } = today({ draft: item?.proposal && item, prefs, apps, roles: state.latest ?? [] })
  const bestLabel = best[0]?.senior ? 'Senior roles' : best[0]?.focus ? 'Best matches' : 'General titles'
  const searching = state.search.running && !state.rows?.length
  return <Page title="Today" actions={<Switcher/>}>
    {first && !(searching && first.kind === 'search') ? <Hero step={first}/> : <Card><CardContent className="flex items-start gap-4">
      <CircleCheck size={24} className="shrink-0 text-good"/>
      <div><CardTitle>{searching ? 'Reading the job boards' : 'Nothing needs you right now'}</CardTitle><p className="mt-1 text-muted-foreground">{searching ? 'Your first roles appear here in about a minute.' : 'Jobseek shows the next step here when a follow-up is due or a new role fits.'}</p></div>
    </CardContent></Card>}
    {rest.length > 0 && <section aria-label="After that" className="mt-10">
      <h2 className="mb-3 text-lg font-semibold">After that</h2>
      <Card as="ul" className="divide-y overflow-hidden">{rest.slice(0, 4).map(step => <Step key={step.key} step={step}/>)}</Card>
      {rest.length > 4 && <p className="mt-3 text-sm text-muted-foreground">{rest.length - 4} more in <a href="#/applications" className="link">Applications</a> and <a href="#/jobs" className="link">Jobs</a>.</p>}
    </section>}
    {(apps.length > 0 || best.length > 1) && <div className="mt-10 grid grid-cols-1 gap-x-6 gap-y-10 md:grid-cols-2">
      {apps.length > 0 && <Pipeline apps={apps}/>}
      {best.length > 1 && <section aria-label={bestLabel}>
        <h2 className="mb-3 text-lg font-semibold">{bestLabel}</h2>
        <Card as="ul" className="divide-y overflow-hidden">{best.map(job => <li key={job.id}><a href={'#/jobs/' + job.id} className="flex items-center gap-3 px-4 py-3 -outline-offset-2! transition-colors hover:bg-raised">
          <Monogram name={companyName(job.company)}/>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{job.title}</span><span className="block truncate text-sm text-muted-foreground">{[best[0].focus && !job.focus && 'General title', companyName(job.company), whereabouts(job.location)].filter(Boolean).join(', ')}</span></span>
          <MatchBadge job={job}/></a></li>)}</Card>
      </section>}
    </div>}
  </Page>
}

function Hero({ step }) {
  const Icon = icons[step.kind]
  return <section aria-label="Next step"><Card className="border-primary/35 bg-wash"><CardContent className="flex flex-col items-start gap-5 sm:flex-row sm:p-7">
    <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground"><Icon size={22}/></span>
    <div className="min-w-0 flex-1 wrap-anywhere">
      <CardTitle className="text-xl tracking-tight text-balance">{step.title}</CardTitle>
      {step.about && <p className="mt-1 font-medium">{step.about}</p>}
      <p className="mt-2 max-w-[58ch] text-foreground/80">{step.why}</p>
      <a href={'#/' + step.href} className={buttonVariants({ size: 'lg', className: 'mt-5' })}>{step.action}<ArrowRight/></a>
    </div>
  </CardContent></Card></section>
}

function Step({ step }) {
  const Icon = icons[step.kind]
  return <li><a href={'#/' + step.href} className="flex items-center gap-4 px-5 py-4 -outline-offset-2! transition-colors hover:bg-raised">
    <Icon size={18} className={step.urgent ? 'shrink-0 text-caution' : 'shrink-0 text-muted-foreground'}/>
    <span className="min-w-0 flex-1"><span className="block truncate font-medium">{step.title}</span>{step.about && <span className="block truncate text-sm text-muted-foreground">{step.about}</span>}</span>
    {step.urgent && <Badge variant="caution">Due</Badge>}
    <ArrowRight size={16} className="shrink-0 text-muted-foreground"/>
  </a></li>
}

function Pipeline({ apps }) {
  return <section aria-label="Your applications">
    <h2 className="mb-3 text-lg font-semibold">Your applications</h2>
    <Card as="ul" className="divide-y overflow-hidden">{openStatuses.map(status => <li key={status} className="flex h-[49px] items-center justify-between px-5">
      <StatusBadge status={status}/><span className="font-medium tabular-nums">{apps.filter(app => app.status === status).length}</span></li>)}
      <li><a href="#/applications" className="flex h-12 items-center justify-between px-5 font-medium text-primary -outline-offset-2! transition-colors hover:bg-raised">Open applications<ArrowRight size={16}/></a></li></Card>
  </section>
}
