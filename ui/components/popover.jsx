import { Popover as Primitive } from '@base-ui/react/popover'
import { cn } from '@/ui/utils'

export const Popover = Primitive.Root
export const PopoverTrigger = Primitive.Trigger
export const PopoverClose = Primitive.Close
export function PopoverContent({ title, className, children, align = 'end' }) {
  return <Primitive.Portal>
    <Primitive.Positioner sideOffset={6} align={align} collisionPadding={12} className="z-20">
      <Primitive.Popup className={cn('max-h-(--available-height) max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl border bg-card p-4 shadow-float transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0', className)}>
        <Primitive.Title className="mb-3 text-base font-semibold">{title}</Primitive.Title>
        {children}
      </Primitive.Popup>
    </Primitive.Positioner>
  </Primitive.Portal>
}
