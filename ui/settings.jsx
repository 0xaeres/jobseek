import { useState } from 'react'
import { X } from 'lucide-react'
import { Button } from './components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/card'
import { Input } from './components/input'
import { Select } from './components/select'
import { openGmailSettings } from './connection'
import { Choice, Loading, Page, Problem } from './parts'
import { Check, PreferencesForm } from './preferences'
import { DeleteProfile, ProfileResume } from './profiles'
import { gmail, preferences, providers, savePreferences, setHourly, setProvider, useHourly, useProvider, useResource } from './state'
import { companyName, count } from './text'

const sources = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }

function Section({ title, help, className, children }) {
  return <Card as="section" aria-label={title} className={className}><CardHeader><CardTitle>{title}</CardTitle><CardDescription className="wrap-anywhere">{help}</CardDescription></CardHeader><CardContent>{children}</CardContent></Card>
}

export function Settings() {
  const { data: prefs, error } = useResource(preferences)
  const waiting = error ? <Problem retry={preferences.load}>{error}</Problem> : <Loading label="Loading preferences" rows={4}/>
  return <Page title="Settings"><div className="cols items-start"><div className="grid gap-4 xl:col-span-7 wide:col-span-5">
    <Section title="Assistant" help="Used for tailoring, letters, fit checks, startup search and next steps. It uses your own login.">
      <Choice label="Assistant" options={providers} value={useProvider()} onChange={setProvider}/></Section>
    <Section title="Search profile" help={prefs ? <>These settings belong to “{prefs.name}” and decide which roles it lists and how they are ranked.{prefs.profiles.length > 1 && ' To edit another profile, open it in Jobs first.'}</> : 'These decide which roles are listed and how they are ranked.'}>
      {prefs ? <><PreferencesForm key={prefs.active} prefs={prefs} full/><ProfileResume key={'resume-' + prefs.active} prefs={prefs}/><DeleteProfile prefs={prefs}/></> : waiting}</Section>
    </div><div className="grid gap-4 xl:col-span-5 wide:contents">
    <Section className="wide:col-span-4" title="Job boards" help="Public company boards that Jobseek reads for roles. All your search profiles share this list.">{prefs ? <Boards boards={prefs.boards}/> : waiting}</Section>
    <div className="grid gap-4 wide:col-span-3"><Section title="Automatic refresh" help="Off unless you turn it on.">
      <Check role="switch" checked={useHourly()} onChange={e => setHourly(e.target.checked)}>Look for new roles every hour while Jobseek is open</Check>
      <p className="mt-1 text-sm text-muted-foreground">New roles wait behind a button in Jobs, so the list never moves by itself.</p></Section>
    <Section title="Gmail" help="Optional. Sends an application email with the PDF attached after you review it."><Gmail/></Section></div>
  </div></div></Page>
}

function Boards({ boards }) {
  const [source, setSource] = useState('greenhouse')
  const [name, setName] = useState('')
  const [state, setState] = useState({})
  async function save(next, text) {
    setState({ busy: true })
    try { await savePreferences({ boards: next }); setState({ text }); return true }
    catch (error) { setState({ error: error.message === 'Invalid job board name' ? 'Use the short name from the board’s address, such as stripe.' : error.message }) }
  }
  async function add(event) {
    event.preventDefault()
    const board = source + ':' + name.trim()
    if (boards.includes(board)) return setState({ error: 'That board is already in the list.' })
    if (await save([...boards, board], `${companyName(name.trim())} added. Its roles are being read.`)) setName('')
  }
  return <div className="grid gap-4">
    <form onSubmit={add} className="flex flex-wrap items-end gap-2">
      <Select aria-label="Job board service" value={source} onChange={e => setSource(e.target.value)} className="w-32">
        {Object.entries(sources).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</Select>
      <Input aria-label="Board name" placeholder="Name in the board’s address" required maxLength={60} value={name} onChange={e => setName(e.target.value)} className="w-auto min-w-48 flex-1"/>
      <Button type="submit" variant="outline" disabled={state.busy}>Add board</Button>
    </form>
    {state.error ? <Problem>{state.error}</Problem> : <p role="status" className="text-sm text-muted-foreground">{state.text ?? count(boards.length, 'board') + '.'}</p>}
    <ul className="flex flex-wrap gap-2">{boards.map(board => {
      const [service, slug] = board.split(':')
      return <li key={board} className="flex h-9 max-w-full items-center gap-1 rounded-full bg-raised pr-1 pl-3.5 text-sm">
        <span className="min-w-0 flex-1 truncate">{companyName(slug)} <span className="text-muted-foreground">{sources[service]}</span></span>
        <Button variant="ghost" size="icon-xs" className="rounded-full" disabled={state.busy || boards.length === 1} aria-label={`Remove ${companyName(slug)}`} title={`Remove ${companyName(slug)}`}
          onClick={() => save(boards.filter(b => b !== board), `${companyName(slug)} removed.`)}><X/></Button></li>
    })}</ul>
  </div>
}

function Gmail() {
  const { data, error } = useResource(gmail)
  if (error) return <Problem retry={gmail.load}>{error}</Problem>
  return <div className="flex min-h-8 flex-wrap items-center gap-3">
    <p>{!data ? 'Checking the connection.' : data.email ? `Connected as ${data.email}.` : 'Not connected. You can still open drafts in Gmail.'}</p>
    <Button variant="outline" onClick={openGmailSettings}>{data?.email ? 'Manage connection' : 'Connect Gmail'}</Button>
  </div>
}
