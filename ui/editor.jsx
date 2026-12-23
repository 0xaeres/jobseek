import { useDeferredValue, useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { ArrowLeft, ChevronRight, ClipboardPaste, Copy, Ellipsis, FileDown, FileJson, FileUp, GripVertical, ArrowRight, MoveDown, MoveUp, Plus, Redo2, Sparkles, Trash2, Undo2 } from 'lucide-react'
import { Button, buttonVariants } from './components/button'
import { Card } from './components/card'
import { Dialog } from './components/dialog'
import { Input } from './components/input'
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from './components/menu'
import { Textarea } from './components/textarea'
import { openDocument, useDocument } from './document'
import { FirstRun, Import, pasteText, useCVFile, useImport } from './imports'
import { Pages } from './pages'
import { Ask, Download, Loading, Notice, Page, Problem, SaveFailed } from './parts'
import { Check } from './preferences'
import { MasterChanged, quoted, useSavedMaster } from './profiles'
import { assign, hint, missing as unfinished, keyOf, rewrite, valueAt } from './resume'
import { api, createStore, navigate, ownerOf, preferences, useResource, useStore } from './state'
import { cn } from './utils'

const states = { editing: 'Editing', saving: 'Saving', saved: 'Saved', failed: 'Not saved' }
const text = value => typeof value === 'string' || typeof value === 'number' ? String(value) : ''
const some = (values, by) => values.map(text).filter(Boolean).join(by)
const dates = item => some([item.startDate, item.endDate], ' – ')
const words = value => Array.isArray(value) ? value.join(', ') : ''

const start = ['startDate', 'Start'], end = ['endDate', 'End']
// In print order. `line` gives the title, detail and dates of a closed row.
const sections = [
  ['skills', { title: 'Technical skills', one: 'Skill group', fields: [['name', 'Name', 'wide'], ['keywords', 'Keywords', 'list']], line: item => [text(item.name), words(item.keywords)] }],
  ['work', { title: 'Professional experience', one: 'Role', bullets: true, line: item => [text(item.position), text(item.name), dates(item)],
    fields: [['position', 'Position'], ['name', 'Company'], ['location', 'Location', 'wide'], start, end, ['summary', 'Role summary', 'area']] }],
  ['projects', { title: 'Projects', one: 'Project', bullets: true, line: item => [text(item.name), text(item.description) || words(item.keywords), dates(item)],
    fields: [['name', 'Name'], ['url', 'URL'], ['description', 'Description', 'area'], start, end, ['keywords', 'Keywords', 'list']] }],
  ['education', { title: 'Education', one: 'Education', line: item => [some([item.studyType, item.area], ' in '), text(item.institution), dates(item)],
    fields: [['institution', 'Institution', 'wide'], ['studyType', 'Degree'], ['area', 'Field of study'], start, end, ['score', 'Score']] }],
  ['awards', { title: 'Awards', one: 'Award', line: item => [text(item.title), text(item.awarder), text(item.date)],
    fields: [['title', 'Title', 'wide'], ['awarder', 'Awarder'], ['date', 'Date'], ['summary', 'Summary', 'area']] }]
]
const profiles = { one: 'Profile', fields: [['network', 'Network'], ['username', 'Username'], ['url', 'URL', 'wide']], line: item => [text(item.network), text(item.url) || text(item.username)] }
const contact = [['name', 'Name'], ['label', 'Title'], ['email', 'Email'], ['phone', 'Phone'], ['url', 'Website', 'wide'], ['location.city', 'City'], ['location.region', 'Region']]

// Open rows stay open when the view changes.
const opened = createStore(new Set())
function setOpen(key, open) {
  const next = new Set(opened.get())
  next[open ? 'add' : 'delete'](key)
  opened.set(next)
}

export function Editor({ detail: slug }) {
  const doc = openDocument(slug)
  const { resume, problem } = useDocument(slug)
  const { data: prefs, error: unread } = useResource(preferences)
  useSavedMaster()
  const item = useImport()
  // Decided when the file is read, so clearing the name while editing does not end the session.
  const [first, setFirst] = useState(resume ? false : null)
  useEffect(() => {
    let here = true
    doc.load().then(() => { if (here) setFirst(!slug && !doc.dirty() && !!doc.get().resume && !doc.get().resume.basics?.name?.trim()) })
    return () => { here = false }
  }, [doc])
  const filled = ['skills', 'work', 'projects', 'education', 'awards'].some(key => resume?.[key]?.length) || Object.values(resume?.basics ?? {}).some(value => text(value).trim())
  if (item && !slug) return <Import key={item.id} item={item} doc={doc} first={!!first} replaces={filled} done={() => setFirst(false)}/>
  // What belongs above the form depends on the preferences. Waiting for them keeps the form from moving once it shows.
  if (!resume && !problem || first === null || !prefs && !unread) return <div className="p-6 sm:p-8"><Loading label="Loading your resume" className="h-14"/></div>
  if (first) return <FirstRun doc={doc} done={() => setFirst(false)}/>
  return <Workspace slug={slug} doc={doc} prefs={prefs}/>
}

function Workspace({ slug, doc, prefs }) {
  const owner = ownerOf(prefs, slug)
  const { resume, meta, state, error, problem, missing, held, loading } = useDocument(slug)
  const [pane, setPane] = useState('edit')
  const [notice, setNotice] = useState(null)
  const [said, setSaid] = useState('')
  const [target, setTarget] = useState(null)
  const shown = useDeferredValue(resume)
  const readable = resume && (!problem || doc.dirty())
  // Moves focus once the change that needs it is on screen. The first field that exists gets it.
  const focus = useRef(null)
  focus.current = target
  const wanted = () => focus.current?.map(id => document.getElementById(id)).find(Boolean)
  useLayoutEffect(() => {
    const field = target && wanted()
    if (!field) return
    field.focus()
    if (field.tagName === 'TEXTAREA') field.setSelectionRange(field.value.length, field.value.length)
  }, [target])

  // Opens whatever hides a field, then focuses it.
  function reveal(path) {
    const { resume } = doc.get(), parts = path.split('.')
    setPane('edit')
    if (parts[0] === 'basics' && parts[1] !== 'summary') setOpen('basics', true)
    const row = parts[1] === 'profiles' ? parts.slice(0, 3) : parts.slice(0, 2)
    const entry = parts.length > row.length && valueAt(resume, row.join('.'))
    if (entry && typeof entry === 'object') setOpen(keyOf(entry), true)
    setTarget([path, row.join('.'), parts[0]])
  }
  function undo(redo) {
    const where = redo ? doc.redo() : doc.undo()
    if (where === undefined) return setSaid(redo ? 'Nothing to redo.' : 'Nothing to undo.')
    setSaid(redo ? 'Change made again.' : 'Change undone.')
    if (where) reveal(where)
  }
  const keys = useRef()
  keys.current = event => {
    if (event.key.toLowerCase() !== 'z' || !(event.metaKey || event.ctrlKey) || event.altKey || document.querySelector('[role=dialog]')) return
    event.preventDefault()
    undo(event.shiftKey)
  }
  useEffect(() => {
    const onKey = event => keys.current(event)
    addEventListener('keydown', onKey)
    return () => removeEventListener('keydown', onKey)
  }, [])

  const set = (path, value, typed) => doc.edit(assign(resume, path, value), path, typed)
  const list = path => valueAt(resume, path) ?? []
  const edit = { resume, set, list, focus: setTarget, wanted,
    change: (path, value, where) => doc.edit(assign(resume, path, value), where, true),
    // Follows the field that was in use, or the row itself, to its new place.
    move(path, from, to, what) {
      const items = list(path)
      if (to < 0 || to >= items.length || to === from) return
      const next = items.toSpliced(from, 1).toSpliced(to, 0, items[from])
      const active = document.activeElement?.id ?? '', row = `${path}.${from}`
      set(path, next)
      setSaid(`${what} moved to position ${to + 1} of ${items.length}.`)
      setTarget([`${path}.${to}${active.startsWith(row + '.') ? active.slice(row.length) : ''}`, `${path}.${to}`])
    },
    remove(path, at, what, quiet) {
      const items = list(path)
      doc.edit(assign(resume, path, items.toSpliced(at, 1)), `${path}.${at}`)
      if (!quiet) setNotice({ what, resume: doc.get().resume })
      const near = quiet ? Math.max(0, at - 1) : Math.min(at, items.length - 2)
      setTarget([`${path}.${near}`, path + '.add'])
    }
  }
  const title = !slug ? 'Master resume' : owner ? `Resume for ${owner.name}` : [meta.company, meta.title].filter(Boolean).join(' · ') || slug
  if (missing) return <Page title="Resume not found"><p className="mb-4 text-muted-foreground">Its application may have been deleted.</p><a href="#/applications" className="link">All applications</a></Page>
  // Undoing a removal is offered only while it is the last change.
  const removed = notice?.resume === resume && notice
  const nothing = readable && !Object.values(resume.basics ?? {}).some(value => text(value).trim()) && !sections.some(([key]) => resume[key]?.length)
  return <main className="flex h-full flex-col">
    <header className="flex h-16 shrink-0 items-center gap-2 border-b px-4 sm:px-6">
      {slug && <a href={owner ? '#/resume' : `#/applications/${slug}/resume`} className={cn(buttonVariants({ variant: 'ghost' }), '-ml-2 max-xl:w-8 max-xl:px-0')} title={owner ? 'Master resume' : 'Back to application'}><ArrowLeft/><span className="max-xl:sr-only">{owner ? 'Master resume' : 'Back to application'}</span></a>}
      <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight" title={title}>{title}</h1>
      <span role="status" className="ml-1 shrink-0 text-sm text-muted-foreground">{states[state]}</span>
      <div className="ml-auto flex shrink-0 gap-2">
        <a href={owner ? '#/review/' + slug : slug ? `#/applications/${slug}/review` : '#/review'} aria-label="Ask the builder" title="Ask the builder" className={cn(buttonVariants({ variant: 'outline' }), 'max-lg:w-8 max-lg:px-0')}><Sparkles/><span className="max-lg:hidden">Ask the builder</span></a>
        <Download href={(slug ? '/api/variants/' + slug : '/api') + '/export.pdf'} before={doc} aria-label="Download PDF" title="Download PDF" className={cn(buttonVariants(), 'max-sm:w-8 max-sm:px-0')}><span className="max-sm:hidden">Download PDF</span></Download>
        <More slug={slug} doc={doc} undo={undo} report={error => setNotice({ error })}/>
      </div>
    </header>
    <p role="status" className="sr-only">{said}</p>
    {!readable ? <div className="max-w-[68ch] p-6 sm:p-8"><Problem retry={doc.load}>Your resume could not be read, so editing is off to protect it. {problem}</Problem></div> : <>
      <div role="group" aria-label="Show" className="flex shrink-0 gap-0.5 border-b px-4 py-2 sm:px-5 rail:hidden">
        {[['edit', 'Edit'], ['preview', 'Preview']].map(([key, label]) => <Button key={key} variant="ghost" size="sm" aria-pressed={pane === key} onClick={() => setPane(key)} className="aria-pressed:bg-input">{label}</Button>)}
      </div>
      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)] rail:grid-cols-[minmax(0,11fr)_minmax(0,12fr)]">
        <section aria-label="Editor" className={cn('flex min-h-0 flex-col rail:border-r', pane !== 'edit' && 'max-rail:hidden')}>
          {/* Closed while the file is read or replaced, so nothing typed can undo that. */}
          <div inert={held || loading} className="min-h-0 flex-1 overflow-y-auto px-4 pt-6 pb-20 sm:px-6">
            {state === 'failed' && <div className="mb-5"><SaveFailed doc={doc} error={error}/></div>}
            <Belongs owner={owner} master={!slug} prefs={prefs}/>
            <Guide resume={resume} slug={slug} prefs={prefs} reveal={reveal} empty={nothing}/>
            <Form edit={edit}/>
          </div>
          {notice?.error ? <Notice error={notice.error} close={() => setNotice(null)}/>
            : removed && <Notice undo={() => { setNotice(null); undo() }} close={() => setNotice(null)}>Removed {removed.what}</Notice>}
        </section>
        <div className={cn('min-h-0', pane !== 'preview' && 'max-rail:hidden')}><Pages resume={shown} onPick={reveal}/></div>
      </div>
    </>}
  </main>
}

