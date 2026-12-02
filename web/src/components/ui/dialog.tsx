import type { ComponentProps, ReactNode } from 'react';
import { Dialog as D } from 'radix-ui';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

export const Dialog = D.Root;
export const DialogTrigger = D.Trigger;
export const DialogClose = D.Close;

/** Fenêtre centrée sur grand écran, feuille qui monte du bas sur mobile. */
export function DialogContent({ className, children, title, description, wide, ...p }: ComponentProps<typeof D.Content> & { title: ReactNode; description?: ReactNode; wide?: boolean }) {
  return (
    <D.Portal>
      <D.Overlay className="fixed inset-0 z-50 bg-graphite/40 backdrop-blur-[1px] data-[state=open]:animate-in" />
      <D.Content
        className={cn(
          'fixed z-50 flex max-h-[92dvh] flex-col bg-surface shadow-xl outline-none',
          'inset-x-0 bottom-0 rounded-t-2xl border-t border-line',
          'sm:inset-auto sm:left-1/2 sm:top-[8vh] sm:-translate-x-1/2 sm:rounded-xl sm:border',
          wide ? 'sm:w-[min(760px,94vw)]' : 'sm:w-[min(520px,94vw)]',
          className,
        )}
        {...p}
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 pb-3 pt-4">
          <div>
            <D.Title className="font-display text-lg font-semibold">{title}</D.Title>
            {description ? <D.Description className="text-sm text-muted">{description}</D.Description> : <D.Description className="sr-only">{title}</D.Description>}
          </div>
          <D.Close className="-mr-1 rounded-md p-1 text-muted hover:bg-sunken" aria-label="Fermer"><X className="size-5" /></D.Close>
        </div>
        <div className="overflow-y-auto px-5 py-4 pb-[max(1rem,env(safe-area-inset-bottom))]">{children}</div>
      </D.Content>
    </D.Portal>
  );
}
