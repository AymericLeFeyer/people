import type { ComponentProps, ReactNode } from 'react';
import { Checkbox as C, Switch as S } from 'radix-ui';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export function Checkbox({ className, ...p }: ComponentProps<typeof C.Root>) {
  return (
    <C.Root className={cn('grid size-[18px] shrink-0 place-items-center rounded border border-pencil bg-surface data-[state=checked]:border-ink data-[state=checked]:bg-ink data-[state=checked]:text-ink-fg', className)} {...p}>
      <C.Indicator><Check className="size-3.5" strokeWidth={3} /></C.Indicator>
    </C.Root>
  );
}

export function Switch({ className, ...p }: ComponentProps<typeof S.Root>) {
  return (
    <S.Root className={cn('relative h-5 w-9 shrink-0 rounded-full bg-pencil transition-colors data-[state=checked]:bg-ink', className)} {...p}>
      <S.Thumb className="block size-4 translate-x-0.5 rounded-full bg-white shadow transition-transform data-[state=checked]:translate-x-[18px]" />
    </S.Root>
  );
}

/** Case à cocher avec son libellé, cliquable en entier. */
export function CheckRow({ checked, onChange, children, hint }: { checked: boolean; onChange: (v: boolean) => void; children: ReactNode; hint?: ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2.5 py-1">
      <Checkbox checked={checked} onCheckedChange={(v) => onChange(v === true)} className="mt-0.5" />
      <span className="text-[15px]">{children}{hint && <span className="block text-xs text-muted">{hint}</span>}</span>
    </label>
  );
}
