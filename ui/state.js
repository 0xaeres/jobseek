import { useEffect, useState, useSyncExternalStore } from 'react'

export function createStore(value) {
  const listeners = new Set()
  return {
    get: () => value,
    set(next) { value = next; for (const f of [...listeners]) f() },
    subscribe(f) { listeners.add(f); return () => listeners.delete(f) }
  }
}
export const useStore = store => useSyncExternalStore(store.subscribe, store.get)

export async function api(path, body, method = 'POST', { headers, signal } = {}) {
  let response
  try {
    response = await fetch(path, body === undefined ? {} : {
      method, signal, headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body)
    })
  } catch {
    throw new Error('Jobseek is not responding. Check that it is still running, then try again.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    if (response.status === 410) reopen()
    const known = data.error && data.error !== 'Internal error'
    throw Object.assign(new Error(known ? data.error : 'Something went wrong inside Jobseek. Try again.'), { status: response.status })
  }
  return data
}

// The search profile this window shows. Another window may show another one, so every request names it.
const here = () => preferences.get().data?.active
export const about = (path, profile = here()) => profile ? `${path}?profile=${profile}` : path

// Server data shared between views. It stays on screen while a fresh copy loads.
// `owned` data belongs to a search profile, so only the newest answer counts: an older one may be about another profile.
function resource(path, owned) {
  const store = createStore({})
  let turn = 0
  return { ...store,
    put(data) { turn++; store.set({ data }) },
    async load() {
      const asked = ++turn
      const show = next => { if (!owned || asked === turn) store.set(next) }
      try { show({ data: await api(owned ? about(path) : path) }) }
      catch (error) { show({ ...store.get(), error: error.message }) }
    }
  }
}
export const preferences = resource('/api/preferences', true)
export const applications = resource('/api/variants')
export const insights = resource('/api/insights', true)
export const leads = resource('/api/leads')
export const gmail = resource('/api/gmail')
export function useResource(source) {
  useEffect(() => { source.load() }, [source])
  return useStore(source)
}

// Long provider calls outlive the view that started them.
const tasks = createStore({})
export const allTasks = tasks
export async function run(key, provider, work) {
  if (tasks.get()[key]?.running) return
  const put = task => tasks.set({ ...tasks.get(), [key]: task })
  const previous = tasks.get()[key]?.value
  put({ running: true, started: Date.now(), provider, value: previous })
  try { put({ value: await work(provider) }) }
  catch (error) { put({ error, provider, value: previous }) }
}
export const useTask = key => useStore(tasks)[key] ?? {}
export function forget(key) {
  const { [key]: _, ...rest } = tasks.get()
  tasks.set(rest)
}

export const providers = { claude: 'Claude Code', codex: 'Codex' }
const providerStore = createStore(localStorage.provider === 'codex' ? 'codex' : 'claude')
export const useProvider = () => useStore(providerStore)
export function setProvider(value) {
  localStorage.provider = value
  providerStore.set(value)
}

