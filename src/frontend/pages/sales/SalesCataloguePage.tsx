import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { AppShell } from '../../components/ui/AppShell';
import { useAuthStore } from '../../store/authStore';
import {
  salesApi, type SalesCatalogueInput, type SalesCatalogueItemDto, type SalesSettingsDto,
} from '../../services/salesApi';
import { SalesEmpty, SalesNotice, SalesTabs, salesMoney } from './salesUi';

const EMPTY_ITEM: SalesCatalogueInput = {
  code: '', name: '', category: '', usage: 'vente', unit: 'unité', unitPrice: 0, description: '', isActive: true,
};

const USAGE_LABELS: Record<string, string> = {
  vente: 'Vente',
  achat: 'Achat',
  les_deux: 'Vente et achat',
};

export function SalesCataloguePage() {
  const role = useAuthStore((state) => state.user?.role);
  const readOnly = role === 'VIEWER';
  const isAdmin = role === 'ADMIN';

  const [items, setItems] = useState<SalesCatalogueItemDto[]>([]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [includeInactive, setIncludeInactive] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<SalesCatalogueInput>(EMPTY_ITEM);
  const [settings, setSettings] = useState<SalesSettingsDto | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [settingsBusy, setSettingsBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems((await salesApi.catalogue.list({ search: debouncedSearch, category, includeInactive })).data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger le catalogue.');
    } finally {
      setLoading(false);
    }
  }, [debouncedSearch, category, includeInactive]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    salesApi.settings.get()
      .then((response) => setSettings(response.data))
      .catch(() => undefined);
  }, []);

  const categories = useMemo(
    () => [...new Set(items.map((item) => item.category).filter((value): value is string => Boolean(value)))].sort(),
    [items]
  );

  const set = <K extends keyof SalesCatalogueInput>(field: K, value: SalesCatalogueInput[K]) => {
    setForm((current) => ({ ...current, [field]: value }));
  };

  const startCreate = () => {
    setEditingId(null);
    setForm(EMPTY_ITEM);
    setShowForm(true);
    setError(null);
    setNotice(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const startEdit = (item: SalesCatalogueItemDto) => {
    setEditingId(item.id);
    setForm({
      code: item.code ?? '',
      name: item.name,
      category: item.category ?? '',
      usage: item.usage,
      unit: item.unit,
      unitPrice: item.unitPrice,
      description: item.description ?? '',
      isActive: item.isActive,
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
        const updated = (await salesApi.catalogue.update(editingId, form)).data;
        setItems((current) => current.map((item) => item.id === updated.id ? updated : item));
        setNotice(`La prestation ${updated.name} a été mise à jour.`);
      } else {
        const created = (await salesApi.catalogue.create(form)).data;
        setItems((current) => [created, ...current]);
        setNotice(`La prestation ${created.name} a été ajoutée au catalogue.`);
      }
      setShowForm(false);
      setEditingId(null);
      setForm(EMPTY_ITEM);
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Enregistrement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (item: SalesCatalogueItemDto) => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await salesApi.catalogue.setActive(item.id, !item.isActive);
      setItems((current) => current.map((row) => row.id === item.id ? { ...row, isActive: !row.isActive } : row));
      setNotice(`${item.name} ${item.isActive ? 'désactivée' : 'réactivée'}.`);
    } catch (toggleError) {
      setError(toggleError instanceof Error ? toggleError.message : 'Mise à jour impossible.');
    } finally {
      setBusy(false);
    }
  };

  const importRateCards = async () => {
    if (!window.confirm('Importer les prestations des grilles tarifaires médias actives dans le catalogue ? Les codes déjà présents seront ignorés.')) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const result = (await salesApi.catalogue.importRateCards()).data;
      setNotice(`${result.imported} prestation(s) importée(s), ${result.skipped} déjà présente(s).`);
      await load();
    } catch (importError) {
      setError(importError instanceof Error ? importError.message : 'Import impossible.');
    } finally {
      setBusy(false);
    }
  };

  const updateSettings = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!settings) return;
    setSettingsBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = (await salesApi.settings.update(settings)).data;
      setSettings(updated);
      setNotice('Paramètres des documents de vente enregistrés.');
      setShowSettings(false);
    } catch (settingsError) {
      setError(settingsError instanceof Error ? settingsError.message : 'Enregistrement des paramètres impossible.');
    } finally {
      setSettingsBusy(false);
    }
  };

  const setSetting = <K extends keyof SalesSettingsDto>(field: K, value: SalesSettingsDto[K]) => {
    setSettings((current) => current ? { ...current, [field]: value } : current);
  };

  return (
    <AppShell eyebrow="Ventes" title="Catalogue des prestations">
      <SalesTabs />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">Prestations vendues : spots, parrainages, production, locations et forfaits.</p>
          <div className="flex flex-wrap gap-2">
            {!readOnly && (
              <button type="button" onClick={() => void importRateCards()} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">
                Importer les grilles médias
              </button>
            )}
            {isAdmin && settings && (
              <button type="button" onClick={() => setShowSettings((value) => !value)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">
                {showSettings ? 'Masquer les paramètres' : 'Paramètres documents'}
              </button>
            )}
            {!readOnly && (
              <button type="button" onClick={startCreate} className="rounded-lg bg-[#0055B8] px-4 py-2 text-xs font-bold text-white hover:bg-[#00479A]">+ Nouvelle prestation</button>
            )}
          </div>
        </div>

        <SalesNotice error={error} notice={notice} />

        {showSettings && settings && isAdmin && (
          <form onSubmit={(event) => void updateSettings(event)} className="surface-card p-5 sm:p-6">
            <h2 className="text-lg font-bold text-slate-900">Paramètres des documents de vente</h2>
            <p className="mt-1 text-xs text-slate-500">Ces valeurs alimentent les nouveaux devis, factures et leurs PDF.</p>
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">Raison sociale émettrice
                <input maxLength={150} value={settings.businessName} onChange={(event) => setSetting('businessName', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">NIF émetteur
                <input maxLength={80} value={settings.businessTaxId} onChange={(event) => setSetting('businessTaxId', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">RCCM émetteur
                <input maxLength={50} value={settings.businessRccm} onChange={(event) => setSetting('businessRccm', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2">Adresse émetteur
                <input maxLength={300} value={settings.businessAddress} onChange={(event) => setSetting('businessAddress', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Téléphone émetteur
                <input maxLength={30} value={settings.businessPhone} onChange={(event) => setSetting('businessPhone', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Banque
                <input maxLength={120} value={settings.businessBank} onChange={(event) => setSetting('businessBank', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">RIB
                <input maxLength={60} value={settings.businessRib} onChange={(event) => setSetting('businessRib', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Signataire
                <input maxLength={120} value={settings.signatory} onChange={(event) => setSetting('signatory', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">TVA par défaut (%)
                <input type="number" min={0} max={100} step="0.01" value={settings.defaultTvaRate} onChange={(event) => setSetting('defaultTvaRate', Number(event.target.value))} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">CSS par défaut (%)
                <input type="number" min={0} max={100} step="0.01" value={settings.defaultCssRate} onChange={(event) => setSetting('defaultCssRate', Number(event.target.value))} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Validité devis (jours)
                <input type="number" min={1} max={365} value={settings.quoteValidityDays} onChange={(event) => setSetting('quoteValidityDays', Number(event.target.value))} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Délai de paiement (jours)
                <input type="number" min={0} max={365} value={settings.invoiceDueDays} onChange={(event) => setSetting('invoiceDueDays', Number(event.target.value))} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2 xl:col-span-3">Conditions de règlement
                <textarea rows={2} maxLength={4000} value={settings.terms} onChange={(event) => setSetting('terms', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2 xl:col-span-3">Mention de pied de page
                <input maxLength={300} value={settings.businessFooter} onChange={(event) => setSetting('businessFooter', event.target.value)} className="form-control mt-2" />
              </label>
            </div>
            <div className="mt-5 flex gap-2">
              <button type="submit" disabled={settingsBusy} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{settingsBusy ? 'Enregistrement…' : 'Enregistrer les paramètres'}</button>
              <button type="button" onClick={() => setShowSettings(false)} className="rounded-lg border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">Annuler</button>
            </div>
          </form>
        )}

        {showForm && !readOnly && (
          <form onSubmit={(event) => void submit(event)} className="surface-card p-5 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-bold text-slate-900">{editingId ? 'Modifier la prestation' : 'Ajouter une prestation'}</h2>
                <p className="mt-1 text-xs text-slate-500">Le prix saisi est un prix unitaire HT indicatif, modifiable sur chaque document.</p>
              </div>
              <button type="button" onClick={() => setShowForm(false)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-500">Fermer</button>
            </div>
            <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
              <label className="text-xs font-semibold text-slate-600">Code
                <input maxLength={30} value={form.code ?? ''} onChange={(event) => set('code', event.target.value)} className="form-control mt-2" placeholder="PUB-30" />
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2">Désignation *
                <input required maxLength={200} value={form.name} onChange={(event) => set('name', event.target.value)} className="form-control mt-2" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Catégorie
                <input maxLength={80} value={form.category ?? ''} onChange={(event) => set('category', event.target.value)} className="form-control mt-2" placeholder="Publicité (spots)" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Usage
                <select value={form.usage ?? 'vente'} onChange={(event) => set('usage', event.target.value as SalesCatalogueInput['usage'])} className="form-control mt-2">
                  <option value="vente">Vente</option>
                  <option value="achat">Achat</option>
                  <option value="les_deux">Vente et achat</option>
                </select>
              </label>
              <label className="text-xs font-semibold text-slate-600">Unité
                <input maxLength={30} value={form.unit ?? ''} onChange={(event) => set('unit', event.target.value)} className="form-control mt-2" placeholder="passage, mois, forfait…" />
              </label>
              <label className="text-xs font-semibold text-slate-600">Prix unitaire HT (XAF)
                <input type="number" min={0} step="0.01" value={form.unitPrice} onChange={(event) => set('unitPrice', Number(event.target.value))} className="form-control mt-2" />
              </label>
              <label className="flex items-end gap-2 pb-2 text-xs font-semibold text-slate-600">
                <input type="checkbox" checked={form.isActive !== false} onChange={(event) => set('isActive', event.target.checked)} className="h-4 w-4 rounded border-slate-300" />
                Prestation active
              </label>
              <label className="text-xs font-semibold text-slate-600 md:col-span-2 xl:col-span-3">Description
                <textarea rows={2} maxLength={2000} value={form.description ?? ''} onChange={(event) => set('description', event.target.value)} className="form-control mt-2" />
              </label>
            </div>
            <div className="mt-5 flex gap-2">
              <button type="submit" disabled={busy} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Enregistrement…' : editingId ? 'Enregistrer' : 'Ajouter au catalogue'}</button>
              <button type="button" onClick={() => { setShowForm(false); setEditingId(null); setForm(EMPTY_ITEM); }} className="rounded-lg border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600">Annuler</button>
            </div>
          </form>
        )}

        <section className="surface-card overflow-hidden">
          <div className="flex flex-col gap-3 border-b border-slate-100 p-4 sm:flex-row sm:items-center">
            <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Rechercher une prestation…" className="form-control sm:max-w-sm" aria-label="Rechercher une prestation" />
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="form-control sm:w-52" aria-label="Catégorie">
              <option value="">Toutes les catégories</option>
              {categories.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
            <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
              <input type="checkbox" checked={includeInactive} onChange={(event) => setIncludeInactive(event.target.checked)} className="h-4 w-4 rounded border-slate-300" />
              Afficher les inactives
            </label>
            <span className="ml-auto text-xs text-slate-400">{items.length} prestation(s)</span>
          </div>

          {loading ? (
            <div className="p-10 text-center text-sm text-slate-400">Chargement…</div>
          ) : items.length === 0 ? (
            <div className="p-5"><SalesEmpty>Aucune prestation dans le catalogue.</SalesEmpty></div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[900px] text-left text-sm">
                <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-4 py-3 font-bold">Code</th>
                    <th className="px-4 py-3 font-bold">Prestation</th>
                    <th className="px-4 py-3 font-bold">Catégorie</th>
                    <th className="px-4 py-3 font-bold">Unité</th>
                    <th className="px-4 py-3 text-right font-bold">Prix HT</th>
                    <th className="px-4 py-3 font-bold">Usage</th>
                    <th className="px-4 py-3 font-bold">État</th>
                    {!readOnly && <th className="px-4 py-3 text-right font-bold">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item) => (
                    <tr key={item.id} className={`transition hover:bg-blue-50/40 ${item.isActive ? '' : 'opacity-60'}`}>
                      <td className="whitespace-nowrap px-4 py-3 text-xs font-bold text-slate-400">{item.code ?? '—'}</td>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-800">{item.name}</div>
                        {item.description && <div className="max-w-[420px] truncate text-xs text-slate-400">{item.description}</div>}
                      </td>
                      <td className="px-4 py-3 text-slate-500">{item.category ?? '—'}</td>
                      <td className="px-4 py-3 text-slate-500">{item.unit}</td>
                      <td className="whitespace-nowrap px-4 py-3 text-right font-semibold text-slate-800">{salesMoney(item.unitPrice)}</td>
                      <td className="px-4 py-3 text-slate-500">{USAGE_LABELS[item.usage] ?? item.usage}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset ${item.isActive ? 'bg-emerald-50 text-emerald-700 ring-emerald-200' : 'bg-slate-100 text-slate-500 ring-slate-200'}`}>
                          {item.isActive ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      {!readOnly && (
                        <td className="whitespace-nowrap px-4 py-3 text-right">
                          <button type="button" onClick={() => startEdit(item)} className="mr-2 text-xs font-bold text-[#0055B8] hover:underline">Modifier</button>
                          <button type="button" onClick={() => void toggleActive(item)} disabled={busy} className={`text-xs font-bold hover:underline ${item.isActive ? 'text-red-500' : 'text-emerald-600'}`}>
                            {item.isActive ? 'Désactiver' : 'Activer'}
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
