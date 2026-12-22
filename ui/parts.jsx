import { CircleAlert, FileDown, LoaderCircle, WifiOff, X } from 'lucide-react'
import { useState, useSyncExternalStore } from 'react'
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

export function Page({ title, actions, wide, children }) {
  return <main className={cn('mx-auto w-full px-5 pt-7 pb-16 sm:px-8', wide ? 'max-w-[1240px]' : 'max-w-[920px]')}>
    <header className="mb-6 flex min-h-8 flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{actions}
    </header>
    {children}
  </main>
}

export function Choice({ label, options, value, onChange }) {
  return <fieldset><legend className="sr-only">{label}</legend><div className="flex flex-wrap gap-2">{Object.entries(options).map(([key, text]) =>
    <label key={key} className="flex h-8 items-center gap-2 rounded-md border border-input bg-card px-2.5 text-sm transition-colors hover:bg-rail has-checked:border-primary has-checked:bg-wash">
      <input type="radio" name={label} checked={value === key} onChange={() => onChange(key)}/>{text}</label>)}</div></fieldset>
}

export function Tabs({ label, items, className }) {
  return <nav aria-label={label} className={cn('flex gap-4', className)}>{items.map(([path, text, here]) =>
    <a key={path} href={'#/' + path} aria-current={here ? 'page' : undefined}
      className={cn('flex items-center border-b-2 pt-0.5 text-base whitespace-nowrap transition-colors', here ? 'border-primary font-medium text-primary' : 'border-transparent text-muted-foreground hover:text-foreground')}>{text}</a>)}
  </nav>
}

// Asks before something that cannot be undone. `run` may fail; the reason stays in the dialog.
export function Ask({ open, onClose, title, action, run, children }) {
  const [state, setState] = useState({})
  async function go() {
    setState({ busy: true })
    try { await run(); setState({}); onClose() }
    catch (error) { setState({ error: error.message }) }
  }
  return <Dialog open={open} onOpenChange={next => { if (!next && !state.busy) { setState({}); onClose() } }} title={title} className="w-[min(440px,calc(100vw-24px))] p-5">
    <div className="text-muted-foreground">{children}</div>
    {state.error && <div className="mt-4"><Problem>{state.error}</Problem></div>}
    <div className="mt-5 flex flex-wrap gap-2">
      <Button variant="outline" disabled={state.busy} onClick={onClose}>Cancel</Button>
      <Button variant="destructive" disabled={state.busy} onClick={go}>{action}</Button>
    </div>
  </Dialog>
}

// One line about the last action, with a way back.
export function Notice({ error, children, undo, close }) {
  return <div role={error ? 'alert' : 'status'} className="flex shrink-0 items-center gap-2 border-t bg-card py-2 pr-2 pl-4 text-sm">
    <span className="min-w-0 flex-1 truncate" title={error}>{error ?? children}</span>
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
