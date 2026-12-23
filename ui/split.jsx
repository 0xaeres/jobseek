import { useState } from 'react'
import { Button } from './components/button'
import { MOST, named, suggestName } from '../lib/profiles.js'
import { Ask, Problem } from './parts'
import { splitProfile } from './state'
import { and, count } from './text'

const focusOnce = element => element?.focus()

// Offers each kind of role of a profile its own one. Nothing changes until the question is answered.
export function Split({ prefs, found, edited }) {
  const { active, name, roleFamilies: all, profiles } = prefs
  const [asking, setAsking] = useState(false)
  const [off, setOff] = useState([])
  const [dropping, setDropping] = useState(false)
  const [made, setMade] = useState([])
  const room = MOST - profiles.length
  const matching = kind => found.kinds?.find(k => k.kind === kind)?.count
  const empty = all.filter(kind => matching(kind) === 0), some = empty.length > 0 && empty.length < all.length
  const drop = dropping && some ? empty : []
  const listed = all.filter(kind => !drop.includes(kind)), ticked = listed.filter(kind => !off.includes(kind))
  // A profile needs a kind of its own, so it keeps the first when every one is ticked.
  const keep = ticked.length < listed.length ? listed.filter(kind => off.includes(kind)) : listed.slice(0, 1)
  // A name made from the kinds would promise kinds that have moved out. A name the candidate chose stays.
  const next = name === named(all) ? suggestName(keep, profiles.filter(p => p.id !== active).map(p => p.name)) : name
  const kept = [{ name: next }, ...profiles.filter(p => p.id !== active)]
  const parts = []
  for (const kind of listed) if (!keep.includes(kind)) parts.push({ kind, name: suggestName([kind], [...kept, ...parts].map(p => p.name)) })
  const full = parts.length > room

  async function run() {
    await splitProfile(active, { profiles: parts, keep, drop, ...next !== name && { name: next } })
    setMade(parts.map(part => part.name))
  }
  if (all.length < 2 && !made.length) return null
  return <div className="grid justify-items-start gap-2 text-sm wrap-anywhere">
    {made.length > 0 && <p role="status" tabIndex={-1} ref={focusOnce} className="outline-none!">Made {and(made)}. Open {made.length > 1 ? 'them' : 'it'} from the profile menu in Jobs.</p>}
    {all.length > 1 && (room < 1 ? <p className="text-muted-foreground">You have {MOST} profiles, the most Jobseek keeps. Delete one to split this one.</p> : <>
      <Button variant="outline" disabled={edited} aria-describedby="split-help" onClick={() => { setMade([]); setOff([]); setDropping(false); setAsking(true) }}>Split into separate profiles</Button>
      <p id="split-help" className="text-muted-foreground">{edited ? 'Save your changes first to split this profile.' : 'Each kind can have its own list. You see the result before anything changes.'}</p></>)}
    <Ask open={asking} onClose={() => setAsking(false)} title="Split into separate profiles?" action="Split profile" variant="default" disabled={!parts.length || full} run={run}>
      <div className="grid gap-4 wrap-anywhere">
        <fieldset className="grid gap-1"><legend className="mb-2">Tick each kind that gets its own profile.</legend>
          {listed.map(kind => {
            const part = parts.find(p => p.kind === kind), n = matching(kind)
            return <label key={kind} className="flex items-start gap-2.5 rounded-md py-1.5 text-foreground">
              <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={!off.includes(kind)} onChange={e => setOff(e.target.checked ? off.filter(k => k !== kind) : [...off, kind])}/>
              <span className="min-w-0 flex-1">{kind}<span className="block text-sm text-muted-foreground">{part ? `New profile “${part.name}”` : `Stays in ${next === name ? '' : 'this profile, renamed '}“${next}”`}</span></span>
              <span className="shrink-0 text-sm text-muted-foreground tabular-nums">{n === undefined ? 'Not counted' : count(n, 'role')}</span></label>
          })}
          {some && <label className="mt-1 flex items-start gap-2.5 border-t pt-3 text-foreground"><input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={dropping} onChange={e => setDropping(e.target.checked)}/>
            <span className="min-w-0">Leave out {and(empty)}. {empty.length > 1 ? 'Their own lists' : 'Its own list'} would be empty for now</span></label>}
        </fieldset>
        <div role="status" className="grid gap-2">
          {!parts.length ? <p>{off.length ? 'Tick at least one kind to give it its own profile.' : 'Only one kind is left, so there is nothing to split.'}</p> : <>
            <p>“{name}” {next === name ? 'keeps its name, resume and note, and' : <>becomes “{next}”. It keeps its resume and note and</>} from now on looks only for {and(keep)}.</p>
            <p>{count(parts.length, 'new profile')} {parts.length === 1 ? 'copies' : 'copy'} its other settings, but not its resume or note.</p></>}
          {drop.length > 0 && parts.length > 0 && <p>No profile looks for {and(drop)} after this, unless another one already does.</p>}
        </div>
        {full && <Problem>There is room for {count(room, 'more profile')}. Untick {count(ticked.length - room, 'kind')} to go on.</Problem>}
      </div>
    </Ask>
  </div>
}
