import React from 'react';
import { Link, useLocation } from 'react-router-dom';

const SALES_TABS = [
  { to: '/ventes', label: 'Tableau de bord' },
  { to: '/ventes/devis', label: 'Devis' },
  { to: '/ventes/commandes', label: 'Commandes' },
  { to: '/ventes/factures', label: 'Factures' },
  { to: '/ventes/avoirs', label: 'Avoirs' },
  { to: '/ventes/clients', label: 'Clients' },
  { to: '/ventes/catalogue', label: 'Catalogue' },
];

export function SalesTabs() {
  const location = useLocation();
  return (
    <div className="border-b border-[#e1ded6] bg-white">
      <nav
        className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-5 lg:px-8"
        aria-label="Navigation du module Ventes"
      >
        {SALES_TABS.map((tab) => {
          const active = tab.to === '/ventes'
            ? location.pathname === '/ventes' || location.pathname.startsWith('/ventes/documents')
            : location.pathname === tab.to || location.pathname.startsWith(`${tab.to}/`);
          return (
            <Link
              key={tab.to}
              to={tab.to}
              aria-current={active ? 'page' : undefined}
              className={`relative whitespace-nowrap border-b-2 px-3 py-3 text-xs font-medium transition ${
                active ? 'border-[#477367] text-[#315d53]' : 'border-transparent text-slate-500 hover:border-[#d3d9d3] hover:text-slate-800'
              }`}
            >
              {tab.label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

export function salesMoney(value: number | null | undefined, currency = 'XAF'): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ${currency}`;
}

export function salesDate(value: string | null | undefined): string {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('fr-FR');
}

export function salesMonth(value: string): string {
  if (!/^\d{4}-\d{2}$/.test(value)) return value;
  const date = new Date(`${value}-01T12:00:00`);
  return date.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
}

const STATUS_STYLES: Record<string, string> = {
  BROUILLON: 'bg-slate-100 text-slate-600 ring-slate-200',
  ENVOYE: 'bg-blue-50 text-[#0055B8] ring-blue-200',
  ACCEPTE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  VALIDE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  PAYE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  IMPUTE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  REFUSE: 'bg-red-50 text-red-700 ring-red-200',
  ANNULE: 'bg-red-50 text-red-700 ring-red-200',
  RETARD: 'bg-red-50 text-red-700 ring-red-200',
  PARTIEL: 'bg-amber-50 text-amber-700 ring-amber-200',
  A_ENCAISSER: 'bg-amber-50 text-amber-700 ring-amber-200',
  FACTURE: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  RECU: 'bg-cyan-50 text-cyan-700 ring-cyan-200',
};

export function SalesStatusBadge({ status, label }: { status: string; label?: string }) {
  const style = STATUS_STYLES[status] ?? 'bg-slate-100 text-slate-600 ring-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${style}`}>
      {label ?? status}
    </span>
  );
}

export function SalesKpi({
  label,
  value,
  hint,
  accent = 'blue',
}: {
  label: string;
  value: string;
  hint?: string;
  accent?: 'blue' | 'green' | 'amber' | 'red' | 'slate';
}) {
  const bar = {
    blue: 'bg-[#0055B8]', green: 'bg-[#009A44]', amber: 'bg-amber-500',
    red: 'bg-red-500', slate: 'bg-slate-400',
  }[accent];
  return (
    <div className="surface-card relative overflow-hidden p-4 sm:p-5">
      <span className={`absolute inset-y-0 left-0 w-1 ${bar}`} aria-hidden="true" />
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className="mt-2 break-words text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function SalesEmpty({ children }: { children: React.ReactNode }) {
  return <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/60 px-5 py-10 text-center text-sm text-slate-500">{children}</div>;
}

export function SalesNotice({ error, notice }: { error?: string | null; notice?: string | null }) {
  if (!error && !notice) return null;
  return (
    <>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}
    </>
  );
}

export const SALES_STATUS_FILTERS: Record<string, Array<{ value: string; label: string }>> = {
  DEVIS: [
    { value: '', label: 'Tous' }, { value: 'BROUILLON', label: 'Brouillons' },
    { value: 'ENVOYE', label: 'Envoyés' }, { value: 'ACCEPTE', label: 'Acceptés' },
    { value: 'REFUSE', label: 'Refusés' },
  ],
  BON_COMMANDE: [
    { value: '', label: 'Tous' }, { value: 'BROUILLON', label: 'Brouillons' },
    { value: 'VALIDE', label: 'Validés' }, { value: 'RECU', label: 'Reçus' },
    { value: 'FACTURE', label: 'Facturés' }, { value: 'ANNULE', label: 'Annulés' },
  ],
  FACTURE: [
    { value: '', label: 'Toutes' }, { value: 'BROUILLON', label: 'Brouillons' },
    { value: 'A_ENCAISSER', label: 'À encaisser' }, { value: 'PARTIEL', label: 'Partielles' },
    { value: 'PAYE', label: 'Payées' }, { value: 'RETARD', label: 'En retard' },
    { value: 'ANNULE', label: 'Annulées' },
  ],
  AVOIR: [
    { value: '', label: 'Tous' }, { value: 'BROUILLON', label: 'Brouillons' },
    { value: 'IMPUTE', label: 'Validés' },
  ],
};
