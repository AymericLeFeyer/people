import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { api, AUTH_LOST } from './lib/api';
import { Layout } from './components/Layout';
import { DialogsProvider } from './components/dialogs';
import { Login } from './pages/Login';
import { Home } from './pages/Home';
import { Contacts } from './pages/Contacts';
import { ContactPage } from './pages/Contact';
import { Christmas } from './pages/Christmas';
import { Birthdays } from './pages/Birthdays';
import { History } from './pages/History';
import { Balances } from './pages/Balances';
import { Calendar } from './pages/Calendar';
import { Admin } from './pages/Admin';

interface Session { auth_required: boolean; authenticated: boolean }

export function App() {
  const qc = useQueryClient();
  const session = useQuery({ queryKey: ['session'], queryFn: () => api<Session>('/api/session'), staleTime: Infinity });

  useEffect(() => {
    const lost = () => { qc.setQueryData(['session'], (s: Session | undefined) => (s ? { ...s, authenticated: false } : s)); qc.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' }); };
    window.addEventListener(AUTH_LOST, lost);
    return () => window.removeEventListener(AUTH_LOST, lost);
  }, [qc]);

  if (session.isPending) return null;
  if (session.isError) return <p className="p-8 text-berry">Le serveur ne répond pas. Recharge la page dans un instant.</p>;
  if (session.data.auth_required && !session.data.authenticated) return <Login />;

  return (
    <DialogsProvider>
      <Layout authRequired={session.data.auth_required}>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/contacts" element={<Contacts />} />
          <Route path="/contacts/:id" element={<ContactPage />} />
          <Route path="/cadeaux" element={<Navigate to="/cadeaux/noel" replace />} />
          <Route path="/cadeaux/noel" element={<Christmas />} />
          <Route path="/cadeaux/anniversaires" element={<Birthdays />} />
          <Route path="/cadeaux/historique" element={<History />} />
          <Route path="/cadeaux/soldes" element={<Balances />} />
          <Route path="/calendrier" element={<Calendar />} />
          <Route path="/reglages" element={<Admin />} />
          <Route path="/admin" element={<Navigate to="/reglages" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </DialogsProvider>
  );
}
