import { Menu as Primitive } from '@base-ui/react/menu'
import { cn } from '@/ui/utils'

export const Menu = Primitive.Root
export const MenuTrigger = Primitive.Trigger
export const MenuSeparator = () => <Primitive.Separator className="my-1 border-t"/>
export function MenuContent({ children, align = 'end', anchor, ...props }) {
  return <Primitive.Portal>
    <Primitive.Positioner sideOffset={6} align={align} anchor={anchor} collisionPadding={12} className="z-20">
      <Primitive.Popup className="min-w-44 rounded-xl border bg-card p-1 shadow-float outline-none! transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0" {...props}>{children}</Primitive.Popup>
    </Primitive.Positioner>
  </Primitive.Portal>
}
// `keys` names the shortcut that does the same.
export function MenuItem({ children, keys, className, ...props }) {
  return <Primitive.Item className={cn('flex h-8 cursor-default items-center gap-2 rounded-md px-2 text-base outline-none! data-disabled:opacity-50 data-highlighted:bg-wash data-highlighted:text-primary [&_svg]:size-4 [&_svg]:shrink-0', className)} {...props}>
    {children}{keys && <span className="ml-auto pl-6 text-sm text-muted-foreground">{keys}</span>}
  </Primitive.Item>
}
