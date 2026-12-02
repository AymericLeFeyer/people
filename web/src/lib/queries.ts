// Données partagées entre les pages (mises en cache, rechargées après chaque modification).
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { toast } from 'sonner';
import { api } from './api';
import type { ContactView, Group } from '@shared/types.ts';

export interface Meta { groups: Group[]; today: string; google_connected: boolean }

export const useMeta = () => useQuery({ queryKey: ['meta'], queryFn: () => api<Meta>('/api/meta') });
export const useContacts = () => useQuery({ queryKey: ['contacts'], queryFn: () => api<ContactView[]>('/api/contacts') });

/** Après une modification, tout est rechargé : les données sont petites et liées entre elles. */
export const useRefresh = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries();
};

/** Action envoyée au serveur : message de réussite, ou d'erreur, puis rechargement. */
export function useAction<A = void, R = unknown>(fn: (a: A) => Promise<R>, success?: string | ((r: R) => string)) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: fn,
    onSuccess: (r) => { if (success) toast.success(typeof success === 'function' ? success(r) : success); refresh(); },
    onError: (e: Error) => toast.error(e.message),
  });
}
