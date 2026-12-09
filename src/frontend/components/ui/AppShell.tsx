import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { NotificationBell } from './NotificationBell';

export function GtvLogo({
  compact = false,
  tone = 'on-light',
}: {
  compact?: boolean;
  tone?: 'on-light' | 'on-dark';
}) {
  const dark = tone === 'on-dark';
  return (
    <div className="flex items-center gap-2.5 sm:gap-3">
      <span
        className={
          dark
            ? 'inline-flex shrink-0 items-center justify-center rounded-lg bg-white/95 px-2 py-1'
            : 'inline-flex shrink-0 items-center justify-center'
        }
      >
        <img
          src="/images/Logo_GabonTV.png"
          alt={compact ? 'Logo Gabon Télévisions' : ''}
          className={`gtv-logo-image${compact ? ' gtv-logo-image--compact' : ''}`}
        />
      </span>
      {!compact && (
        <div className="leading-tight">
          <div className={`text-[13px] font-bold tracking-tight sm:text-[15px] ${dark ? 'text-white' : 'text-slate-900'}`}>
            GTV Media Sales
          </div>
          <div className={`mt-0.5 hidden text-[11px] font-medium tracking-wide sm:block ${dark ? 'text-white/80' : 'text-[#477367]'}`}>
            Gabon Télévisions
          </div>
        </div>
      )}
    </div>
  );
}

function ShellNavLink({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      className={`relative flex h-full items-center px-3.5 text-sm font-semibold transition-colors ${
        active ? 'text-[#0055B8]' : 'text-slate-600 hover:text-slate-900'
      }`}
    >
      {label}
      {active && <span className="absolute inset-x-3 bottom-0 h-0.5 bg-[#009A44]" />}
    </Link>
  );
}

