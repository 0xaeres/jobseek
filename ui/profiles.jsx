import { useState } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Button } from './components/button'
import { Popover, PopoverContent, PopoverTrigger } from './components/popover'
import { Problem } from './parts'
import { split, Text } from './preferences'
import { createProfile, deleteProfile, openProfile, preferences, useStore } from './state'
import { cn } from './utils'

const MOST = 8

// Shows the search profile on screen, opens another and makes a new one. Before the first search there is nothing to switch.
export function Switcher({ className }) {
  const { data: prefs } = useStore(preferences)
  const [open, setOpen] = useState(false)
  const [state, setState] = useState({})
  if (!prefs?.chosen) return null
  const toggle = next => { setOpen(next); setState({}) }
  async function choose(id) {
    if (id === prefs.active) return toggle(false)
    setState({ busy: true })
    try { await openProfile(id); toggle(false) }
    catch (error) { setState({ error: error.message }) }
  }
  return <Popover open={open} onOpenChange={toggle}>
    <PopoverTrigger render={<Button variant="outline" title={prefs.name} className={cn('max-w-full min-w-0 shrink justify-between sm:max-w-72', className)}/>}>
      <span className="sr-only">Search profile: </span><span className="truncate">{prefs.name}</span><ChevronDown className="text-muted-foreground"/></PopoverTrigger>
    <PopoverContent title={state.making ? 'New search profile' : 'Search profiles'} align="start" className="w-80">
      {state.making ? <NewProfile from={prefs.name} done={() => toggle(false)}/> : <>
        <ul className="-mx-2 grid gap-0.5">{prefs.profiles.map(({ id, name }) => <li key={id} className="min-w-0">
          <Button variant="ghost" disabled={state.busy} aria-current={id === prefs.active ? 'true' : undefined} title={name} onClick={() => choose(id)}
            className="w-full justify-start px-2 font-normal aria-current:font-medium aria-current:text-primary">
            <Check className={cn(id !== prefs.active && 'invisible')}/><span className="truncate">{name}</span></Button></li>)}</ul>
        {state.error && <div className="mt-2"><Problem>{state.error}</Problem></div>}
        <div className="-mx-4 mt-2 border-t px-2 pt-2">{prefs.profiles.length < MOST
          ? <Button variant="ghost" disabled={state.busy} className="w-full justify-start px-2" onClick={() => setState({ making: true })}><Plus/>New profile</Button>
          : <p className="px-2 pt-1 text-sm text-muted-foreground">You have {MOST} profiles, the most Jobseek keeps. Delete one in <a className="link" href="#/settings">Settings</a> to add another.</p>}</div>
      </>}
    </PopoverContent>
  </Popover>
}

function NewProfile({ from, done }) {
  const [name, setName] = useState('')
  const [kinds, setKinds] = useState('')
  const [state, setState] = useState({})
  async function create(event) {
    event.preventDefault()
    setState({ busy: true })
    try { await createProfile({ name, roleFamilies: split(kinds) }); done() }
    catch (error) { setState({ error: error.message }) }
  }
  return <form onSubmit={create} className="grid gap-4">
    <Text label="Name" autoFocus required maxLength={40} value={name} onChange={e => setName(e.target.value)} placeholder="Backend"/>
    <Text label="Kinds of role" required value={kinds} onChange={e => setKinds(e.target.value)} placeholder="backend, platform" hint="Separate with commas."/>
    <p className="text-sm text-muted-foreground wrap-anywhere">Places and other settings are copied from “{from}”. You can change them in Settings.</p>
    {state.error && <Problem>{state.error}</Problem>}
    <Button type="submit" disabled={state.busy} className="justify-self-start">{state.busy ? 'Creating…' : 'Create profile'}</Button>
  </form>
}

// Asks in place. The last profile has no button, because it cannot be deleted.
export function DeleteProfile({ prefs: { active, name, profiles } }) {
  const [state, setState] = useState({})
  // Another window can delete the profile on screen, so a question only stands for the profile it was asked about.
  const asking = state.asking === active
  async function remove() {
    setState({ asking: active, busy: true })
    try { await deleteProfile(active); setState({ deleted: name }) }
    catch (error) { setState({ asking: active, error: error.message }) }
  }
  if (profiles.length === 1 && !state.deleted) return null
  return <div className="mt-6 border-t pt-5 wrap-anywhere">
    {asking ? <div role="group" aria-label={`Delete ${name}`} className="grid gap-3">
      <p className="font-medium">Delete “{name}”?</p>
      <p className="max-w-[68ch] text-muted-foreground">Its search settings are removed and cannot be restored. Saved and applied roles stay, and so do your applications.</p>
      {state.error && <Problem>{state.error}</Problem>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" autoFocus disabled={state.busy} onClick={() => setState({ kept: true })}>Keep profile</Button>
        <Button variant="destructive" disabled={state.busy} onClick={remove}>{state.busy ? 'Deleting…' : 'Delete profile'}</Button></div>
    </div> : <div className="flex flex-wrap items-center gap-3">
      {profiles.length > 1 && <Button variant="outline" autoFocus={state.kept} onClick={() => setState({ asking: active })}>Delete this profile</Button>}
      <p role="status" className="text-sm text-muted-foreground">{state.deleted && `“${state.deleted}” was deleted. This is “${name}” now.`}</p></div>}
  </div>
}
