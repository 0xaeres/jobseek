import { ArrowLeft, ArrowRight, Banknote, Bookmark, BookmarkCheck, CalendarDays, Check, ExternalLink as Out, Info, Laptop, MapPin, Sparkles, TriangleAlert, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { payText, ratesDate } from '../lib/pay.js'
import { Button, buttonVariants } from './components/button'
import { Card, CardContent, CardHeader, CardTitle } from './components/card'
import { openDocument } from './document'
import { Loading, MatchBadge, Monogram, Problem, Skeleton, TaskStatus } from './parts'
import { blocks } from './posting'
import { ResumeInUse } from './profiles'
import { about, api, navigate, preferences, profileOf, providers, reading, run, useProvider, useStore, useTask } from './state'
import { age, companyName, day, httpsUrl, payLabel, sentence, whereabouts } from './text'

const parts = [['role', 'Role', 30], ['skills', 'Skills', 25], ['experience', 'Experience', 15], ['geography', 'Location', 12], ['employer', 'Employer', 10], ['freshness', 'Freshness', 8]]
const verdicts = { apply: 'Worth applying', stretch: 'A stretch, but possible', skip: 'Probably not worth your time' }
const workplaces = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' }

export function Reader({ id, job, started, onSave, onDismiss }) {
  const [full, setFull] = useState(null)
  const [error, setError] = useState('')
  const provider = useProvider()
  const { data: prefs } = useStore(preferences)
  const profile = prefs?.active
  const key = `fit:${id}:${profile}`
  const task = useTask(key)
  // The last words typed in the resume may not be saved yet.
  const saved = () => openDocument(profileOf(prefs)?.resume ?? '').flush()
  const load = () => {
    setError('')
    let current = true
    // With unsaved words no stored result can be trusted. The Resume page shows the save error.
    saved().then(() => true, () => false).then(async clean => {
      const data = await api(about('/api/jobs/' + id, profile))
      if (current) setFull(clean ? data : { ...data, resume: null })
    }).catch(err => current && setError(err.message))
    return () => { current = false }
  }
  // Read again after a check, because the resume may have changed while it ran.
  useEffect(() => { reading.set(id); return () => reading.set('') }, [id])
  useEffect(load, [id, profile, task.value])
  // Another window may have changed the resume.
  useEffect(() => { addEventListener('focus', load); return () => removeEventListener('focus', load) }, [id, profile])
  const role = job ?? full
  // Reading a posting can show that its role excludes India.
  const problem = error === 'Listing not found' ? 'This role is no longer stored. Choose another from the list.' : error
  const posting = useMemo(() => full && blocks(full.description), [full])
  const check = provider => run(key, provider, async provider => { await saved(); return api(about(`/api/jobs/${id}/assess`, profile), { provider }) })
  if (!role) return <div className="p-6 sm:p-8">{error
    ? <Problem retry={load}>{problem}</Problem>
    : <Loading label="Loading the role" className="h-20" rows={4}/>}</div>

  const pay = [role.payFit && payLabel(role.payFit), role.pay && payText(role.pay)].filter(Boolean).join(': ')
  const facts = [[MapPin, whereabouts(role.location) || 'Location not given'], [Laptop, workplaces[role.workplace]], [CalendarDays, role.date ? [...new Set(['Posted ' + day(role.date), age(role.date) === day(role.date) ? '' : age(role.date).toLowerCase()])].filter(Boolean).join(', ') : 'Date not given'], [Banknote, pay]].filter(([, text]) => text)
  const warnings = [role.status === 'closed' && 'This role is no longer on the job board.', role.status === 'unknown' && 'This role has not been confirmed in the last day. Open the original posting before you apply.',
    role.eligibility === 'uncertain' && 'Check that it accepts applicants in India.',
    full?.summaryOnly && 'This is only a summary. Jobseek could not read the full posting.'].filter(Boolean)
  const url = httpsUrl(role.url)
  return <article className="@container px-5 pt-6 pb-20 sm:px-10 rail:pt-9">
    <a href="#/jobs" className="link mb-5 inline-flex items-center gap-1.5 text-sm rail:hidden"><ArrowLeft size={16}/>All roles</a>
    <header>
      <div className="flex items-center gap-3"><Monogram name={companyName(role.company)} className="size-10"/><p className="text-lg font-medium">{companyName(role.company)}</p>
        {url && <a href={url} target="_blank" rel="noreferrer" className={buttonVariants({ variant: 'ghost', size: 'sm', className: 'ml-auto text-muted-foreground' })}><Out/>Original posting</a>}</div>
      <h2 className="mt-4 max-w-[34ch] text-2xl leading-tight font-semibold tracking-tight text-balance wrap-anywhere">{role.title}</h2>
      <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-muted-foreground tabular-nums">{facts.map(([Icon, text]) => <li key={text} className="flex items-center gap-1.5"><Icon size={16} className="shrink-0"/>{text}</li>)}</ul>
      {role.payFit?.about && <p className="mt-2 max-w-[68ch] text-sm text-muted-foreground">That is about {payText(role.payFit.about, true)}. Converted amounts are approximate, at European Central Bank rates of {ratesDate}.</p>}
      {warnings.length > 0 && <ul className="mt-4 grid max-w-[68ch] gap-1.5 rounded-lg bg-caution-wash px-4 py-3 text-caution">{warnings.map(text => <li key={text} className="flex gap-2"><TriangleAlert size={16} className="mt-0.5 shrink-0"/>{text}</li>)}</ul>}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        {started ? <a href={'#/applications/' + started.slug} className={buttonVariants({ size: 'lg' })}>Open your application<ArrowRight/></a>
          : <Button size="lg" onClick={() => navigate('applications/new/' + id)}>Tailor application<ArrowRight/></Button>}
        <Button variant="outline" size="icon-lg" aria-pressed={!!role.saved} aria-label={role.saved ? 'Saved' : 'Save'} title={role.saved ? 'Saved. Click to remove (s)' : 'Save for later (s)'} className="aria-pressed:text-primary" onClick={() => onSave(role)}>{role.saved ? <BookmarkCheck className="animate-keep"/> : <Bookmark/>}</Button>
        <Button variant="outline" size="icon-lg" aria-label="Dismiss" title="Dismiss (x)" onClick={() => onDismiss(role)}><X/></Button>
      </div>
      {error && <div className="mt-4"><Problem retry={load}>{problem}</Problem></div>}
    </header>

    <div className="mt-9 grid items-start gap-x-10 gap-y-9 @min-[760px]:grid-cols-[minmax(0,68ch)_minmax(240px,1fr)]">
      {job && <Card as="aside" aria-label="Why it ranks here" className="@min-[760px]:col-start-2 @min-[760px]:row-start-1">
        <CardHeader className="flex flex-wrap items-center justify-between gap-2 sm:px-5"><CardTitle as="h3" className="text-base">Why it ranks here</CardTitle><MatchBadge job={job} long/></CardHeader>
        <CardContent className="sm:px-5">
        <ul className="grid max-w-[60ch] gap-2.5">{job.reasons.map(reason => <li key={reason} className="flex gap-2"><Reason text={reason}/><span className="min-w-0">{sentence(reason)}</span></li>)}</ul>
        <details className="mt-4 text-sm"><summary className="text-muted-foreground">Score by part</summary>
        <table className="mt-2 w-full tabular-nums">
          <caption className="sr-only">Score by part</caption>
          <thead className="sr-only"><tr><th scope="col">Part</th><th scope="col">Points</th></tr></thead>
          <tbody>{parts.map(([key, label, most]) => <tr key={key} className="border-b last:border-0">
            <th scope="row" className="py-1.5 text-left font-normal">{label}</th>
            <td className="py-1.5 text-right">{Math.round(job.components[key])} <span className="text-muted-foreground">of {most}</span></td></tr>)}
          {job.components.pay && <tr><th scope="row" className="py-1.5 text-left font-normal">Pay</th><td className="py-1.5 text-right">−{-job.components.pay}</td></tr>}</tbody>
        </table></details>
        <p className="mt-4 text-sm text-muted-foreground empty:hidden"><ResumeInUse prefs={prefs}/></p>
        <div className="mt-5 border-t pt-4">
          <Button variant="outline" size="sm" className="w-full" disabled={task.running} onClick={() => check(provider)}><Sparkles/>Check my fit with {providers[provider]}</Button>
        </div></CardContent>
      </Card>}

      <div className="min-w-0 max-w-[68ch] @min-[760px]:col-start-1 @min-[760px]:row-start-1">
        {(task.running || task.error || task.value) && <Card as="section" aria-label="Your fit" className="mb-9"><CardContent>
          <TaskStatus task={task} doing="Checking your fit" start={check}/>
          {task.value && !task.running && !task.error && (!full ? <Loading label="Loading your fit" rows={1}/> : full.resume === task.value.resume ? <Fit fit={task.value}/>
            : <p role="status" className="text-muted-foreground">Your resume changed after the last check. Check again to see your fit.</p>)}
        </CardContent></Card>}
        <section aria-label="Posting" className="text-[0.9375rem] leading-[1.6] wrap-anywhere">
          {!posting ? !error && <div className="grid gap-3" aria-busy="true">{['w-1/3', 'w-full', 'w-11/12', 'w-full', 'w-2/3', 'w-full', 'w-5/6'].map((w, i) => <Skeleton key={i} className={'h-4 ' + w}/>)}</div>
            : posting.length ? <div className="animate-reveal"><Blocks posting={posting}/></div>
            : <p className="text-muted-foreground">The job board gave no description. Open the original posting to read it.</p>}
        </section>
      </div>
    </div>
  </article>
}

// Reasons that count against a role are marked, so the list can be skimmed.
function against(text) {
  const [, have, asked] = /^([\d.]+) years of work history for (\d+) years/.exec(text) ?? []
  const [, skills] = /^Matching skills: (.+)/.exec(text) ?? []
  return /^(Verify|No |Outside|Pay below|Converted pay|Other company type|Location unknown)/.test(text) || Number(have) < Number(asked) || !!skills && skills.split(', ').every(skill => skill.endsWith(' (skills list)'))
}
const Reason = ({ text }) => text === 'Company size unknown' ? <Info size={16} className="mt-0.5 shrink-0 text-muted-foreground"/> : against(text) ? <TriangleAlert size={16} className="mt-0.5 shrink-0 text-caution"/> : <Check size={16} className="mt-0.5 shrink-0 text-good"/>

// Every string is rendered as a text node.
export const Blocks = ({ posting }) => posting.map((block, i) => block.type === 'heading' ? <h3 key={i} className="mt-7 mb-2 text-lg font-semibold first:mt-0">{block.text}</h3>
  : block.type === 'list' ? <ul key={i} className="my-3 list-disc space-y-1.5 pl-5 marker:text-muted-foreground">{block.items.map((item, n) => <li key={n}>{item}</li>)}</ul>
  : <p key={i} className="my-3 first:mt-0">{block.text}</p>)

function Fit({ fit: { verdict, met, gaps, dealBreakers } }) {
  return <div role="status">
    <h3 className="text-lg font-semibold">{verdicts[verdict]}</h3>
    {dealBreakers.length > 0 && <><h4 className="mt-4 font-medium text-destructive">Deal-breakers</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5">{dealBreakers.map((text, i) => <li key={i}>{text}</li>)}</ul></>}
    <h4 className="mt-4 font-medium text-good">Requirements you meet</h4>
    {met.length ? <dl className="mt-1">{met.map(({ requirement, evidence }, i) => <div key={i} className="grid gap-x-6 gap-y-0.5 border-b py-2 last:border-0 sm:grid-cols-2">
      <dt>{requirement}</dt><dd className="text-muted-foreground">Your resume: “{evidence}”</dd></div>)}</dl>
      : <p className="mt-1 text-muted-foreground">No requirement could be matched to an exact line of your resume.</p>}
    {gaps.length > 0 && <><h4 className="mt-4 font-medium text-caution">Gaps</h4>
      <ul className="mt-1 list-disc space-y-1 pl-5">{gaps.map((text, i) => <li key={i}>{text}</li>)}</ul></>}
  </div>
}
