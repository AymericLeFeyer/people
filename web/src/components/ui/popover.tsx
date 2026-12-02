import type { ComponentProps } from 'react';
import { Popover as P } from 'radix-ui';
import { cn } from '@/lib/utils';

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export function PopoverContent({ className, ...p }: ComponentProps<typeof P.Content>) {
  return (
    <P.Portal>
      <P.Content sideOffset={4} align="start" className={cn('z-50 w-[var(--radix-popover-trigger-width)] min-w-64 rounded-lg border border-line bg-surface p-0 shadow-lg', className)} {...p} />
    </P.Portal>
  );
}