// Says which search profile a resume belongs to, or from the master, which profiles have their own.
function Belongs({ owner, master, prefs }) {
  if (owner) return <div className="mb-7 grid gap-4">
    <p className="max-w-[68ch] text-sm text-muted-foreground wrap-anywhere">This is the resume of your search profile {quoted(owner.name)}. Its ranking, fit checks, skill insights and new applications use it. Your master resume is separate.</p>
    <MasterChanged key={owner.id} profile={owner}/></div>
  const own = master && prefs?.profiles.filter(p => p.resume)
  return own?.length > 0 && <div className="mb-7 text-sm wrap-anywhere"><p className="text-muted-foreground">These search profiles use their own resume, so changes here do not reach them:</p>
    <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">{own.map(({ id, name, resume }) => <li key={id}><a className="link" href={'#/resume/' + resume}>{name}</a></li>)}</ul></div>
}

// Names the next missing part, or after a first import the step that follows. Nothing shows once both are done.
function Guide({ resume, slug, prefs, reveal, empty }) {
  const next = unfinished(resume)
  if (!next && (slug || !prefs || prefs.chosen)) return null
  return <Card as="section" aria-label="Next step" className="mb-7 flex flex-wrap items-center justify-between gap-x-5 gap-y-3 border-primary/35 bg-wash px-5 py-4">
    <div className="min-w-0 flex-1 basis-56"><p className="font-medium">{next ? next.title : 'Your resume is ready'}</p>
      <p className="mt-0.5 text-sm text-foreground/80">{empty ? 'This resume is empty. The page beside it follows as you type.' : next ? next.why : 'Next, say what you are looking for and Jobseek ranks roles against it.'}</p></div>
    {next ? <Button variant="outline" onClick={() => reveal(next.path)}>Go there</Button> : <a href="#/jobs" className={buttonVariants()}>Choose preferences<ArrowRight/></a>}
  </Card>
}

