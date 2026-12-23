import { cn } from '@/ui/utils'

export function Textarea({ className, ...props }) {
  return <textarea className={cn('w-full resize-y rounded-md border border-input bg-background px-3 py-2 leading-relaxed text-base font-normal', className)} {...props}/>
}
