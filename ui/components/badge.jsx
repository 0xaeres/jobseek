import { cva } from 'class-variance-authority'
import { cn } from '@/ui/utils'

const variants = cva("inline-flex h-6 w-fit shrink-0 items-center gap-1.5 rounded-full border border-transparent px-2.5 text-xs font-medium whitespace-nowrap tabular-nums [&_svg]:size-3.5 [&_svg]:shrink-0", {
  variants: { variant: {
    default: 'bg-wash text-primary',
    solid: 'bg-primary text-primary-foreground',
    secondary: 'bg-raised text-foreground',
    outline: 'border-border text-muted-foreground',
    caution: 'bg-caution-wash text-caution',
    destructive: 'bg-destructive/12 text-destructive'
  } },
  defaultVariants: { variant: 'default' }
})
export const Badge = ({ className, variant, ...props }) => <span data-slot="badge" className={cn(variants({ variant }), className)} {...props}/>