const mac = navigator.platform.startsWith('Mac')
const command = key => mac ? 'Cmd+' + key : 'Ctrl+' + key
const swap = way => (mac ? 'Option+' : 'Alt+') + way

function More({ slug, doc, undo, report }) {
  const [field, choose] = useCVFile()
  const json = useRef(null)
  const [upload, setUpload] = useState(null)
  const [copying, setCopying] = useState(false)
  const steps = doc.steps()
  async function chosen(event) {
    const [file] = event.target.files
    event.target.value = ''
    if (!file) return
    try { setUpload({ name: file.name, resume: JSON.parse(await file.text()) }) }
    catch { report(`${file.name} is not valid JSON.`) }
  }
  async function download() {
    try { await doc.flush() } catch { return /* The page shows the save error. */ }
    Object.assign(document.createElement('a'), { href: (slug ? '/api/variants/' + slug : '/api') + '/export.json', download: '' }).click()
  }
  return <>
    {field}<input ref={json} type="file" hidden aria-label="JSON file" accept=".json,application/json" onChange={chosen}/>
    <Menu>
      <MenuTrigger render={<Button variant="outline" size="icon" aria-label="More actions" title="More actions"/>}><Ellipsis/></MenuTrigger>
      <MenuContent>
        <MenuItem disabled={!steps.undo} onClick={() => undo()} keys={command('Z')}><Undo2/>Undo</MenuItem>
        <MenuItem disabled={!steps.redo} onClick={() => undo(true)} keys={mac ? 'Shift+Cmd+Z' : 'Ctrl+Shift+Z'}><Redo2/>Redo</MenuItem>
        <MenuSeparator/>
        {!slug && <><MenuItem onClick={choose}><FileUp/>Import CV</MenuItem><MenuItem onClick={pasteText}><ClipboardPaste/>Import from text</MenuItem>
          <MenuItem onClick={() => json.current.click()}><FileJson/>Upload JSON</MenuItem></>}
        <MenuItem onClick={download}><FileDown/>Download JSON</MenuItem>
        <MenuItem onClick={() => setCopying(true)}><Copy/>New copy</MenuItem>
      </MenuContent>
    </Menu>
    <Ask open={!!upload} onClose={() => setUpload(null)} title="Replace your master resume?" action="Replace resume" run={() => doc.write(() => api('/api/import-json', upload.resume), { replace: true })}>
      Everything in it is replaced by {upload?.name}. Saved applications keep their own copies.</Ask>
    <Dialog open={copying} onOpenChange={setCopying} title="New copy" className="w-[min(460px,calc(100vw-24px))] p-6"><NewCopy doc={doc} close={() => setCopying(false)}/></Dialog>
  </>
}

