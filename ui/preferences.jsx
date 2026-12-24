import { useEffect, useId, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { currencies, fullPay, ratesDate, typedPay, unitOf } from '../lib/pay.js'
import { suggestName } from '../lib/profiles.js'
import { Button } from './components/button'
import { Card, CardContent } from './components/card'
import { Input } from './components/input'
import { Select } from './components/select'
import { Textarea } from './components/textarea'
import { chip, Problem } from './parts'
import { Split } from './split'
import { api, jobs, savePreferences, useStore } from './state'
import { addKinds, companyName, companySlug, companyTypes, hasKind, matchSummary } from './text'
import { cn } from './utils'

const split = text => text.split(',').map(s => s.trim()).filter(Boolean)

export function Employers({ value, onChange }) {
  const id = useId()
  return <fieldset className="min-w-0">
    <legend className="mb-2 text-sm font-medium">Where do you want to work?</legend>
    <div className="grid gap-2">
      {Object.entries(companyTypes).map(([key, [label, help]]) =>
        <label key={key} className="flex items-start gap-2.5 rounded-md border border-input bg-well px-3 py-2.5 text-sm transition-colors hover:bg-raised has-checked:border-primary has-checked:lit">
          <input type="radio" name="employer" value={key} checked={value === key} onChange={() => onChange(key)} className="mt-1 shrink-0"
            aria-labelledby={`${id}-${key}`} aria-describedby={`${id}-${key}-help`}/>
          <span className="min-w-0"><span id={`${id}-${key}`} className="block font-medium">{label}</span>
            <span id={`${id}-${key}-help`} className="block max-w-[68ch] text-muted-foreground">{help}</span></span>
        </label>)}
    </div>
  </fieldset>
}

// Counts the roles already read that match, a moment after the last change. A reply for other kinds is dropped.
export function useMatches(kinds) {
  const [found, setFound] = useState({})
  // A finished search and each batch of YC companies can change the answer.
  const { search, yc } = useStore(jobs)
  const key = JSON.stringify(kinds)
  useEffect(() => {
    if (!kinds.length) return
    let current = true
    const timer = setTimeout(() => api('/api/matches', { roleFamilies: kinds })
      .then(data => ({ ...data, text: matchSummary(data) }), () => ({ text: 'Matching roles could not be counted. You can still save.' }))
      .then(next => { if (current) setFound({ key, ...next }) }), 250)
    return () => { current = false; clearTimeout(timer) }
  }, [key, search.running, yc.running, yc.read])
  return !kinds.length ? { text: 'Choose at least one kind of role.' } : found.key === key ? found : { waiting: true }
}

// Ready-made kinds as chips, and a field for others. `value` keeps the spelling of the kinds it came with.
export function RoleKinds({ value, onChange, ready, found, autoFocus }) {
  const field = useRef(null), id = useId()
  const own = value.filter(kind => !hasKind(ready, kind))
  function add() {
    const next = addKinds(value, field.current.value, ready)
    field.current.value = ''
    if (next !== value) onChange(next)
  }
  return <fieldset className="grid min-w-0 grid-cols-1 gap-3">
    <legend className="mb-2 text-sm font-medium">Kinds of role</legend>
    <div className="flex flex-wrap gap-2">
      {ready.map((name, i) => <label key={name} className={chip}>
        <input type="checkbox" autoFocus={autoFocus && i === 0} checked={hasKind(value, name)}
          onChange={e => onChange(e.target.checked ? addKinds(value, name, ready) : value.filter(kind => !hasKind([name], kind)))}/>{name}</label>)}
      {own.map(kind => <span key={kind} title={kind} className="flex h-9 max-w-full items-center gap-1 rounded-md border border-primary bg-wash pr-1.5 pl-3 text-sm font-medium">
        <span className="min-w-0 truncate">{kind}</span>
        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${kind}`} title={`Remove ${kind}`} onClick={() => { onChange(value.filter(k => k !== kind)); field.current.focus() }}><X/></Button></span>)}
    </div>
    <div className="grid gap-1.5 text-sm"><label htmlFor={id}>Add your own</label>
      <span className="flex gap-2"><Input ref={field} id={id} name="ownKind" maxLength={100} placeholder="robotics" onKeyDown={e => { if (e.key === 'Enter' && field.current.value.trim()) { e.preventDefault(); add() } }}/>
        <Button variant="outline" onClick={add}>Add kind</Button></span></div>
    <div className="min-h-10 text-sm text-muted-foreground wrap-anywhere"><p role="status">{found.text}</p>
      {found.waiting && <p aria-hidden="true">Counting the roles already read…</p>}</div>
  </fieldset>
}
// Text still in the field when the form is saved counts too.
export function typedKinds(form, kinds, ready) {
  const field = form.elements.ownKind, next = addKinds(kinds, field.value, ready)
  field.value = ''
  return next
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

const currencyNames = new Intl.DisplayNames('en', { type: 'currency' })
const textOf = pay => {
  const amount = value => value ? String(value / unitOf(pay.currency).size) : ''
  return { currency: pay?.currency ?? 'INR', min: amount(pay?.min), max: amount(pay?.max) }
}

// `value` is the text as typed. A new currency keeps the digits, and the amount below shows what they now mean.
function ExpectedPay({ value, onChange }) {
  const id = useId(), { pay, error } = typedPay(value), unit = unitOf(value.currency).name
  const amount = (key, label) => <div className="grid content-start gap-1.5 text-sm"><label htmlFor={`${id}-${key}`} className="font-medium">{label}</label>
    <span className="flex items-center gap-2"><Input id={`${id}-${key}`} name={'pay-' + key} inputMode="decimal" autoComplete="off" maxLength={12} value={value[key]} aria-invalid={!!error}
      aria-describedby={`${id}-${key}-unit ${id}-amount`} onChange={e => onChange({ ...value, [key]: e.target.value })}/><span id={`${id}-${key}-unit`} className="text-muted-foreground">{unit}</span></span></div>
  return <fieldset className="grid min-w-0 gap-3">
    <legend className="mb-2 text-sm font-medium">Expected pay a year</legend>
    <Select aria-label="Currency" aria-describedby={id + '-amount'} value={value.currency} onChange={e => onChange({ ...value, currency: e.target.value })}>
      {currencies.map(code => <option key={code} value={code}>{code}, {currencyNames.of(code)}</option>)}</Select>
    <div className="grid grid-cols-2 gap-4">{amount('min', 'Minimum')}{amount('max', 'Maximum, optional')}</div>
    <p id={id + '-amount'} className={cn('min-h-5 text-sm tabular-nums', error && 'text-destructive')}>{error ?? (pay ? fullPay(pay) : 'Not set, so pay does not affect the ranking.')}</p>
    <p className="max-w-[68ch] text-xs text-muted-foreground">Published pay under this range lowers a role in the list. Pay in another currency is compared approximately, at rates of {ratesDate}. Your expected pay stays on this computer and is never sent to an assistant.</p>
  </fieldset>
}

// `full` adds the fields that only Settings shows.
export function PreferencesForm({ prefs, full, onSaved }) {
  const excluded = prefs.excludedCompanies.map(companyName).join(', ')
  const [draft, setDraft] = useState({ ...prefs, name: undefined, locations: prefs.locations.join(', '), excludedCompanies: excluded })
  // Empty until edited, as is the name, so untouched kinds follow a split and a change made in another window.
  const [edited, setEdited] = useState()
  const kinds = edited ?? prefs.roleFamilies
  const [editedPay, setEditedPay] = useState()
  const payText = editedPay ?? textOf(prefs.pay)
  const found = useMatches(full ? kinds : [])
  const [state, setState] = useState({})
  const set = key => e => { setState({ changed: true }); setDraft({ ...draft, [key]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }) }
  async function save(event) {
    event.preventDefault()
    const { pay, error } = typedPay(payText)
    if (error) {
      // The reason stands below the fields and describes them, so it is read out with the focus. The alert covers a field that already had it.
      const wrong = !payText.min.trim() || typedPay({ ...payText, max: '' }).error ? 'pay-min' : 'pay-max'
      event.currentTarget.elements[wrong].focus()
      return setState({ changed: true, error: 'Nothing was saved. Correct your expected pay first.' })
    }
    const roleFamilies = full && typedKinds(event.currentTarget, kinds, prefs.readyKinds)
    if (full && roleFamilies !== prefs.roleFamilies) setEdited(roleFamilies)
    setState({ busy: true })
    const { name, employerType, workplace, preferYC, preferRecentlyFunded, roles, focus } = draft
    try {
      await savePreferences({ workplace, locations: split(draft.locations),
        // Shared by all profiles, so an untouched list must not undo a change made in another window.
        ...draft.excludedCompanies !== excluded && { excludedCompanies: split(draft.excludedCompanies).map(companySlug) },
        ...editedPay && { pay },
        ...(prefs.chosen || employerType !== prefs.employerType) && { employerType },
        ...full && { ...name !== undefined && { name }, preferYC, preferRecentlyFunded, roles, focus, ...roleFamilies !== prefs.roleFamilies && { roleFamilies } } }, prefs.active)
      // Kinds changed while this was saved stay in the form.
      setEdited(now => now === roleFamilies ? undefined : now)
      setEditedPay(now => now === editedPay ? undefined : now)
      setDraft(now => now.name === name ? { ...now, name: undefined } : now)
      setState(now => now.changed ? now : { saved: true })
      onSaved?.()
    } catch (error) { setState({ error: error.message, changed: true }) }
  }
  // In Settings the form is wide enough for two halves. In the Jobs popover it is one column.
  const cell = cn('grid content-start', full && 'lg:col-span-6'), half = cn(cell, 'gap-5')
  const places = <>
    <Text label="Locations" value={draft.locations} onChange={set('locations')} hint="Separate with commas."/>
    <label className="grid gap-1.5 text-sm font-medium">Workplace
      <Select value={draft.workplace} onChange={set('workplace')}>
        <option value="any">Any</option><option value="remote">Remote</option><option value="hybrid">Hybrid</option><option value="onsite">On-site</option>
      </Select>
    </label>
  </>
  return <form onSubmit={save} className={full ? 'cols gap-y-6' : 'grid gap-5'}>
    {full && <div className={half}>
      <Text label="Profile name" value={draft.name ?? prefs.name} onChange={set('name')} required maxLength={40}/>
      <div className="grid gap-4"><RoleKinds value={kinds} onChange={next => { setState({ changed: true }); setEdited(next) }} ready={prefs.readyKinds} found={found}/>
        <Split prefs={prefs} found={found} edited={!!(edited || state.changed || state.busy)}/></div>
      {places}
    </div>}
    <div className={half}>
      <Employers value={draft.employerType} onChange={employerType => { setState({ changed: true }); setDraft({ ...draft, employerType }) }}/>
      <ExpectedPay value={payText} onChange={next => { setState({ changed: true }); setEditedPay(next) }}/>
      {!full && places}
    </div>
    {full && <div className={cell}><Text label="Preferred title terms" value={draft.roles} onChange={set('roles')} maxLength={300} placeholder="platform, retrieval" hint="These raise a role in the ranking. Leave blank for none."/></div>}
    {full && <label className={cn(cell, 'gap-1.5 text-sm font-medium')}>What to lead with
      <Textarea rows={2} maxLength={500} value={draft.focus} onChange={set('focus')} placeholder="Retrieval quality and latency work."/>
      <span className="text-xs font-normal text-muted-foreground">Fills the focus field of a new application, where you can change it. It does not affect ranking.</span></label>}
    {full && <div className="grid gap-1">
      <Check checked={draft.preferYC} onChange={set('preferYC')}>Prefer YC companies</Check>
      <Check checked={draft.preferRecentlyFunded} onChange={set('preferRecentlyFunded')}>Prefer companies funded in the last {prefs.fundingWindowDays} days</Check>
    </div>}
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
  const [kinds, setKinds] = useState(prefs.roleFamilies)
  const found = useMatches(kinds)
  const [error, setError] = useState('')
  async function save(event) {
    event.preventDefault()
    const roleFamilies = typedKinds(event.currentTarget, kinds, prefs.readyKinds)
    setKinds(roleFamilies)
    if (!roleFamilies.length) return setError('Choose at least one kind of role.')
    if (!draft.employerType) return setError('Choose one of the four company types. No preference is fine.')
    // The profile is named after its kinds, unless it was already given another name in Settings.
    const name = prefs.name === suggestName(prefs.roleFamilies) ? suggestName(roleFamilies) : prefs.name
    try { await savePreferences({ ...draft, name, roleFamilies }, prefs.active) } catch (err) { setError(err.message) }
  }
  return <div className="mx-auto max-w-[640px] px-5 py-12 sm:px-8"><Card><CardContent className="sm:p-8"><form onSubmit={save} className="grid gap-6">
    <div>
      <h2 className="text-xl font-semibold tracking-tight">Before the first search</h2>
      <p className="mt-2 text-muted-foreground">Jobseek lists roles of the kinds you choose. The other answers only change their order. You can change all of this later in Settings, and set your expected pay there.</p>
    </div>
    <RoleKinds value={kinds} onChange={next => { setError(''); setKinds(next) }} ready={prefs.readyKinds} found={found}/>
    <Employers value={draft.employerType} onChange={employerType => { setError(''); setDraft({ ...draft, employerType }) }}/>
    <div className="grid gap-1">
      <Check checked={draft.preferYC} onChange={e => setDraft({ ...draft, preferYC: e.target.checked })}>Prefer YC companies</Check>
      <Check checked={draft.preferRecentlyFunded} onChange={e => setDraft({ ...draft, preferRecentlyFunded: e.target.checked })}>Prefer recently funded companies</Check>
    </div>
    {error && <Problem>{error}</Problem>}
    <Button type="submit" size="lg" className="justify-self-start">Save and find roles</Button>
  </form></CardContent></Card></div>
}
