import React from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useAuthStore } from '../../store/authStore';
import { NotificationBell } from './NotificationBell';

export function GtvLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <img
        src="/images/Logo_GabonTV.png"
        alt={compact ? 'Logo Gabon Télévision' : ''}
        className={`gtv-logo-image${compact ? ' gtv-logo-image--compact' : ''}`}
      />
      {!compact && (
        <div className="leading-tight">
          <div className="text-[13px] font-bold tracking-tight text-slate-900 sm:text-[15px]">GTV Media Sales</div>
          <div className="mt-0.5 hidden text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400 sm:block">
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
      className={`relative flex h-full items-center px-3 text-sm font-semibold transition-colors ${
        active ? 'text-[#0055B8]' : 'text-slate-500 hover:text-slate-900'
      }`}
    >
      {label}
      {active && <span className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[#0055B8]" />}
    </Link>
  );
}

function MobileMenuLink({ to, label, active }: { to: string; label: string; active: boolean }) {
  return (
    <Link
      to={to}
      onClick={(event) => event.currentTarget.closest('details')?.removeAttribute('open')}
      className={`rounded-lg px-3 py-2.5 text-sm font-semibold ${
        active ? 'bg-blue-50 text-[#0055B8]' : 'text-slate-600 hover:bg-slate-50'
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
    { to: '/devis', label: 'Devis' },
    { to: '/commandes', label: 'Commandes' },
    { to: '/facturation', label: 'Factures' },
    { to: '/avoirs', label: 'Avoirs' },
    { to: '/clients', label: 'Clients' },
    { to: '/catalogues', label: 'Catalogues et tarifs' },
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
      <header className="gtv-topbar sticky top-0 z-40 flex h-auto min-h-[68px] flex-wrap items-center gap-y-1 px-4 py-2 xl:h-[68px] xl:flex-nowrap xl:px-5 xl:py-0 lg:px-8">
        <Link to={dashboardPath} aria-label="Retour à l'espace principal">
          <GtvLogo />
        </Link>

        <div className="relative order-3 w-full xl:hidden">
          <details>
            <summary className="flex h-10 cursor-pointer list-none items-center justify-between rounded-lg border border-slate-200 bg-white px-3 text-sm font-bold text-slate-700">
              Navigation
              <span aria-hidden="true" className="text-slate-400">⌄</span>
            </summary>
            <div className="absolute left-0 right-0 top-full z-50 mt-2 grid max-h-[65vh] grid-cols-2 gap-1 overflow-y-auto rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
              {roleLinks.map((item) => <MobileMenuLink key={item.to} to={item.to} label={item.label} active={isLinkActive(item.to)} />)}
            </div>
          </details>
        </div>

        <nav className="hidden h-full items-center gap-1 xl:ml-8 xl:flex" aria-label="Navigation principale">
          {roleLinks.slice(0, 3).map((item) => <ShellNavLink key={item.to} to={item.to} label={item.label} active={isLinkActive(item.to)} />)}
          <details className="relative h-full">
            <summary className="flex h-full cursor-pointer list-none items-center px-3 text-sm font-semibold text-slate-500 hover:text-slate-900">
              Plus <span className="ml-1 text-[10px]">{roleLinks.length - 3}</span>
            </summary>
            <div className="absolute right-0 top-[calc(100%-2px)] z-50 min-w-56 rounded-xl border border-slate-200 bg-white p-2 shadow-xl">
              {roleLinks.slice(3).map((item) => <Link key={item.to} className="block rounded-lg px-3 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-50" to={item.to}>{item.label}</Link>)}
            </div>
          </details>
        </nav>

        <div className="ml-auto flex items-center gap-2 sm:gap-3">
          {user?.role === 'COMMERCIAL' && <NotificationBell />}
          <div className="hidden text-right sm:block">
            <div className="text-sm font-semibold text-slate-800">{user?.name ?? 'Utilisateur'}</div>
            <div className="text-[11px] font-medium tracking-wide text-slate-400">
              {user?.role === 'VIEWER' ? 'Direction' : user?.role === 'ADMIN' ? 'Admin' : user?.role === 'COMMERCIAL' ? 'Commercial' : ''}
            </div>
          </div>
          <div className="grid h-9 w-9 place-items-center rounded-full bg-[#eef3fb] text-xs font-bold text-[#0055B8]">
            {(user?.name ?? 'U').charAt(0).toUpperCase()}
          </div>
          <button
            type="button"
            onClick={handleLogout}
            className="ml-1 rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-semibold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 sm:px-3"
          >
            Quitter
          </button>
        </div>
      </header>

      {(title || eyebrow) && (
        <div className="border-b border-slate-200/80 bg-white/70 px-5 py-5 lg:px-8">
          {eyebrow && <div className="mb-1 text-[11px] font-bold uppercase tracking-[0.16em] text-[#009A44]">{eyebrow}</div>}
          {title && <h1 className="break-words text-xl font-bold tracking-tight text-slate-900">{title}</h1>}
        </div>
      )}

      {children}
    </div>
  );
}

export function VisitorShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="gtv-shell min-h-screen">
      <header className="gtv-topbar flex h-[68px] items-center px-3 sm:px-5 lg:px-10">
        <Link to="/" aria-label="Accueil GTV Media Sales">
          <GtvLogo />
        </Link>
        <nav className="ml-auto flex items-center gap-3 sm:gap-6" aria-label="Navigation visiteurs">
          <Link to="/campagne" className="hidden text-sm font-semibold text-slate-600 transition hover:text-[#0055B8] sm:inline">
            Créer un devis
          </Link>
          <Link to="/espace-client" className="text-sm font-semibold text-slate-600 transition hover:text-[#0055B8]">Espace client</Link>
          <Link
            to="/login"
            className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 transition hover:border-slate-300 hover:bg-slate-50 sm:px-4 sm:text-sm"
          >
            Espace commercial
          </Link>
        </nav>
      </header>
      {children}
      <footer className="border-t border-slate-200 bg-white px-5 py-5 text-center text-xs text-slate-400">
        GTV Media Sales · Gabon Télévisions · Les simulations et demandes sont indicatives et sans engagement.
        <span className="mx-2" aria-hidden="true">·</span>
        <a className="font-semibold text-[#0055B8] hover:underline" href="/images/credits.html">
          Crédits photos
        </a>
      </footer>
    </div>
  );
}