function NewCopy({ doc, close }) {
  const [state, setState] = useState({})
  async function create(event) {
    event.preventDefault()
    const form = new FormData(event.target)
    setState({ busy: true })
    try {
      await doc.flush()
      const { slug } = await api('/api/variants', { title: form.get('title').trim(), company: '', resume: form.get('copy') && doc.get().resume || {} })
      close()
      navigate('resume/' + slug)
    } catch (error) { setState({ error: error.message }) }
  }
  return <form onSubmit={create} className="grid gap-4">
    <p className="text-muted-foreground">A separate resume you can change without touching this one. It is kept under Applications.</p>
    <label className="grid gap-1 text-sm font-medium">Name<Input name="title" required maxLength={100} pattern=".*\S.*" placeholder="Platform engineering" className="font-normal"/></label>
    <Check name="copy" defaultChecked>Start with the text of this resume</Check>
    {state.error && <Problem>{state.error}</Problem>}
    <div className="flex gap-2"><Button type="submit" disabled={state.busy}>{state.busy ? 'Creating…' : 'Create copy'}</Button><Button variant="outline" onClick={close}>Cancel</Button></div>
  </form>
}

const Heading = ({ children, ...props }) => <h2 className="mb-3 text-lg font-semibold" {...props}>{children}</h2>
const grid = 'grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-3 @min-[420px]:grid-cols-2'

