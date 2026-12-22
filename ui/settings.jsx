import { useEffect, useState } from 'react'
import { X } from 'lucide-react'
import { Button } from './components/button'
import { Input } from './components/input'
import { Select } from './components/select'
import { Loading, Page, Problem } from './parts'
import { PreferencesForm } from './preferences'
import { gmail, preferences, providers, savePreferences, setProvider, setTheme, useProvider, useResource, useTheme } from './state'
import { companyName, count } from './text'

const sources = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }

function Section({ title, help, children }) {
  return <section className="grid gap-x-10 gap-y-4 border-t py-7 md:grid-cols-[220px_minmax(0,1fr)]">
    <div><h2 className="text-base font-semibold">{title}</h2><p className="mt-1 text-sm text-muted-foreground">{help}</p></div>
    <div className="min-w-0">{children}</div>
  </section>
}

function Choice({ label, options, value, onChange }) {
  return <fieldset><legend className="sr-only">{label}</legend><div className="flex flex-wrap gap-2">{Object.entries(options).map(([key, text]) =>
    <label key={key} className="flex h-8 items-center gap-2 rounded-md border border-input bg-card px-2.5 text-sm transition-colors hover:bg-rail has-checked:border-primary has-checked:bg-wash">
      <input type="radio" name={label} checked={value === key} onChange={() => onChange(key)}/>{text}</label>)}</div></fieldset>
}

export function Settings() {
  const { data: prefs, error } = useResource(preferences)
  const waiting = error ? <Problem retry={preferences.load}>{error}</Problem> : <Loading label="Loading preferences" rows={4}/>
  return <Page title="Settings">
    <Section title="Appearance" help="The resume always prints on white.">
      <Choice label="Appearance" options={{ system: 'Match system', light: 'Light', dark: 'Dark' }} value={useTheme()} onChange={setTheme}/></Section>
    <Section title="Assistant" help="Used for tailoring, letters, fit checks, startup search and next steps. It uses your own login.">
      <Choice label="Assistant" options={providers} value={useProvider()} onChange={setProvider}/></Section>
    <Section title="Search preferences" help="These decide which roles are kept and how they are ranked.">
      {prefs ? <PreferencesForm prefs={prefs} full/> : waiting}</Section>
    <Section title="Job boards" help="Public company boards that Jobseek reads for roles.">{prefs ? <Boards boards={prefs.boards}/> : waiting}</Section>
    <Section title="Gmail" help="Optional. Sends an application email with the PDF attached after you review it."><Gmail/></Section>
  </Page>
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
    <ul className="grid gap-x-8 sm:grid-cols-2">{boards.map(board => {
      const [service, slug] = board.split(':')
      return <li key={board} className="flex h-9 items-center gap-2 border-b text-sm">
        <span className="min-w-0 flex-1 truncate">{companyName(slug)} <span className="text-muted-foreground">{sources[service]}</span></span>
        <Button variant="ghost" size="icon-sm" disabled={state.busy || boards.length === 1} aria-label={`Remove ${companyName(slug)}`} title={`Remove ${companyName(slug)}`}
          onClick={() => save(boards.filter(b => b !== board), `${companyName(slug)} removed.`)}><X/></Button></li>
    })}</ul>
  </div>
}

function Gmail() {
  const { data, error } = useResource(gmail)
  useEffect(() => {
    const dialog = document.getElementById('gmail-setup')
    dialog.addEventListener('close', gmail.load)
    return () => dialog.removeEventListener('close', gmail.load)
  }, [])
  if (error) return <Problem retry={gmail.load}>{error}</Problem>
  return <div className="flex min-h-8 flex-wrap items-center gap-3">
    <p>{!data ? 'Checking the connection.' : data.email ? `Connected as ${data.email}.` : 'Not connected. You can still open drafts in Gmail.'}</p>
    <Button variant="outline" onClick={() => document.getElementById('gmail-settings').click()}>{data?.email ? 'Manage connection' : 'Connect Gmail'}</Button>
  </div>
}
