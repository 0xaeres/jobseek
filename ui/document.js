import { filled, tidy } from './resume'
import { api, createStore, unsaved, useStore } from './state'

// One file on disk: a saved application by its slug, or the master resume under ''.
// The editor, the application pages and the builder all change it here, one at a time, so none can overwrite another.
// It outlives the pages that show it, so a failed save keeps its text and is retried after leaving them.
const documents = new Map()
export function openDocument(slug) {
  if (!documents.has(slug)) documents.set(slug, create(slug))
  return documents.get(slug)
}
export const useDocument = slug => useStore(openDocument(slug))
unsaved.add(() => [...documents.values()].some(doc => doc.dirty()))
addEventListener('pagehide', () => { for (const doc of documents.values()) doc.rescue() })

function create(slug) {
  const path = slug ? '/api/variants/' + encodeURIComponent(slug) : '/api/resume'
  const target = slug ? path + '/documents' : path
  const store = createStore({ meta: {} })
  let pending = {}, stale = false, removed = false, version = 0, timer, chain = Promise.resolve()
  let saving
  let past = [], future = [], typing = '', typedAt = 0
  const put = changes => store.set({ ...store.get(), ...changes })
  const dirty = () => Object.keys(pending).length > 0
  const body = ({ resume, ...rest }) => slug ? { ...rest, ...resume && { resume: filled(resume) } } : filled(resume)
  // Runs after everything already waiting. A failure does not stop what comes next.
  const queue = work => {
    const done = chain.then(work)
    chain = done.catch(() => {})
    return done
  }
  async function read() {
    const data = await api(path)
    const { resume, meta, noContact } = slug ? data : { resume: data }
    const mine = store.get().resume, { resume: typed, ...unsent } = pending
    // An unchanged file keeps the version on screen, with its blank lines and its undo steps.
    const same = mine && (typed || JSON.stringify(filled(mine)) === JSON.stringify(resume))
    if (!same) past = future = []
    put({ resume: same ? mine : tidy(resume), noContact, meta: { ...meta, ...unsent }, version: ++version, problem: '', missing: false })
  }
  const failed = error => put({ problem: error.message, missing: error.status === 404 })
  async function send() {
    clearTimeout(timer)
    if (removed || !dirty() && !stale) return
    const sent = pending
    saving = new AbortController()
    put({ state: 'saving' })
    try {
      if (dirty()) await api(target, body(sent), 'PUT', saving)
      // Keep what was typed while this was on its way.
      pending = Object.fromEntries(Object.entries(pending).filter(([key, value]) => value !== sent[key]))
      stale = !!slug
      // The server checks the letter and email again whenever an application changes.
      if (stale) await read()
      stale = false
      if (!dirty()) put({ state: 'saved', error: '' })
    } catch (error) {
      put({ state: 'failed', error: error.message })
      clearTimeout(timer)
      timer = setTimeout(save, 5000)
    }
  }
  const save = () => queue(send)
  function step(from, to) {
    const last = from.at(-1)
    if (!last || store.get().held) return
    const { resume } = store.get()
    from.pop()
    to.push({ resume, where: last.where })
    typing = ''
    doc.change({ resume: last.resume })
    return last.where
  }
  const doc = { ...store, dirty,
    async load() {
      put({ loading: true })
      await save()
      await queue(read).catch(failed)
      put({ loading: false })
    },
    change({ resume = store.get().resume, ...changes }) {
      if (removed || store.get().held) return
      pending = { ...pending, ...changes, ...resume !== store.get().resume && { resume } }
      put({ resume, meta: { ...store.get().meta, ...changes }, state: 'editing' })
      clearTimeout(timer)
      timer = setTimeout(save, 300)
    },
    // A change made in the editor, which can be undone. Typing in one place without a pause is one step.
    edit(resume, where, typed) {
      if (store.get().held) return
      const now = Date.now()
      if (!typed || typing !== where || now - typedAt > 1000) past.push({ resume: store.get().resume, where })
      typing = typed ? where : ''
      typedAt = now
      future = []
      doc.change({ resume })
    },
    undo: () => step(past, future),
    redo: () => step(future, past),
    steps: () => ({ undo: past.length > 0, redo: future.length > 0 }),
    async flush() {
      // More may be typed while a save is on its way.
      do await save()
      while (dirty() && store.get().state !== 'failed')
      if (dirty()) throw new Error('Your changes could not be saved. ' + store.get().error)
    },
    // `work` writes this file by another route, such as a review or an import. Nothing can be typed until its result is read.
    // `replace` drops unsaved edits, because the whole file is about to be replaced. They can still be undone.
    async write(work, { replace } = {}) {
      put({ held: true })
      try {
        if (!replace) await doc.flush()
        const result = await queue(work)
        if (replace) pending = {}
        const { resume } = store.get()
        try { await queue(read) }
        // The old text must not be edited and saved over what was just written.
        catch (error) { failed(error); put({ resume: undefined }) }
        if (resume && store.get().resume !== resume) past = [{ resume, where: '' }]
        put({ state: 'saved', error: '' })
        return result
      } finally { put({ held: false }) }
    },
    // Claims are confirmed exactly as shown. The server ignores one whose sentence has changed since.
    confirm(claim) {
      const { document, text, warning } = claim
      doc.change({ confirmClaims: [...pending.confirmClaims ?? [], { document, text, warning }] })
      return save()
    },
    // The server has already recorded this receipt.
    sent(receipt) { put({ meta: { ...store.get().meta, lastSent: receipt } }) },
    async remove() {
      await chain
      await api(path, {}, 'DELETE')
      removed = true
      pending = {}
      clearTimeout(timer)
      documents.delete(slug)
    },
    rescue() {
      if (!dirty()) return
      const text = JSON.stringify(body(pending))
      // Browsers refuse a larger request from a closing page.
      if (text.length >= 60000) return
      // This request holds everything the save on its way does, which must not arrive after it.
      saving?.abort()
      fetch(target, { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json' }, body: text })
    }
  }
  return doc
}