function Form({ edit }) {
  const { resume } = edit
  const basics = resume.basics ?? {}
  const open = useStore(opened).has('basics')
  return <div className="@container grid grid-cols-[minmax(0,1fr)] gap-9">
    <section aria-label="Personal details">
      <Heading>Personal details</Heading>
      <Card className="overflow-hidden px-1">
        <Summary id="basics" open={open} toggle={() => setOpen('basics', !open)} line={[text(basics.name) || 'Your name', some([basics.label, basics.email, basics.phone, basics.location?.city], ' · ')]}/>
        {open && <div id="basics.panel" className="grid grid-cols-[minmax(0,1fr)] gap-5 pt-2 pr-3 pb-5 pl-7">
          <div className={grid}>{contact.map(([key, label, type]) => <Field key={key} edit={edit} path={'basics.' + key} label={label} type={type}/>)}</div>
          <div><h3 className="mb-1 font-medium">Profiles</h3><Entries edit={edit} path="basics.profiles" kind={profiles}/></div>
        </div>}
      </Card>
    </section>
    <section aria-label="Professional summary">
      <Heading id="summary">Professional summary</Heading>
      <Area edit={edit} path="basics.summary" aria-labelledby="summary"/>
    </section>
    {sections.map(([key, kind]) => <section key={key} aria-label={kind.title}><Heading>{kind.title}</Heading><Entries edit={edit} path={key} kind={kind}/></section>)}
  </div>
}

function Summary({ id, open, toggle, line: [title, detail, dates], untitled }) {
  return <button type="button" id={id} aria-expanded={open} aria-controls={open ? id + '.panel' : undefined} onClick={toggle}
    className="group/row flex min-h-14 w-full min-w-0 items-center gap-2 rounded-md px-1 py-2 text-left -outline-offset-2! hover:bg-muted">
    <ChevronRight size={16} className={cn('shrink-0 text-muted-foreground transition-transform', open && 'rotate-90')}/>
    <span className="min-w-0 flex-1"><span className={cn('block truncate text-base', title ? 'font-medium' : 'text-muted-foreground')}>{title || untitled}</span>
      {detail && <span className="block truncate text-sm text-muted-foreground">{detail}</span>}</span>
    {dates && <span className="max-w-[45%] shrink-0 truncate pr-1 text-sm text-muted-foreground tabular-nums">{dates}</span>}
  </button>
}

function Area({ edit, path, ...props }) {
  return <Textarea id={path} rows={2} className="field-sizing-content resize-none" value={text(valueAt(edit.resume, path))} onChange={e => edit.set(path, e.target.value.trim() ? e.target.value : undefined, true)} {...props}/>
}

