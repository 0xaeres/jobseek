import { ArrowLeft, Bookmark, BookmarkCheck, X } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { Button } from './components/button'
import { ExternalLink, Loading, Problem, Skeleton, TaskStatus } from './parts'
import { blocks } from './posting'
import { api, navigate, providers, run, useProvider, useTask } from './state'
import { age, companyName, day, sentence, whereabouts } from './text'

const bands = { strong: 'Strong match', possible: 'Possible match', stretch: 'Stretch' }
const parts = [['role', 'Role', 30], ['skills', 'Skills', 25], ['experience', 'Experience', 15], ['geography', 'Location', 12], ['employer', 'Employer', 10], ['freshness', 'Freshness', 8]]
const verdicts = { apply: 'Worth applying', stretch: 'A stretch, but possible', skip: 'Probably not worth your time' }
const workplaces = { remote: 'Remote', hybrid: 'Hybrid', onsite: 'On-site' }

export function Reader({ id, job, onSave, onDismiss }) {
  const [full, setFull] = useState(null)
  const [error, setError] = useState('')
  const provider = useProvider()
  const task = useTask('fit:' + id)
  const load = () => {
    setError('')
    let current = true
    api('/api/jobs/' + id).then(data => current && setFull(data), err => current && setError(err.message))
    return () => { current = false }
  }
  useEffect(load, [id])
  const role = job ?? full
  const posting = useMemo(() => full && blocks(full.description), [full])
  const check = provider => run('fit:' + id, provider, provider => api(`/api/jobs/${id}/assess`, { provider }))
  if (!role) return <div className="p-6 sm:p-8">{error
    ? <Problem retry={load}>{error === 'Listing not found' ? 'This role is no longer stored. Choose another from the list.' : error}</Problem>
    : <Loading label="Loading the role" className="h-20" rows={4}/>}</div>

  const facts = [whereabouts(role.location) || 'Location not given', workplaces[role.workplace], role.date ? `Posted ${day(role.date)}, ${age(role.date).toLowerCase()}` : 'Date not given'].filter(Boolean)
  return <article className="@container px-5 pt-5 pb-16 sm:px-8 rail:pt-7">
    <a href="#/jobs" className="link mb-4 inline-flex items-center gap-1.5 text-sm rail:hidden"><ArrowLeft size={16}/>All roles</a>
    <header>
      <h2 className="max-w-[34ch] text-2xl leading-tight font-semibold tracking-tight text-balance wrap-anywhere">{role.title}</h2>
      <p className="mt-1.5 text-lg">{companyName(role.company)}</p>
      <p className="mt-1 text-muted-foreground tabular-nums">{facts.slice(0, -1).join(' · ')} · <span className="whitespace-nowrap">{facts.at(-1)} · <ExternalLink href={role.url}>Original posting</ExternalLink></span></p>
      {role.status === 'closed' && <p className="mt-2 text-caution">This role is no longer on the job board.</p>}
      {role.status === 'unknown' && <p className="mt-2 text-caution">This role has not been confirmed in the last day. Open the original posting before you apply.</p>}
      {role.eligibility === 'uncertain' && <p className="mt-2 text-caution">Check that it accepts applicants in India.</p>}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <Button onClick={() => navigate('applications/new/' + id)}>Tailor application</Button>
        <Button variant="outline" aria-pressed={!!role.saved} onClick={() => onSave(role)}>{role.saved ? <BookmarkCheck/> : <Bookmark/>}{role.saved ? 'Saved' : 'Save'}</Button>
        <Button variant="outline" onClick={() => onDismiss(role)}><X/>Dismiss</Button>
        <Button variant="outline" disabled={task.running} onClick={() => check(provider)}>Check my fit with {providers[provider]}</Button>
      </div>
      {error && <div className="mt-4"><Problem retry={load}>{error}</Problem></div>}
    </header>

    <div className="mt-8 grid gap-x-10 gap-y-8 @min-[760px]:grid-cols-[minmax(0,68ch)_minmax(190px,1fr)]">
      {job && <aside aria-label="Why it ranks here" className="@min-[760px]:col-start-2 @min-[760px]:row-span-2 @min-[760px]:row-start-1">
        <h3 className="text-base font-semibold">Why it ranks here</h3>
        <p className="mt-1 text-lg tabular-nums">{bands[job.band]}, {job.score} of 100</p>
        <ul className="mt-3 grid max-w-[60ch] gap-2 text-base">{job.reasons.map(reason => <li key={reason}>{sentence(reason)}</li>)}</ul>
        <details className="score mt-3 @min-[760px]:mt-5"><summary className="text-sm @min-[760px]:hidden">Score by part</summary>
        <table className="w-full max-w-[320px] text-sm tabular-nums">
          <caption className="sr-only">Score by part</caption>
          <thead><tr className="border-b text-left text-muted-foreground"><th scope="col" className="py-1 font-normal">Part</th><th scope="col" className="py-1 text-right font-normal">Points</th></tr></thead>
          <tbody>{parts.map(([key, label, most]) => <tr key={key} className="border-b last:border-0">
            <th scope="row" className="py-1 text-left font-normal">{label}</th>
            <td className="py-1 text-right">{Math.round(job.components[key])} <span className="text-muted-foreground">of {most}</span></td></tr>)}</tbody>
        </table></details>
      </aside>}

      <div className="min-w-0 max-w-[68ch] @min-[760px]:col-start-1">
        {(task.running || task.error || task.value) && <section aria-label="Your fit" className="mb-8 border-b pb-8">
          <TaskStatus task={task} doing="Checking your fit" start={check}/>
          {task.value && !task.running && !task.error && <Fit fit={task.value}/>}
        </section>}
        <section aria-label="Posting" className="text-[0.9375rem] leading-[1.6] wrap-anywhere">
          {!posting ? !error && <div className="grid gap-3" aria-busy="true">{['w-1/3', 'w-full', 'w-11/12', 'w-full', 'w-2/3', 'w-full', 'w-5/6'].map((w, i) => <Skeleton key={i} className={'h-4 ' + w}/>)}</div>
            : posting.length ? <Blocks posting={posting}/>
            : <p className="text-muted-foreground">The job board gave no description. Open the original posting to read it.</p>}
        </section>
      </div>
    </div>
  </article>
}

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
