import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { Button } from './components/button'
import { Card, CardContent } from './components/card'
import { Input } from './components/input'
import { Textarea } from './components/textarea'
import { extractCV } from './cv'
import { Choice, Loading, Page, Problem, TaskStatus } from './parts'
import { tidy } from './resume'
import { api, createStore, forget, providers, run, setProvider, useProvider, useStore, useTask } from './state'

// One import in progress, from a file or pasted text. Nothing is written before it is reviewed and saved.
const current = createStore(null)
export const useImport = () => useStore(current)
let turns = 0
const put = changes => current.set({ ...current.get(), ...changes })
export const pasteText = () => current.set({ id: ++turns, text: '' })
export function cancelImport() {
  if (current.get()) forget('import:' + current.get().id)
  current.set(null)
}
export async function readCV(files) {
  if (!files.length) return
  const id = ++turns, [file] = files
  current.set({ id, name: file.name, reading: true, text: '' })
  let found
  try {
    if (files.length > 1) throw new Error('Choose one CV at a time.')
    found = { text: await extractCV(file) }
  } catch (error) { found = { error: error.message } }
  if (current.get()?.id === id) put({ ...found, reading: false })
}
function build(provider) {
  const { id, text } = current.get()
  return run('import:' + id, provider, async provider => {
    const { resume } = await api('/api/import-text', { text: text.trim(), provider })
    if (typeof resume?.basics?.name !== 'string' || !resume.basics.name.trim()) throw new Error('Check that your name appears at the top of the text and try again.')
    const draft = tidy(resume)
    const response = await fetch('/api/import-preview', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(draft) })
    if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error ?? 'The result could not be shown. Try again.')
    const html = await response.text()
    if (current.get()?.id === id) put({ draft, html })
  })
}

// Opens the file chooser. The input stays in the page, so a menu that closes does not take it away.
export function useCVFile() {
  const input = useRef(null)
  const field = <input ref={input} type="file" hidden aria-label="CV file" accept=".pdf,.docx,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    onChange={e => { readCV([...e.target.files]); e.target.value = '' }}/>
  return [field, () => input.current.click()]
}

// `first` means there is no master resume yet. `replaces` means the master resume already holds something.
export function Import({ item, doc, first, replaces, done }) {
  const provider = useProvider()
  const task = useTask('import:' + item.id)
  const [state, setState] = useState({})
  const [field, choose] = useCVFile()
  const title = item.draft ? 'Check your resume' : item.name ? 'Import CV' : 'Import from text'
  const cancel = <Button variant="outline" disabled={state.busy} onClick={cancelImport}>Cancel</Button>
  async function save() {
    setState({ busy: true })
    try {
      // The server refuses if another tab created a resume meanwhile.
      await doc.write(() => api('/api/import-json', item.draft, 'POST', first ? { headers: { 'if-none-match': '*' } } : {}), { replace: true })
      cancelImport()
      done()
    } catch (error) { setState({ error: error.message }) }
  }
  if (item.draft) return <Page narrow title={title}>
    <p className="max-w-[68ch] text-muted-foreground">Compare it with your original. {first && !replaces ? 'Nothing is saved yet.' : 'Saving replaces your current master resume. Saved applications keep their own copies.'}</p>
    <iframe srcDoc={item.html} sandbox="" title="Imported resume preview" className="mt-5 h-[60dvh] w-full rounded-xl border bg-(--sheet)"/>
    {state.error && <div className="mt-4"><Problem>{state.error}</Problem></div>}
    <div className="mt-5 flex flex-wrap gap-2"><Button disabled={state.busy} onClick={save}>{state.busy ? 'Saving…' : first ? 'Save master resume' : 'Replace master resume'}</Button>
      <Button variant="outline" disabled={state.busy} onClick={() => { forget('import:' + item.id); put({ draft: null }) }}>Back to the text</Button>{cancel}</div>
  </Page>
  if (item.reading) return <Page narrow title={title}><p className="mb-4 text-muted-foreground">Reading {item.name}…</p><Loading label={'Reading ' + item.name} rows={3}/><div className="mt-5">{cancel}</div></Page>
  if (item.error) return <Page narrow title={title}>{field}<Problem action={<Button size="sm" onClick={choose}>Choose another file</Button>}>{item.name}: {item.error}</Problem><div className="mt-5">{cancel}</div></Page>
  return <Page narrow title={title}>
    <Card><CardContent><form className="grid gap-5" onSubmit={e => { e.preventDefault(); build(provider) }}>
      <label className="grid gap-1.5 text-sm font-medium">{item.name ? `Text found in ${item.name}` : 'Paste your existing resume'}
        <Textarea rows={14} required value={item.text} disabled={task.running} onChange={e => put({ text: e.target.value })}/></label>
      <Choice label="Assistant" options={providers} value={provider} onChange={setProvider}/>
      <p className="text-sm text-muted-foreground">{item.name && 'Your file stays on this computer. '}{providers[provider]} receives all of the text above, including contact details, and sorts it into sections. You check the result before it is saved.</p>
      <TaskStatus task={task} doing="Sorting your experience" start={build}/>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={task.running || !item.text.trim()}>Build resume</Button>{cancel}</div>
    </form></CardContent></Card>
  </Page>
}

