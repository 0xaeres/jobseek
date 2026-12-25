import { CircleAlert, FileDown, LoaderCircle, WifiOff, X } from 'lucide-react'
import { useId, useState, useSyncExternalStore } from 'react'
import { Badge } from './components/badge'
import { Button, buttonVariants } from './components/button'
import { Dialog } from './components/dialog'
import { cn } from './utils'
import { httpsUrl } from './text'
import { providers, setProvider, useElapsed } from './state'

export const Skeleton = ({ className }) => <div className={cn('rounded-md bg-muted motion-safe:animate-pulse', className)}/>

export function Loading({ label, rows = 6, className = 'h-12' }) {
  return <div role="status" className="grid gap-3">
    <span className="sr-only">{label}</span>
    {Array.from({ length: rows }, (_, i) => <Skeleton key={i} className={className}/>)}
  </div>
}

export function Problem({ children, retry, action }) {
  return <div role="alert" className="flex items-start gap-2 text-sm">
    <CircleAlert size={16} className="mt-0.5 shrink-0 text-destructive"/>
    <div className="grid justify-items-start gap-2">
      <p>{children}</p>
      {(retry || action) && <div className="flex flex-wrap gap-2">
        {action}{retry && <Button variant="outline" size="sm" onClick={retry}>Try again</Button>}
      </div>}
    </div>
  </div>
}

// Progress, failure and the switch to the other assistant for one provider call.
export function TaskStatus({ task, doing, start }) {
  const elapsed = useElapsed(task.running && task.started)
  if (task.running) return <div className="flex items-start gap-2 text-sm">
    <LoaderCircle size={16} className="mt-0.5 shrink-0 text-muted-foreground motion-safe:animate-spin"/>
    <p><span role="status">{doing} with {providers[task.provider]}.</span> <span className="tabular-nums" aria-hidden="true">{elapsed}</span>
      <span className="block text-muted-foreground">You can keep working. The result will appear here.</span></p>
  </div>
  if (!task.error) return null
  const other = task.provider === 'codex' ? 'claude' : 'codex'
  return <Problem retry={() => start(task.provider)} action={task.error.status && task.error.status !== 400 &&
    <Button size="sm" onClick={() => { setProvider(other); start(other) }}>Use {providers[other]} instead</Button>}>{task.error.message}</Problem>
}

export function ExternalLink({ href, children, className }) {
  const url = httpsUrl(href)
  return url ? <a href={url} target="_blank" rel="noreferrer" className={cn('link', className)}>{children}</a> : null
}

const listen = f => { addEventListener('online', f); addEventListener('offline', f); return () => { removeEventListener('online', f); removeEventListener('offline', f) } }
export function Offline({ children }) {
  const online = useSyncExternalStore(listen, () => navigator.onLine)
  return online ? null : <p role="status" className="flex items-center gap-2 text-sm text-caution"><WifiOff size={16} className="shrink-0"/>You are offline. {children}</p>
}

// `narrow` is for forms and reviews, which are read line by line.
export function Page({ title, actions, help, narrow, children }) {
  return <main className={cn('page pb-20', narrow && '[--page:60rem]')}>
    <header className="flex min-h-17 flex-wrap items-center justify-between gap-x-6 gap-y-3 py-2">
      <h1 className="min-w-0 text-xl font-semibold tracking-tight text-balance">{title}</h1>{actions}
    </header>
    {help && <p className="mb-7 max-w-[76ch] text-muted-foreground tabular-nums">{help}</p>}
    {children}
  </main>
}

// A company's initial, so a list can be scanned by employer.
export const Monogram = ({ name, className }) => <span aria-hidden="true" className={cn('grid size-9 shrink-0 place-items-center rounded-lg bg-raised text-base font-semibold text-foreground/85 select-none', className)} data-initial={[...name || '?'][0].toUpperCase()}/>

const bands = { strong: ['Strong', 'default'], possible: ['Possible', 'secondary'], stretch: ['Stretch', 'outline'] }
export const MatchBadge = ({ job, long }) => <Badge variant={bands[job.band][1]}>{bands[job.band][0]}{long && ' match'} {job.score}</Badge>

// The score set large, so a list can be compared by eye. A strong match is the normal case, so only weaker ones are named.
export const Score = ({ job, className }) => <span className={cn('shrink-0 text-xs whitespace-nowrap tabular-nums', job.band === 'stretch' ? 'text-muted-foreground' : 'text-foreground', className)}><span className={job.band === 'strong' ? 'sr-only' : undefined}>{bands[job.band][0]}</span> <span className={cn('ml-0.5 text-xl leading-none tracking-tight', job.band === 'strong' ? 'font-semibold' : 'font-normal')}>{job.score}</span></span>

