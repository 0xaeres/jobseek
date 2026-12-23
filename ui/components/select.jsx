import { ChevronDown } from 'lucide-react'
import { cn } from '@/ui/utils'

export function Select({ className, children, ...props }) {
  return <span className={cn('relative inline-flex', className)}>
    <select data-slot="select" className="h-9 w-full appearance-none truncate rounded-md border border-input bg-background pr-8 pl-3 text-sm transition-colors hover:bg-raised disabled:opacity-50" {...props}>{children}</select>
    <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute top-2.5 right-2.5 text-muted-foreground"/>
  </span>
}
