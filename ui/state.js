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

export async function api(path, body, method = 'POST') {
  let response
  try {
    response = await fetch(path, body === undefined ? {} : {
      method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body)
    })
  } catch {
    throw new Error('Jobseek is not responding. Check that it is still running, then try again.')
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) {
    const known = data.error && data.error !== 'Internal error'
    throw Object.assign(new Error(known ? data.error : 'Something went wrong inside Jobseek. Try again.'), { status: response.status })
  }
  return data
}

// Server data shared between views. It stays on screen while a fresh copy loads.
function resource(path) {
  const store = createStore({})
  return { ...store,
    put: data => store.set({ data }),
    async load() {
      try { store.set({ data: await api(path) }) }
      catch (error) { store.set({ ...store.get(), error: error.message }) }
    }
  }
}
export const preferences = resource('/api/preferences')
export const applications = resource('/api/variants')
export const insights = resource('/api/insights')
export const leads = resource('/api/leads')
export const gmail = resource('/api/gmail')
export function useResource(source) {
  useEffect(() => { source.load() }, [source])
  return useStore(source)
}

// Long provider calls outlive the view that started them.
const tasks = createStore({})
export async function run(key, provider, work) {
  if (tasks.get()[key]?.running) return
  const put = task => tasks.set({ ...tasks.get(), [key]: task })
  const previous = tasks.get()[key]?.value
  put({ running: true, started: Date.now(), provider, value: previous })
  try { put({ value: await work(provider) }) }
  catch (error) { put({ error, provider, value: previous }) }
}
export const useTask = key => useStore(tasks)[key] ?? {}

// The application builder keeps its own select, so that select's change event is the shared signal.
export const providers = { claude: 'Claude Code', codex: 'Codex' }
const providerStore = createStore(localStorage.provider === 'codex' ? 'codex' : 'claude')
export const useProvider = () => useStore(providerStore)
document.addEventListener('change', e => { if (e.target.id === 'provider') providerStore.set(e.target.value) })
export function setProvider(value) {
  const select = document.getElementById('provider')
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

const system = matchMedia('(prefers-color-scheme: dark)')
const themeStore = createStore(localStorage.theme || 'system')
export const useTheme = () => useStore(themeStore)
export const isDark = theme => theme === 'dark' || (theme === 'system' && system.matches)
export function setTheme(theme) {
  if (theme === 'system') delete localStorage.theme
  else localStorage.theme = theme
  document.documentElement.classList.toggle('dark', isDark(theme))
  themeStore.set(theme)
}
system.addEventListener('change', () => setTheme(themeStore.get()))

// Routes: #/view/detail. An address without a hash is the resume editor for ?resume, else the last view.
export const openSlug = new URLSearchParams(location.search).get('resume') || ''
const views = ['jobs', 'applications', 'resume', 'insights', 'settings']
// Fixed at load, so going back to an address without a hash returns to the same view.
const home = !openSlug && views.includes(localStorage.view) ? localStorage.view : 'resume'
function parse() {
  const [view, detail = ''] = location.hash.replace(/^#\/?/, '').split('/')
  return views.includes(view) ? { view, detail } : { view: home, detail: '' }
}
const route = createStore(parse())
localStorage.view = route.get().view
function changed() {
  route.set(parse())
  localStorage.view = route.get().view
}
addEventListener('hashchange', changed)
export const useRoute = () => useStore(route)
export function navigate(path, replace = false) {
  if (!replace) { location.hash = '#/' + path; return }
  history.replaceState(null, '', '#/' + path)
  changed()
}

// These two leave the page when another document is loaded, so pending edits are saved first.
export async function openDocument(slug) {
  // The editor shows its own save error.
  try { await window.flush() } catch { return navigate('resume') }
  if (slug === openSlug) navigate('resume')
  else window.go(slug)
}
export async function newApplication(url, posting) {
  if (!await window.start(true, url, posting)) navigate('resume')
}

// Jobs. Order changes only when the reader asks for it, so rows never move under the pointer.
export const jobs = createStore({ rows: null, waiting: null, search: {}, yc: {} })
const update = changes => jobs.set({ ...jobs.get(), ...changes })
let edits = 0
const listed = job => !job.dismissed && (job.status !== 'closed' || job.saved || job.applied)

export async function loadJobs(replace = false) {
  const before = edits
  const results = (await api('/api/jobs')).filter(listed)
  // A role saved while this was loading would otherwise look unsaved again.
  if (before !== edits) return loadJobs(replace)
  const { rows } = jobs.get()
  if (replace || !rows?.length) return update({ rows: results, waiting: null })
  const fresh = new Map(results.map(job => [job.id, job]))
  const shown = new Set(rows.map(job => job.id))
  const added = results.filter(job => !shown.has(job.id)).length
  update({ rows: rows.map(job => fresh.get(job.id) ?? job), waiting: added ? { added, results } : null })
}
export function showWaiting() {
  const state = new Map(jobs.get().rows.map(job => [job.id, job]))
  update({ rows: jobs.get().waiting.results.map(job => {
    const { saved, applied, dismissed } = state.get(job.id) ?? job
    return { ...job, saved, applied, dismissed }
  }), waiting: null })
}

async function searchBoards(replace) {
  update({ search: { running: true } })
  try {
    const { failed } = await api('/api/jobs', {})
    await loadJobs(replace)
    const boards = preferences.get().data?.boards.length
    update({ search: { done: true, failed, offline: failed.length > 0 && failed.length === boards } })
  } catch (error) { update({ search: { error: error.message } }) }
}
async function readStartups() {
  if (jobs.get().yc.running) return
  update({ yc: { running: true } })
  try {
    for (;;) {
      const { pending, total, read, notRead, stopped } = await api('/api/discover', {})
      await loadJobs()
      update({ yc: { running: pending, total, read, notRead, stopped } })
      if (!pending) return
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
  } catch (error) { update({ yc: { error: error.message } }) }
}

let queued = false
export async function refreshJobs(replace = false) {
  // Preferences changed during a search need one more search with the new ones.
  if (jobs.get().search.running) { queued ||= replace; return }
  update({ search: { running: true } })
  try { await loadJobs(replace) }
  catch (error) { return update({ search: { error: error.message } }) }
  readStartups()
  await searchBoards(replace)
  if (queued) { queued = false; refreshJobs(true) }
}

export async function changeJob(id, changes) {
  edits++
  await api('/api/jobs/' + id, changes, 'PUT')
  edits++
  const { rows } = jobs.get()
  if (rows && !changes.dismissed && !rows.some(job => job.id === id)) return loadJobs(true)
  if (rows) update({ rows: rows.map(job => job.id === id ? { ...job, ...changes } : job) })
}

export async function savePreferences(changes) {
  preferences.put(await api('/api/preferences', changes, 'PUT'))
  refreshJobs(true)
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
