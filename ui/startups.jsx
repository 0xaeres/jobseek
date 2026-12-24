import { useState } from 'react'
import { Building2, Search } from 'lucide-react'
import { Badge } from './components/badge'
import { Button } from './components/button'
import { Card, CardContent } from './components/card'
import { Textarea } from './components/textarea'
import { Empty, ExternalLink, Loading, Offline, Problem, TaskStatus } from './parts'
import { about, api, leads, loadJobs, navigate, preferences, profileOf, providers, run, useProvider, useResource, useStore, useTask } from './state'
import { savedResume } from './profiles'
import { day } from './text'

// `profile` is the search profile on screen. A search belongs to the one it was started for.
export function Startups({ profile }) {
  const own = profileOf(useStore(preferences).data)
  const provider = useProvider()
  const task = useTask('startups:' + profile)
  const { data, error } = useResource(leads)
  const [request, setRequest] = useState(sessionStorage.request || '')
  const search = provider => run('startups:' + profile, provider, async provider => {
    await savedResume()
    const { roles, leads: found } = await api(about('/api/discover', profile), { provider, request: request.trim() })
    leads.put(found)
    await loadJobs()
    return { roles }
  })
  const roles = task.value?.roles ?? []
  return <div className="overflow-y-auto"><div className="grid gap-8 px-5 pt-2 pb-16 sm:px-6">
    <Card><CardContent><form onSubmit={e => { e.preventDefault(); search(provider) }} className="grid gap-4">
      <label className="grid gap-2 text-lg font-semibold">What kind of startup are you looking for?
        <Textarea rows={3} maxLength={500} value={request} onChange={e => { setRequest(e.target.value); sessionStorage.request = e.target.value }}
          placeholder="Small teams in Bengaluru building developer tools or AI infrastructure"/>
      </label>
      <p className="max-w-[68ch] text-sm text-muted-foreground">{providers[provider]} searches the web once, which takes about two minutes. It receives this request, this search profile’s preferences and the names of the skills in {own?.resume ? <>your “{own.name}” resume</> : 'your master resume'}. It does not receive your name or employers.</p>
      <Button type="submit" disabled={!profile || task.running} className="justify-self-start"><Search/>Search with {providers[provider]}</Button>
      <Offline>The search needs a connection.</Offline>
      <TaskStatus task={task} doing="Searching for startups" start={search}/>
    </form></CardContent></Card>
    {roles.length > 0 && <section>
      <h2 className="text-lg font-semibold">Related titles</h2>
      <p className="mt-1 text-sm text-muted-foreground">Companies use these names for similar work. Choose one to filter your roles.</p>
      <div className="mt-3 flex flex-wrap gap-2">{roles.map(role =>
        <Button key={role} variant="outline" size="sm" onClick={() => { sessionStorage.filter = role; navigate('jobs') }}>{role}</Button>)}</div>
    </section>}
    <section>
      <h2 className="text-lg font-semibold">Companies to check</h2>
      <p className="mt-1 max-w-[68ch] text-sm text-muted-foreground">These are not confirmed openings. Look at each careers page before you spend time on an application. Roles that could be confirmed are in the Roles list. All your search profiles share this list.</p>
      <div className="mt-4">
        {error && !data ? <Problem retry={leads.load}>{error}</Problem>
          : !data ? <Loading label="Loading companies" rows={3} className="h-24"/>
          : data.length === 0 ? <Empty icon={Building2} title="No companies yet">Describe what you want above and run a search.</Empty>
          : <ul className="cols">{data.map(lead => <Card as="li" key={lead.name} className="p-5 wrap-anywhere wide:not-only:col-span-6">
            <div className="flex flex-wrap items-center gap-2"><h3 className="mr-auto text-base font-semibold">{lead.name}</h3>{lead.funding && <Badge>{lead.funding.round} announced {day(lead.funding.date)}</Badge>}</div>
            <p className="mt-2 max-w-[68ch]">{lead.reason}</p>
            <p className="mt-2 text-sm text-caution">Unconfirmed: {lead.why[0].toLowerCase() + lead.why.slice(1)}.</p>
            <p className="mt-4 flex flex-wrap gap-x-5 gap-y-1 text-sm"><ExternalLink href={lead.careersUrl} className="font-medium">Careers page</ExternalLink><ExternalLink href={lead.website}>Website</ExternalLink><ExternalLink href={lead.source}>Source</ExternalLink>{lead.funding && <ExternalLink href={lead.funding.source}>Funding source</ExternalLink>}</p>
          </Card>)}</ul>}
      </div>
    </section>
  </div></div>
}
