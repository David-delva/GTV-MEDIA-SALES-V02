import React, { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/ui/AppShell';
import { ConversationCenter } from '../components/conversations/ConversationCenter';
import { useAuthStore } from '../store/authStore';
import {
  adminUsersApi,
  clientsApi,
  formatsApi,
  rateCardsApi,
  commercialSettingsApi,
  type CommercialSettingsDto,
  type AdminRateCardDto,
  type AdminClientDto,
  type AdminUserDto,
  type FormatDto,
} from '../services/api';
import { downloadXlsx, printTableAsPdf } from '../../utils/exports';
import { mediaImageForCategory } from '../utils/mediaAssets';

type AdminTab = 'overview' | 'rates' | 'clients' | 'messages' | 'users';

const TABS: Array<{ id: AdminTab; label: string }> = [
  { id: 'overview', label: 'Vue d’ensemble' },
  { id: 'rates', label: 'Catalogues et tarifs' },
  { id: 'clients', label: 'Clients' },
  { id: 'messages', label: 'Messagerie' },
  { id: 'users', label: 'Paramétrage' },
];

export function AdminPage() {
  const [tab, setTab] = useState<AdminTab>('overview');
  const [searchParams] = useSearchParams();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [users, setUsers] = useState<AdminUserDto[]>([]);
  const [clients, setClients] = useState<AdminClientDto[]>([]);
  const [rateCards, setRateCards] = useState<AdminRateCardDto[]>([]);
  const [formats, setFormats] = useState<FormatDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadData = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const [userResponse, clientResponse, cardResponse, formatResponse] = await Promise.all([
        adminUsersApi.list(),
        clientsApi.listAdmin(),
        rateCardsApi.listAdmin(),
        formatsApi.list(),
      ]);
      setUsers(userResponse.data);
      setClients(clientResponse.data);
      setRateCards(cardResponse.data);
      setFormats(formatResponse.data);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les données administratives.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => { void loadData(); }, [loadData]);
  useEffect(() => {
    const requestedTab = searchParams.get('tab');
    if (requestedTab && TABS.some((item) => item.id === requestedTab)) {
      setTab(requestedTab as AdminTab);
      setAdvancedOpen(true);
    }
  }, [searchParams]);

  const activeRateCards = rateCards.filter((card) => card.status === 'ACTIVE');
  const activeRateCard = activeRateCards.find((card) => card.isDefault) ?? activeRateCards[0];
  const activeUsers = users.filter((user) => user.isActive).length;
  const activeClients = clients.filter((client) => client.isActive).length;
  return (
    <AppShell eyebrow="Espace sécurisé · Administrateur" title="Dashboard">
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-5 lg:px-8">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">Pilotez les tarifs, les comptes et l’activité commerciale de GTV.</p>
          <button type="button" onClick={() => void loadData()} disabled={loading} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
            Actualiser
          </button>
        </div>

        <details
          open={advancedOpen}
          onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}
          className="mb-6 rounded-xl border border-slate-200 bg-white"
        >
          <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-slate-700">
            Gestion avancée <span className="ml-2 text-xs font-normal text-slate-400">Catalogues, clients et paramétrage</span>
          </summary>
          <div role="tablist" aria-label="Sections d’administration" className="flex gap-1 overflow-x-auto border-t border-slate-100 p-2">
            {TABS.filter((item) => item.id !== 'overview').map((item) => (
              <button
                key={item.id}
                id={`admin-tab-${item.id}`}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                aria-controls={`admin-panel-${item.id}`}
                onClick={() => { setTab(item.id); setAdvancedOpen(true); setNotice(null); }}
                className={`shrink-0 rounded-lg px-3 py-2.5 text-xs font-bold transition sm:px-4 sm:text-sm ${
                  tab === item.id ? 'bg-[#0055B8] text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50 hover:text-slate-800'
                }`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </details>

        {error && <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}
        {notice && <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
        {loading ? (
          <div className="surface-card px-5 py-16 text-center text-sm text-slate-500">Chargement de l’espace d’administration…</div>
        ) : (
          <div id={`admin-panel-${tab}`} role="tabpanel" aria-labelledby={`admin-tab-${tab}`}>
            {tab === 'overview' && (
              <OverviewPanel
                activeUsers={activeUsers}
                usersCount={users.length}
                clientsCount={activeClients}
                rateCard={activeRateCard}
                activeRateCardsCount={activeRateCards.length}
                onSelect={(next) => { setTab(next); setAdvancedOpen(next !== 'overview'); }}
              />
            )}
            {tab === 'rates' && (
              <RateCardsPanel
                cards={rateCards}
                formats={formats}
                onChanged={async (message) => { setNotice(message); await loadData(true); }}
                onError={setError}
              />
            )}
            {tab === 'users' && (
              <div className="space-y-5">
                <CommercialSettingsPanel onError={setError} onNotice={setNotice} />
                <UsersPanel
                  users={users}
                  onChanged={(nextUsers, message) => { setUsers(nextUsers); setNotice(message); }}
                  onError={setError}
                />
              </div>
            )}
            {tab === 'clients' && (
              <ClientsPanel
                clients={clients}
                onChanged={(nextClients, message) => { setClients(nextClients); setNotice(message); }}
                onError={setError}
              />
            )}
            {tab === 'messages' && (
              <ConversationCenter viewer="admin" />
            )}
          </div>
        )}
      </main>
    </AppShell>
  );
}

function OverviewPanel({
  activeUsers,
  usersCount,
  clientsCount,
  rateCard,
  activeRateCardsCount,
  onSelect,
}: {
  activeUsers: number;
  usersCount: number;
  clientsCount: number;
  rateCard?: AdminRateCardDto;
  activeRateCardsCount: number;
  onSelect: (tab: AdminTab) => void;
}) {
  const metrics = [
    { label: 'Comptes actifs', value: `${activeUsers} / ${usersCount}`, tab: 'users' as AdminTab, hint: 'Utilisateurs autorisés à se connecter' },
    { label: 'Clients actifs', value: clientsCount, tab: 'clients' as AdminTab, hint: 'Annonceurs disponibles pour les nouveaux devis' },
    { label: 'Grilles publiées', value: activeRateCardsCount, tab: 'rates' as AdminTab, hint: 'Visibles dans le catalogue public' },
    { label: 'Grille par défaut', value: rateCard ? 'Active' : 'Aucune', tab: 'rates' as AdminTab, hint: rateCard?.name ?? 'Choisissez la grille tarifaire par défaut' },
  ];

  return (
    <section aria-label="Vue d’ensemble" className="space-y-6">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {metrics.map((metric) => (
          <button key={metric.label} type="button" onClick={() => onSelect(metric.tab)} className="surface-card min-w-0 p-5 text-left transition hover:-translate-y-0.5 hover:border-[#0055B8]/30 hover:shadow-md">
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">{metric.label}</p>
            <p className="mt-2 truncate text-2xl font-bold text-slate-900">{metric.value}</p>
            <p className="mt-2 truncate text-xs text-slate-500">{metric.hint}</p>
          </button>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_0.8fr]">
        <section className="surface-card p-5 sm:p-6">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-[#0055B8]">Actions rapides</p>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <QuickAction title="Gérer les tarifs" description="Préparer, compléter et activer une grille." onClick={() => onSelect('rates')} />
            <QuickAction title="Gérer les clients" description="Créer, modifier et désactiver des annonceurs." onClick={() => onSelect('clients')} />
            <QuickAction title="Répondre aux clients" description="Lire et traiter les messages des demandes de devis." onClick={() => onSelect('messages')} />
            <QuickAction title="Paramétrage" description="Configurer les documents, les taxes et les utilisateurs." onClick={() => onSelect('users')} />
          </div>
        </section>
        <section className="surface-card p-5 sm:p-6">
          <p className="text-xs font-bold uppercase tracking-[0.12em] text-slate-400">Grille tarifaire active</p>
          {rateCard ? (
            <>
              <h2 className="mt-3 text-lg font-bold text-slate-900">{rateCard.name}</h2>
              <p className="mt-1 text-sm text-slate-500">Valide depuis le {formatDate(rateCard.validFrom)}</p>
              <p className="mt-4 text-sm font-semibold text-slate-700">{rateCard.lines.length} ligne(s) tarifaire(s)</p>
              <p className="mt-1 text-xs font-semibold text-[#0055B8]">{activeRateCardsCount} grille(s) publiée(s) au total</p>
            </>
          ) : (
            <p className="mt-3 text-sm text-slate-500">Aucune grille active n’est disponible.</p>
          )}
          <p className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
            La grille par défaut sert aux projets internes; toutes les grilles actives et valides sont proposées dans le catalogue public.
          </p>
        </section>
      </div>
    </section>
  );
}

function QuickAction({ title, description, onClick }: { title: string; description: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-xl border border-slate-200 p-4 text-left transition hover:border-[#0055B8]/30 hover:bg-[#f7faff]">
      <span className="block text-sm font-bold text-slate-800">{title}</span>
      <span className="mt-1 block text-xs leading-5 text-slate-500">{description}</span>
    </button>
  );
}

function RateCardsPanel({
  cards,
  formats,
  onChanged,
  onError,
}: {
  cards: AdminRateCardDto[];
  formats: FormatDto[];
  onChanged: (message: string) => Promise<void>;
  onError: (message: string | null) => void;
}) {
  const today = localDate();
  const [name, setName] = useState('');
  const [validFrom, setValidFrom] = useState(today);
  const [validTo, setValidTo] = useState('');
  const [creating, setCreating] = useState(false);
  const [uploadingFormatId, setUploadingFormatId] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState('');
  const [lineFormatId, setLineFormatId] = useState('');
  const [daypart, setDaypart] = useState('DAY');
  const [channel, setChannel] = useState('GABON 1ère');
  const [grossPrice, setGrossPrice] = useState('');
  const [discountMaxPct, setDiscountMaxPct] = useState('0');
  const [currency, setCurrency] = useState('XAF');
  const [isNegotiable, setIsNegotiable] = useState(true);
  const [savingLine, setSavingLine] = useState(false);
  const [activatingId, setActivatingId] = useState<string | null>(null);
  const [editingLineId, setEditingLineId] = useState<string | null>(null);
  const [deletingLineId, setDeletingLineId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'DRAFT' | 'ACTIVE' | 'ARCHIVED'>('all');

  const selectedCard = cards.find((card) => card.id === selectedId);
  const visibleCards = cards.filter((card) => {
    const matchesSearch = card.name.toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr'));
    return matchesSearch && (statusFilter === 'all' || card.status === statusFilter);
  });

  useEffect(() => {
    if (!selectedId || !cards.some((card) => card.id === selectedId)) {
      setSelectedId(cards.find((card) => card.status === 'DRAFT')?.id ?? cards[0]?.id ?? '');
    }
  }, [cards, selectedId]);
  useEffect(() => {
    if (!lineFormatId && formats.length > 0) setLineFormatId(formats[0].id);
  }, [formats, lineFormatId]);

  const createCard = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onError(null);
    setCreating(true);
    try {
      const { data } = await rateCardsApi.create({
        name: name.trim(),
        validFrom,
        ...(validTo ? { validTo } : {}),
      });
      setName('');
      setValidTo('');
      setSelectedId(data.id);
      await onChanged('Grille brouillon créée. Ajoutez ses tarifs avant de l’activer.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'La création de la grille a échoué.');
    } finally {
      setCreating(false);
    }
  };

  const uploadFormatImage = async (format: FormatDto, file: File) => {
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      onError('Choisissez une image JPEG, PNG ou WebP.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      onError('L’image ne doit pas dépasser 5 Mo.');
      return;
    }

    onError(null);
    setUploadingFormatId(format.id);
    try {
      const imageDataUrl = await readFileAsDataUrl(file);
      await formatsApi.uploadImage(format.id, imageDataUrl);
      await onChanged(`L’image du format « ${format.label} » a été mise à jour.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible d’enregistrer cette image.');
    } finally {
      setUploadingFormatId(null);
    }
  };

  const addLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCard || selectedCard.status !== 'DRAFT') return;
    onError(null);
    setSavingLine(true);
    const wasEditing = Boolean(editingLineId);
    try {
      const payload = {
        formatId: lineFormatId,
        daypart,
        channel: channel.trim(),
        grossPrice: Number(grossPrice),
        discountMaxPct: Number(discountMaxPct),
        currency: currency.trim().toUpperCase(),
        isNegotiable,
      };
      if (editingLineId) {
        await rateCardsApi.updateLine(selectedCard.id, editingLineId, payload);
      } else {
        await rateCardsApi.addLine(selectedCard.id, payload);
      }
      setGrossPrice('');
      setEditingLineId(null);
      await onChanged(wasEditing ? 'Ligne tarifaire modifiée.' : 'Ligne tarifaire ajoutée.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible d’ajouter cette ligne tarifaire.');
    } finally {
      setSavingLine(false);
    }
  };

  const editLine = (line: AdminRateCardDto['lines'][number]) => {
    setEditingLineId(line.id);
    setLineFormatId(line.formatId);
    setDaypart(line.daypart);
    setChannel(line.channel);
    setGrossPrice(String(line.grossPrice));
    setDiscountMaxPct(String(line.discountMaxPct));
    setCurrency(line.currency);
    setIsNegotiable(line.isNegotiable);
  };

  const deleteLine = async (lineId: string) => {
    if (!selectedCard || !window.confirm('Supprimer cette ligne de la grille brouillon ?')) return;
    onError(null);
    setDeletingLineId(lineId);
    try {
      await rateCardsApi.deleteLine(selectedCard.id, lineId);
      if (editingLineId === lineId) setEditingLineId(null);
      await onChanged('Ligne tarifaire supprimée.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de supprimer cette ligne tarifaire.');
    } finally {
      setDeletingLineId(null);
    }
  };

  const activate = async (card: AdminRateCardDto) => {
    if (!window.confirm(`Publier « ${card.name} » dans le catalogue ? Les autres grilles publiées resteront actives.`)) return;
    onError(null);
    setActivatingId(card.id);
    try {
      await rateCardsApi.activate(card.id);
      await onChanged(`La grille « ${card.name} » est maintenant publiée.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible d’activer cette grille.');
    } finally {
      setActivatingId(null);
    }
  };

  const setDefault = async (card: AdminRateCardDto) => {
    onError(null);
    setActivatingId(card.id);
    try {
      await rateCardsApi.setDefault(card.id);
      await onChanged(`« ${card.name} » est la grille par défaut pour les projets internes.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de définir la grille par défaut.');
    } finally {
      setActivatingId(null);
    }
  };

  const unpublish = async (card: AdminRateCardDto) => {
    if (!window.confirm(`Retirer « ${card.name} » du catalogue public ? Elle redeviendra modifiable en brouillon.`)) return;
    onError(null);
    setActivatingId(card.id);
    try {
      await rateCardsApi.unpublish(card.id);
      await onChanged(`La grille « ${card.name} » a été retirée du catalogue.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de retirer cette grille du catalogue.');
    } finally {
      setActivatingId(null);
    }
  };

  const archive = async (card: AdminRateCardDto) => {
    if (!window.confirm(`Archiver « ${card.name} » ? Elle ne sera plus publiée, mais son historique sera conservé.`)) return;
    onError(null);
    setActivatingId(card.id);
    try {
      await rateCardsApi.archive(card.id);
      await onChanged(`La grille « ${card.name} » a été archivée.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible d’archiver cette grille.');
    } finally {
      setActivatingId(null);
    }
  };

  return (
    <section className="space-y-5">
      <form onSubmit={(event) => void createCard(event)} className="surface-card grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-[1.5fr_1fr_1fr_auto] lg:items-end">
        <label className="block text-xs font-bold text-slate-600">
          Nom de la nouvelle grille
          <input required maxLength={150} value={name} onChange={(event) => setName(event.target.value)} className="form-control mt-1.5" placeholder="Ex. Grille commerciale 2026" />
        </label>
        <label className="block text-xs font-bold text-slate-600">
          Valide à partir du
          <input required type="date" value={validFrom} onChange={(event) => setValidFrom(event.target.value)} className="form-control mt-1.5" />
        </label>
        <label className="block text-xs font-bold text-slate-600">
          Valide jusqu’au (facultatif)
          <input type="date" min={nextDate(validFrom)} value={validTo} onChange={(event) => setValidTo(event.target.value)} className="form-control mt-1.5" />
        </label>
        <button type="submit" disabled={creating} className="h-11 rounded-lg bg-[#0055B8] px-4 text-sm font-bold text-white hover:bg-[#00338D] disabled:opacity-50">
          {creating ? 'Création…' : 'Créer une grille'}
        </button>
      </form>

      <section className="surface-card p-5 sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">Catalogue publicitaire</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">Images des formats</h2>
          <p className="mt-1 text-xs leading-5 text-slate-500">
            Ajoutez ou remplacez les visuels affichés sur la page d’accueil et dans le parcours de devis. JPEG, PNG ou WebP, 5 Mo maximum.
          </p>
        </div>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {formats.map((format) => {
            const fallbackImage = mediaImageForCategory(format.category);
            return (
              <article key={format.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-200 p-3">
                <img
                  src={format.hasImage ? formatsApi.imageUrl(format.id) : fallbackImage.src}
                  alt={format.hasImage ? `Visuel du format ${format.label}` : fallbackImage.alt}
                  onError={(event) => {
                    event.currentTarget.onerror = null;
                    event.currentTarget.src = fallbackImage.src;
                  }}
                  className="h-16 w-20 shrink-0 rounded-lg bg-slate-100 object-cover"
                />
                <div className="min-w-0">
                  <p className="truncate text-sm font-bold text-slate-800">{format.label}</p>
                  <p className="text-xs text-slate-500">{format.category}{format.durationSec ? ` · ${format.durationSec} s` : ''}</p>
                  <label
                    htmlFor={`format-image-${format.id}`}
                    className={`mt-2 inline-flex cursor-pointer text-xs font-bold text-[#0055B8] hover:underline ${uploadingFormatId === format.id ? 'pointer-events-none opacity-50' : ''}`}
                  >
                    {uploadingFormatId === format.id ? 'Envoi…' : format.hasImage ? 'Changer l’image' : 'Ajouter une image'}
                  </label>
                  <input
                    id={`format-image-${format.id}`}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={uploadingFormatId === format.id}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0];
                      event.currentTarget.value = '';
                      if (file) void uploadFormatImage(format, file);
                    }}
                    className="sr-only"
                  />
                </div>
              </article>
            );
          })}
        </div>
      </section>

      <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.15fr]">
        <div className="space-y-3">
          <div className="surface-card grid gap-2 p-3 sm:grid-cols-[1fr_auto]">
            <label className="sr-only" htmlFor="admin-rate-card-search">Rechercher une grille</label>
            <input id="admin-rate-card-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="form-control" placeholder="Rechercher une grille…" />
            <select aria-label="Filtrer les grilles par statut" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as typeof statusFilter)} className="form-control sm:w-auto">
              <option value="all">Tous les statuts</option><option value="ACTIVE">Publiées</option><option value="DRAFT">Brouillons</option><option value="ARCHIVED">Archivées</option>
            </select>
          </div>
          {cards.length === 0 ? (
            <div className="surface-card p-8 text-center text-sm text-slate-500">Aucune grille n’a encore été créée.</div>
          ) : visibleCards.length === 0 ? (
            <div className="surface-card p-8 text-center text-sm text-slate-500">Aucune grille ne correspond à ces filtres.</div>
          ) : visibleCards.map((card) => (
            <article key={card.id} className={`surface-card min-w-0 p-4 sm:p-5 ${selectedId === card.id ? 'border-[#0055B8]/40 ring-1 ring-[#0055B8]/10' : ''}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <button type="button" onClick={() => { setEditingLineId(null); setSelectedId(card.id); }} className="min-w-0 text-left">
                  <span className="block break-words font-bold text-slate-900">{card.name}</span>
                  <span className="mt-1 block text-xs text-slate-500">
                    Du {formatDate(card.validFrom)}{card.validTo ? ` au ${formatDate(card.validTo)}` : ' · sans date de fin'} · {card.lines.length} ligne(s)
                  </span>
                  {card.isDefault && <span className="mt-1 inline-block text-[11px] font-bold text-[#0055B8]">Par défaut pour les projets internes</span>}
                </button>
                <StatusBadge status={card.status} />
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                {card.status !== 'ACTIVE' && (
                  <button type="button" disabled={!card.lines.length || activatingId !== null} onClick={() => void activate(card)} className="h-9 rounded-lg border border-[#0055B8]/25 px-3 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb] disabled:cursor-not-allowed disabled:opacity-40">
                    {activatingId === card.id ? 'Publication…' : card.status === 'ARCHIVED' ? 'Republier' : card.lines.length ? 'Publier cette grille' : 'Ajoutez une ligne pour publier'}
                  </button>
                )}
                {card.status === 'ACTIVE' && (
                  <>
                    {!card.isDefault && <button type="button" disabled={activatingId !== null} onClick={() => void setDefault(card)} className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">Définir par défaut</button>}
                    <button type="button" disabled={activatingId !== null} onClick={() => void unpublish(card)} className="h-9 rounded-lg border border-amber-200 px-3 text-xs font-bold text-amber-800 hover:bg-amber-50 disabled:opacity-50">Retirer du catalogue</button>
                  </>
                )}
                {card.status !== 'ARCHIVED' && <button type="button" disabled={activatingId !== null} onClick={() => void archive(card)} className="h-9 rounded-lg border border-red-100 px-3 text-xs font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">Archiver</button>}
              </div>
            </article>
          ))}
        </div>

        <section className="surface-card min-w-0 p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Détail tarifaire</p>
              <h2 className="mt-1 break-words text-base font-bold text-slate-900">{selectedCard?.name ?? 'Sélectionnez une grille'}</h2>
            </div>
            {selectedCard && <StatusBadge status={selectedCard.status} />}
          </div>
          {selectedCard && (
            <>
            {selectedCard.status !== 'DRAFT' && (
              <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-600">
                Les tarifs publiés ou archivés sont en lecture seule. Retirez une grille publiée du catalogue pour la modifier en brouillon.
              </p>
            )}
              {selectedCard.status === 'DRAFT' && (
                <form onSubmit={(event) => void addLine(event)} className="mt-5 grid gap-3 sm:grid-cols-2">
                  <label className="text-xs font-bold text-slate-600 sm:col-span-2">
                    Format
                    <select required disabled={Boolean(editingLineId)} value={lineFormatId} onChange={(event) => setLineFormatId(event.target.value)} className="form-control mt-1.5 disabled:bg-slate-100">
                      <option value="" disabled>Choisir un format</option>
                      {formats.map((format) => <option key={format.id} value={format.id}>{format.label} · {format.category}</option>)}
                    </select>
                  </label>
                  <label className="text-xs font-bold text-slate-600">
                    Période
                    <select value={daypart} onChange={(event) => setDaypart(event.target.value)} className="form-control mt-1.5">
                      <option value="DAY">Journée</option><option value="PRIME">Prime time</option><option value="NUIT">Nuit</option><option value="WEEKEND">Week-end</option>
                    </select>
                  </label>
                  <label className="text-xs font-bold text-slate-600">
                    Chaîne / support
                    <input required maxLength={50} value={channel} onChange={(event) => setChannel(event.target.value)} className="form-control mt-1.5" />
                  </label>
                  <label className="text-xs font-bold text-slate-600">
                    Tarif brut
                    <input required type="number" min="0" step="0.01" value={grossPrice} onChange={(event) => setGrossPrice(event.target.value)} className="form-control mt-1.5" />
                  </label>
                  <div className="grid grid-cols-[1fr_92px] gap-2">
                    <label className="text-xs font-bold text-slate-600">
                      Remise max. (%)
                      <input required type="number" min="0" max="100" step="0.01" value={discountMaxPct} onChange={(event) => setDiscountMaxPct(event.target.value)} className="form-control mt-1.5" />
                    </label>
                    <label className="text-xs font-bold text-slate-600">
                      Devise
                      <input required maxLength={3} minLength={3} value={currency} onChange={(event) => setCurrency(event.target.value.toUpperCase())} className="form-control mt-1.5 uppercase" />
                    </label>
                  </div>
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-600 sm:col-span-2">
                    <input type="checkbox" checked={isNegotiable} onChange={(event) => setIsNegotiable(event.target.checked)} className="rounded border-slate-300 text-[#0055B8] focus:ring-[#0055B8]" />
                    Tarif négociable
                  </label>
                  <div className="flex flex-wrap gap-2 sm:col-span-2">
                    <button type="submit" disabled={savingLine || !formats.length} className="h-10 flex-1 rounded-lg bg-slate-900 px-4 text-sm font-bold text-white hover:bg-slate-700 disabled:opacity-50">
                      {savingLine ? 'Enregistrement…' : editingLineId ? 'Enregistrer la modification' : 'Ajouter à la grille'}
                    </button>
                    {editingLineId && (
                      <button type="button" disabled={savingLine} onClick={() => setEditingLineId(null)} className="h-10 rounded-lg border border-slate-200 px-4 text-sm font-bold text-slate-600 hover:bg-slate-50">
                        Annuler
                      </button>
                    )}
                  </div>
                </form>
              )}
              {selectedCard.lines.length > 0 ? (
                <ul className="mt-5 divide-y divide-slate-100 border-t border-slate-100">
                  {selectedCard.lines.map((line) => {
                    const format = formats.find((item) => item.id === line.formatId);
                    return (
                      <li key={line.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm">
                        <div className="min-w-0">
                          <p className="break-words font-semibold text-slate-800">{format?.label ?? line.formatId}</p>
                          <p className="text-xs text-slate-500">{line.channel} · {daypartLabel(line.daypart)} · remise max. {line.discountMaxPct}%</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="shrink-0 font-bold text-slate-800">{money(line.grossPrice, line.currency)}</span>
                          {selectedCard.status === 'DRAFT' && (
                            <>
                              <button type="button" onClick={() => editLine(line)} className="rounded-md border border-slate-200 px-2 py-1 text-[11px] font-bold text-[#0055B8] hover:bg-[#eef3fb]">
                                Modifier
                              </button>
                              <button type="button" disabled={deletingLineId === line.id} onClick={() => void deleteLine(line.id)} className="rounded-md border border-red-100 px-2 py-1 text-[11px] font-bold text-red-600 hover:bg-red-50 disabled:opacity-50">
                                {deletingLineId === line.id ? '…' : 'Supprimer'}
                              </button>
                            </>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="mt-5 rounded-lg bg-slate-50 px-3 py-4 text-sm text-slate-500">Aucun tarif saisi dans cette grille.</p>
              )}
            </>
          )}
        </section>
      </div>
      <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
        Plusieurs grilles actives peuvent être publiées en même temps. Choisissez une grille par défaut pour les projets internes; les devis visiteurs conservent la grille de chaque ligne tarifaire.
      </p>
    </section>
  );
}

function ClientsPanel({
  clients,
  onChanged,
  onError,
}: {
  clients: AdminClientDto[];
  onChanged: (clients: AdminClientDto[], message: string) => void;
  onError: (message: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [sector, setSector] = useState('');
  const [contactName, setContactName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [invitingId, setInvitingId] = useState<string | null>(null);
  const [invitation, setInvitation] = useState<{ email: string; url: string; emailSent: boolean } | null>(null);

  const visibleClients = clients.filter((client) => {
    const matchesSearch = `${client.name} ${client.sector ?? ''} ${client.contactName ?? ''} ${client.email ?? ''}`.toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr'));
    const matchesActive = activeFilter === 'all' || client.isActive === (activeFilter === 'active');
    return matchesSearch && matchesActive;
  });

  const submitClient = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanName = name.trim();
    if (!cleanName) return onError('Le nom du client est obligatoire.');
    onError(null);
    setSaving(true);
    try {
      const payload = {
        name: cleanName,
        sector: sector.trim() || null,
        contactName: contactName.trim(),
        email: email.trim().toLowerCase(),
        phone: phone.trim() || null,
      };
      if (editingId) {
        const { data } = await clientsApi.update(editingId, payload);
        onChanged(clients.map((client) => client.id === editingId ? data : client), 'Le client a été modifié. Son contact peut accéder à /espace-client avec son adresse e-mail.');
      } else {
        const { data } = await clientsApi.create(payload);
        onChanged([data, ...clients], `Client créé. ${data.email} peut se connecter sur /espace-client et demander un code par e-mail.`);
      }
      setName('');
      setSector('');
      setContactName('');
      setEmail('');
      setPhone('');
      setEditingId(null);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible d’enregistrer le client.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (client: AdminClientDto) => {
    onError(null);
    setUpdatingId(client.id);
    try {
      await clientsApi.setActive(client.id, !client.isActive);
      onChanged(clients.map((item) => item.id === client.id ? { ...item, isActive: !client.isActive } : item),
        client.isActive ? 'Le client a été désactivé.' : 'Le client a été réactivé.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de modifier l’état du client.');
    } finally {
      setUpdatingId(null);
    }
  };

  const inviteClient = async (client: AdminClientDto) => {
    onError(null);
    setInvitingId(client.id);
    try {
      const { data } = await clientsApi.inviteToPortal(client.id);
      setInvitation({ email: data.email, url: data.invitationUrl, emailSent: data.emailSent });
      onChanged(
        clients.map((item) => item.id === client.id ? { ...item, portalInvitationPending: true } : item),
        data.emailSent
          ? `Invitation envoyée à ${data.email}. Le lien reste valable jusqu’au ${formatDate(data.expiresAt.slice(0, 10))}.`
          : `Invitation créée pour ${data.email}. L’e-mail n’a pas pu partir : copiez le lien affiché.`
      );
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de préparer l’accès au portail.');
    } finally {
      setInvitingId(null);
    }
  };

  const copyInvitation = async () => {
    if (!invitation) return;
    try {
      await navigator.clipboard.writeText(invitation.url);
      onChanged(clients, 'Lien d’activation copié dans le presse-papiers.');
    } catch {
      onError('La copie automatique a échoué. Sélectionnez le lien puis copiez-le manuellement.');
    }
  };

  const cancelEdit = () => {
    setEditingId(null);
    setName('');
    setSector('');
    setContactName('');
    setEmail('');
    setPhone('');
  };

  return (
    <section className="grid items-start gap-5 xl:grid-cols-[0.8fr_1.2fr]">
      <form onSubmit={(event) => void submitClient(event)} className="surface-card space-y-4 p-5 sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">{editingId ? 'Fiche annonceur' : 'Nouveau client'}</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{editingId ? 'Modifier le client' : 'Créer un client'}</h2>
        </div>
        <label className="block text-xs font-bold text-slate-600">Nom de l’organisation
          <input required maxLength={150} value={name} onChange={(event) => setName(event.target.value)} className="form-control mt-1.5" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Secteur d’activité
          <input maxLength={50} value={sector} onChange={(event) => setSector(event.target.value)} className="form-control mt-1.5" />
        </label>
        <div className="border-t border-slate-100 pt-4">
          <p className="text-sm font-bold text-slate-800">Accès à l’espace client</p>
          <p className="mt-1 text-xs leading-5 text-slate-500">Le contact utilisera cette adresse sur /espace-client pour recevoir son code de connexion.</p>
        </div>
        <label className="block text-xs font-bold text-slate-600">Nom du contact principal
          <input required maxLength={150} value={contactName} onChange={(event) => setContactName(event.target.value)} className="form-control mt-1.5" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Adresse e-mail de connexion
          <input required type="email" maxLength={150} value={email} onChange={(event) => setEmail(event.target.value)} className="form-control mt-1.5" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Téléphone (facultatif)
          <input type="tel" maxLength={30} value={phone} onChange={(event) => setPhone(event.target.value)} className="form-control mt-1.5" />
        </label>
        <div className="flex gap-2">
          <button type="submit" disabled={saving || !name.trim() || !contactName.trim() || !email.trim()} className="h-11 flex-1 rounded-lg bg-[#0055B8] px-4 text-sm font-bold text-white hover:bg-[#00338D] disabled:opacity-50">
            {saving ? 'Enregistrement…' : editingId ? 'Enregistrer' : 'Créer le client'}
          </button>
          {editingId && <button type="button" disabled={saving} onClick={cancelEdit} className="h-11 rounded-lg border border-slate-200 px-4 text-sm font-bold text-slate-600 hover:bg-slate-50">Annuler</button>}
        </div>
      </form>

      <section className="surface-card min-w-0 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Portefeuille clients</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{visibleClients.length} / {clients.length} client(s)</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!visibleClients.length} onClick={() => downloadXlsx('clients-gtv.xlsx','Clients',['Nom','Secteur','Contact principal','E-mail','Téléphone','Statut','Date de création'],visibleClients.map((client) => [client.name,client.sector,client.contactName,client.email,client.phone,client.isActive?'Actif':'Désactivé',client.createdAt.slice(0,10)]))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb] disabled:opacity-40">Exporter Excel</button>
            <button type="button" disabled={!visibleClients.length} onClick={() => printTableAsPdf('Portefeuille clients',['Nom','Secteur','Contact principal','E-mail','Téléphone','Statut','Date de création'],visibleClients.map((client) => [client.name,client.sector,client.contactName,client.email,client.phone,client.isActive?'Actif':'Désactivé',client.createdAt.slice(0,10)]))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb] disabled:opacity-40">Exporter PDF</button>
          </div>
        </div>
        {invitation && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-emerald-900">
                Lien d’activation pour {invitation.email}
                {invitation.emailSent ? ' · e-mail envoyé' : ' · à transmettre manuellement'}
              </p>
              <button type="button" onClick={() => void copyInvitation()} className="rounded-lg border border-emerald-300 bg-white px-3 py-1.5 text-xs font-bold text-emerald-800 hover:bg-emerald-100">
                Copier le lien
              </button>
            </div>
            <input readOnly value={invitation.url} aria-label="Lien d’activation du portail" className="mt-2 w-full rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs text-slate-700" />
          </div>
        )}
        <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_auto]">
          <label className="sr-only" htmlFor="admin-client-search">Rechercher un client</label>
          <input id="admin-client-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="form-control" placeholder="Rechercher un nom ou un secteur…" />
          <select aria-label="Filtrer les clients par statut" value={activeFilter} onChange={(event) => setActiveFilter(event.target.value as typeof activeFilter)} className="form-control sm:w-auto">
            <option value="all">Tous les statuts</option><option value="active">Actifs</option><option value="inactive">Désactivés</option>
          </select>
        </div>
        {visibleClients.length === 0 ? (
          <p className="mt-5 text-sm text-slate-500">{clients.length ? 'Aucun client ne correspond à ces filtres.' : 'Aucun client à afficher.'}</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {visibleClients.map((client) => (
              <li key={client.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="break-words text-sm font-bold text-slate-800">{client.name}</p>
                  <p className="text-xs text-slate-500">{client.sector || 'Secteur non renseigné'} · créé le {formatDate(client.createdAt.slice(0, 10))}</p>
                  <p className="mt-1 break-words text-xs text-slate-600">
                    {client.contactName || 'Contact non renseigné'} · {client.email || 'E-mail non renseigné'}
                    {client.phone ? ` · ${client.phone}` : ''}
                  </p>
                  <p className="mt-1 text-[11px] text-slate-500">
                    Portail : {client.portalPasswordConfigured
                      ? 'mot de passe configuré'
                      : client.portalInvitationPending
                        ? 'invitation en attente'
                        : 'accès non activé'}
                    {client.portalLastLoginAt ? ` · dernière connexion le ${formatDate(client.portalLastLoginAt.slice(0, 10))}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={client.isActive ? 'ACTIVE' : 'INACTIVE'} />
                  <button type="button" onClick={() => { setEditingId(client.id); setName(client.name); setSector(client.sector ?? ''); setContactName(client.contactName ?? ''); setEmail(client.email ?? ''); setPhone(client.phone ?? ''); }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb]">Modifier</button>
                  <button type="button" disabled={!client.isActive || !client.email || invitingId === client.id} onClick={() => void inviteClient(client)} className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 disabled:opacity-50">
                    {invitingId === client.id ? 'Préparation…' : client.portalPasswordConfigured ? 'Réinitialiser l’accès' : 'Inviter au portail'}
                  </button>
                  <button type="button" disabled={updatingId === client.id} onClick={() => void toggleActive(client)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">
                    {updatingId === client.id ? '…' : client.isActive ? 'Désactiver' : 'Réactiver'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500">
          Les clients désactivés sont conservés dans l’historique des projets, mais ne peuvent plus être choisis pour un nouveau projet.
        </p>
      </section>
    </section>
  );
}

function CommercialSettingsPanel({
  onError,
  onNotice,
}: {
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const [settings, setSettings] = useState<CommercialSettingsDto>({
    tvaRate: 0, cssRate: 1, businessName: 'Gabon Télévisions', taxId: '', address: '',
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    commercialSettingsApi.get()
      .then(({ data }) => { setSettings(data); onError(null); })
      .catch((error: unknown) => onError(error instanceof Error ? error.message : 'Impossible de charger le paramétrage documentaire.'))
      .finally(() => setLoading(false));
  }, [onError]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true); onError(null); onNotice(null);
    try {
      const { data } = await commercialSettingsApi.update(settings);
      setSettings(data);
      onNotice('Les informations documentaires et les taux de TVA et CSS ont été enregistrés. Les nouveaux devis utiliseront ces taux.');
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible d’enregistrer le paramétrage.');
    } finally { setSaving(false); }
  };

  return (
    <form onSubmit={(event) => void save(event)} className="surface-card space-y-4 p-5 sm:p-6">
      <div>
        <p className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">Paramétrage · Documents et taxe</p>
        <h2 className="mt-1 text-lg font-bold text-slate-900">Identité des documents commerciaux</h2>
        <p className="mt-1 text-xs text-slate-500">Les taux de TVA et de CSS sont figés sur chaque nouveau devis; les documents déjà émis conservent leurs taux d’origine.</p>
      </div>
      {loading ? <p className="text-sm text-slate-500">Chargement des paramètres…</p> : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <label className="text-xs font-semibold text-slate-600">Nom de l’émetteur
              <input required maxLength={150} value={settings.businessName} onChange={(event) => setSettings({ ...settings, businessName: event.target.value })} className="form-control mt-2" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Identifiant fiscal
              <input maxLength={80} value={settings.taxId} onChange={(event) => setSettings({ ...settings, taxId: event.target.value })} className="form-control mt-2" />
            </label>
          </div>
          <label className="block text-xs font-semibold text-slate-600">Adresse de l’émetteur
            <textarea maxLength={300} rows={2} value={settings.address} onChange={(event) => setSettings({ ...settings, address: event.target.value })} className="form-control mt-2" />
          </label>
          <label className="block max-w-xs text-xs font-semibold text-slate-600">Taux de TVA (%)
            <input required type="number" min="0" max="100" step="0.01" value={settings.tvaRate} onChange={(event) => setSettings({ ...settings, tvaRate: Number(event.target.value) })} className="form-control mt-2" />
          </label>
          <label className="block max-w-xs text-xs font-semibold text-slate-600">Taux de CSS (%)
            <input required type="number" min="0" max="100" step="0.01" value={settings.cssRate} onChange={(event) => setSettings({ ...settings, cssRate: Number(event.target.value) })} className="form-control mt-2" />
          </label>
          <button type="submit" disabled={saving || loading} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Enregistrement…' : 'Enregistrer les paramètres'}</button>
        </>
      )}
    </form>
  );
}

function UsersPanel({
  users,
  onChanged,
  onError,
}: {
  users: AdminUserDto[];
  onChanged: (users: AdminUserDto[], message: string) => void;
  onError: (message: string | null) => void;
}) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<AdminUserDto['role']>('COMMERCIAL');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [saving, setSaving] = useState(false);
  const [updatingId, setUpdatingId] = useState<string | null>(null);
  const [updatingRoleId, setUpdatingRoleId] = useState<string | null>(null);
  const [resettingId, setResettingId] = useState<string | null>(null);
  const [savingPasswordId, setSavingPasswordId] = useState<string | null>(null);
  const [temporaryPassword, setTemporaryPassword] = useState('');
  const [confirmTemporaryPassword, setConfirmTemporaryPassword] = useState('');
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState<'all' | AdminUserDto['role']>('all');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const currentUserId = useAuthStore((state) => state.user?.id);
  const visibleUsers = users.filter((user) => {
    const matchesSearch = `${user.name} ${user.email}`.toLocaleLowerCase('fr').includes(search.trim().toLocaleLowerCase('fr'));
    const matchesRole = roleFilter === 'all' || user.role === roleFilter;
    const matchesActive = activeFilter === 'all' || user.isActive === (activeFilter === 'active');
    return matchesSearch && matchesRole && matchesActive;
  });

  const createUser = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    onError(null);
    if (password.length < 12) return onError('Le mot de passe doit contenir au moins 12 caractères.');
    if (password !== confirmPassword) return onError('Les deux mots de passe ne correspondent pas.');
    setSaving(true);
    try {
      const { data } = await adminUsersApi.create({ name: name.trim(), email: email.trim(), role, password });
      setName('');
      setEmail('');
      setRole('COMMERCIAL');
      setPassword('');
      setConfirmPassword('');
      onChanged([data, ...users], `Le compte ${data.email} a été créé.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'La création du compte a échoué.');
    } finally {
      setSaving(false);
    }
  };

  const toggleActive = async (user: AdminUserDto) => {
    onError(null);
    setUpdatingId(user.id);
    try {
      await adminUsersApi.setActive(user.id, !user.isActive);
      onChanged(users.map((item) => item.id === user.id ? { ...item, isActive: !user.isActive } : item),
        user.isActive ? `Le compte ${user.email} a été désactivé.` : `Le compte ${user.email} a été réactivé.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'La mise à jour du compte a échoué.');
    } finally {
      setUpdatingId(null);
    }
  };

  const changeRole = async (user: AdminUserDto, nextRole: AdminUserDto['role']) => {
    if (user.role === nextRole) return;
    onError(null);
    setUpdatingRoleId(user.id);
    try {
      await adminUsersApi.setRole(user.id, nextRole);
      onChanged(users.map((item) => item.id === user.id ? { ...item, role: nextRole } : item),
        `Le rôle de ${user.email} est maintenant « ${roleLabel(nextRole)} ».`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de modifier le rôle.');
    } finally {
      setUpdatingRoleId(null);
    }
  };

  const resetUserPassword = async (event: FormEvent<HTMLFormElement>, user: AdminUserDto) => {
    event.preventDefault();
    onError(null);
    if (temporaryPassword.length < 12 || new TextEncoder().encode(temporaryPassword).length > 72) {
      return onError('Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum.');
    }
    if (temporaryPassword !== confirmTemporaryPassword) {
      return onError('Les deux mots de passe ne correspondent pas.');
    }
    setSavingPasswordId(user.id);
    try {
      await adminUsersApi.resetPassword(user.id, temporaryPassword);
      setTemporaryPassword('');
      setConfirmTemporaryPassword('');
      setResettingId(null);
      onChanged(users, `Le mot de passe de ${user.email} a été réinitialisé. Transmettez le mot de passe temporaire de façon sécurisée.`);
    } catch (error) {
      onError(error instanceof Error ? error.message : 'Impossible de réinitialiser le mot de passe.');
    } finally {
      setSavingPasswordId(null);
    }
  };

  return (
    <section className="grid items-start gap-5 xl:grid-cols-[0.8fr_1.2fr]">
      <form onSubmit={(event) => void createUser(event)} className="surface-card space-y-4 p-5 sm:p-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">Nouvel accès</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">Créer un compte</h2>
        </div>
        <label className="block text-xs font-bold text-slate-600">Nom complet
          <input required maxLength={100} value={name} onChange={(event) => setName(event.target.value)} className="form-control mt-1.5" autoComplete="name" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Adresse e-mail
          <input required type="email" maxLength={150} value={email} onChange={(event) => setEmail(event.target.value)} className="form-control mt-1.5" autoComplete="email" />
        </label>
        <label className="block text-xs font-bold text-slate-600">Rôle
          <select value={role} onChange={(event) => setRole(event.target.value as AdminUserDto['role'])} className="form-control mt-1.5">
            <option value="COMMERCIAL">Commercial</option><option value="VIEWER">Lecture seule</option><option value="ADMIN">Administrateur</option>
          </select>
        </label>
        <label className="block text-xs font-bold text-slate-600">Mot de passe initial
          <input required type="password" minLength={12} maxLength={72} value={password} onChange={(event) => setPassword(event.target.value)} className="form-control mt-1.5" autoComplete="new-password" />
          <span className="mt-1 block font-normal text-slate-400">12 caractères minimum, 72 octets maximum. Transmettez-le à la personne de façon sécurisée.</span>
        </label>
        <label className="block text-xs font-bold text-slate-600">Confirmer le mot de passe
          <input required type="password" minLength={12} maxLength={72} value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="form-control mt-1.5" autoComplete="new-password" />
        </label>
        <button type="submit" disabled={saving} className="h-11 w-full rounded-lg bg-[#0055B8] px-4 text-sm font-bold text-white hover:bg-[#00338D] disabled:opacity-50">
          {saving ? 'Création…' : 'Créer le compte'}
        </button>
      </form>

      <section className="surface-card min-w-0 p-5 sm:p-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-slate-400">Accès enregistrés</p>
            <h2 className="mt-1 text-lg font-bold text-slate-900">{visibleUsers.length} / {users.length} compte(s)</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={!visibleUsers.length} onClick={() => downloadXlsx('comptes-gtv.xlsx','Utilisateurs',['Nom','E-mail','Rôle','Statut','Date de création'],visibleUsers.map((user) => [user.name,user.email,roleLabel(user.role),user.isActive?'Actif':'Désactivé',user.createdAt.slice(0,10)]))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb] disabled:opacity-40">Exporter Excel</button>
            <button type="button" disabled={!visibleUsers.length} onClick={() => printTableAsPdf('Utilisateurs',['Nom','E-mail','Rôle','Statut','Date de création'],visibleUsers.map((user) => [user.name,user.email,roleLabel(user.role),user.isActive?'Actif':'Désactivé',user.createdAt.slice(0,10)]))} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb] disabled:opacity-40">Exporter PDF</button>
          </div>
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <label className="sr-only" htmlFor="admin-user-search">Rechercher un compte</label>
          <input id="admin-user-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} className="form-control" placeholder="Rechercher nom ou e-mail…" />
          <select aria-label="Filtrer les comptes par rôle" value={roleFilter} onChange={(event) => setRoleFilter(event.target.value as typeof roleFilter)} className="form-control">
            <option value="all">Tous les rôles</option><option value="ADMIN">Administrateur</option><option value="COMMERCIAL">Commercial</option><option value="VIEWER">Lecture seule</option>
          </select>
          <select aria-label="Filtrer les comptes par statut" value={activeFilter} onChange={(event) => setActiveFilter(event.target.value as typeof activeFilter)} className="form-control">
            <option value="all">Tous les statuts</option><option value="active">Actifs</option><option value="inactive">Désactivés</option>
          </select>
        </div>
        {visibleUsers.length === 0 ? (
          <p className="mt-5 text-sm text-slate-500">Aucun compte à afficher.</p>
        ) : (
          <ul className="mt-4 divide-y divide-slate-100">
            {visibleUsers.map((user) => (
              <li key={user.id} className="space-y-3 py-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="break-words text-sm font-bold text-slate-800">{user.name}</p>
                    <p className="break-all text-xs text-slate-500">{user.email}</p>
                    <p className="mt-1 text-[11px] text-slate-400">Créé le {formatDate(user.createdAt.slice(0, 10))}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={user.isActive ? 'ACTIVE' : 'INACTIVE'} />
                    <select
                      aria-label={`Rôle de ${user.email}`}
                      value={user.role}
                      disabled={updatingRoleId === user.id || user.id === currentUserId}
                      onChange={(event) => void changeRole(user, event.target.value as AdminUserDto['role'])}
                      className="form-control !min-h-[38px] !w-auto !py-1.5 text-xs font-semibold disabled:opacity-50"
                      title={user.id === currentUserId ? 'Vous ne pouvez pas modifier votre propre rôle.' : undefined}
                    >
                      <option value="ADMIN">Administrateur</option><option value="COMMERCIAL">Commercial</option><option value="VIEWER">Lecture seule</option>
                    </select>
                    <button
                      type="button"
                      disabled={updatingId === user.id || user.id === currentUserId}
                      onClick={() => void toggleActive(user)}
                      className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
                      title={user.id === currentUserId ? 'Vous ne pouvez pas désactiver votre propre compte.' : undefined}
                    >
                      {updatingId === user.id ? '…' : user.isActive ? 'Désactiver' : 'Réactiver'}
                    </button>
                    <button type="button" onClick={() => {
                      setResettingId(resettingId === user.id ? null : user.id);
                      setTemporaryPassword('');
                      setConfirmTemporaryPassword('');
                    }} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-[#eef3fb]">
                      Réinitialiser le mot de passe
                    </button>
                  </div>
                </div>
                {resettingId === user.id && (
                  <form onSubmit={(event) => void resetUserPassword(event, user)} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
                    <label className="text-xs font-semibold text-slate-600">Nouveau mot de passe temporaire
                      <input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={temporaryPassword} onChange={(event) => setTemporaryPassword(event.target.value)} className="form-control mt-1" />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">Confirmer le mot de passe
                      <input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={confirmTemporaryPassword} onChange={(event) => setConfirmTemporaryPassword(event.target.value)} className="form-control mt-1" />
                    </label>
                    <p className="text-[11px] leading-4 text-slate-500 sm:col-span-2">Le nouveau mot de passe ne sera pas envoyé par e-mail ni affiché après l’enregistrement. Remettez-le à la personne par un canal sécurisé.</p>
                    <div className="flex justify-end gap-2 sm:col-span-2">
                      <button type="button" onClick={() => setResettingId(null)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">Annuler</button>
                      <button type="submit" disabled={savingPasswordId === user.id} className="rounded-lg bg-[#0055B8] px-3 py-2 text-xs font-bold text-white disabled:opacity-50">
                        {savingPasswordId === user.id ? 'Enregistrement…' : 'Valider le nouveau mot de passe'}
                      </button>
                    </div>
                  </form>
                )}
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500">
          La désactivation bloque les nouvelles requêtes. Le dernier administrateur actif ne peut être ni désactivé ni rétrogradé.
        </p>
      </section>
    </section>
  );
}

function StatusBadge({ status }: { status: string }) {
  const labels: Record<string, string> = {
    DRAFT: 'Brouillon',
    ACTIVE: 'Active',
    ARCHIVED: 'Archivée',
    INACTIVE: 'Désactivé',
  };
  const color = status === 'ACTIVE'
    ? 'bg-emerald-100 text-emerald-700'
    : status === 'DRAFT'
      ? 'bg-amber-100 text-amber-800'
      : status === 'ARCHIVED' || status === 'INACTIVE'
        ? 'bg-slate-100 text-slate-500'
        : 'bg-slate-100 text-slate-600';
  return <span className={`shrink-0 rounded-full px-2.5 py-1 text-[11px] font-bold ${color}`}>{labels[status] ?? status}</span>;
}

function roleLabel(role: AdminUserDto['role']): string {
  return role === 'ADMIN' ? 'Administrateur' : role === 'COMMERCIAL' ? 'Commercial' : 'Lecture seule';
}

function daypartLabel(daypart: string): string {
  return daypart === 'PRIME' ? 'Prime time' : daypart === 'DAY' ? 'Journée' : daypart === 'NUIT' ? 'Nuit' : 'Week-end';
}

function money(value: number, currency: string): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value)} ${currency}`;
}

function formatDate(value: string): string {
  const date = new Date(`${value.slice(0, 10)}T00:00:00.000Z`);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat('fr-FR', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
}

function localDate(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') resolve(reader.result);
      else reject(new Error('Impossible de lire le fichier image.'));
    };
    reader.onerror = () => reject(reader.error ?? new Error('Impossible de lire le fichier image.'));
    reader.readAsDataURL(file);
  });
}

function nextDate(value: string): string {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return value;
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}
