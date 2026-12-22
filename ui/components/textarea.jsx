import { cn } from '@/ui/utils'

export function Textarea({ className, ...props }) {
  return <textarea className={cn('w-full resize-y rounded-md border border-input bg-card px-2.5 py-2 text-base font-normal', className)} {...props}/>
}