// Routes: #/view/detail/tab. An address without a hash is Today.
const views = ['today', 'jobs', 'applications', 'resume', 'review', 'insights', 'settings']
// Links from older versions name the copy in the query. Nothing else is kept there.
const linked = new URLSearchParams(location.search).get('resume')
if (location.search) history.replaceState(null, '', '/' + (location.hash || (linked ? '#/applications/' + encodeURIComponent(linked) : '')))
// Decided once by `start`, so going back to an address without a hash returns to the same view.
let home = null
function parse() {
  const [view, detail = '', tab = ''] = location.hash.replace(/^#\/?/, '').split('/')
  return views.includes(view) ? { view, detail, tab } : { view: home, detail: '', tab: '' }
}
const route = createStore(parse())
function changed() {
  route.set(parse())
}
// Every start opens Today, which names the next step. Without a profile the first-run screen opens.
export function start(profile) {
  home = profile ? 'today' : 'resume'
  changed()
}
addEventListener('hashchange', changed)
export const useRoute = () => useStore(route)
export function navigate(path, replace = false) {
  if (!replace) { location.hash = '#/' + path; return }
  history.replaceState(null, '', '#/' + path)
  changed()
}

// Text that would be lost if the window closed. Each module adds a test for its own.
export const unsaved = new Set()
addEventListener('beforeunload', e => {
  if ([...unsaved].some(test => test())) { e.preventDefault(); e.returnValue = '' }
})

// Jobs. Order changes only when the reader asks for it, so rows never move under the pointer.
// `latest` is the newest ranking, which Today reads. `rows` is what Jobs shows.
export const jobs = createStore({ rows: null, latest: null, waiting: null, search: {}, yc: {} })
const update = changes => jobs.set({ ...jobs.get(), ...changes })
let edits = 0
export const listed = job => !job.dismissed && (job.status !== 'closed' || job.saved || job.applied)
// A senior role waits behind its button, unless it is saved or applied.
export const held = job => job.senior && !job.saved && !job.applied

// Roles the newest ranking holds and Jobs does not show yet.
function take(rows, latest) {
  const shown = new Set(rows.map(job => job.id))
  const added = latest.filter(job => listed(job) && !shown.has(job.id))
  // Counted apart, because general and senior roles may be hidden.
  const senior = added.filter(held).length
  const general = added.filter(job => job.focus === '' && !job.senior).length
  update({ rows, latest, waiting: added.length ? { added: added.length - general - senior, general, senior } : null })
}

// `replace` takes the new order. 'open' is for a view that opens: it ranks again, and roles that wait keep waiting.
export async function loadJobs(replace = false) {
  const before = edits, profile = here()
  const latest = await api(about('/api/jobs'))
  // A profile opened meanwhile loads its own roles.
  if (profile !== here()) return
  // A role saved while this was loading would otherwise look unsaved again.
  if (before !== edits) return loadJobs(replace)
  const { rows, waiting } = jobs.get()
  const results = latest.filter(listed)
  let next = results
  if (rows?.some(job => job.inProfile)) {
    if (!replace) {
      const fresh = new Map(latest.map(job => [job.id, job]))
      // A row keeps its group and score, so none leaves the screen or a filter. One that is no longer stored has closed.
      next = rows.map(job => {
        const now = fresh.get(job.id)
        return now ? { ...now, focus: job.focus, senior: job.senior, inProfile: job.inProfile, score: job.score, band: job.band } : { ...job, status: 'closed' }
      })
    } else if (replace === 'open' && waiting) {
      const shown = new Set(rows.map(job => job.id))
      const again = results.filter(job => shown.has(job.id))
      if (again.some(job => job.inProfile)) next = again
    }
  }
  take(next, latest)
}
export function showWaiting() {
  const { latest } = jobs.get()
  take(latest.filter(listed), latest)
}

async function searchBoards(replace) {
  update({ search: { running: true } })
  const profile = here()
  try {
    const { failed } = await api(about('/api/jobs'), {})
    await loadJobs(replace && profile === here())
    const boards = preferences.get().data?.boards.length
    update({ search: { done: true, failed, offline: failed.length > 0 && failed.length === boards } })
  } catch (error) { update({ search: { error: error.message } }) }
}
async function readStartups() {
  if (jobs.get().yc.running) return
  update({ yc: { running: true } })
  try {
    for (;;) {
      const { pending, total, read, notRead, stopped, postings, postingsRead } = await api(about('/api/discover'), {})
      await loadJobs()
      update({ yc: { running: pending, total, read, notRead, stopped, postings, postingsRead } })
      if (!pending) return
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
  } catch (error) { update({ yc: { error: error.message } }) }
}

// Roles found by an hourly refresh wait behind a button like any others. The key is from an older version.
const hourly = createStore(localStorage.scan === 'true')
export const useHourly = () => useStore(hourly)
export function setHourly(on) {
  localStorage.scan = on
  hourly.set(on)
}
setInterval(() => { if (hourly.get()) refreshJobs() }, 3600000)

// Reads roles once per start, on the first view that shows them.
export function useJobs() {
  const { data: prefs, error } = useResource(preferences)
  useEffect(() => { if (prefs?.chosen && !jobs.get().search.done) refreshJobs() }, [prefs?.chosen, prefs?.active])
  return { prefs, error, state: useStore(jobs) }
}
// The role the reader shows. Without one in the address that is the first of the list.
export const reading = createStore('')
export const shortcutsOpen = createStore(false)

let queued = null
export async function refreshJobs(replace = false) {
  // Preferences changed during a search need one more search with the new ones.
  if (jobs.get().search.running) { if (replace) queued = here(); return }
  update({ search: { running: true } })
  try {
    if (!here()) {
      const data = await api('/api/preferences')
      if (!here()) preferences.put(data)
    }
    await loadJobs(replace)
  }
  catch (error) { return update({ search: { error: error.message } }) }
  readStartups()
  await searchBoards(replace)
  if (queued) {
    const same = queued === here()
    queued = null
    refreshJobs(same)
  }
}

export async function changeJob(id, changes) {
  edits++
  await api('/api/jobs/' + id, changes, 'PUT')
  edits++
  const has = list => list.some(job => job.id === id)
  // A role the newest ranking does not hold, such as one of another profile, is read first.
  if (jobs.get().rows && !changes.dismissed && !has(jobs.get().latest)) await loadJobs()
  const { rows, latest } = jobs.get()
  if (!rows) return
  // Without a mark, a role of another profile has no place here.
  const mark = list => list.map(job => job.id === id ? { ...job, ...changes } : job).filter(job => job.inProfile || job.saved || job.applied)
  const shown = mark(rows), next = mark(latest)
  // A role saved while it waits joins the end of the list, so no row moves.
  if ((changes.saved || changes.applied) && !has(shown)) shown.push(...next.filter(job => job.id === id))
  take(shown, next)
}

// A form names the profile it was opened for, which may no longer be the one on screen.
export async function savePreferences(changes, profile = here()) {
  const data = await api(about('/api/preferences', profile), changes, 'PUT')
  const same = profile === here()
  if (same) preferences.put(data)
  else preferences.load()
  refreshJobs(same)
}

// Puts a profile on screen with nothing left of the last one. Its stored roles are enough, so no board is read.
function show(data) {
  if (data.active === here()) return preferences.put(data)
  sessionStorage.removeItem('filter')
  update({ rows: null, latest: null, waiting: null, search: { ...jobs.get().search, error: undefined } })
  insights.put(undefined)
  preferences.put(data)
  const { view, detail } = route.get()
  if (view === 'jobs' && detail !== 'startups') navigate('jobs', true)
  if (data.chosen) loadJobs().catch(error => update({ search: { error: error.message } }))
}
let choices = 0
async function choose(request) {
  const choice = ++choices
  const data = await request
  // Two quick choices can be answered out of order. The last one wins.
  if (choice === choices) show(data)
}
export const openProfile = id => choose(api(`/api/search-profiles/${id}/open`, {}))
export const deleteProfile = id => choose(api('/api/search-profiles/' + id, {}, 'DELETE'))
export async function createProfile(input) {
  await choose(api(about('/api/search-profiles'), input))
  refreshJobs(true)
}
// Gives kinds of role a profile of their own. The profile stays open, and its stored roles are enough for its new list.
export async function splitProfile(profile, parts) {
  let data
  try { data = await api(`/api/search-profiles/${profile}/split`, parts) }
  catch (error) { if (error.status === 409) preferences.load(); throw error }
  if (profile !== here()) return preferences.load()
  preferences.put(data)
  if (jobs.get().rows) loadJobs(true).catch(() => { /* Jobs explains a list it cannot load */ })
}
// Every profile says which resume it uses. Without one of its own that is the master.
export const profileOf = (prefs, id = prefs?.active) => prefs?.profiles.find(p => p.id === id)
export const ownerOf = (prefs, slug) => slug ? prefs?.profiles.find(p => p.resume === slug) : undefined

// Makes the resume of a profile (POST), marks master changes as checked (PUT) or goes back to the master (DELETE).
export async function changeResume(profile, body, method) {
  const data = await api(`/api/search-profiles/${profile}/resume`, body, method)
  if (profile === here()) preferences.put(data)
  else preferences.load()
  if (method === 'DELETE' && jobs.get().rows) loadJobs(true).catch(() => { /* Jobs explains a list it cannot load */ })
  return data
}
// The server no longer knows a profile. If it is the one shown here, another window deleted it.
async function reopen() {
  const data = await api('/api/preferences').catch(() => null)
  if (!data) return
  if (data.profiles.some(p => p.id === here())) preferences.load()
  else show(data)
}

export function useElapsed(started) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!started) return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [started])
  const seconds = Math.max(0, Math.floor((now - started) / 1000))
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
