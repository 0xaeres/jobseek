import { cn } from '@/ui/utils'

const part = (slot, base, Tag = 'div') => ({ className, as: As = Tag, ...props }) => <As data-slot={slot} className={cn(base, className)} {...props}/>
export const Card = part('card', 'rounded-xl border bg-card text-card-foreground')
export const CardHeader = part('card-header', 'grid gap-1 px-5 pt-5 sm:px-6')
export const CardTitle = part('card-title', 'text-lg leading-snug font-semibold', 'h2')
export const CardDescription = part('card-description', 'max-w-[68ch] text-muted-foreground', 'p')
export const CardContent = part('card-content', 'px-5 py-5 sm:px-6')
export const CardFooter = part('card-footer', 'flex flex-wrap items-center gap-2 border-t px-5 py-4 sm:px-6')
