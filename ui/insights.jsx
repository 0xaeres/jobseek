import { useState } from 'react'
import { Button, buttonVariants } from './components/button'
import { Loading, Page, Problem, TaskStatus } from './parts'
import { api, insights, providers, run, useProvider, useResource, useTask } from './state'
import { companyName, count, day } from './text'

const groups = [
  ['check wording', 'Related work, different words', 'Your resume has a related line. If you did this work, say so in the words employers use.'],
  ['add evidence', 'You list it without proof', 'Name the work or project where you used it.'],
  ['learn or build', 'Worth learning next', 'Nothing in your resume points to these yet.']
]

export function Insights() {
  const { data, error } = useResource(insights)
  const [chosen, setChosen] = useState([])
  const provider = useProvider()
  const task = useTask('plan')
  const plan = provider => run('plan', provider, provider => api('/api/insights', { provider, skills: chosen }))
  if (!data) return <Page title="Skill insights">{error ? <Problem retry={insights.load}>{error}</Problem> : <Loading label="Loading skill insights" className="h-16"/>}</Page>
  const { enough, sample } = data
  // One or two employers are not a pattern worth acting on.
  const skills = data.skills.filter(s => s.companies >= 3)
  if (!enough) {
    const missing = [Math.max(0, 20 - sample.roles) && count(20 - sample.roles, 'more matching role'),
      Math.max(0, 5 - sample.companies) && count(5 - sample.companies, 'more company', 'more companies')].filter(Boolean)
    return <Page title="Skill insights"><div className="max-w-[60ch]">
      <h2 className="text-lg font-semibold">Not enough roles to compare yet</h2>
      <p className="mt-2 text-muted-foreground">Jobseek needs {missing.join(' from ')} before it can say what the market asks for. It has {count(sample.roles, 'role')} from {count(sample.companies, 'company', 'companies')} now.</p>
      <a href="#/jobs" className={buttonVariants({ className: 'mt-4' })}>Find more roles in Jobs</a>
    </div></Page>
  }
  const shown = skills.filter(s => s.support === 'shown')
  const toggle = skill => setChosen(chosen.includes(skill) ? chosen.filter(s => s !== skill) : [...chosen, skill])
  return <Page title="Skill insights">
    <p className="-mt-4 mb-8 text-muted-foreground tabular-nums">Based on {count(sample.roles, 'role')} at {count(sample.companies, 'company', 'companies')}{sample.date && `, last read ${day(sample.date)}`}. Each company counts equally, so one large employer cannot dominate.</p>
    {error && <div className="mb-6"><Problem retry={insights.load}>{error}</Problem></div>}
    <div className="grid gap-10">
      {groups.map(([kind, title, help]) => <Group key={kind} title={title} help={help} skills={skills.filter(s => s.suggestion === kind)} chosen={chosen} toggle={toggle}/>)}
      {shown.length > 0 && <details><summary className="text-lg font-semibold">Already shown in your resume <span className="font-normal text-muted-foreground tabular-nums">{shown.length}</span></summary>
        <ul className="mt-3">{shown.map(skill => <Skill key={skill.skill} skill={skill}/>)}</ul></details>}
      <section aria-label="Next steps" className="sticky bottom-0 -mx-2 max-h-[60vh] overflow-y-auto border-t bg-background px-2 py-4">
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!chosen.length || task.running} onClick={() => plan(provider)}>Plan next steps with {providers[provider]}</Button>
          <p role="status" className="text-sm text-muted-foreground">{chosen.length ? `${chosen.length} of 3 chosen` : 'Choose up to three skills above.'}</p>
        </div>
        <div className="mt-3 empty:hidden"><TaskStatus task={task} doing="Planning next steps" start={plan}/>
          {task.value && !task.running && <ol className="grid gap-3">{task.value.steps.map((step, i) => <li key={i} className="max-w-[68ch]"><h3 className="font-semibold">{capital(step.gap)}, using {step.project}</h3><p>{step.step}</p></li>)}</ol>}
        </div>
      </section>
    </div>
  </Page>
}

function Group({ title, help, skills, chosen, toggle }) {
  const [all, setAll] = useState(false)
  return <section>
    <h2 className="text-lg font-semibold">{title}</h2>
    <p className="mt-0.5 text-muted-foreground">{skills.length ? help : 'Nothing here right now.'}</p>
    {skills.length > 0 && <ul className="mt-3">{(all ? skills : skills.slice(0, 6)).map(skill => <Skill key={skill.skill} skill={skill} chosen={chosen} toggle={toggle}/>)}</ul>}
    {skills.length > 6 && <Button variant="ghost" className="mt-2 -ml-2.5" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${skills.length}`}</Button>}
  </section>
}

const capital = text => text[0].toUpperCase() + text.slice(1)

function Skill({ skill: { skill, share, companies, related, evidence, support, examples }, chosen, toggle }) {
  const checked = chosen?.includes(skill)
  return <li className="grid gap-x-6 gap-y-2 border-t py-3.5 md:grid-cols-[minmax(0,1fr)_240px]">
    <div className="min-w-0 wrap-anywhere">
      {toggle ? <label className="flex items-center gap-2.5 text-base font-medium">
        <input type="checkbox" className="size-4 disabled:cursor-not-allowed" checked={checked} disabled={!checked && chosen.length === 3} onChange={() => toggle(skill)}/>{capital(skill)}</label>
        : <h3 className="text-base font-medium">{capital(skill)}</h3>}
      {evidence && support !== 'listed' && <p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">Your resume{related && ` mentions ${related}`}: “{evidence}”</p>}
      {support === 'listed' && <p className="mt-1 text-sm text-muted-foreground">Your skills list says “{evidence}”.</p>}
      <details className="mt-1 text-sm"><summary className="w-fit text-muted-foreground">{count(examples.length, 'example posting')}</summary>
        <ul className="mt-1.5 grid gap-1">{examples.map(job => <li key={job.id}><a className="link" href={'#/jobs/' + job.id}>{job.title}, {companyName(job.company)}</a>{!job.required && ' (optional there)'}</li>)}</ul>
      </details>
    </div>
    <div className="text-sm tabular-nums">
      <p><span className="font-semibold">{share}%</span> of roles, {count(companies, 'company', 'companies')}</p>
      <div aria-hidden="true" className="mt-1.5 h-1 rounded-full bg-muted"><div className="h-full rounded-full bg-muted-foreground" style={{ width: share + '%' }}/></div>
    </div>
  </li>
}