function MobileMenuLink({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
      className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${
        active ? 'bg-[#edf3f1] text-[#174f58]' : 'text-slate-700 hover:bg-[#f4f3ef]'
      }`}
    >
      {label}
    </Link>
  );
}

export function AppShell({
  children,
  title,
  eyebrow,
}: {
  children: React.ReactNode;
  title?: string;
  eyebrow?: string;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, logout } = useAuthStore();
  const isManager = user?.role === 'ADMIN';
  const isViewer = user?.role === 'VIEWER';
  const dashboardPath = isManager ? '/admin' : isViewer ? '/direction' : '/dashboard-commercial';
  const roleLinks = [
    { to: dashboardPath, label: 'Dashboard' },
    { to: '/ventes', label: 'Ventes' },
    ...(user?.role === 'COMMERCIAL' ? [{ to: '/messagerie', label: 'Messagerie' }] : []),
    { to: '/devis', label: 'Demandes de devis' },
    { to: '/facturation', label: 'Facturation interne' },
    ...(isManager ? [{ to: '/admin?tab=users', label: 'Paramétrage' }] : []),
  ];
  const isLinkActive = (to: string) => {
    const path = to.split('?')[0];
    return location.pathname === path || location.pathname.startsWith(path + '/');
  };
  const handleLogout = () => {
    logout();
    navigate('/login', { replace: true });
  };

  return (
    <div className="gtv-shell">
      <div className="sticky top-0 z-40">
        <div className="gtv-tricolor-bar" aria-hidden="true" />
        <header className="gtv-topbar flex h-auto min-h-[68px] flex-wrap items-center gap-y-1.5 px-4 py-2 xl:h-[68px] xl:flex-nowrap xl:px-5 xl:py-0 lg:px-8">
          <Link to={dashboardPath} aria-label="Retour à l'espace principal">
            <GtvLogo tone="on-light" />
          </Link>

          <div className="relative order-3 w-full xl:hidden">
            <details>
              <summary className="flex h-10 cursor-pointer list-none items-center justify-between rounded-md border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700">
                Navigation
                <span aria-hidden="true" className="text-slate-400">⌄</span>
              </summary>
              <div className="absolute left-0 right-0 top-full z-50 mt-2 grid max-h-[65vh] grid-cols-2 gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-2xl">
                {roleLinks.map((item) => <MobileMenuLink key={item.to} to={item.to} label={item.label} active={isLinkActive(item.to)} />)}
              </div>
            </details>
          </div>

          <nav className="hidden h-full items-center gap-1 xl:ml-8 xl:flex" aria-label="Navigation principale">
            {roleLinks.slice(0, 3).map((item) => <ShellNavLink key={item.to} to={item.to} label={item.label} active={isLinkActive(item.to)} />)}
            <details className="relative h-full">
              <summary className="flex h-full cursor-pointer list-none items-center px-3.5 text-sm font-semibold text-slate-600 hover:text-slate-900">
                Plus <span className="ml-1.5 rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-500">{roleLinks.length - 3}</span>
              </summary>
              <div className="absolute right-0 top-[calc(100%-2px)] z-50 min-w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-2xl">
                {roleLinks.slice(3).map((item) => <Link key={item.to} className="block rounded-lg px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-[#eef3fb] hover:text-[#0055B8]" to={item.to}>{item.label}</Link>)}
              </div>
            </details>
          </nav>

          <div className="ml-auto flex items-center gap-2 sm:gap-3">
            {user?.role === 'COMMERCIAL' && <NotificationBell tone="on-light" />}
            <div className="hidden text-right sm:block">
              <div className="text-sm font-semibold text-slate-800">{user?.name ?? 'Utilisateur'}</div>
              <div className="text-[11px] font-semibold tracking-wide text-slate-500">
                {user?.role === 'VIEWER' ? 'Direction' : user?.role === 'ADMIN' ? 'Admin' : user?.role === 'COMMERCIAL' ? 'Commercial' : ''}
              </div>
            </div>
            <div className="grid h-9 w-9 place-items-center rounded-full bg-[#e8efeb] text-xs font-bold text-[#315d53]">
              {(user?.name ?? 'U').charAt(0).toUpperCase()}
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="ml-1 rounded-md border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:bg-slate-50 sm:px-3"
            >
              Quitter
            </button>
          </div>
        </header>
      </div>

      {(title || eyebrow) && (
        <div className="gtv-page-banner px-5 py-5 lg:px-8">
          <div className="mx-auto max-w-7xl">
            {eyebrow && (
              <div className="mb-1 text-sm font-medium text-[#477367]">
                {eyebrow}
              </div>
            )}
            {title && <h1 className="break-words text-2xl font-semibold tracking-tight text-[#23353c] sm:text-[28px]">{title}</h1>}
          </div>
        </div>
      )}

      <div className="flex-1">{children}</div>

      <footer className="mt-8 border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-2 px-5 py-4 text-xs text-slate-500 lg:px-8">
          <span className="font-semibold text-[#00338D]">Gabon Télévisions · Régie Publicitaire GTV Media Sales</span>
          <span>Diffusion nationale · Libreville, Gabon</span>
        </div>
      </footer>
    </div>
  );
}

export function VisitorShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="gtv-shell min-h-screen">
      <div className="sticky top-0 z-40">
        <div className="gtv-tricolor-bar" aria-hidden="true" />
        <header className="gtv-topbar flex h-[68px] items-center px-3 sm:px-5 lg:px-10">
          <Link to="/" aria-label="Accueil GTV Media Sales">
            <GtvLogo tone="on-light" />
          </Link>
          <nav className="ml-auto flex items-center gap-3 sm:gap-5" aria-label="Navigation visiteurs">
            <Link to="/campagne" className="hidden text-sm font-medium text-slate-600 transition hover:text-[#0055B8] sm:inline">
              Créer un devis
            </Link>
            <Link to="/espace-client" className="text-sm font-medium text-slate-600 transition hover:text-[#0055B8]">
              Espace client
            </Link>
            <Link
              to="/login"
              className="rounded-md bg-[#0055B8] px-3 py-2 text-xs font-semibold text-white transition hover:bg-[#003f89] sm:px-4 sm:text-sm"
            >
              Espace commercial
            </Link>
          </nav>
        </header>
      </div>
      <div className="flex-1">{children}</div>
      <footer className="border-t border-[#e8e5de] bg-white text-slate-500">
        <div className="px-5 py-5 text-center text-xs">
          <span className="font-semibold text-slate-700">GTV Media Sales · Gabon Télévisions</span>
          {' · '}Les simulations et demandes sont indicatives et sans engagement.
          <span className="mx-2" aria-hidden="true">·</span>
          <a className="font-semibold text-[#0055B8] hover:underline" href="/images/credits.html">
            Crédits photos
          </a>
        </div>
      </footer>
    </div>
  );
}