const details = [['name', 'Full name', 'name', 'text'], ['label', 'Professional title', 'organization-title', 'text'], ['email', 'Email', 'email', 'email'], ['city', 'City', 'address-level2', 'text']]
export function FirstRun({ doc, done }) {
  const basics = doc.get().resume.basics ?? {}
  const [manual, setManual] = useState(false)
  const [over, setOver] = useState(false)
  const [draft, setDraft] = useState({ ...basics, city: basics.location?.city })
  const [state, setState] = useState({})
  const [field, choose] = useCVFile()
  async function create(event) {
    event.preventDefault()
    setState({ busy: true })
    try {
      await doc.write(() => api('/api/profile', Object.fromEntries(details.map(([key]) => [key, String(draft[key] ?? '').trim()]))))
      done()
    } catch (error) { setState({ error: error.message }) }
  }
  return <main className="mx-auto w-full max-w-[640px] px-5 py-[max(2rem,9vh)] sm:px-8">
    <ol aria-label="Getting started" className="mb-10 flex flex-wrap gap-x-6 gap-y-2 text-sm">{['Add your CV', 'Say what you want', 'Get ranked roles'].map((text, i) => <li key={text} aria-current={i ? undefined : 'step'} className={'flex items-center gap-2 ' + (i ? 'text-muted-foreground' : 'font-medium')}>
      <span className={'grid size-6 place-items-center rounded-full text-xs font-semibold ' + (i ? 'bg-raised' : 'bg-primary text-primary-foreground')}>{i + 1}</span>{text}</li>)}</ol>
    <h1 className="text-2xl font-semibold tracking-tight">{manual ? 'Your personal details' : 'Start with your CV'}</h1>
    {manual ? <form onSubmit={create} className="mt-2 grid gap-4">
      <p className="mb-2 text-muted-foreground">Your name is enough for now. You can add the rest later.</p>
      {details.map(([key, label, complete, type]) => <label key={key} className="grid gap-1.5 text-sm font-medium">{label}
        <Input className="font-normal" type={type} autoComplete={complete} required={key === 'name'} pattern={key === 'name' ? '.*\\S.*' : undefined}
          value={draft[key] ?? ''} onChange={e => setDraft({ ...draft, [key]: e.target.value })}/></label>)}
      {state.error && <Problem>{state.error}</Problem>}
      <div className="mt-2 flex flex-wrap gap-2"><Button type="submit" disabled={state.busy}>{state.busy ? 'Saving…' : 'Save personal details'}</Button>
        <Button variant="outline" onClick={() => setManual(false)}>Back to CV import</Button></div>
    </form> : <>
      <p className="mt-2 text-muted-foreground">Jobseek turns it into your master resume. Every application starts from that, and roles are ranked against it.</p>
      <div aria-label="Drop your CV" role="group" className={'mt-7 grid justify-items-center gap-4 rounded-xl border border-dashed px-4 py-14 ' + (over ? 'border-primary bg-wash' : 'border-input')}
        onDragOver={e => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={e => { e.preventDefault(); setOver(false); readCV([...e.dataTransfer.files]) }}>
        {field}<Button size="lg" onClick={choose}><Upload/>Import CV</Button>
        <p className="text-sm text-muted-foreground">Or drop a PDF or Word file here, up to 10 MB.</p>
      </div>
      <p className="mt-4 text-sm text-muted-foreground">The file is read on this computer. You review the text before an assistant sees it, and the result before it is saved.</p>
      <div className="mt-6 flex flex-wrap gap-2 border-t pt-6"><Button variant="outline" onClick={() => setManual(true)}>Start from scratch</Button>
        <Button variant="outline" onClick={pasteText}>Paste text instead</Button></div>
    </>}
  </main>
}
