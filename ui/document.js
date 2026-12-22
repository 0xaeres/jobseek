import { api, createStore, unsaved, useStore } from './state'

// One saved application. It outlives the pages that show it, so a failed save is retried after leaving them.
// These pages write the letter, email and other documents and never send the resume, which belongs to the editor.
const documents = new Map()
export function openDocument(slug) {
  if (!documents.has(slug)) documents.set(slug, create(slug))
  return documents.get(slug)
}
export const useDocument = slug => useStore(openDocument(slug))
unsaved.add(() => [...documents.values()].some(doc => doc.dirty()))
addEventListener('pagehide', () => { for (const doc of documents.values()) doc.rescue() })

function create(slug) {
  const path = '/api/variants/' + encodeURIComponent(slug)
  const store = createStore({ meta: {} })
  let pending = {}, stale = false, removed = false, version = 0, timer, chain = Promise.resolve()
  const put = changes => store.set({ ...store.get(), ...changes })
  const dirty = () => Object.keys(pending).length > 0
  async function read() {
    const { resume, meta, noContact } = await api(path)
    put({ resume, noContact, meta: { ...meta, ...pending }, version: ++version, problem: '' })
  }
  async function send() {
    clearTimeout(timer)
    if (removed || !dirty() && !stale) return
    const sent = pending
    put({ state: 'saving' })
    try {
      if (dirty()) await api(path + '/documents', sent, 'PUT')
      // Keep what was typed while this was on its way.
      pending = Object.fromEntries(Object.entries(pending).filter(([key, value]) => value !== sent[key]))
      stale = true
      await read()
      stale = false
      if (!dirty()) put({ state: 'saved', error: '' })
    } catch (error) {
      put({ state: 'failed', error: error.message })
      clearTimeout(timer)
      timer = setTimeout(save, 5000)
    }
  }
  const save = () => chain = chain.then(send)
  return { ...store, dirty,
    async load() {
      // The page is drawn from the file, so the editor's last edits go in first.
      try {
        await window.releaseEditor?.()
        await (chain = chain.then(read, read).catch(error => { put({ problem: error.message, missing: error.status === 404 }) }))
      } catch (error) { put({ problem: error.message }) }
    },
    change(changes) {
      if (removed) return
      pending = { ...pending, ...changes }
      put({ meta: { ...store.get().meta, ...changes }, state: 'editing' })
      clearTimeout(timer)
      timer = setTimeout(save, 300)
    },
    async flush() {
      // More may be typed while a save is on its way.
      do await save()
      while (dirty() && store.get().state !== 'failed')
      if (dirty()) throw new Error('Your changes could not be saved. ' + store.get().error)
    },
    // Claims are confirmed exactly as shown. The server ignores one whose sentence has changed since.
    confirm(claim) {
      const { document, text, warning } = claim
      this.change({ confirmClaims: [...pending.confirmClaims ?? [], { document, text, warning }] })
      return save()
    },
    // The server has already recorded this receipt.
    sent(receipt) { put({ meta: { ...store.get().meta, lastSent: receipt } }) },
    async remove() {
      await window.releaseEditor?.()
      await chain
      await api(path, {}, 'DELETE')
      removed = true
      pending = {}
      clearTimeout(timer)
      documents.delete(slug)
    },
    rescue() {
      const body = JSON.stringify(pending)
      if (dirty() && body.length < 60000) fetch(path + '/documents', { method: 'PUT', keepalive: true, headers: { 'content-type': 'application/json' }, body })
    }
  }
}
