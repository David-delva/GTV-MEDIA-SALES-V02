import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { AppShell } from '../../components/ui/AppShell';
import { useAuthStore } from '../../store/authStore';
import {
  SALES_DOCUMENT_LABELS, SALES_DOCUMENT_PLURALS, SALES_STATUS_LABELS,
  salesApi, type SalesDocumentListDto, type SalesDocumentListItemDto, type SalesDocumentType,
} from '../../services/salesApi';
import { downloadXlsx, printTableAsPdf } from '../../../utils/exports';
import {
  SalesEmpty, SalesKpi, SalesNotice, SalesStatusBadge, SalesTabs, SALES_STATUS_FILTERS, salesDate, salesMoney,
} from './salesUi';

const EMPTY: SalesDocumentListDto = {
  items: [],
  summary: { total: 0, issued: 0, amountTotal: 0, paid: 0, credited: 0, due: 0, overdue: 0 },
  years: [],
};

export function SalesDocumentsPage({ type }: { type: SalesDocumentType }) {
  const role = useAuthStore((state) => state.user?.role);
  const readOnly = role === 'VIEWER';
  const navigate = useNavigate();
  const [data, setData] = useState<SalesDocumentListDto>(EMPTY);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [status, setStatus] = useState('');
  const [year, setYear] = useState<number | ''>('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await salesApi.documents.list(type, {
        year: year || null,
        search: debouncedSearch,
        status,
      });
      setData(response.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les documents.');
    } finally {
      setLoading(false);
    }
  }, [type, year, debouncedSearch, status]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => { void load(); }, [load]);

  const statusFilters = SALES_STATUS_FILTERS[type] ?? [{ value: '', label: 'Tous' }];
  const years = useMemo(() => {
    const values = new Set<number>(data.years);
    data.items.forEach((item) => values.add(Number(item.documentDate.slice(0, 4))));
    return [...values].filter(Number.isFinite).sort((a, b) => b - a);
  }, [data]);

  const canConvert = !readOnly && (type === 'DEVIS' || type === 'BON_COMMANDE');

  const conversionFor = (item: SalesDocumentListItemDto): { target: SalesDocumentType; label: string } | null => {
    if (item.hasChildren) return null;
    if (type === 'DEVIS' && item.status === 'ACCEPTE') {
      return { target: 'BON_COMMANDE', label: 'Créer la commande' };
    }
    if (type === 'BON_COMMANDE' && (item.status === 'VALIDE' || item.status === 'RECU')) {
      return { target: 'FACTURE', label: 'Créer la facture' };
    }
    return null;
  };

  const convert = async (event: React.MouseEvent, item: SalesDocumentListItemDto, target: SalesDocumentType) => {
    event.stopPropagation();
    const label = SALES_DOCUMENT_LABELS[target].toLowerCase();
    if (!window.confirm(`Créer un brouillon de ${label} à partir de ${item.number ?? 'ce document'} ?`)) return;
    setBusyId(item.id);
    setError(null);
    setNotice(null);
    try {
      const created = (await salesApi.documents.convert(item.id, target)).data;
      setNotice(`Brouillon de ${label} créé : ${created.number ?? 'sans numéro'}.`);
      navigate(`/ventes/documents/${created.id}`);
    } catch (convertError) {
      setError(convertError instanceof Error ? convertError.message : 'Conversion impossible.');
    } finally {
      setBusyId(null);
    }
  };

  const exportRows = () => data.items.map((item) => [
    item.number ?? 'Brouillon',
    salesDate(item.documentDate),
    item.clientName,
    item.subject ?? item.externalReference ?? '',
    item.totalTtc,
    item.balance,
    SALES_STATUS_LABELS[item.displayStatus] ?? item.displayStatus,
  ]);

  const exportNow = (format: 'xlsx' | 'pdf') => {
    const headers = ['Numéro', 'Date', 'Client', 'Objet', 'Total TTC', 'Reste dû', 'Statut'];
    const rows = exportRows();
    if (!rows.length) return;
    if (format === 'xlsx') downloadXlsx(`${type.toLowerCase()}.xlsx`, SALES_DOCUMENT_PLURALS[type], headers, rows);
    else printTableAsPdf(SALES_DOCUMENT_PLURALS[type], headers, rows);
  };

  return (
    <AppShell eyebrow="Ventes" title={SALES_DOCUMENT_PLURALS[type]}>
      <SalesTabs />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">
            {readOnly ? 'Consultation en lecture seule.' : `Créez, validez et suivez vos ${SALES_DOCUMENT_PLURALS[type].toLowerCase()}.`}
          </p>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => exportNow('xlsx')} disabled={!data.items.length} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Excel</button>
            <button type="button" onClick={() => exportNow('pdf')} disabled={!data.items.length} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">PDF</button>
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Actualiser</button>
            {!readOnly && (
              <Link to={`/ventes/documents/nouveau/${type}`} className="rounded-lg bg-[#0055B8] px-4 py-2 text-xs font-bold text-white hover:bg-[#00479A]">
                + Nouveau {SALES_DOCUMENT_LABELS[type].toLowerCase()}
              </Link>
            )}
          </div>
        </div>

        <SalesNotice error={error} notice={notice} />

        {type === 'FACTURE' ? (
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SalesKpi label="Facturé TTC" value={salesMoney(data.summary.amountTotal)} hint={`${data.summary.issued} facture(s) validée(s)`} />
            <SalesKpi label="Encaissé" value={salesMoney(data.summary.paid)} accent="green" hint={data.summary.amountTotal ? `${Math.round((data.summary.paid / data.summary.amountTotal) * 100)} % du facturé` : 'Aucun encaissement'} />
            <SalesKpi label="Reste dû" value={salesMoney(data.summary.due)} accent="amber" hint={`${data.summary.total} facture(s) au total`} />
            <SalesKpi label="En retard" value={String(data.summary.overdue)} accent="red" hint="Factures échues non soldées" />
          </section>
        ) : (
          <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <SalesKpi label="Documents" value={String(data.summary.total)} hint={`${data.summary.issued} validé(s)`} />
            <SalesKpi label="Montant cumulé" value={salesMoney(data.summary.amountTotal)} accent="green" hint="Documents validés" />
            <SalesKpi label="Brouillons" value={String(Math.max(0, data.summary.total - data.summary.issued))} accent="slate" hint="À compléter puis valider" />
            <SalesKpi label="Année" value={year ? String(year) : 'Toutes'} accent="blue" hint={`${data.items.length} document(s) affiché(s)`} />
          </section>
        )}

        <section className="surface-card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 lg:flex-row lg:items-center">
            <input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Rechercher un numéro, un client, un objet…"
              className="form-control lg:max-w-sm"
              aria-label="Rechercher"
            />
            <div className="flex flex-wrap gap-1.5">
              {statusFilters.map((filter) => (
                <button
                  key={filter.value || 'all'}
                  type="button"
                  onClick={() => setStatus(filter.value)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition ${status === filter.value ? 'bg-[#0055B8] text-white' : 'bg-slate-100 text-slate-500 hover:bg-slate-200'}`}
                >
                  {filter.label}
                </button>
              ))}
            </div>
            <select
              value={year}
              onChange={(event) => setYear(event.target.value ? Number(event.target.value) : '')}
              className="form-control ml-auto lg:w-40"
              aria-label="Année"
            >
              <option value="">Toutes les années</option>
              {years.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Chargement…</div>
          ) : data.items.length === 0 ? (
            <div className="p-5">
              <SalesEmpty>
                {search || status || year
                  ? 'Aucun document ne correspond à ces filtres.'
                  : `Aucun ${SALES_DOCUMENT_LABELS[type].toLowerCase()} pour l’instant.`}
                {!readOnly && (
                  <div className="mt-4">
                    <Link to={`/ventes/documents/nouveau/${type}`} className="rounded-lg bg-[#0055B8] px-4 py-2 text-xs font-bold text-white">Créer le premier document</Link>
                  </div>
                )}
              </SalesEmpty>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-bold">Numéro</th>
                    <th className="px-4 py-3 font-bold">Date</th>
                    <th className="px-4 py-3 font-bold">Client</th>
                    <th className="px-4 py-3 font-bold">Objet</th>
                    <th className="px-4 py-3 text-right font-bold">Total TTC</th>
                    {type === 'FACTURE' && <th className="px-4 py-3 text-right font-bold">Reste dû</th>}
                    <th className="px-4 py-3 font-bold">Statut</th>
                    {canConvert && <th className="px-4 py-3 font-bold">Action</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.items.map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => navigate(`/ventes/documents/${item.id}`)}
                      className="cursor-pointer transition hover:bg-blue-50/40"
                    >
                      <td className="px-4 py-3 font-bold text-slate-800">
                        {item.number ?? <span className="text-slate-400">Brouillon</span>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-slate-500">{salesDate(item.documentDate)}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{item.clientName}</div>
                        <div className="text-xs text-slate-400">{item.clientCode ?? item.contactName ?? '—'}</div>
                      </td>
                      <td className="max-w-[260px] truncate px-4 py-3 text-slate-500">{item.subject ?? item.externalReference ?? '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-800">{salesMoney(item.totalTtc)}</td>
                      {type === 'FACTURE' && (
                        <td className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${item.balance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>
                          {salesMoney(item.balance)}
                        </td>
                      )}
                      <td className="px-4 py-3">
                        <SalesStatusBadge status={item.displayStatus} label={SALES_STATUS_LABELS[item.displayStatus] ?? item.displayStatus} />
                      </td>
                      {canConvert && (
                        <td className="whitespace-nowrap px-4 py-3">
                          {(() => {
                            const conversion = conversionFor(item);
                            if (!conversion) return <span className="text-xs text-slate-300">—</span>;
                            return (
                              <button
                                type="button"
                                disabled={busyId !== null}
                                onClick={(event) => void convert(event, item, conversion.target)}
                                className="rounded-md bg-[#0055B8] px-2.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#00479A] disabled:opacity-40"
                              >
                                {busyId === item.id ? 'Conversion…' : conversion.label}
                              </button>
                            );
                          })()}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        {type === 'DEVIS' && (
          <p className="text-xs text-slate-400">
            Les devis issus du portail public restent consultables dans <Link to="/devis" className="font-semibold text-[#0055B8] hover:underline">la pipeline commerciale</Link>.
          </p>
        )}
      </main>
    </AppShell>
  );
}
