import { ChevronDown } from 'lucide-react'
import { cn } from '@/ui/utils'

export function Select({ className, children, ...props }) {
  return <span className={cn('relative inline-flex', className)}>
    <select data-slot="select" className="h-8 w-full appearance-none truncate rounded-md border border-input bg-card pr-7 pl-2.5 text-sm transition-colors hover:bg-rail disabled:opacity-50" {...props}>{children}</select>
    <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute top-2 right-1.5 text-muted-foreground"/>
  </span>
}
