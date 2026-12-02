import { useState, type FormEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field, Input } from '@/components/ui/field';

export function Login() {
  const qc = useQueryClient();
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true); setError('');
    try {
      await api('/api/login', 'POST', { password });
      qc.setQueryData(['session'], { auth_required: true, authenticated: true });
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <main className="grid min-h-dvh place-items-center px-4">
      <form onSubmit={submit} className="grid w-full max-w-sm gap-5 rounded-2xl border border-line bg-surface p-7">
        <div className="flex items-center gap-3">
          <img src="/people.svg" alt="" className="size-10" />
          <h1 className="text-2xl font-bold">People</h1>
        </div>
        <Field label="Mot de passe" htmlFor="pw">
          <Input id="pw" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} aria-invalid={!!error} aria-describedby={error ? 'pw-err' : undefined} />
        </Field>
        {error && <p id="pw-err" role="alert" className="-mt-2 text-sm text-berry">{error}</p>}
        <Button type="submit" variant="default" disabled={busy}>Se connecter</Button>
      </form>
    </main>
  );
}
