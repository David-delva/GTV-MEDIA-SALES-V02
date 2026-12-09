import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../components/ui/AppShell';
import { executiveDashboardApi, type ExecutiveDashboardDto } from '../services/api';
import { downloadXlsx, printTableAsPdf } from '../../utils/exports';

const quoteLabels: Record<string, string> = {
  DRAFT: 'Brouillon',
  BROUILLON: 'Brouillon',
  SENT: 'Envoyé',
  ENVOYE: 'Envoyé',
  ACCEPTED: 'Accepté',
  REFUSED: 'Refusé',
  EXPIRED: 'Expiré',
  ANNULE: 'Annulé',
  ACCEPTE: 'Demande acceptée',
  REFUSE: 'Demande refusée',
  SOUMISE: 'Soumise',
  ACCUSE_RECU: 'Accusé reçu',
  EN_QUALIFICATION: 'En qualification',
  EN_ATTENTE_CLIENT: 'En attente client',
  DEVIS_EN_PREPARATION: 'Devis en préparation',
  DEVIS_ENVOYE: 'Devis envoyé',
  AJUSTEMENT_DEMANDE: 'Ajustement demandé',
  CLOS: 'Clôturé',
};

export function ExecutiveDashboardPage() {
  const today = localDate();
  const defaultFrom = addDays(today, -365);
  const [from, setFrom] = useState(defaultFrom);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<ExecutiveDashboardDto | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (from > to) {
      setError('La date de début doit précéder la date de fin.');
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const response = await executiveDashboardApi.overview(from, to);
      setData(response.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les indicateurs de direction.');
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => { void load(); }, [load]);

  const maxTrend = Math.max(1, ...(data?.monthlyTrend ?? []).map((item) => item.acceptedAmountHT));
  const totalStatusCount = (data?.quoteStatuses ?? []).reduce((sum, item) => sum + item.count, 0);
  const statusPalette = ['bg-[#0055B8]', 'bg-[#009A44]', 'bg-amber-500', 'bg-slate-400', 'bg-rose-500'];

  const kpis = useMemo(() => {
    if (!data) return [];
    const item = data.kpis;
    return [
      { label: 'Devis acceptés · HT', value: formatMoney(item.acceptedAmountHT, data.currency), detail: `${item.acceptedQuotes} devis acceptés`, accent: 'text-emerald-700' },
      { label: 'Pipeline · devis envoyés', value: formatMoney(item.sentPipelineHT, data.currency), detail: `${item.sentQuotes} devis en attente de décision`, accent: 'text-[#0055B8]' },
      { label: 'Conversion des devis', value: `${item.quoteConversionRate.toLocaleString('fr-FR')} %`, detail: 'Acceptés / (envoyés + acceptés)', accent: 'text-slate-900' },
    ];
  }, [data]);
  const exportDashboard = (format: 'xlsx' | 'pdf') => {
    if (!data) return;
    const headers = ['Indicateur', 'Valeur', 'Détail'];
    const rows = [
      ...kpis.map((item) => [item.label, item.value, item.detail]),
      ...data.quoteStatuses.map((item) => [`Devis · ${quoteLabels[item.status] ?? item.status}`, item.count, '']),
      ...data.commercialPerformance.map((item) => [`Commercial · ${item.name}`, item.acceptedAmountHT, `${item.acceptedQuotes} accepté(s) sur ${item.sentQuotes} envoyé(s)`]),
    ];
    try {
      if (format === 'xlsx') downloadXlsx('tableau-direction-gtv.xlsx', 'Direction', headers, rows);
      else printTableAsPdf('Tableau de bord direction', headers, rows);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export du tableau de bord impossible.');
    }
  };

  return (
    <AppShell eyebrow="Direction · Consultation" title="Dashboard">
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div><p className="text-sm text-slate-500">Consultation des devis et de l’activité commerciale sur la période sélectionnée.</p><p className="mt-1 text-xs text-slate-400">Les montants affichés correspondent aux devis HT acceptés ou envoyés, pas aux encaissements bancaires.</p></div>
          <form onSubmit={(event) => { event.preventDefault(); void load(); }} className="flex flex-wrap items-end gap-2">
            <label className="text-xs font-semibold text-slate-500">Du<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className="form-control mt-1" /></label>
            <label className="text-xs font-semibold text-slate-500">Au<input type="date" min={from} value={to} onChange={(event) => setTo(event.target.value)} className="form-control mt-1" /></label>
            <button type="submit" disabled={loading} className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50">{loading ? 'Actualisation…' : 'Actualiser'}</button>
            <button type="button" disabled={!data} onClick={() => exportDashboard('xlsx')} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-[#0055B8] disabled:opacity-50">Excel</button>
            <button type="button" disabled={!data} onClick={() => exportDashboard('pdf')} className="rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-xs font-bold text-[#0055B8] disabled:opacity-50">PDF</button>
          </form>
        </div>

        {error && <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {loading && !data ? <div className="surface-card px-5 py-16 text-center text-sm text-slate-500">Chargement des indicateurs de direction…</div> : data && (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {kpis.map((item) => <article key={item.label} className="surface-card p-5"><p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">{item.label}</p><p className={`mt-2 break-words text-2xl font-bold ${item.accent}`}>{item.value}</p><p className="mt-2 text-xs text-slate-500">{item.detail}</p></article>)}
            </section>

            <section className="grid gap-4 xl:grid-cols-[1.3fr_0.7fr]">
              <article className="surface-card p-5 sm:p-6">
                <div className="mb-5"><p className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">Tendance commerciale</p><h2 className="mt-1 text-lg font-bold text-slate-900">Montant HT des devis acceptés</h2><p className="text-xs text-slate-400">Agrégation par mois de décision ou, à défaut, d’envoi du devis.</p></div>
                {data.monthlyTrend.length === 0 ? <Empty text="Aucune période de données." /> : (
                  <div className="flex h-56 items-end gap-2 overflow-x-auto border-b border-slate-100 pb-2">
                    {data.monthlyTrend.map((month) => {
                      const height = month.acceptedAmountHT > 0 ? Math.max(8, (month.acceptedAmountHT / maxTrend) * 170) : 3;
                      return <div key={month.month} className="flex min-w-[34px] flex-1 flex-col items-center justify-end gap-2">
                        <span className="max-w-full truncate text-[9px] font-medium text-slate-400">{month.acceptedAmountHT > 0 ? compactMoney(month.acceptedAmountHT) : '—'}</span>
                        <div title={formatMoney(month.acceptedAmountHT, data.currency)} className="w-full max-w-10 rounded-t-md bg-[#0055B8]" style={{ height: `${height}px` }} />
                        <span className="text-[9px] font-semibold text-slate-500">{month.month.slice(5)}</span>
                      </div>;
                    })}
                  </div>
                )}
                <div className="mt-3 flex items-center justify-between text-[11px] text-slate-400"><span>Montants en {data.currency} HT · projets : stock actuel du portefeuille</span><span>{data.period.from} → {data.period.to}</span></div>
              </article>

              <article className="surface-card p-5 sm:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-[#009A44]">Cycle de vente</p><h2 className="mt-1 text-lg font-bold text-slate-900">Répartition des devis</h2>
                {totalStatusCount === 0 ? <Empty text="Aucun devis sur la période." /> : (
                  <>
                    <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-slate-100">
                      {data.quoteStatuses.map((item, index) => <div key={item.status} title={`${quoteLabels[item.status] ?? item.status} : ${item.count}`} className={statusPalette[index % statusPalette.length]} style={{ width: `${(item.count / totalStatusCount) * 100}%` }} />)}
                    </div>
                    <div className="mt-5 space-y-3">
                      {data.quoteStatuses.map((item, index) => <div key={item.status} className="flex items-center justify-between gap-3 text-sm"><span className="flex min-w-0 items-center gap-2 text-slate-600"><span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${statusPalette[index % statusPalette.length]}`} />{quoteLabels[item.status] ?? item.status}</span><strong className="text-slate-900">{item.count}</strong></div>)}
                    </div>
                  </>
                )}
              </article>
            </section>

            <section className="grid gap-4 xl:grid-cols-2">
              <article className="surface-card p-5 sm:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">Annonceurs</p><h2 className="mt-1 text-lg font-bold text-slate-900">Principaux clients</h2>
                {data.topClients.length === 0 ? <Empty text="Aucun devis accepté sur la période." /> : <div className="mt-4 space-y-4">{data.topClients.map((client, index) => {
                  const max = Math.max(...data.topClients.map((item) => item.acceptedAmountHT), 1);
                  return <div key={client.name}><div className="mb-1 flex items-center justify-between gap-3 text-sm"><span className="min-w-0 truncate font-semibold text-slate-700">{index + 1}. {client.name}</span><strong className="shrink-0 text-slate-900">{formatMoney(client.acceptedAmountHT, data.currency)}</strong></div><div className="h-2 rounded-full bg-slate-100"><div className="h-2 rounded-full bg-[#0055B8]" style={{ width: `${(client.acceptedAmountHT / max) * 100}%` }} /></div><p className="mt-1 text-[11px] text-slate-400">{client.acceptedQuotes} devis accepté(s)</p></div>;
                })}</div>}
              </article>

              <article className="surface-card p-5 sm:p-6">
                <p className="text-xs font-bold uppercase tracking-wide text-[#009A44]">Équipe commerciale</p><h2 className="mt-1 text-lg font-bold text-slate-900">Performance par commercial</h2>
                {data.commercialPerformance.length === 0 ? <Empty text="Aucune activité de devis attribuée sur la période." /> : (
                  <div className="mt-4 overflow-x-auto"><table className="w-full min-w-[420px] text-left text-sm"><thead className="border-b border-slate-100 text-[10px] uppercase tracking-wide text-slate-400"><tr><th className="pb-2">Commercial</th><th className="pb-2 text-right">Envoyés</th><th className="pb-2 text-right">Acceptés</th><th className="pb-2 text-right">Montant HT</th></tr></thead><tbody className="divide-y divide-slate-100">{data.commercialPerformance.map((person) => <tr key={person.name}><td className="py-3 font-semibold text-slate-700">{person.name}</td><td className="py-3 text-right">{person.sentQuotes}</td><td className="py-3 text-right">{person.acceptedQuotes}</td><td className="py-3 text-right font-bold text-slate-900">{formatMoney(person.acceptedAmountHT, data.currency)}</td></tr>)}</tbody></table></div>
                )}
              </article>
            </section>

          </>
        )}
      </main>
    </AppShell>
  );
}

function Empty({ text }: { text: string }) { return <div className="mt-5 rounded-xl bg-slate-50 px-4 py-8 text-center text-sm text-slate-500">{text}</div>; }
function localDate() { const now=new Date(); return `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`; }
function addDays(value:string, days:number) { const date=new Date(`${value}T12:00:00`); date.setDate(date.getDate()+days); const y=date.getFullYear(); const m=String(date.getMonth()+1).padStart(2,'0'); const d=String(date.getDate()).padStart(2,'0'); return `${y}-${m}-${d}`; }
function formatMoney(value:number, currency:string) { return new Intl.NumberFormat('fr-FR',{maximumFractionDigits:0}).format(value)+` ${currency}`; }
function compactMoney(value:number) { return new Intl.NumberFormat('fr-FR',{notation:'compact',maximumFractionDigits:1}).format(value); }