const parse = value => value.split(',').map(word => word.trim()).filter(Boolean)
// Keeps what was typed, such as a trailing comma, while the list itself stays the same.
function List({ edit, path }) {
  const value = valueAt(edit.resume, path) ?? []
  const [typed, setTyped] = useState(words(value))
  const same = parse(typed).join('\n') === value.join('\n')
  return <Textarea id={path} rows={1} className="field-sizing-content resize-none" aria-describedby={path + '.help'} value={same ? typed : words(value)} onBlur={() => setTyped(words(value))}
    onChange={e => { setTyped(e.target.value); edit.set(path, parse(e.target.value).length ? parse(e.target.value) : undefined, true) }}/>
}

function Field({ edit, path, label, type }) {
  return <div className={cn('grid content-start gap-1.5', type && 'col-span-full')}>
    <label htmlFor={path} className="text-sm font-medium">{label}</label>
    {type === 'area' ? <Area edit={edit} path={path}/> : type === 'list' ? <><List edit={edit} path={path}/><p id={path + '.help'} className="text-xs text-muted-foreground">Separate with commas.</p></>
      : <Input id={path} autoComplete="off" value={text(valueAt(edit.resume, path))} onChange={e => edit.set(path, e.target.value.trim() ? e.target.value : undefined, true)}/>}
  </div>
}

function Entries({ edit, path, kind }) {
  const items = edit.list(path), one = kind.one.toLowerCase(), open = useStore(opened)
  function add() {
    const entry = kind.bullets ? { highlights: [] } : {}
    setOpen(keyOf(entry), true)
    edit.set(path, [...items, entry])
    edit.focus([`${path}.${items.length}.${kind.fields[0][0]}`])
  }
  return <>
    {items.length > 0 && <Card as="ol" className="divide-y px-1">{items.map((item, i) => {
      const at = `${path}.${i}`, key = keyOf(item), line = kind.line(item), name = line[0] || `${one} ${i + 1}`
      return <Item key={key} edit={edit} path={path} at={i} count={items.length} name={name} label={`${kind.one} ${i + 1}`} grip="mt-4">
        <Summary id={at} open={open.has(key)} toggle={() => setOpen(key, !open.has(key))} line={line} untitled={`New ${one}`}/>
        {open.has(key) && <div id={at + '.panel'} className="grid grid-cols-[minmax(0,1fr)] gap-5 pt-2 pr-3 pb-5 pl-7">
          <div className={grid}>{kind.fields.map(([field, label, type]) => <Field key={field} edit={edit} path={`${at}.${field}`} label={label} type={type}/>)}</div>
          {kind.bullets && <Bullets edit={edit} path={at + '.highlights'}/>}
        </div>}
      </Item>
    })}</Card>}
    <Button id={path + '.add'} variant="ghost" size="sm" className="mt-2 text-primary hover:text-primary" onClick={add}><Plus/>Add {one}</Button>
  </>
}

function Bullets({ edit, path }) {
  const entry = path.slice(0, path.lastIndexOf('.')), items = edit.list(path), help = useId()
  function add(at) {
    edit.set(path, items.toSpliced(at, 0, ''))
    edit.focus([`${path}.${at}`])
  }
  function onKey(event, i) {
    if (event.nativeEvent.isComposing || event.altKey || event.metaKey || event.ctrlKey) return
    if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); add(i + 1) }
    else if (event.key === 'Backspace' && !items[i]) { event.preventDefault(); edit.remove(path, i, '', true) }
  }
  return <div role="group" aria-label="Bullets">
    <h3 className="mb-1.5 text-sm font-medium">Bullets</h3>
    <p id={help} className="sr-only">Enter adds the next bullet. Backspace removes an empty one. {swap('Up')} and {swap('Down')} move it.</p>
    {items.length > 0 && <ol className="grid grid-cols-[minmax(0,1fr)] gap-2">{items.map((line, i) => {
      const advice = hint(line), id = `${path}.${i}`
      return <Item key={i} edit={edit} path={path} at={i} count={items.length} name={`Bullet ${i + 1}`} label={`Bullet ${i + 1}`} className="-ml-6 gap-1" grip="mt-1.5">
        <Textarea id={id} rows={1} aria-label={`Bullet ${i + 1}`} aria-describedby={advice ? `${id}.hint ${help}` : help} className="block field-sizing-content resize-none" value={line}
          onKeyDown={e => onKey(e, i)} onChange={e => edit.change(entry, rewrite(valueAt(edit.resume, entry), i, e.target.value), id)}/>
        {advice && <p id={id + '.hint'} className="mt-0.5 text-xs text-muted-foreground">{advice}</p>}
      </Item>
    })}</ol>}
    <Button id={path + '.add'} variant="ghost" size="sm" className="mt-1.5 -ml-1.5 text-primary hover:text-primary" onClick={() => add(items.length)}><Plus/>Add bullet</Button>
  </div>
}

