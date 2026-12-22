import { CircleAlert, LoaderCircle, WifiOff } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Button } from './components/button'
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

export function Page({ title, actions, children }) {
  return <main className="mx-auto w-full max-w-[920px] px-5 pt-7 pb-16 sm:px-8">
    <header className="mb-6 flex min-h-8 flex-wrap items-center justify-between gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>{actions}
    </header>
    {children}
  </main>
}
