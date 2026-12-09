import React from 'react';
import type {
  ClientPortalDocumentSource,
  ClientPortalDocumentType,
} from '../../services/api';

export type PortalTab =
  | 'dashboard'
  | 'quotes'
  | 'orders'
  | 'invoices'
  | 'creditNotes'
  | 'messages'
  | 'catalogues'
  | 'profile';

export interface PortalTabDefinition {
  id: PortalTab;
  label: string;
  count?: number;
}

export function PortalTabs({
  tabs,
  active,
  onChange,
}: {
  tabs: PortalTabDefinition[];
  active: PortalTab;
  onChange: (tab: PortalTab) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Navigation de l’espace client"
      className="flex gap-2 overflow-x-auto border-b border-[#e1ded6]"
    >
      {tabs.map((tab) => (
        <button
          key={tab.id}
          type="button"
          role="tab"
          aria-selected={active === tab.id}
          onClick={() => onChange(tab.id)}
          className={
            'shrink-0 border-b-2 px-3 py-3 text-xs font-medium transition ' +
            (active === tab.id
              ? 'border-[#477367] text-[#315d53]'
              : 'border-transparent text-slate-500 hover:border-[#d3d9d3] hover:text-slate-800')
          }
        >
          {tab.label}
          {typeof tab.count === 'number' && tab.count > 0 && (
            <span className="ml-1.5 rounded bg-[#f1f0eb] px-1.5 py-0.5 text-[10px] text-slate-600">{tab.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

const STATUS_LABELS: Record<string, string> = {
  BROUILLON: 'Brouillon',
  ENVOYE: 'Envoyé',
  ACCEPTE: 'Accepté',
  REFUSE: 'Refusé',
  VALIDE: 'Validé',
  RECU: 'Reçu',
  FACTURE: 'Facturé',
  A_ENCAISSER: 'À encaisser',
  PARTIEL: 'Partiellement payé',
  PAYE: 'Payé',
  RETARD: 'En retard',
  IMPUTE: 'Imputé',
  ANNULE: 'Annulé',
  EXPIRE: 'Expiré',
  EN_ATTENTE_SIGNATURE: 'En attente de signature',
  PENDING_SIGNATURE: 'En attente de signature',
  SIGNED: 'Signé',
  COMPLETED: 'Terminé',
  DRAFT: 'Brouillon',
  ISSUED: 'Émis',
  CANCELLED: 'Annulé',
  RECEIVED: 'Reçu',
  ACCEPTED: 'Accepté',
  REJECTED: 'Refusé',
};

const STATUS_STYLES: Record<string, string> = {
  BROUILLON: 'bg-slate-100 text-slate-600 ring-slate-200',
  ENVOYE: 'bg-blue-50 text-[#0055B8] ring-blue-200',
  ACCEPTE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  VALIDE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  RECU: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  FACTURE: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  PAYE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  IMPUTE: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  PARTIEL: 'bg-amber-50 text-amber-700 ring-amber-200',
  A_ENCAISSER: 'bg-amber-50 text-amber-700 ring-amber-200',
  RETARD: 'bg-red-50 text-red-700 ring-red-200',
  REFUSE: 'bg-red-50 text-red-700 ring-red-200',
  ANNULE: 'bg-red-50 text-red-700 ring-red-200',
  EXPIRE: 'bg-red-50 text-red-700 ring-red-200',
  EN_ATTENTE_SIGNATURE: 'bg-amber-50 text-amber-700 ring-amber-200',
};

export function PortalStatusBadge({ status, code }: { status: string; code?: string }) {
  const key = code ?? status;
  const style = STATUS_STYLES[key] ?? 'bg-slate-100 text-slate-600 ring-slate-200';
  return (
    <span className={`inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${style}`}>
      {STATUS_LABELS[status] ?? status}
    </span>
  );
}

export function PortalSourceBadge({ source }: { source: ClientPortalDocumentSource }) {
  const isSales = source === 'SALES';
  return (
    <span
      className={
        'inline-flex items-center rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide ring-1 ring-inset ' +
        (isSales
          ? 'bg-emerald-50 text-emerald-700 ring-emerald-200'
          : 'bg-slate-50 text-slate-500 ring-slate-200')
      }
    >
      {isSales ? 'Ventes' : 'Historique'}
    </span>
  );
}

export function PortalKpi({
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
    blue: 'bg-[#0055B8]',
    green: 'bg-[#009A44]',
    amber: 'bg-amber-500',
    red: 'bg-red-500',
    slate: 'bg-slate-400',
  }[accent];
  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
      <span className={`absolute inset-y-0 left-0 w-1 ${bar}`} aria-hidden="true" />
      <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-slate-400">{label}</p>
      <p className="mt-2 break-words text-xl font-bold tracking-tight text-slate-900 sm:text-2xl">{value}</p>
      {hint && <p className="mt-1 text-xs text-slate-500">{hint}</p>}
    </div>
  );
}

export function PortalEmpty({ children }: { children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-5 py-10 text-center text-sm text-slate-500">
      {children}
    </div>
  );
}

export function PortalMoney(value: number | null | undefined, currency = 'XAF') {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ${currency}`;
}

export function PortalDate(value: string | null | undefined) {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T12:00:00` : value);
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString('fr-FR');
}

export const PORTAL_DOCUMENT_LABELS: Record<ClientPortalDocumentType, string> = {
  DEVIS: 'Devis',
  BON_COMMANDE: 'Bon de commande',
  FACTURE: 'Facture',
  AVOIR: 'Avoir',
};

export function portalDocumentLabel(type: ClientPortalDocumentType): string {
  return PORTAL_DOCUMENT_LABELS[type];
}
