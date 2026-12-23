import { Dialog as Primitive } from '@base-ui/react/dialog'
import { cn } from '@/ui/utils'

export function Dialog({ open, onOpenChange, title, hideTitle, finalFocus, className, children }) {
  return <Primitive.Root open={open} onOpenChange={onOpenChange}>
    <Primitive.Portal>
      <Primitive.Backdrop className="fixed inset-0 z-30 bg-scrim transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0"/>
      <Primitive.Popup finalFocus={finalFocus} className={cn('fixed top-[14vh] left-1/2 z-30 max-h-[72vh] w-[min(560px,calc(100vw-24px))] -translate-x-1/2 overflow-hidden rounded-xl border bg-card shadow-float transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0', className)}>
        <Primitive.Title className={hideTitle ? 'sr-only' : 'mb-2 text-xl font-semibold tracking-tight'}>{title}</Primitive.Title>
        {children}
      </Primitive.Popup>
    </Primitive.Portal>
  </Primitive.Root>
}
