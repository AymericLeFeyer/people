// Confirmation avant une action destructive, sous forme de promesse : `if (await confirm({...})) …`
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import { AlertDialog as A } from 'radix-ui';
import { Button } from '@/components/ui/button';

interface Ask { title: string; body?: ReactNode; action: string; danger?: boolean }
const Ctx = createContext<(a: Ask) => Promise<boolean>>(async () => false);
export const useConfirm = () => useContext(Ctx);

export function ConfirmProvider({ children }: { children: ReactNode }) {
  const [ask, setAsk] = useState<Ask | null>(null);
  const resolver = useRef<(v: boolean) => void>(() => {});
  const confirm = useCallback((a: Ask) => new Promise<boolean>((resolve) => { resolver.current = resolve; setAsk(a); }), []);
  const close = (v: boolean) => { resolver.current(v); setAsk(null); };
  return (
    <Ctx.Provider value={confirm}>
      {children}
      <A.Root open={!!ask} onOpenChange={(o) => { if (!o) close(false); }}>
        <A.Portal>
          <A.Overlay className="fixed inset-0 z-50 bg-graphite/40" />
          <A.Content className="fixed left-1/2 top-1/2 z-50 w-[min(440px,92vw)] -translate-x-1/2 -translate-y-1/2 rounded-xl border border-line bg-surface p-5 shadow-xl">
            <A.Title className="font-display text-lg font-semibold">{ask?.title}</A.Title>
            <A.Description asChild><div className="mt-2 text-sm text-muted">{ask?.body}</div></A.Description>
            <div className="mt-5 flex justify-end gap-2">
              <A.Cancel asChild><Button>Annuler</Button></A.Cancel>
              <A.Action asChild><Button variant={ask?.danger ? 'danger' : 'default'} onClick={() => close(true)}>{ask?.action}</Button></A.Action>
            </div>
          </A.Content>
        </A.Portal>
      </A.Root>
    </Ctx.Provider>
  );
}
