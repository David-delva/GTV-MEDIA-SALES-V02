import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../../components/ui/AppShell';
import { useAuthStore } from '../../store/authStore';
import {
  salesApi, type SalesClientDto, type SalesClientInput,
} from '../../services/salesApi';
import {
  SalesEmpty, SalesKpi, SalesNotice, SalesTabs, salesDate, salesMoney,
} from './salesUi';

const EMPTY_FORM: SalesClientInput = {
  companyName: '', kind: '', sector: '', taxId: '', rccm: '', phone: '', address: '',
  city: '', country: 'Gabon', notes: '', contactName: '', contactEmail: '',
  contactPhone: '', contactFunction: '',
};

const CLIENT_KINDS = ['Annonceur', 'Agence', 'Institution', 'Particulier', 'Autre'];

export function SalesClientsPage() {
  const role = useAuthStore((state) => state.user?.role);
  const readOnly = role === 'VIEWER';
  const [clients, setClients] = useState<SalesClientDto[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SalesClientInput>(EMPTY_FORM);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setClients((await salesApi.clients.list({ search: debouncedSearch, includeArchived })).data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les clients.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, includeArchived]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => clients.reduce((accumulator, client) => ({
    invoiced: accumulator.invoiced + client.invoicedTtc,
    paid: accumulator.paid + client.paidTtc,
    balance: accumulator.balance + client.balance,
  }), { invoiced: 0, paid: 0, balance: 0 }), [clients]);

  const set = <K extends keyof SalesClientInput>(field: K, value: SalesClientInput[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setShowForm(true);
    setError(null);
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startEdit = (client: SalesClientDto) => {
    setEditingId(client.id);
    setForm({
      companyName: client.companyName,
      kind: client.kind ?? '',
      sector: client.sector ?? '',
      taxId: client.taxId ?? '',
      rccm: client.rccm ?? '',
      phone: client.phone ?? '',
      address: client.address ?? '',
      city: client.city ?? '',
      country: client.country ?? 'Gabon',
      notes: client.notes ?? '',
      contactName: client.contactName ?? '',
      contactEmail: client.contactEmail ?? '',
      contactPhone: client.contactPhone ?? '',
      contactFunction: client.contactFunction ?? '',
    });
    setShowForm(true);
    setError(null);
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (editingId) {
        const updated = (await salesApi.clients.update(editingId, form)).data;
        setClients((current) => current.map((item) => item.id === updated.id ? updated : item));
        setNotice(`Le client ${updated.companyName} a été mis à jour.`);
      } else {
        const created = (await salesApi.clients.create(form)).data;
        setClients((current) => [created, ...current]);
        setNotice(`Le client ${created.companyName} a été créé avec le code ${created.code ?? '—'}.`);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_FORM);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const toggleArchive = async (client: SalesClientDto) => {
    const archived = !client.archivedAt;
    if (!window.confirm(archived
      ? `Archiver « ${client.companyName} » ? Il ne sera plus proposé sur les nouveaux documents.`
      : `Réactiver « ${client.companyName} » ?`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = (await salesApi.clients.archive(client.id, archived)).data;
      setClients((current) => includeArchived ? current.map((item) => item.id === updated.id ? updated : item) : current.filter((item) => item.id !== updated.id));
      setNotice(archived ? `Client ${client.companyName} archivé.` : `Client ${client.companyName} réactivé.`);
    } catch (archiveError) {
      setError(archiveError instanceof Error ? archiveError.message : 'Archivage impossible.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AppShell eyebrow="Ventes" title="Clients et annonceurs">
      <SalesTabs />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">Fiches clients, coordonnées de facturation et situation commerciale.</p>
          <div className="flex gap-2">
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Actualiser</button>
            {!readOnly && (
              <button type="button" onClick={startCreate} className="rounded-lg bg-[#0055B8] px-4 py-2 text-xs font-bold text-white hover:bg-[#00479A]">+ Nouveau client</button>
            )}
          </div>
        </div>

        <SalesNotice error={error} notice={notice} />

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SalesKpi label="Clients actifs" value={String(clients.filter((client) => !client.archivedAt).length)} hint={`${clients.length} fiche(s) affichée(s)`} />
          <SalesKpi label="Facturé TTC" value={salesMoney(totals.invoiced)} accent="blue" hint="Sur les fiches affichées" />
          <SalesKpi label="Encaissé" value={salesMoney(totals.paid)} accent="green" hint={totals.invoiced ? `${Math.round((totals.paid / totals.invoiced) * 100)} % du facturé` : '—'} />
          <SalesKpi label="Solde clients" value={salesMoney(totals.balance)} accent="amber" hint="Reste à encaisser" />
        </section>

        {showForm && !readOnly && (
          <form onSubmit={(event) => void submit(event)} className="surface-card p-5 sm:p-6">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{editingId ? 'Modifier le client' : 'Créer un client'}</h2>
                <p className="mt-1 text-xs text-slate-500">Le contact principal reçoit les documents et peut accéder à l’espace client avec son e-mail.</p>
              </div>
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500">Fermer</button>
            </div>

            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">Raison sociale *
                <input required maxLength={150} value={form.companyName} onChange={(event) => set('companyName', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Catégorie
                <select value={form.kind ?? ''} onChange={(event) => set('kind', event.target.value)} className="form-control mt-2">
                  <option value="">Non renseignée</option>
                  {CLIENT_KINDS.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">Secteur d’activité
                <input maxLength={50} value={form.sector ?? ''} onChange={(event) => set('sector', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">NIF
                <input maxLength={50} value={form.taxId ?? ''} onChange={(event) => set('taxId', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">RCCM
                <input maxLength={50} value={form.rccm ?? ''} onChange={(event) => set('rccm', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Téléphone
                <input type="tel" maxLength={30} value={form.phone ?? ''} onChange={(event) => set('phone', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2">Adresse
                <input maxLength={255} value={form.address ?? ''} onChange={(event) => set('address', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Ville
                <input maxLength={80} value={form.city ?? ''} onChange={(event) => set('city', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Pays
                <input maxLength={80} value={form.country ?? ''} onChange={(event) => set('country', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Contact principal *
                <input required maxLength={150} value={form.contactName} onChange={(event) => set('contactName', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">E-mail du contact *
                <input required type="email" maxLength={150} value={form.contactEmail} onChange={(event) => set('contactEmail', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Téléphone du contact
                <input type="tel" maxLength={30} value={form.contactPhone ?? ''} onChange={(event) => set('contactPhone', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Fonction du contact
                <input maxLength={100} value={form.contactFunction ?? ''} onChange={(event) => set('contactFunction', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2 xl:col-span-3">Notes internes
                <textarea rows={3} maxLength={4000} value={form.notes ?? ''} onChange={(event) => set('notes', event.target.value)} className="form-control mt-2" />
              </label>
            </div>

            <div className="mt-5 flex flex-wrap gap-2">
              <button type="submit" disabled={busy} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
                {busy ? 'Enregistrement…' : editingId ? 'Enregistrer les modifications' : 'Créer le client'}
              </button>
              <button type="button" onClick={() => { setShowForm(false); setEditingId(null); setForm(EMPTY_FORM); }} className="rounded-lg border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">Annuler</button>
            </div>
          </form>
        )}

        <section className="surface-card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher un client, un code, un NIF…" className="form-control sm:max-w-sm" aria-label="Rechercher un client" />
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={includeArchived} onChange={(event) => setIncludeArchived(event.target.checked)} className="h-4 w-4 rounded border-slate-300" />
              Afficher les clients archivés
            </label>
            <span className="ml-auto text-xs text-slate-400">{clients.length} résultat(s)</span>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Chargement…</div>
          ) : clients.length === 0 ? (
            <div className="p-5"><SalesEmpty>Aucun client ne correspond à cette recherche.</SalesEmpty></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-bold">Code</th>
                    <th className="px-4 py-3 font-bold">Client</th>
                    <th className="px-4 py-3 font-bold">Contact principal</th>
                    <th className="px-4 py-3 font-bold">Ville</th>
                    <th className="px-4 py-3 text-right font-bold">Facturé</th>
                    <th className="px-4 py-3 text-right font-bold">Solde</th>
                    <th className="px-4 py-3 text-center font-bold">Documents</th>
                    <th className="px-4 py-3 font-bold">Dernier document</th>
                    {!readOnly && <th className="px-4 py-3 text-right font-bold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {clients.map((client) => (
                    <tr key={client.id} className={`transition hover:bg-blue-50/40 ${client.archivedAt ? 'opacity-60' : ''}`}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-slate-400">{client.code ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{client.companyName}</div>
                        <div className="text-xs text-slate-400">{client.kind ?? client.sector ?? '—'}{client.archivedAt ? ' · Archivé' : ''}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-sm text-slate-700">{client.contactName ?? '—'}</div>
                        <div className="text-xs text-slate-400">{client.contactEmail ?? client.contactPhone ?? '—'}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-500">{client.city ?? '—'}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-800">{salesMoney(client.invoicedTtc)}</td>
                      <td className={`whitespace-nowrap px-4 py-3 text-right font-semibold ${client.balance > 0 ? 'text-amber-600' : 'text-emerald-600'}`}>{salesMoney(client.balance)}</td>
                      <td className="px-4 py-3 text-center text-slate-500">{client.documentCount}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-400">{client.lastDocumentAt ? salesDate(client.lastDocumentAt) : '—'}</td>
                      {!readOnly && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          {role === 'COMMERCIAL' && (
                            <Link to={`/messagerie?client=${encodeURIComponent(client.id)}`} className="mr-2 text-xs font-bold text-[#008060] hover:underline">Message</Link>
                          )}
                          <button type="button" onClick={() => startEdit(client)} className="mr-2 text-xs font-bold text-[#0055B8] hover:underline">Modifier</button>
                          <button type="button" onClick={() => void toggleArchive(client)} disabled={busy} className={`text-xs font-bold hover:underline ${client.archivedAt ? 'text-emerald-600' : 'text-red-500'}`}>
                            {client.archivedAt ? 'Réactiver' : 'Archiver'}
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </AppShell>
  );
}
