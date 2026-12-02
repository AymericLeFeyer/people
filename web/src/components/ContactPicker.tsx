// Choix d'une ou plusieurs personnes, avec recherche.
import { useMemo, useState } from 'react';
import { Command } from 'cmdk';
import { Check, ChevronsUpDown, X } from 'lucide-react';
import { useContacts } from '@/lib/queries';
import { fullName, shownName } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import { Avatar } from './common';

interface Props {
  value: number[];
  onChange: (ids: number[]) => void;
  single?: boolean;
  placeholder?: string;
  /** Contacts proposés en premier (ex. invités du Noël choisi). */
  suggested?: number[];
  id?: string;
}

export function ContactPicker({ value, onChange, single, placeholder = 'Choisir…', suggested = [], id }: Props) {
  const { data: contacts = [] } = useContacts();
  const [open, setOpen] = useState(false);
  const byId = useMemo(() => new Map(contacts.map((c) => [c.id, c])), [contacts]);
  const list = useMemo(() => {
    const s = new Set(suggested);
    return contacts.filter((c) => !c.hidden || value.includes(c.id)).sort((a, b) => Number(s.has(b.id)) - Number(s.has(a.id)));
  }, [contacts, suggested, value]);
  const toggle = (cid: number) => {
    if (single) { onChange([cid]); setOpen(false); return; }
    onChange(value.includes(cid) ? value.filter((x) => x !== cid) : [...value, cid]);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button id={id} type="button" role="combobox" aria-expanded={open}
          className="flex min-h-9 w-full flex-wrap items-center gap-1 rounded-md border border-line bg-surface px-2 py-1 text-left text-[15px]">
          {value.length === 0 && <span className="px-1 text-muted">{placeholder}</span>}
          {value.map((cid) => {
            const c = byId.get(cid);
            if (!c) return null;
            return (
              <span key={cid} className="inline-flex items-center gap-1 rounded-full bg-ink-soft py-0.5 pl-0.5 pr-2 text-sm text-ink">
                <Avatar c={c} size="sm" className="size-5 text-[9px]" />{shownName(c)}
                {!single && (
                  <span role="button" tabIndex={-1} aria-label={`Retirer ${shownName(c)}`} className="-mr-1 rounded-full p-0.5 hover:bg-ink/15"
                    onClick={(e) => { e.stopPropagation(); onChange(value.filter((x) => x !== cid)); }}>
                    <X className="size-3" />
                  </span>
                )}
              </span>
            );
          })}
          <ChevronsUpDown className="ml-auto size-4 text-muted" />
        </button>
      </PopoverTrigger>
      <PopoverContent>
        <Command filter={(v, search) => (v.toLowerCase().includes(search.toLowerCase()) ? 1 : 0)}>
          <Command.Input autoFocus placeholder="Rechercher…" className="h-10 w-full border-b border-line bg-transparent px-3 outline-none" />
          <Command.List className="max-h-64 overflow-y-auto p-1">
            <Command.Empty className="p-3 text-sm text-muted">Personne de ce nom.</Command.Empty>
            {list.map((c) => (
              <Command.Item key={c.id} value={`${c.id} ${fullName(c)} ${c.nickname ?? ''}`} onSelect={() => toggle(c.id)}
                className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm data-[selected=true]:bg-sunken">
                <Avatar c={c} size="sm" />
                <span className="flex-1">{shownName(c)}{c.nickname && <span className="ml-1 text-muted">{fullName(c)}</span>}</span>
                <Check className={cn('size-4 text-ink', !value.includes(c.id) && 'invisible')} />
              </Command.Item>
            ))}
          </Command.List>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
