import type { ComponentProps } from 'react';
import { DropdownMenu as M } from 'radix-ui';
import { cn } from '@/lib/utils';

export const Menu = M.Root;
export const MenuTrigger = M.Trigger;
export const MenuLabel = ({ className, ...p }: ComponentProps<typeof M.Label>) => <M.Label className={cn('px-2 py-1.5 text-xs text-muted', className)} {...p} />;
export const MenuSeparator = () => <M.Separator className="my-1 h-px bg-line" />;

export function MenuContent({ className, ...p }: ComponentProps<typeof M.Content>) {
  return (
    <M.Portal>
      <M.Content sideOffset={4} align="end" className={cn('z-50 min-w-48 rounded-lg border border-line bg-surface p-1 shadow-lg', className)} {...p} />
    </M.Portal>
  );
}
export function MenuItem({ className, danger, ...p }: ComponentProps<typeof M.Item> & { danger?: boolean }) {
  return <M.Item className={cn('flex cursor-pointer select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-sunken data-[disabled]:opacity-50 [&_svg]:size-4', danger && 'text-berry', className)} {...p} />;
}
