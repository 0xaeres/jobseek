import { useId, useState } from 'react'
import { X } from 'lucide-react'
import { ABOUT_MAX } from '../lib/profiles.js'
import { Button } from './components/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './components/card'
import { Input } from './components/input'
import { Select } from './components/select'
import { Textarea } from './components/textarea'
import { openGmailSettings } from './connection'
import { Choice, Loading, Page, Problem } from './parts'
import { Check, PreferencesForm } from './preferences'
import { DeleteProfile, ProfileResume } from './profiles'
import { createStore, gmail, preferences, providers, savePreferences, setHourly, setProvider, unsaved, useHourly, useProvider, useResource, useStore } from './state'
import { companyName, count } from './text'

const sources = { greenhouse: 'Greenhouse', lever: 'Lever', ashby: 'Ashby' }

function Section({ title, help, className, children }) {
  return <Card as="section" aria-label={title} className={className}><CardHeader><CardTitle>{title}</CardTitle><CardDescription className="wrap-anywhere">{help}</CardDescription></CardHeader><CardContent>{children}</CardContent></Card>
}

export function Settings() {
  const { data: prefs, error } = useResource(preferences)
  const waiting = error ? <Problem retry={preferences.load}>{error}</Problem> : <Loading label="Loading preferences" rows={4}/>
  return <Page title="Settings"><div className="cols">
    <Section className="lg:col-span-6" title="Assistant" help="Used for tailoring, letters, fit checks, startup search and next steps. It uses your own login.">
      <Choice label="Assistant" options={providers} value={useProvider()} onChange={setProvider}/></Section>
    <Section className="lg:col-span-6" title="Gmail" help="Optional. Sends an application email with the PDF attached after you review it."><Gmail/></Section>
    <Section title="About me" help="It is kept on this computer and sent to Claude Code or Codex only when the assistant drafts, revises or checks a letter or email, including the resume edits of an application. A review of your master or profile resume does not send it.">
      {prefs ? <About saved={prefs.aboutMe ?? ''}/> : waiting}</Section>
    <Section title="Search profile" help={prefs ? <>These settings belong to “{prefs.name}” and decide which roles it lists and how they are ranked.{prefs.profiles.length > 1 && ' To edit another profile, open it in Jobs first.'}</> : 'These decide which roles are listed and how they are ranked.'}>
      {prefs ? <><PreferencesForm key={prefs.active} prefs={prefs} full/><ProfileResume key={'resume-' + prefs.active} prefs={prefs}/><DeleteProfile prefs={prefs}/></> : waiting}</Section>
    <Section title="Job boards" help="Public company boards that Jobseek reads for roles. All your search profiles share this list.">
      {prefs ? <Boards boards={prefs.boards}/> : waiting}
      <section aria-label="Automatic refresh" className="mt-6 border-t pt-5"><h3 className="mb-2 font-semibold">Automatic refresh</h3>
        <Check role="switch" checked={useHourly()} onChange={e => setHourly(e.target.checked)}>Look for new roles every hour while Jobseek is open</Check>
        <p className="mt-1 text-sm text-muted-foreground">Off unless you turn it on. New roles wait behind a button in Jobs, so the list never moves by itself.</p></section></Section>
  </div></Page>
}

const prompts = ['What do you work on even when nobody asks?', 'Which project did you enjoy most, and why?',
  'What do you want to learn or do more of?', 'Who do you like building for?']

// The note while it is typed. It outlives the view, so leaving Settings loses nothing. Without `text` the field shows the saved note.
const draft = createStore({})
const change = changes => draft.set({ ...draft.get(), ...changes })
const differs = (text, saved) => text !== undefined && text.trim() !== saved
unsaved.add(() => differs(draft.get().text, preferences.get().data?.aboutMe ?? ''))

async function saveNote() {
  const { text: sent, busy } = draft.get()
  if (busy) return
  change({ busy: true, saved: false, error: undefined })
  try {
    await savePreferences({ aboutMe: sent })
    // Text typed while this was saved stays in the field.
    change({ busy: false, saved: true, ...draft.get().text === sent && { text: undefined } })
  } catch (error) { change({ busy: false, error: error.message }) }
}

function About({ saved }) {
  const { text, busy, saved: done, error } = useStore(draft)
  const id = useId(), note = text ?? saved, length = note.trim().length, over = length > ABOUT_MAX, dirty = differs(text, saved)
  function save(event) {
    event.preventDefault()
    // The reason stands by the field and describes it, so it is read out with the focus.
    if (over) return document.getElementById(id).focus()
    if (text !== undefined) saveNote()
    else change({ saved: true })
  }
  return <form onSubmit={save} className="cols">
    <div className="grid content-start gap-1.5 lg:col-span-7">
      <label htmlFor={id} className="text-sm font-medium">Your note</label>
      <Textarea id={id} rows={8} aria-invalid={over} aria-describedby={`${id}-count${over ? ` ${id}-over` : ''} ${id}-prompts`} value={note}
        onChange={e => change({ text: e.target.value, saved: false, error: undefined })}/>
      <span id={`${id}-count`} className="text-xs text-muted-foreground tabular-nums">{length.toLocaleString('en')} of {ABOUT_MAX.toLocaleString('en')} characters</span>
      {over && <p id={`${id}-over`} role="alert" className="text-sm text-destructive">This is over {ABOUT_MAX.toLocaleString('en')} characters, so it cannot be saved. Shorten it first.</p>}
    </div>
    <div id={`${id}-prompts`} className="content-start text-sm lg:col-span-5">
      <p className="mb-2 font-medium">Things you could write about</p>
      <ul className="grid list-disc gap-2 pl-5 text-muted-foreground">{prompts.map(prompt => <li key={prompt}>{prompt}</li>)}</ul>
    </div>
    {error && <Problem>{error}</Problem>}
    <div className="flex items-center gap-3">
      <Button type="submit" variant="outline" disabled={busy}>{busy ? 'Saving…' : 'Save note'}</Button>
      <span role="status" className="text-sm text-muted-foreground">{dirty ? 'Not saved yet.' : done && 'Saved.'}</span>
    </div>
  </form>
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
