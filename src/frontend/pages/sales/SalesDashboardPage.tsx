import React, { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../../components/ui/AppShell';
import { useAuthStore } from '../../store/authStore';
import {
  SALES_DOCUMENT_LABELS, SALES_STATUS_LABELS, salesApi, type SalesDashboardDto,
} from '../../services/salesApi';
import {
  SalesEmpty, SalesKpi, SalesNotice, SalesStatusBadge, SalesTabs, salesDate, salesMoney, salesMonth,
} from './salesUi';

const QUICK_LINKS = [
  { to: '/ventes/documents/nouveau/DEVIS', label: 'Nouveau devis', icon: '📄' },
  { to: '/ventes/documents/nouveau/BON_COMMANDE', label: 'Bon de commande', icon: '🧾' },
  { to: '/ventes/documents/nouveau/FACTURE', label: 'Nouvelle facture', icon: '💳' },
  { to: '/ventes/documents/nouveau/AVOIR', label: 'Nouvel avoir', icon: '↩️' },
];

export function SalesDashboardPage() {
  const role = useAuthStore((state) => state.user?.role);
  const readOnly = role === 'VIEWER';
  const [data, setData] = useState<SalesDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setData((await salesApi.dashboard()).data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger le tableau de bord.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const maxMonthly = Math.max(1, ...(data?.monthly ?? []).flatMap((item) => [item.invoiced, item.paid]));
  const maxClient = Math.max(1, ...(data?.topClients ?? []).map((item) => item.invoiced));

  return (
    <AppShell eyebrow="Ventes" title="Tableau de bord commercial">
      <SalesTabs />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm text-slate-500">Vue consolidée des devis, commandes, factures et encaissements.</p>
            <p className="mt-1 text-xs text-slate-400">Les montants sont exprimés en francs CFA, hors opérations de la paie et des achats.</p>
          </div>
          <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">
            {loading ? 'Actualisation…' : 'Actualiser'}
          </button>
        </div>

        <SalesNotice error={error} />

        {!data ? (
          <div className="surface-card p-10 text-center text-sm text-slate-400">Chargement du tableau de bord…</div>
        ) : (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <SalesKpi label="Chiffre d’affaires" value={salesMoney(data.kpis.invoicedTtc)} hint={`${data.kpis.invoiceCount} facture(s) validée(s)`} />
              <SalesKpi label="Encaissé" value={salesMoney(data.kpis.paidTtc)} accent="green" hint={`${data.kpis.collectionRate} % du facturé`} />
              <SalesKpi label="Reste à encaisser" value={salesMoney(data.kpis.balance)} accent="amber" hint={`Avoirs : ${salesMoney(data.kpis.creditedTtc)}`} />
              <SalesKpi label="Conversion devis" value={`${data.kpis.quoteConversionRate} %`} accent="blue" hint={`${data.kpis.quoteAccepted} accepté(s) sur ${data.kpis.quoteIssued}`} />
              <SalesKpi label="Brouillons" value={String(data.kpis.draftCount)} accent="slate" hint={`${data.kpis.clientCount} client(s) · ${data.kpis.catalogueCount} prestation(s)`} />
            </section>

            {!readOnly && (
              <section className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                {QUICK_LINKS.map((link) => (
                  <Link key={link.to} to={link.to} className="surface-card flex items-center gap-3 p-4 transition hover:border-[#0055B8]/30 hover:bg-blue-50/30">
                    <span aria-hidden="true" className="grid h-10 w-10 place-items-center rounded-xl bg-blue-50 text-lg">{link.icon}</span>
                    <span className="text-sm font-bold text-slate-800">{link.label}</span>
                  </Link>
                ))}
              </section>
            )}

            <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <section className="surface-card p-5">
                <div className="flex flex-wrap items-end justify-between gap-2">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">Facturation et encaissement</h2>
                    <p className="text-xs text-slate-400">12 derniers mois</p>
                  </div>
                  <div className="flex items-center gap-4 text-[11px] font-semibold text-slate-500">
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#0055B8]" /> Facturé</span>
                    <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-[#009A44]" /> Encaissé</span>
                  </div>
                </div>
                {data.monthly.length === 0 ? (
                  <div className="mt-5"><SalesEmpty>Aucune facture validée sur la période.</SalesEmpty></div>
                ) : (
                  <div className="mt-6 flex h-52 items-end gap-2 overflow-x-auto pb-1">
                    {data.monthly.map((item) => (
                      <div key={item.month} className="flex min-w-[42px] flex-1 flex-col items-center gap-1">
                        <div className="flex h-40 w-full items-end justify-center gap-1">
                          <div
                            className="w-1/2 max-w-5 rounded-t bg-[#0055B8]"
                            style={{ height: `${Math.max(item.invoiced > 0 ? 4 : 0, (item.invoiced / maxMonthly) * 100)}%` }}
                            title={`Facturé : ${salesMoney(item.invoiced)}`}
                          />
                          <div
                            className="w-1/2 max-w-5 rounded-t bg-[#009A44]"
                            style={{ height: `${Math.max(item.paid > 0 ? 4 : 0, (item.paid / maxMonthly) * 100)}%` }}
                            title={`Encaissé : ${salesMoney(item.paid)}`}
                          />
                        </div>
                        <span className="whitespace-nowrap text-[10px] font-semibold text-slate-400">{salesMonth(item.month)}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <section className="surface-card p-5">
                <h2 className="text-base font-bold text-slate-900">Meilleurs clients</h2>
                <p className="text-xs text-slate-400">Par chiffre d’affaires facturé</p>
                {data.topClients.length === 0 ? (
                  <div className="mt-5"><SalesEmpty>Pas encore de facture validée.</SalesEmpty></div>
                ) : (
                  <ol className="mt-5 space-y-4">
                    {data.topClients.map((client, index) => (
                      <li key={client.id}>
                        <div className="flex items-baseline justify-between gap-3">
                          <span className="truncate text-sm font-semibold text-slate-700">
                            <span className="mr-2 text-xs font-bold text-slate-300">{String(index + 1).padStart(2, '0')}</span>
                            {client.companyName}
                          </span>
                          <span className="whitespace-nowrap text-xs font-bold text-slate-800">{salesMoney(client.invoiced)}</span>
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <div className="h-full rounded-full bg-[#0055B8]" style={{ width: `${Math.max(4, (client.invoiced / maxClient) * 100)}%` }} />
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </div>

            <div className="grid gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <section className="surface-card overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
                  <h2 className="text-base font-bold text-slate-900">Documents récents</h2>
                  <Link to="/ventes/devis" className="text-xs font-bold text-[#0055B8] hover:underline">Tous les devis</Link>
                </div>
                {data.recent.length === 0 ? (
                  <div className="p-5"><SalesEmpty>Aucun document pour l’instant.</SalesEmpty></div>
                ) : (
                  <ul className="divide-y divide-slate-100">
                    {data.recent.map((item) => (
                      <li key={item.id}>
                        <Link to={`/ventes/documents/${item.id}`} className="flex flex-wrap items-center gap-3 px-5 py-3 transition hover:bg-blue-50/40">
                          <span className="w-28 text-xs font-bold text-slate-400">{SALES_DOCUMENT_LABELS[item.documentType]}</span>
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-semibold text-slate-800">{item.number ?? 'Brouillon'} · {item.clientName}</span>
                            <span className="text-xs text-slate-400">{salesDate(item.documentDate)}</span>
                          </span>
                          <span className="text-sm font-bold text-slate-800">{salesMoney(item.totalTtc)}</span>
                          <SalesStatusBadge status={item.displayStatus} label={SALES_STATUS_LABELS[item.displayStatus] ?? item.displayStatus} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="surface-card p-5">
                <div className="flex items-center justify-between">
                  <h2 className="text-base font-bold text-slate-900">Relances prioritaires</h2>
                  <Link to="/ventes/factures" className="text-xs font-bold text-[#0055B8] hover:underline">Factures</Link>
                </div>
                {data.overdue.length === 0 ? (
                  <div className="mt-4 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-700">Aucune facture en retard. Trésorerie à jour.</div>
                ) : (
                  <ul className="mt-4 space-y-3">
                    {data.overdue.map((item) => (
                      <li key={item.id} className="rounded-lg border border-red-100 bg-red-50/50 p-3">
                        <Link to={`/ventes/documents/${item.id}`} className="text-sm font-bold text-slate-800 hover:text-[#0055B8]">{item.number}</Link>
                        <p className="mt-0.5 truncate text-xs text-slate-500">{item.clientName}</p>
                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className="font-semibold text-red-600">Échéance {salesDate(item.dueDate)}</span>
                          <span className="font-bold text-slate-800">{salesMoney(item.balance)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    </AppShell>
  );
}
