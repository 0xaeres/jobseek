import { useState } from 'react'
import { Button } from './components/button'
import { Card, CardContent } from './components/card'
import { Input } from './components/input'
import { Select } from './components/select'
import { Textarea } from './components/textarea'
import { chip, Problem } from './parts'
import { savePreferences } from './state'
import { companyName, companySlug } from './text'

export const employers = { startup: 'Startups', 'scale-up': 'Scale-ups', multinational: 'Large companies', balanced: 'No preference' }
export const split = text => text.split(',').map(s => s.trim()).filter(Boolean)

export function Employers({ value, onChange }) {
  return <fieldset>
    <legend className="mb-2 text-sm font-medium">Where do you want to work?</legend>
    <div className="flex flex-wrap gap-2">
      {Object.entries(employers).map(([key, label]) =>
        <label key={key} className={chip}>
          <input type="radio" name="employer" value={key} checked={value === key} onChange={() => onChange(key)}/>{label}
        </label>)}
    </div>
  </fieldset>
}

export function Check({ children, ...props }) {
  return <label className="flex min-h-7 items-center gap-2.5 text-sm"><input type="checkbox" className="size-4" {...props}/>{children}</label>
}

export function Text({ label, hint, ...props }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}
    <Input className="font-normal" {...props}/>
    {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
  </label>
}

// `full` adds the fields that only Settings shows.
export function PreferencesForm({ prefs, full, onSaved }) {
  const excluded = prefs.excludedCompanies.map(companyName).join(', ')
  const [draft, setDraft] = useState({ ...prefs, locations: prefs.locations.join(', '),
    roleFamilies: prefs.roleFamilies.join(', '), excludedCompanies: excluded })
  const [state, setState] = useState({})
  const set = key => e => { setState({}); setDraft({ ...draft, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }) }
  async function save(event) {
    event.preventDefault()
    setState({ busy: true })
    const { name, employerType, workplace, preferYC, preferRecentlyFunded, roles, focus } = draft
    try {
      await savePreferences({ workplace, locations: split(draft.locations),
        // Shared by all profiles, so an untouched list must not undo a change made in another window.
        ...draft.excludedCompanies !== excluded && { excludedCompanies: split(draft.excludedCompanies).map(companySlug) },
        ...(prefs.chosen || employerType !== prefs.employerType) && { employerType },
        ...full && { name, preferYC, preferRecentlyFunded, roles, focus, roleFamilies: split(draft.roleFamilies) } }, prefs.active)
      setState({ saved: true })
      onSaved?.()
    } catch (error) { setState({ error: error.message }) }
  }
  return <form onSubmit={save} className="grid gap-5">
    {full && <Text label="Profile name" value={draft.name} onChange={set('name')} required maxLength={40}/>}
    <Employers value={draft.employerType} onChange={employerType => { setState({}); setDraft({ ...draft, employerType }) }}/>
    {full && <div className="grid gap-1">
      <Check checked={draft.preferYC} onChange={set('preferYC')}>Prefer YC companies</Check>
      <Check checked={draft.preferRecentlyFunded} onChange={set('preferRecentlyFunded')}>Prefer companies funded in the last {prefs.fundingWindowDays} days</Check>
    </div>}
    {full && <Text label="Kinds of role" value={draft.roleFamilies} onChange={set('roleFamilies')} required hint="Separate with commas. Only matching roles are kept."/>}
    {full && <Text label="Preferred title terms" value={draft.roles} onChange={set('roles')} maxLength={300} placeholder="platform, retrieval" hint="These raise a role in the ranking. Leave blank for none."/>}
    <Text label="Locations" value={draft.locations} onChange={set('locations')} hint="Separate with commas."/>
    <label className="grid gap-1.5 text-sm font-medium">Workplace
      <Select value={draft.workplace} onChange={set('workplace')}>
        <option value="any">Any</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option>
      </Select>
    </label>
    {full && <label className="grid gap-1.5 text-sm font-medium">What to lead with
      <Textarea rows={2} maxLength={500} value={draft.focus} onChange={set('focus')} placeholder="Retrieval quality and latency work."/>
      <span className="text-xs font-normal text-muted-foreground">Fills the focus field of a new application, where you can change it. It does not affect ranking.</span></label>}
    <div className={full && 'grid gap-4 border-t pt-5'}>
      {full && <h3 className="font-semibold">Shared by all your search profiles</h3>}
      <Text label="Companies to leave out" value={draft.excludedCompanies} onChange={set('excludedCompanies')} placeholder="None" hint={'Separate with commas.' + (full ? '' : ' Shared by all your search profiles.')}/>
    </div>
    {state.error && <Problem>{state.error}</Problem>}
    <div className="flex items-center gap-3">
      <Button type="submit" disabled={state.busy}>{state.busy ? 'Saving…' : 'Save preferences'}</Button>
      <span role="status" className="text-sm text-muted-foreground">{state.saved && 'Saved. Roles are being ranked again.'}</span>
    </div>
  </form>
}

export function FirstVisit({ prefs }) {
  const [draft, setDraft] = useState({ employerType: '', preferYC: prefs.preferYC, preferRecentlyFunded: prefs.preferRecentlyFunded })
  const [error, setError] = useState('')
  async function save(event) {
    event.preventDefault()
    if (!draft.employerType) return setError('Choose one of the four options. No preference is fine.')
    try { await savePreferences(draft, prefs.active) } catch (err) { setError(err.message) }
  }
  return <div className="mx-auto max-w-[640px] px-5 py-12 sm:px-8"><Card><CardContent className="sm:p-8"><form onSubmit={save} className="grid gap-6">
    <div>
      <h2 className="text-xl font-semibold tracking-tight">Before the first search</h2>
      <p className="mt-2 text-muted-foreground">This changes how roles are ranked. Nothing is hidden, and you can change it at any time.</p>
    </div>
    <Employers value={draft.employerType} onChange={employerType => { setError(''); setDraft({ ...draft, employerType }) }}/>
    <div className="grid gap-1">
      <Check checked={draft.preferYC} onChange={e => setDraft({ ...draft, preferYC: e.target.checked })}>Prefer YC companies</Check>
      <Check checked={draft.preferRecentlyFunded} onChange={e => setDraft({ ...draft, preferRecentlyFunded: e.target.checked })}>Prefer recently funded companies</Check>
    </div>
    {error && <Problem>{error}</Problem>}
    <Button type="submit" size="lg" className="justify-self-start">Save and find roles</Button>
  </form></CardContent></Card></div>
}
