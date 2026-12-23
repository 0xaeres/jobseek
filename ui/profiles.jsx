import { useEffect, useRef, useState } from 'react'
import { Check, ChevronDown, Plus } from 'lucide-react'
import { Button, buttonVariants } from './components/button'
import { Dialog } from './components/dialog'
import { Popover, PopoverContent, PopoverTrigger } from './components/popover'
import { openDocument } from './document'
import { Ask, Problem } from './parts'
import { MOST, suggestName } from '../lib/profiles.js'
import { Employers, RoleKinds, Text, typedKinds, useMatches } from './preferences'
import { changeResume, createProfile, deleteProfile, jobs, loadJobs, navigate, openProfile, preferences, profileOf, useStore } from './state'
import { and } from './text'
import { cn } from './utils'

// Shows the search profile on screen, opens another and makes a new one. Before the first search there is nothing to switch.
export function Switcher({ className }) {
  const { data: prefs } = useStore(preferences)
  const [open, setOpen] = useState(false)
  const [making, setMaking] = useState(false)
  const [state, setState] = useState({})
  const trigger = useRef(null)
  if (!prefs?.chosen) return null
  const toggle = next => { setOpen(next); setState({}) }
  async function choose(id) {
    if (id === prefs.active) return toggle(false)
    setState({ busy: true })
    try { await openProfile(id); toggle(false) }
    catch (error) { setState({ error: error.message }) }
  }
  return <><Popover open={open} onOpenChange={toggle}>
    <PopoverTrigger ref={trigger} render={<Button variant="outline" title={prefs.name} className={cn('max-w-full min-w-0 shrink justify-between sm:max-w-72', className)}/>}>
      <span className="sr-only">Search profile: </span><span className="truncate">{prefs.name}</span><ChevronDown className="text-muted-foreground"/></PopoverTrigger>
    <PopoverContent title="Search profiles" align="start" className="w-80">
      <ul className="-mx-2 grid gap-0.5">{prefs.profiles.map(({ id, name }) => <li key={id} className="min-w-0">
        <Button variant="ghost" disabled={state.busy} aria-current={id === prefs.active ? 'true' : undefined} title={name} onClick={() => choose(id)}
          className="w-full justify-start px-2 font-normal aria-current:font-medium aria-current:text-primary">
          <Check className={cn(id !== prefs.active && 'invisible')}/><span className="truncate">{name}</span></Button></li>)}</ul>
      {state.error && <div className="mt-2"><Problem>{state.error}</Problem></div>}
      <div className="-mx-4 mt-2 border-t px-2 pt-2">{prefs.profiles.length < MOST
        ? <Button variant="ghost" disabled={state.busy} className="w-full justify-start px-2" onClick={() => { toggle(false); setMaking(true) }}><Plus/>New profile</Button>
        : <p className="px-2 pt-1 text-sm text-muted-foreground">You have {MOST} profiles, the most Jobseek keeps. Delete one in <a className="link" href="#/settings">Settings</a> to add another.</p>}</div>
    </PopoverContent>
  </Popover>
  <Dialog open={making} onOpenChange={setMaking} finalFocus={trigger} title="New search profile" className="top-[5vh] max-h-[90vh] overflow-y-auto p-5 sm:p-6"><NewProfile prefs={prefs} done={() => setMaking(false)}/></Dialog></>
}

function NewProfile({ prefs, done }) {
  const [kinds, setKinds] = useState([])
  const [employerType, setEmployerType] = useState(prefs.employerType)
  const [typed, setTyped] = useState()
  const [state, setState] = useState({})
  const found = useMatches(kinds)
  const suggest = kinds => suggestName(kinds, prefs.profiles.map(p => p.name))
  async function create(event) {
    event.preventDefault()
    const roleFamilies = typedKinds(event.currentTarget, kinds, prefs.readyKinds)
    setKinds(roleFamilies)
    if (!roleFamilies.length) return setState({ error: 'Choose at least one kind of role.' })
    setState({ busy: true })
    try { await createProfile({ name: typed?.trim() ? typed : suggest(roleFamilies), roleFamilies, employerType }); done() }
    catch (error) { setState({ error: error.message }) }
  }
  return <form onSubmit={create} className="mt-4 grid grid-cols-1 gap-6">
    <RoleKinds autoFocus value={kinds} onChange={next => { setState({}); setKinds(next) }} ready={prefs.readyKinds} found={found}/>
    <Employers value={employerType} onChange={setEmployerType}/>
    <Text label="Name" maxLength={40} value={typed ?? suggest(kinds)} onChange={e => { setState({}); setTyped(e.target.value) }}/>
    <p className="text-sm text-muted-foreground wrap-anywhere">Places, expected pay and other settings are copied from “{prefs.name}”. You can change them in Settings.</p>
    {state.error && <Problem>{state.error}</Problem>}
    <Button type="submit" disabled={state.busy} className="justify-self-start">{state.busy ? 'Creating…' : 'Create profile'}</Button>
  </form>
}

export const quoted = name => `“${name}”`

// Names the resume in use when it is not the plain master.
export function ResumeInUse({ prefs }) {
  const own = profileOf(prefs)
  if (own?.problem === 'missing') return <span className="wrap-anywhere">The resume made for {quoted(own.name)} is gone, so your master resume is used. <a className="link" href="#/settings">Open Settings</a> to make a new one.</span>
  return own?.resume ? <span className="wrap-anywhere">Compared with <a className="link" href={'#/resume/' + own.resume}>your {quoted(own.name)} resume</a>.</span> : null
}

// An edit to the master may still be on its way when a page that compares with it opens.
export function useSavedMaster() {
  useEffect(() => {
    const master = openDocument('')
    if (master.dirty()) master.flush().catch(() => { /* the Resume page shows the save error */ }).then(preferences.load)
  }, [])
}

