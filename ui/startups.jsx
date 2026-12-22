import { useState } from 'react'
import { Button } from './components/button'
import { ExternalLink, Loading, Offline, Problem, TaskStatus } from './parts'
import { api, leads, loadJobs, navigate, providers, run, useProvider, useResource, useTask } from './state'
import { day } from './text'

export function Startups() {
  const provider = useProvider()
  const task = useTask('startups')
  const { data, error } = useResource(leads)
  const [request, setRequest] = useState(sessionStorage.request || '')
  const search = provider => run('startups', provider, async provider => {
    const { roles, leads: found } = await api('/api/discover', { provider, request: request.trim() })
    leads.put(found)
    await loadJobs()
    return { roles }
  })
  const roles = task.value?.roles ?? []
  return <div className="overflow-y-auto"><div className="mx-auto grid max-w-[760px] gap-8 px-5 py-7 sm:px-8">
    <form onSubmit={e => { e.preventDefault(); search(provider) }} className="grid gap-3">
      <label className="grid gap-1.5 font-medium">What kind of startup are you looking for?
        <textarea rows={3} maxLength={500} value={request} onChange={e => { setRequest(e.target.value); sessionStorage.request = e.target.value }}
          placeholder="Small teams in Bengaluru building developer tools or AI infrastructure"
          className="w-full resize-y rounded-md border border-input bg-card px-2.5 py-2 text-base font-normal"/>
      </label>
      <p className="max-w-[68ch] text-sm text-muted-foreground">{providers[provider]} searches the web once, which takes about two minutes. It receives this request, your preferences and the names of your skills. It does not receive your name or employers.</p>
      <Button type="submit" disabled={task.running} className="justify-self-start">Search with {providers[provider]}</Button>
      <Offline>The search needs a connection.</Offline>
      <TaskStatus task={task} doing="Searching for startups" start={search}/>
    </form>
    {roles.length > 0 && <section>
      <h2 className="text-lg font-semibold">Related titles</h2>
      <p className="mt-1 text-sm text-muted-foreground">Companies use these names for similar work. Choose one to filter your roles.</p>
      <div className="mt-3 flex flex-wrap gap-2">{roles.map(role =>
        <Button key={role} variant="outline" size="sm" onClick={() => { sessionStorage.filter = role; navigate('jobs') }}>{role}</Button>)}</div>
    </section>}
    <section>
      <h2 className="text-lg font-semibold">Companies to check</h2>
      <p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">These are not confirmed openings. Look at each careers page before you spend time on an application. Roles that could be confirmed are in the Roles list.</p>
      <div className="mt-4">
        {error && !data ? <Problem retry={leads.load}>{error}</Problem>
          : !data ? <Loading label="Loading companies" rows={3} className="h-24"/>
          : data.length === 0 ? <p className="border-t py-6 text-muted-foreground">No companies yet. Describe what you want above and run a search.</p>
          : <ul>{data.map(lead => <li key={lead.name} className="border-t py-4 wrap-anywhere">
            <h3 className="text-base font-semibold">{lead.name}</h3>
            <p className="mt-1 max-w-[68ch]">{lead.reason} <ExternalLink href={lead.source}>Source</ExternalLink></p>
            {lead.funding && <p className="mt-1">{lead.funding.round} announced {day(lead.funding.date)}. <ExternalLink href={lead.funding.source}>Funding source</ExternalLink></p>}
            <p className="mt-1 text-caution">Unconfirmed: {lead.why[0].toLowerCase() + lead.why.slice(1)}.</p>
            <p className="mt-2 flex flex-wrap gap-4"><ExternalLink href={lead.careersUrl}>Careers page</ExternalLink><ExternalLink href={lead.website}>Website</ExternalLink></p>
          </li>)}</ul>}
      </div>
    </section>
  </div></div>
}
