// =============================================================================
// GTV Media Sales — Page : LoginPage
// Formulaire de connexion minimal. Appelle POST /api/auth/login.
// =============================================================================

import React, { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../store/authStore';
import { ApiError } from '../services/api';
import { GtvLogo } from '../components/ui/AppShell';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';

export function LoginPage() {
  const { login, isAuthenticated, user } = useAuthStore();
  const navigate = useNavigate();
  const [email, setEmail]       = useState('');
  const [password, setPassword] = useState('');
  const [error, setError]       = useState<string | null>(null);
  const [loading, setLoading]   = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch(`${BASE_URL}/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const body = await res.json();
      if (!res.ok) throw new ApiError(body.error?.code, body.error?.message, res.status);

      login(body.data.token, body.data.user);
      navigate(body.data.user.role === 'ADMIN' ? '/admin' : body.data.user.role === 'VIEWER' ? '/direction' : '/dashboard-commercial', { replace: true });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Identifiants incorrects');
    } finally {
      setLoading(false);
    }
  };

  if (isAuthenticated) return <Navigate to={user?.role === 'ADMIN' ? '/admin' : user?.role === 'VIEWER' ? '/direction' : '/dashboard-commercial'} replace />;

  return (
    <div className="min-h-screen bg-[#f6f5f1]">
      <div className="grid min-h-screen lg:grid-cols-[1.08fr_0.92fr]">
        <section className="relative hidden flex-col justify-between overflow-hidden p-12 text-white lg:flex">
          <img
            src="/images/broadcast-control-room.jpg"
            alt=""
            aria-hidden="true"
            className="absolute inset-0 h-full w-full object-cover"
          />
          <div className="absolute inset-0 bg-[#122d32]/65" />
          <div className="relative z-10 flex h-full flex-col justify-between">
            <GtvLogo tone="on-dark" />
            <div className="max-w-xl pb-10">
              <p className="mb-5 text-sm font-medium text-white/80">
                Gabon Télévisions · Plateforme commerciale
              </p>
              <h1 className="text-[42px] font-semibold leading-[1.12] tracking-tight">
                Chaque campagne,<br />
                une décision éclairée.
              </h1>
              <p className="mt-5 max-w-md text-base leading-7 text-white/85">
                Analysez vos opportunités, préparez vos propositions média et accompagnez chaque annonceur avec les équipes GTV.
              </p>
            </div>
            <div className="flex items-center justify-between gap-4 text-xs text-white/60">
              <p>Gabon Télévisions — GTV Media Sales</p>
              <a className="font-semibold text-white/80 hover:text-white hover:underline" href="/images/credits.html">
                Crédits photos
              </a>
            </div>
          </div>
        </section>

        <main className="flex items-center justify-center px-6 py-12">
          <div className="w-full max-w-[420px]">
            <div className="mb-8 lg:hidden"><GtvLogo tone="on-light" /></div>
            <div className="mb-7">
              <p className="mb-2 text-sm font-medium text-[#477367]">Espace commercial</p>
              <h2 className="text-3xl font-semibold tracking-tight text-[#23353c]">Bienvenue</h2>
              <p className="mt-2 text-sm text-slate-500">Accédez à votre espace commercial GTV.</p>
            </div>

            <form onSubmit={handleSubmit} className="surface-card space-y-5 p-6 sm:p-8" noValidate>
              <div>
                <label htmlFor="email" className="mb-2 block text-sm font-medium text-slate-700">
                  Adresse e-mail
                </label>
                <input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  className="form-control"
                  placeholder="commercial@gtv.ga"
                />
              </div>

              <div>
                <label htmlFor="password" className="mb-2 block text-sm font-medium text-slate-700">
                  Mot de passe
                </label>
                <input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="form-control"
                  placeholder="••••••••"
                />
              </div>

              {error && (
                <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={loading}
                aria-busy={loading}
                className="flex h-11 w-full items-center justify-center rounded-md bg-[#0055B8] px-4 text-sm font-semibold text-white transition hover:bg-[#00338D] disabled:cursor-not-allowed disabled:opacity-60"
              >
                {loading ? 'Connexion…' : 'Se connecter'}
              </button>
            </form>

            <Link
              to="/espace-client"
              className="mt-4 inline-flex h-11 w-full items-center justify-center rounded-md border border-[#dedbd2] bg-white px-4 text-sm font-medium text-slate-600 transition hover:bg-[#f1f0eb] hover:text-[#0055B8]"
            >
              Accéder à l’espace client
            </Link>
          </div>
        </main>
      </div>
    </div>
  );
}