// Last words typed in the resume in use are saved first, so what is compared with it is current.
export const savedResume = () => openDocument(profileOf(preferences.get().data)?.resume ?? '').flush().catch(() => { /* the Resume page shows the save error */ })

// Stored roles are ranked again when a view opens, because the resume may have been edited since. Waiting roles keep waiting.
export function useCurrentRanking(profile) {
  useEffect(() => {
    if (jobs.get().rows) savedResume().then(() => jobs.get().rows && !jobs.get().waiting && loadJobs(true)).catch(() => { /* the old order stays */ })
  }, [profile])
}

const sectionNames = { contact: 'contact details', basics: 'title and summary', skills: 'technical skills', work: 'professional experience', projects: 'projects', education: 'education', awards: 'awards' }

const focusOnce = element => element?.focus()
// Shown on a profile's resume, and in Settings with a link to it, until the reader has looked at what changed in the master.
export function MasterChanged({ profile: { id, resume, changed }, link }) {
  const [state, setState] = useState({})
  const names = Object.keys(sectionNames).filter(key => key in changed).map(key => sectionNames[key])
  async function check() {
    setState({ busy: true })
    try { await changeResume(id, { changed }, 'PUT'); setState({ checked: true }) }
    catch (error) { setState({ error: error.message }) }
  }
  // The button goes away with the notice, so focus moves to what replaced it.
  if (!names.length) return state.checked && <p role="status" tabIndex={-1} ref={focusOnce} className="text-sm text-muted-foreground outline-none!">Marked as checked.</p>
  return <section aria-label="Master resume changed" className="grid gap-3 rounded-lg bg-caution-wash px-4 py-3">
    <p className="max-w-[68ch] text-caution">Your master resume has changed since you made or last checked this one: {and(names)}. Copy over what belongs here.</p>
    {state.error && <Problem>{state.error}</Problem>}
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm"><Button variant="outline" size="sm" disabled={state.busy} onClick={check}>Mark as checked</Button>
      <a className="link" href="#/resume">Open master resume</a>{link && <a className="link" href={'#/resume/' + resume}>Open this profile’s resume</a>}</div>
  </section>
}

// Which resume a profile uses, in its settings card.
export function ProfileResume({ prefs }) {
  const profile = profileOf(prefs), { id, resume, problem } = profile, name = quoted(profile.name)
  const [state, setState] = useState({})
  const [asking, setAsking] = useState(false)
  useSavedMaster()
  async function make() {
    setState({ busy: true })
    try {
      await openDocument('').flush()
      const data = await changeResume(id, {})
      navigate('review/' + profileOf(data, id).resume)
    } catch (error) { setState({ error: error.message }) }
  }
  return <section aria-label="Resume for this profile" className="mt-6 grid justify-items-start gap-3 border-t pt-5 wrap-anywhere">
    <h3 className="font-semibold">Resume for this profile</h3>
    {problem === 'unreadable' ? <Problem>The resume of {name} could not be read, so its roles cannot be ranked. Repair {resume}.json in the variants folder of the Jobseek data folder, or use the master resume.</Problem>
      : <p className="max-w-[68ch] text-muted-foreground">{resume ? `${name} has its own resume. Ranking, fit checks, skill insights, startup search and new applications use it.`
        : problem ? `The resume made for ${name} is gone, so your master resume is used.`
        : `${name} uses your master resume. You can make a copy for it and sharpen that for these roles, with the kinds of role and the note saved above filled in. The master stays as it is.`}</p>}
    {resume && !problem && <MasterChanged profile={profile} link/>}
    {state.error && <Problem>{state.error}</Problem>}
    <div className="flex flex-wrap gap-2">
      {resume && !problem && <a className={buttonVariants({ variant: 'outline' })} href={'#/resume/' + resume}>Open resume</a>}
      {!resume && <Button variant="outline" disabled={state.busy} onClick={make}>{state.busy ? 'Making…' : 'Make a resume for this profile'}</Button>}
      {(resume || problem) && <Button variant="ghost" onClick={() => setAsking(true)}>Use the master resume</Button>}</div>
    <Ask open={asking} onClose={() => setAsking(false)} title="Use the master resume?" action="Use the master resume" run={() => changeResume(id, {}, 'DELETE')}>
      {name} is ranked against your master resume from now on. {problem === 'missing' ? 'Its own resume is already gone.' : 'Its own resume is not deleted. It moves to Applications as an ordinary copy and cannot be linked again.'}</Ask>
  </section>
}

// Asks in place. The last profile has no button, because it cannot be deleted.
export function DeleteProfile({ prefs }) {
  const { active, name, profiles } = prefs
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
      <p className="max-w-[68ch] text-muted-foreground">Its search settings are removed and cannot be restored. Saved and applied roles stay, and so do your applications.{profileOf(prefs).resume && ' Its resume moves to Applications.'}</p>
      {state.error && <Problem>{state.error}</Problem>}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" autoFocus disabled={state.busy} onClick={() => setState({ kept: true })}>Keep profile</Button>
        <Button variant="destructive" disabled={state.busy} onClick={remove}>{state.busy ? 'Deleting…' : 'Delete profile'}</Button></div>
    </div> : <div className="flex flex-wrap items-center gap-3">
      {profiles.length > 1 && <Button variant="outline" autoFocus={state.kept} onClick={() => setState({ asking: active })}>Delete this profile</Button>}
      <p role="status" className="text-sm text-muted-foreground">{state.deleted && `“${state.deleted}” was deleted. This is “${name}” now.`}</p></div>}
  </div>
}
