import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/ui/AppShell';
import {
  billingApi,
  businessOrdersApi,
  creditNotesApi,
  quoteWorkflowApi,
} from '../services/api';
import { downloadXlsx, printTableAsPdf } from '../../utils/exports';

type DashboardCounts = {
  quotes: number;
  orders: number;
  invoices: number;
  creditNotes: number;
};

const SECTIONS: Array<{ key: keyof DashboardCounts; label: string; path: string }> = [
  { key: 'quotes', label: 'Devis', path: '/devis' },
  { key: 'orders', label: 'Commandes', path: '/commandes' },
  { key: 'invoices', label: 'Factures', path: '/facturation' },
  { key: 'creditNotes', label: 'Avoirs', path: '/avoirs' },
];

export function CommercialDashboardPage() {
  const [counts, setCounts] = useState<DashboardCounts | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [quotes, orders, invoices, creditNotes] = await Promise.all([
        quoteWorkflowApi.list(),
        businessOrdersApi.list(),
        billingApi.invoices(),
        creditNotesApi.list(),
      ]);
      setCounts({
        quotes: quotes.data.items.length,
        orders: orders.data.length,
        invoices: invoices.data.length,
        creditNotes: creditNotes.data.length,
      });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger le tableau de bord.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const exportDashboard = (format: 'xlsx' | 'pdf') => {
    if (!counts) return;
    const rows = SECTIONS.map(({ key, label }) => [label, counts[key]]);
    try {
      if (format === 'xlsx') downloadXlsx('tableau-commercial-gtv.xlsx', 'Dashboard commercial', ['Rubrique', 'Nombre'], rows);
      else printTableAsPdf('Dashboard commercial', ['Rubrique', 'Nombre'], rows);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export du tableau de bord impossible.');
    }
  };

  return (
    <AppShell eyebrow="Espace commercial" title="Dashboard">
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">Vue d’ensemble des devis et documents commerciaux.</p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Actualiser</button>
            <button type="button" onClick={() => exportDashboard('xlsx')} disabled={!counts} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter Excel</button>
            <button type="button" onClick={() => exportDashboard('pdf')} disabled={!counts} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter PDF</button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {loading && !counts ? (
          <div className="surface-card p-12 text-center text-sm text-slate-500">Chargement du tableau de bord…</div>
        ) : counts && (
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {SECTIONS.map(({ key, label, path }) => (
              <Link key={key} to={path} className="surface-card p-5 transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{label}</p>
                <p className="mt-2 text-3xl font-bold text-slate-900">{counts[key]}</p>
                <span className="mt-3 inline-block text-xs font-semibold text-[#0055B8]">Consulter</span>
              </Link>
            ))}
          </section>
        )}
      </main>
    </AppShell>
  );
}