export function Empty({ icon: Icon, title, children, action }) {
  return <div className="grid justify-items-center gap-2 glass rounded-xl px-6 py-14 text-center">
    <span className="mb-2 grid size-11 place-items-center rounded-xl bg-raised text-muted-foreground"><Icon size={22}/></span>
    <h2 className="text-lg font-semibold">{title}</h2>
    <p className="max-w-[52ch] text-muted-foreground">{children}</p>
    {action && <div className="mt-4">{action}</div>}
  </div>
}

export function Choice({ label, options, value, onChange }) {
  // Two entries can share a label, and radio buttons with one name are one group.
  const name = useId()
  return <fieldset><legend className="sr-only">{label}</legend><div className="flex flex-wrap gap-2">{Object.entries(options).map(([key, text]) =>
    <label key={key} className={chip}>
      <input type="radio" name={name} checked={value === key} onChange={() => onChange(key)}/>{text}</label>)}</div></fieldset>
}
export const chip = 'flex h-9 items-center gap-2 rounded-lg border border-input bg-well px-3 text-sm transition-colors hover:bg-raised has-checked:border-primary has-checked:lit has-checked:font-medium'

// `items` are [path, text, current, icon].
export function Tabs({ label, items, className }) {
  return <nav aria-label={label} className={cn('flex gap-1 rounded-[14px] bg-well p-1', className)}>{items.map(([path, text, here, icon]) =>
    <a key={path} href={'#/' + path} aria-current={here ? 'page' : undefined}
      className={cn('flex h-8 items-center gap-2 rounded-[10px] px-3 text-sm font-medium whitespace-nowrap transition-colors', here ? 'bg-wash text-foreground' : 'text-muted-foreground hover:text-foreground')}>{icon}{text}</a>)}
  </nav>
}

// A segmented filter. `options` are [key, text, count].
export function Segments({ label, options, value, onChange, className }) {
  return <div role="group" aria-label={label} className={cn('flex w-fit gap-0.5 rounded-lg bg-well p-0.5', className)}>{options.map(([key, text, n]) =>
    <Button key={key} variant="ghost" size="sm" aria-pressed={value === key} onClick={() => onChange(key)} className="px-2.5 text-muted-foreground aria-pressed:bg-wash aria-pressed:text-foreground">
      {text}{n !== undefined && <> <span className="font-normal tabular-nums">{n}</span></>}</Button>)}</div>
}

// Asks before something that cannot be undone, or that changes a lot at once. `run` may fail; the reason stays in the dialog.
export function Ask({ open, onClose, title, action, variant = 'destructive', disabled, run, children }) {
  const [state, setState] = useState({})
  async function go() {
    setState({ busy: true })
    try { await run(); setState({}); onClose() }
    catch (error) { setState({ error: error.message }) }
  }
  return <Dialog open={open} onOpenChange={next => { if (!next && !state.busy) { setState({}); onClose() } }} title={title} className="w-[min(460px,calc(100vw-24px))] overflow-y-auto p-6">
    <div className="text-muted-foreground">{children}</div>
    {state.error && <div className="mt-4"><Problem>{state.error}</Problem></div>}
    <div className="mt-6 flex flex-wrap gap-2">
      <Button variant="outline" disabled={state.busy} onClick={onClose}>Cancel</Button>
      <Button variant={variant} disabled={state.busy || disabled} onClick={go}>{action}</Button>
    </div>
  </Dialog>
}

// One line about the last action, with a way back.
export function Notice({ error, children, undo, close }) {
  return <div role={error ? 'alert' : 'status'} className="glass-float m-3 flex shrink-0 animate-reveal items-center gap-2 rounded-[14px] py-2 pr-2 pl-4 text-sm">
    <span className="min-w-0 flex-1 truncate" title={error}>{error || children}</span>
    {undo && <Button variant="outline" size="sm" onClick={undo}>Undo</Button>}
    <Button variant="ghost" size="icon-sm" aria-label="Close message" onClick={close}><X/></Button>
  </div>
}

export const SaveFailed = ({ doc, error }) => <Problem retry={() => doc.flush().catch(() => {})}>Save failed: {error.replace(/\.?$/, '.')} Your text is kept here, and Jobseek tries again every few seconds.</Problem>

// A download that waits for the last edit to be saved.
export function Download({ href, before, className, children, ...props }) {
  async function click(event) {
    if (!before.dirty()) return
    event.preventDefault()
    const link = event.currentTarget
    try { await before.flush(); link.click() } catch { /* The page shows the save error. */ }
  }
  return <a href={href} download onClick={click} className={cn(buttonVariants({ variant: 'outline' }), className)} {...props}><FileDown/>{children}</a>
}