// A row that can be moved: drag its handle, press Alt and an arrow key anywhere in it, or choose from the handle's menu.
function Item({ edit, path, at, count, name, label, className, grip, children }) {
  const [menu, setMenu] = useState(false)
  const handle = useRef(null), dragged = useRef(false)
  const move = to => edit.move(path, at, to, name)
  function onKey(event) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!by || !event.altKey || event.metaKey || event.ctrlKey) return
    event.preventDefault()
    event.stopPropagation()
    move(at + by)
  }
  return <li aria-label={label} onKeyDown={onKey} className={cn('group/item relative flex gap-0.5 data-dragging:opacity-50', className)}>
    <Button ref={handle} variant="ghost" id={`${path}.${at}.handle`} aria-label={`Move or remove ${name}`} aria-haspopup="menu" aria-expanded={menu} title={`Drag to move, or click for more. ${swap('Up')} and ${swap('Down')} also move it.`}
      className={cn('h-6 w-5 cursor-grab touch-none px-0 text-muted-foreground', grip)} onPointerDown={e => drag(e, at, dragged, move)} onClick={() => { if (!dragged.current) setMenu(true) }}><GripVertical/></Button>
    <div className="min-w-0 flex-1">{children}</div>
    <Menu open={menu} onOpenChange={setMenu}><MenuContent anchor={handle} align="start" finalFocus={() => edit.wanted() ?? handle.current}>
      <MenuItem disabled={at === 0} onClick={() => move(at - 1)} keys={swap('Up')}><MoveUp/>Move up</MenuItem>
      <MenuItem disabled={at === count - 1} onClick={() => move(at + 1)} keys={swap('Down')}><MoveDown/>Move down</MenuItem>
      <MenuItem onClick={() => edit.remove(path, at, name)}><Trash2/>Remove</MenuItem>
    </MenuContent></Menu>
  </li>
}

// Shows where the row would land and moves it on release. Escape cancels.
function drag(event, from, dragged, move) {
  if (event.button) return
  const grip = event.currentTarget, list = grip.closest('ol'), rows = [...list.children], scroller = list.closest('.overflow-y-auto')
  const begun = event.clientY
  let to = null
  const clear = () => { for (const row of rows) { delete row.dataset.drop; delete row.dataset.dragging } }
  function over({ clientY }) {
    if (to === null && Math.abs(clientY - begun) < 5) return
    dragged.current = true
    const edge = scroller.getBoundingClientRect()
    if (clientY < edge.top + 40) scroller.scrollBy(0, -16)
    else if (clientY > edge.bottom - 40) scroller.scrollBy(0, 16)
    to = rows.filter(row => { const { top, height } = row.getBoundingClientRect(); return clientY > top + height / 2 }).length
    clear()
    rows[from].dataset.dragging = ''
    if (to === rows.length) rows.at(-1).dataset.drop = 'after'
    else rows[to].dataset.drop = 'before'
  }
  function finish({ type }) {
    stop.abort()
    clear()
    // The click that ends a drag must not open the menu.
    setTimeout(() => { dragged.current = false })
    if (type === 'pointerup' && to !== null) move(to > from ? to - 1 : to)
  }
  const stop = new AbortController(), { signal } = stop
  grip.setPointerCapture(event.pointerId)
  for (const type of ['pointerup', 'pointercancel']) grip.addEventListener(type, finish, { signal })
  grip.addEventListener('pointermove', over, { signal })
  addEventListener('keydown', e => { if (e.key === 'Escape') { e.preventDefault(); finish(e) } }, { signal })
}
