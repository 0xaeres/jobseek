import { useEffect, useState } from 'react'
import { ChartNoAxesColumn } from 'lucide-react'
import { Badge } from './components/badge'
import { Card } from './components/card'
import { Button, buttonVariants } from './components/button'
import { Empty, Loading, Page, Problem, TaskStatus } from './parts'
import { ResumeInUse, savedResume, Switcher } from './profiles'
import { about, api, insights, preferences, providers, run, useProvider, useResource, useStore, useTask } from './state'
import { companyName, count, day } from './text'

const groups = [
  ['check wording', 'Related work, different words', 'Your resume has a related line. If you did this work, say so in the words employers use.'],
  ['add evidence', 'You list it without proof', 'Name the work or project where you used it.'],
  ['learn or build', 'Worth learning next', 'Nothing in your resume points to these yet.']
]

export function Insights() {
  const { data: prefs, error: unread } = useResource(preferences)
  const profile = prefs?.active
  const { data, error = !prefs && unread } = useStore(insights)
  useEffect(() => { if (profile) savedResume().then(insights.load) }, [profile])
  // Chosen skills and a plan belong to the profile whose roles they came from.
  const [picked, setPicked] = useState({})
  const chosen = picked[profile] ?? []
  const setChosen = skills => setPicked({ ...picked, [profile]: skills })
  const provider = useProvider()
  const task = useTask('plan:' + profile)
  const plan = provider => run('plan:' + profile, provider, provider => api(about('/api/insights', profile), { provider, skills: chosen }))
  if (!data) return <Page title="Skill insights" actions={<Switcher/>}>{error ? <Problem retry={prefs ? insights.load : preferences.load}>{error}</Problem> : <Loading label="Loading skill insights" className="h-16"/>}</Page>
  const { enough, sample } = data
  // One or two employers are not a pattern worth acting on.
  const skills = data.skills.filter(s => s.companies >= 3)
  if (!enough) {
    const missing = [Math.max(0, 20 - sample.roles) && count(20 - sample.roles, 'more matching role'),
      Math.max(0, 5 - sample.companies) && count(5 - sample.companies, 'more company', 'more companies')].filter(Boolean)
    return <Page title="Skill insights" actions={<Switcher/>}><Empty icon={ChartNoAxesColumn} title="Not enough roles to compare yet" action={<a href="#/jobs" className={buttonVariants()}>Find more roles in Jobs</a>}>
      Jobseek needs {missing.join(' from ')} before it can say what the market asks for. It has {count(sample.roles, 'role')} from {count(sample.companies, 'company', 'companies')} now.</Empty></Page>
  }
  const shown = skills.filter(s => s.support === 'shown')
  const toggle = skill => setChosen(chosen.includes(skill) ? chosen.filter(s => s !== skill) : [...chosen, skill])
  return <Page title="Skill insights" actions={<Switcher/>} help={<>Choose up to three gaps to close, then plan how. Based on {count(sample.roles, 'role')} at {count(sample.companies, 'company', 'companies')}{sample.date && `, last read ${day(sample.date)}`}. Each company counts equally. <ResumeInUse prefs={prefs}/></>}>
    {error && <div className="mb-6"><Problem retry={insights.load}>{error}</Problem></div>}
    <div className="cols items-start gap-y-10">
      {groups.map(([kind, title, help]) => <Group key={kind} title={title} help={help} skills={skills.filter(s => s.suggestion === kind)} chosen={chosen} toggle={toggle}/>)}
      {shown.length > 0 && <details className="wide:col-span-6"><summary className="text-lg font-semibold">Already shown in your resume <span className="font-normal text-muted-foreground tabular-nums">{shown.length}</span></summary>
        <Card as="ul" className="mt-4 divide-y">{shown.map(skill => <Skill key={skill.skill} skill={skill}/>)}</Card></details>}
      {(chosen.length > 0 || task.running || task.value || task.error) && <section aria-label="Next steps" className="sticky bottom-0 z-10 glass-float animate-reveal rounded-t-xl border-b-0 px-5 py-4 max-h-[60vh] overflow-y-auto">
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled={!chosen.length || task.running} onClick={() => plan(provider)}>Plan next steps with {providers[provider]}</Button>
          <p role="status" className="text-sm text-muted-foreground">{chosen.length} of 3 chosen</p>
        </div>
        <div className="mt-3 empty:hidden"><TaskStatus task={task} doing="Planning next steps" start={plan}/>
          {task.value && !task.running && <ol className="grid gap-3">{task.value.steps.map((step, i) => <li key={i} className="max-w-[68ch]"><h3 className="font-semibold">{capital(step.gap)}, using {step.project}</h3><p>{step.step}</p></li>)}</ol>}
        </div>
      </section>}
    </div>
  </Page>
}

function Group({ title, help, skills, chosen, toggle }) {
  const [all, setAll] = useState(false)
  return <section className="wide:col-span-6">
    <h2 className="flex items-center gap-2 text-lg font-semibold">{title}</h2>
    <p className="mt-1 text-muted-foreground">{skills.length ? help : 'Nothing here right now.'}</p>
    {skills.length > 0 && <Card as="ul" className="mt-4 divide-y">{(all ? skills : skills.slice(0, 6)).map(skill => <Skill key={skill.skill} skill={skill} chosen={chosen} toggle={toggle}/>)}</Card>}
    {skills.length > 6 && <Button variant="ghost" className="mt-2 -ml-2.5" aria-expanded={all} onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${skills.length}`}</Button>}
  </section>
}

const capital = text => text[0].toUpperCase() + text.slice(1)

function Skill({ skill: { skill, share, companies, related, evidence, support, examples }, chosen, toggle }) {
  const checked = chosen?.includes(skill)
  return <li className="grid gap-x-6 gap-y-3 px-5 py-4 transition-colors has-[label_input:checked]:lit first:rounded-t-xl last:rounded-b-xl md:grid-cols-[minmax(0,1fr)_auto]">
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
    <p className="flex flex-wrap items-center gap-2 self-start text-sm text-muted-foreground tabular-nums"><Badge variant={share >= 50 ? 'default' : 'secondary'}>{share}% of roles</Badge>{count(companies, 'company', 'companies')}</p>
  </li>
}
