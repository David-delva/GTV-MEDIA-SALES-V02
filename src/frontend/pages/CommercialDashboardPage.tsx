import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/ui/AppShell';
import {
  billingApi,
  businessOrdersApi,
  creditNotesApi,
  quoteWorkflowApi,
} from '../services/api';
import { salesApi, type SalesDashboardDto } from '../services/salesApi';
import { downloadXlsx, printTableAsPdf } from '../../utils/exports';

type DashboardCounts = {
  quotes: number;
  orders: number;
  invoices: number;
  creditNotes: number;
};

const SECTIONS: Array<{ key: keyof DashboardCounts; label: string; path: string }> = [
  { key: 'quotes', label: 'Demandes & devis PDF', path: '/devis' },
  { key: 'orders', label: 'Commandes historiques', path: '/commandes' },
  { key: 'invoices', label: 'Facturation interne', path: '/facturation' },
  { key: 'creditNotes', label: 'Avoirs historiques', path: '/avoirs' },
];

export function CommercialDashboardPage() {
  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [sales, setSales] = useState<SalesDashboardDto | null>(null);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [quotes, orders, invoices, creditNotes, salesDashboard, conversations, directConversations] = await Promise.all([
        quoteWorkflowApi.list(),
        businessOrdersApi.list(),
        billingApi.invoices(),
        creditNotesApi.list(),
        salesApi.dashboard(),
        quoteWorkflowApi.conversations(),
        quoteWorkflowApi.clientConversations(),
      ]);
      setCounts({
        quotes: quotes.data.items.length,
        orders: orders.data.length,
        invoices: invoices.data.length,
        creditNotes: creditNotes.data.length,
      });
      setUnreadMessages(
        conversations.data.reduce((total, item) => total + item.unreadCount, 0) +
        directConversations.data.reduce((total, item) => total + item.unreadCount, 0)
      );
      setSales(salesDashboard.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger le tableau de bord.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const exportDashboard = (format: 'xlsx' | 'pdf') => {
    if (!counts) return;
    const rows: Array<[string, string | number]> = [
      ...(sales ? [
        ['Ventes · Chiffre d’affaires TTC', sales.kpis.invoicedTtc],
        ['Ventes · Encaissé TTC', sales.kpis.paidTtc],
        ['Ventes · Reste à encaisser', sales.kpis.balance],
        ['Ventes · Devis acceptés', `${sales.kpis.quoteAccepted} / ${sales.kpis.quoteIssued}`],
        ['Ventes · Brouillons', sales.kpis.draftCount],
      ] as Array<[string, string | number]> : []),
      ...SECTIONS.map(({ key, label }) => [label, counts[key]] as [string, string | number]),
    ];
    try {
      if (format === 'xlsx') downloadXlsx('tableau-commercial-gtv.xlsx', 'Dashboard commercial', ['Rubrique', 'Valeur'], rows);
      else printTableAsPdf('Dashboard commercial', ['Rubrique', 'Valeur'], rows);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export du tableau de bord impossible.');
    }
  };

  return (
    <AppShell eyebrow="Espace commercial" title="Dashboard">
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">Vue d’ensemble de l’espace Ventes et des demandes de devis.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Actualiser</button>
            <button type="button" onClick={() => exportDashboard('xlsx')} disabled={!counts} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter Excel</button>
            <button type="button" onClick={() => exportDashboard('pdf')} disabled={!counts} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter PDF</button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {loading && !counts ? (
          <div className="surface-card p-12 text-center text-sm text-slate-500">Chargement du tableau de bord…</div>
        ) : (
          <>
            {sales && (
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold uppercase tracking-wide text-[#0055B8]">Espace Ventes</h2>
                  <Link to="/ventes" className="text-xs font-bold text-[#0055B8] hover:underline">Ouvrir l’espace Ventes →</Link>
                </div>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  <Link to="/ventes/factures" className="surface-card p-5 transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Chiffre d’affaires TTC</p>
                    <p className="mt-2 text-2xl font-bold text-slate-900">{formatMoney(sales.kpis.invoicedTtc)}</p>
                    <span className="mt-2 inline-block text-xs text-slate-500">{sales.kpis.invoiceCount} facture(s) validée(s)</span>
                  </Link>
                  <Link to="/ventes/factures" className="surface-card p-5 transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Encaissé</p>
                    <p className="mt-2 text-2xl font-bold text-emerald-700">{formatMoney(sales.kpis.paidTtc)}</p>
                    <span className="mt-2 inline-block text-xs text-slate-500">{sales.kpis.collectionRate} % recouvré</span>
                  </Link>
                  <Link to="/ventes/devis" className="surface-card p-5 transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Devis Ventes</p>
                    <p className="mt-2 text-2xl font-bold text-[#0055B8]">{sales.kpis.quoteTotal}</p>
                    <span className="mt-2 inline-block text-xs text-slate-500">{sales.kpis.quoteAccepted} accepté(s) · {sales.kpis.draftCount} brouillon(s)</span>
                  </Link>
                  <Link to="/ventes/clients" className="surface-card p-5 transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
                    <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Clients & reste dû</p>
                    <p className="mt-2 text-2xl font-bold text-amber-600">{formatMoney(sales.kpis.balance)}</p>
                    <span className="mt-2 inline-block text-xs text-slate-500">{sales.kpis.clientCount} client(s) actif(s)</span>
                  </Link>
                </div>
              </section>
            )}

            {counts && (
              <section className="space-y-3">
                <h2 className="text-sm font-bold uppercase tracking-wide text-slate-400">Pipeline demandes & facturation historique</h2>
                <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                  {SECTIONS.map(({ key, label, path }) => (
                    <Link key={key} to={path} className="surface-card p-5 transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
                      <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
                      <p className="mt-2 text-3xl font-bold text-slate-900">{counts[key]}</p>
                      <span className="mt-3 inline-block text-xs font-semibold text-[#0055B8]">Consulter</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}

            <section className="surface-card flex flex-wrap items-center justify-between gap-4 p-5 sm:p-6">
              <div className="flex items-center gap-4">
                <span className="grid h-11 w-11 shrink-0 place-items-center rounded-2xl bg-emerald-50 text-[#008060]">
                  <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5a2.5 2.5 0 0 1-1-2V5.5Z" strokeLinejoin="round" />
                  </svg>
                </span>
                <div>
                  <h2 className="text-sm font-bold text-slate-900">Messagerie</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {unreadMessages > 0
                      ? `${unreadMessages} nouveau(x) message(s) client en attente de réponse.`
                      : 'Aucun message client non lu pour le moment.'}
                  </p>
                </div>
              </div>
              <Link
                to="/messagerie"
                className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white transition hover:bg-[#003f89]"
              >
                Ouvrir la messagerie
              </Link>
            </section>
          </>
        )}
      </main>
    </AppShell>
  );
}

function formatMoney(value: number) {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value)} XAF`;
}
