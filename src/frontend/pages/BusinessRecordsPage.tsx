import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AppShell } from '../components/ui/AppShell';
import { ConversationCenter } from '../components/conversations/ConversationCenter';
import { useAuthStore } from '../store/authStore';
import {
  billingApi, businessOrdersApi, clientsApi, creditNotesApi, quoteWorkflowApi, visitorApi,
  downloadProtectedPdf, downloadQuotePdf,
  type BusinessOrderDto, type ClientDto, type CreditNoteDto, type EligibleOrderQuoteDto, type InvoiceDto,
  type QuoteDocumentDto, type QuoteWorkflowDto, type VisitorCatalogDto,
} from '../services/api';
import { downloadXlsx, printTableAsPdf, type ExportCell } from '../../utils/exports';

export type BusinessRecordKind = 'quotes' | 'orders' | 'invoices' | 'creditNotes' | 'clients' | 'catalogues';

const QUOTE_REQUEST_STATUSES = new Set([
  'SOUMISE', 'ACCUSE_RECU', 'EN_QUALIFICATION', 'EN_ATTENTE_CLIENT',
  'DEVIS_EN_PREPARATION', 'AJUSTEMENT_DEMANDE', 'NEGOCIATION',
]);

const REQUEST_STATUS_LABELS: Record<string, string> = {
  SOUMISE: 'Soumise',
  ACCUSE_RECU: 'Accusé reçu',
  EN_QUALIFICATION: 'En qualification',
  EN_ATTENTE_CLIENT: 'En attente client',
  DEVIS_EN_PREPARATION: 'Devis en préparation',
  DEVIS_ENVOYE: 'Devis envoyé',
  AJUSTEMENT_DEMANDE: 'Ajustement demandé',
  NEGOCIATION: 'Négociation',
  ACCEPTE: 'Accepté',
  REFUSE: 'Refusé',
  EXPIRE: 'Expiré',
  CLOS: 'Clôturé',
};

const REQUEST_TRANSITIONS: Record<string, string[]> = {
  SOUMISE: ['ACCUSE_RECU', 'EN_QUALIFICATION', 'CLOS'],
  ACCUSE_RECU: ['EN_QUALIFICATION', 'CLOS'],
  EN_QUALIFICATION: ['EN_ATTENTE_CLIENT', 'DEVIS_EN_PREPARATION', 'CLOS'],
  EN_ATTENTE_CLIENT: ['EN_QUALIFICATION', 'DEVIS_EN_PREPARATION', 'CLOS'],
  DEVIS_EN_PREPARATION: ['CLOS'],
  DEVIS_ENVOYE: ['AJUSTEMENT_DEMANDE', 'NEGOCIATION', 'REFUSE', 'EXPIRE'],
  AJUSTEMENT_DEMANDE: ['DEVIS_EN_PREPARATION', 'NEGOCIATION', 'CLOS'],
  NEGOCIATION: ['DEVIS_EN_PREPARATION', 'REFUSE', 'EXPIRE'],
  ACCEPTE: ['CLOS'],
  REFUSE: ['CLOS'],
  EXPIRE: ['CLOS'],
  CLOS: [],
};

const QUOTE_DOC_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Brouillon',
  APPROVED: 'Approuvé',
  SENT: 'Envoyé',
  ACCEPTED: 'Accepté',
  REFUSED: 'Refusé',
  EXPIRED: 'Expiré',
};

const TITLES: Record<BusinessRecordKind, string> = {
  quotes: 'Devis',
  orders: 'Commandes',
  invoices: 'Factures',
  creditNotes: 'Avoirs',
  clients: 'Clients',
  catalogues: 'Catalogues et tarifs',
};

export function BusinessRecordsPage({ kind }: { kind: BusinessRecordKind }) {
  const user = useAuthStore((state) => state.user);
  const role = user?.role;
  const readOnly = role === 'VIEWER';
  const [orders, setOrders] = useState<BusinessOrderDto[]>([]);
  const [eligibleOrderQuotes, setEligibleOrderQuotes] = useState<EligibleOrderQuoteDto[]>([]);
  const [invoices, setInvoices] = useState<InvoiceDto[]>([]);
  const [creditNotes, setCreditNotes] = useState<CreditNoteDto[]>([]);
  const [clients, setClients] = useState<ClientDto[]>([]);
  const [quotes, setQuotes] = useState<QuoteDocumentDto[]>([]);
  const [quoteRequests, setQuoteRequests] = useState<QuoteWorkflowDto[]>([]);
  const [catalog, setCatalog] = useState<VisitorCatalogDto | null>(null);
  const [amountHT, setAmountHT] = useState('');
  const [invoiceId, setInvoiceId] = useState('');
  const [reason, setReason] = useState('');
  const [orderQuoteId, setOrderQuoteId] = useState('');
  const [clientOrderNumber, setClientOrderNumber] = useState('');
  const [clientName, setClientName] = useState('');
  const [clientSector, setClientSector] = useState('');
  const [clientContactName, setClientContactName] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [quoteRequestReference, setQuoteRequestReference] = useState('');
  const [quoteDiscounts, setQuoteDiscounts] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      switch (kind) {
        case 'orders': {
          const [orderRows, quoteRows] = await Promise.all([
            businessOrdersApi.list(),
            readOnly ? Promise.resolve({ data: [] as EligibleOrderQuoteDto[] }) : businessOrdersApi.eligibleQuotes(),
          ]);
          setOrders(orderRows.data);
          setEligibleOrderQuotes(quoteRows.data);
          break;
        }
        case 'invoices': setInvoices((await billingApi.invoices()).data); break;
        case 'creditNotes': {
          const [notes, invoiceRows] = await Promise.all([creditNotesApi.list(), billingApi.invoices()]);
          setCreditNotes(notes.data); setInvoices(invoiceRows.data);
          break;
        }
        case 'clients': setClients((await clientsApi.list()).data); break;
        case 'quotes': {
          const [documents, requests, orderRows] = await Promise.all([
            quoteWorkflowApi.documents(),
            readOnly ? Promise.resolve({ data: { items: [] as QuoteWorkflowDto[] } }) : quoteWorkflowApi.list(),
            businessOrdersApi.list(),
          ]);
          setQuotes(documents.data);
          setQuoteRequests(requests.data.items);
          setOrders(orderRows.data);
          break;
        }
        case 'catalogues': setCatalog((await visitorApi.catalog()).data); break;
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : `Impossible de charger ${TITLES[kind].toLowerCase()}.`);
    } finally { setLoading(false); }
  }, [kind, readOnly]);

  useEffect(() => { void load(); }, [load]);

  const exported = useMemo(() => exportRows(kind, { orders, invoices, creditNotes, clients, quotes, catalog }), [
    kind, orders, invoices, creditNotes, clients, quotes, catalog,
  ]);
  const quoteableRequests = quoteRequests.filter((request) =>
    request.plan.length > 0 && QUOTE_REQUEST_STATUSES.has(request.status)
  );
  const orderedQuoteIds = useMemo(
    () => new Set(orders.map((order) => order.quote_id).filter((id): id is string => Boolean(id))),
    [orders]
  );
  const selectedQuoteRequest = quoteableRequests.find((request) => request.reference === quoteRequestReference) ?? null;
  const exportRowsNow = (format: 'xlsx' | 'pdf') => {
    try {
      if (format === 'xlsx') downloadXlsx(`${fileName(kind)}.xlsx`, TITLES[kind], exported.headers, exported.rows);
      else printTableAsPdf(TITLES[kind], exported.headers, exported.rows);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export impossible.');
    }
  };

  const createCredit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true); setError(null); setNotice(null);
    try {
      await creditNotesApi.create({ invoiceId, amountHT: Number(amountHT), reason: reason.trim() });
      setAmountHT(''); setReason('');
      setNotice('Avoir créé en brouillon. Émettez-le après vérification.');
      await load();
    } catch (createError) { setError(createError instanceof Error ? createError.message : 'Création de l’avoir impossible.'); }
    finally { setBusy(false); }
  };

  const createOrder = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!orderQuoteId || !clientOrderNumber.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const { data } = await businessOrdersApi.create(orderQuoteId, clientOrderNumber.trim());
      setOrderQuoteId('');
      setClientOrderNumber('');
      setNotice(`Bon de commande ${data.order_number} créé.`);
      await load();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Création du bon de commande impossible.');
    } finally { setBusy(false); }
  };

  const createOrderFromQuote = async (quote: QuoteDocumentDto) => {
    const reference = window.prompt(
      `Référence du bon de commande client pour ${quote.number ?? quote.reference} :`,
      quote.number ?? quote.reference
    );
    if (reference === null) return;
    if (!reference.trim()) {
      setError('La référence du bon de commande client est obligatoire.');
      return;
    }
    setBusy(true); setError(null); setNotice(null);
    try {
      const { data } = await businessOrdersApi.create(quote.id, reference.trim());
      setNotice(`Bon de commande ${data.order_number} créé depuis le devis ${quote.number ?? quote.reference}.`);
      await load();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Création du bon de commande impossible.');
    } finally { setBusy(false); }
  };

  const createInvoiceFromOrder = async (order: BusinessOrderDto) => {
    if (!order.quote_id) {
      setError('Cette commande ne référence pas de devis : création de facture impossible.');
      return;
    }
    if (!window.confirm(`Créer une facture en brouillon depuis la commande ${order.order_number} ?`)) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const { data } = await billingApi.createInvoice(order.quote_id, null);
      setNotice(`Facture ${data.invoice_number} créée en brouillon depuis la commande ${order.order_number}.`);
      await load();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Création de la facture impossible.');
    } finally { setBusy(false); }
  };

  const createClient = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!clientName.trim() || !clientContactName.trim() || !clientEmail.trim()) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const { data } = await clientsApi.create({
        name: clientName.trim(),
        sector: clientSector.trim() || null,
        contactName: clientContactName.trim(),
        email: clientEmail.trim().toLowerCase(),
        phone: clientPhone.trim() || null,
      });
      setClients((current) => [data, ...current]);
      setClientName('');
      setClientSector('');
      setClientContactName('');
      setClientEmail('');
      setClientPhone('');
      setNotice(`Client créé. ${data.email} peut se connecter sur /espace-client et demander un code par e-mail.`);
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Création du client impossible.');
    } finally { setBusy(false); }
  };

  const createQuote = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedQuoteRequest) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      const { data } = await quoteWorkflowApi.createQuote(selectedQuoteRequest.reference, {
        discounts: selectedQuoteRequest.plan.map((_, index) => quoteDiscounts[index] ?? 0),
        validityDays: 30,
        conditions: 'Offre valable pendant la durée indiquée. Diffusion sous réserve de disponibilité et de validation contractuelle.',
      });
      setQuoteRequestReference('');
      setQuoteDiscounts([]);
      setNotice(`Devis ${data.number} créé.`);
      await load();
    } catch (createError) {
      setError(createError instanceof Error ? createError.message : 'Création du devis impossible.');
    } finally { setBusy(false); }
  };

  const downloadQuote = async (quote: QuoteDocumentDto) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await downloadQuotePdf(quote.id);
      setNotice(`Téléchargement du devis ${quote.number ?? quote.reference} lancé.`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Téléchargement du devis impossible.');
    } finally { setBusy(false); }
  };

  const approveQuote = async (quote: QuoteDocumentDto) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await quoteWorkflowApi.approveQuote(quote.id);
      setNotice(`Le devis ${quote.number ?? quote.reference} a été approuvé.`);
      await load();
    } catch (approveError) {
      setError(approveError instanceof Error ? approveError.message : 'Approbation du devis impossible.');
    } finally { setBusy(false); }
  };

  const sendQuote = async (quote: QuoteDocumentDto) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await quoteWorkflowApi.sendQuote(quote.id);
      setNotice(`Le devis ${quote.number ?? quote.reference} a été transmis au client.`);
      await load();
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Transmission du devis impossible.');
    } finally { setBusy(false); }
  };

  const assignRequest = async (reference: string) => {
    if (!user?.id) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await quoteWorkflowApi.assign(reference, user.id);
      setNotice(`Demande ${reference} prise en charge.`);
      await load();
    } catch (assignError) {
      setError(assignError instanceof Error ? assignError.message : 'Attribution de la demande impossible.');
    } finally { setBusy(false); }
  };

  const updateRequestStatus = async (reference: string, status: string) => {
    if (!status) return;
    setBusy(true); setError(null); setNotice(null);
    try {
      await quoteWorkflowApi.updateStatus(reference, status);
      setNotice(`Statut de la demande ${reference} mis à jour.`);
      await load();
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Changement de statut impossible.');
    } finally { setBusy(false); }
  };

  const issueCredit = async (note: CreditNoteDto) => {
    setBusy(true); setError(null); setNotice(null);
    try {
      await creditNotesApi.issue(note.id);
      setNotice(`L’avoir ${note.credit_note_number} a été émis.`);
      await load();
    } catch (issueError) { setError(issueError instanceof Error ? issueError.message : 'Émission de l’avoir impossible.'); }
    finally { setBusy(false); }
  };

  const downloadBusinessDocument = async (kind: 'orders' | 'invoices', id: string, number: string) => {
    setError(null);
    const path = kind === 'orders' ? `/sales-orders/${encodeURIComponent(id)}/pdf` : `/billing/invoices/${encodeURIComponent(id)}/pdf`;
    try { await downloadProtectedPdf(path, `${number}.pdf`); }
    catch (downloadError) { setError(downloadError instanceof Error ? downloadError.message : 'Téléchargement du document impossible.'); }
  };

  return (
    <AppShell eyebrow={readOnly ? 'Consultation · Direction' : 'Gestion commerciale'} title={TITLES[kind]}>
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-slate-500">{readOnly ? 'Consultation en lecture seule.' : 'Suivi des informations commerciales enregistrées.'}</p>
          <div className="flex flex-wrap gap-2">
            {kind === 'clients' && role === 'ADMIN' && <Link to="/admin" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8]">Gestion avancée</Link>}
            {kind === 'catalogues' && role === 'ADMIN' && <Link to="/admin?tab=rates" className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8]">Gérer les catalogues</Link>}
            <button type="button" onClick={() => exportRowsNow('xlsx')} disabled={!exported.rows.length} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter Excel</button>
            <button type="button" onClick={() => exportRowsNow('pdf')} disabled={!exported.rows.length} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter PDF</button>
            <button type="button" onClick={() => void load()} disabled={loading} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Actualiser</button>
          </div>
        </div>

        {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {kind === 'quotes' && !readOnly && (
          <section className="surface-card p-5 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-slate-900">Demandes clients reçues</h2>
                <p className="mt-1 text-sm text-slate-500">Qualifiez les demandes issues du portail public ou client, prenez-les en charge ou préparez un devis dans Ventes.</p>
              </div>
              <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-600">{quoteRequests.length} demande(s)</span>
            </div>
            {quoteRequests.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Aucune demande reçue pour le moment.</p>
            ) : (
              <div className="mt-4 space-y-3">
                {quoteRequests.map((request) => {
                  const transitions = REQUEST_TRANSITIONS[request.status] ?? [];
                  return (
                    <article key={request.reference} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-4 lg:flex-row lg:items-center lg:justify-between">
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0055B8]">{request.reference}</span>
                          <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-slate-700 ring-1 ring-slate-200">
                            {REQUEST_STATUS_LABELS[request.status] ?? request.status}
                          </span>
                          {request.responseOverdue && (
                            <span className="rounded-full bg-red-50 px-2 py-0.5 text-[10px] font-bold text-red-700">Réponse en retard</span>
                          )}
                        </div>
                        <p className="text-sm font-bold text-slate-800">{request.companyName} · {request.fullName}</p>
                        <p className="text-xs text-slate-500">
                          {request.objective ?? 'Objectif non précisé'} · {request.plan.length} format(s)
                          {request.assigneeName ? ` · Suivi par ${request.assigneeName}` : ' · Non attribuée'}
                          {request.submittedAt ? ` · reçue le ${date(request.submittedAt)}` : ''}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {!request.assignedTo && user?.id && (
                          <button type="button" disabled={busy} onClick={() => void assignRequest(request.reference)} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50">
                            Prendre en charge
                          </button>
                        )}
                        {transitions.length > 0 && (
                          <select
                            aria-label={`Changer le statut de ${request.reference}`}
                            value=""
                            disabled={busy}
                            onChange={(event) => void updateRequestStatus(request.reference, event.target.value)}
                            className="form-control !min-h-[34px] !w-auto !py-1 text-xs font-semibold"
                          >
                            <option value="">Changer le statut…</option>
                            {transitions.map((nextStatus) => (
                              <option key={nextStatus} value={nextStatus}>
                                {REQUEST_STATUS_LABELS[nextStatus] ?? nextStatus}
                              </option>
                            ))}
                          </select>
                        )}
                        <Link
                          to={`/ventes/documents/nouveau/DEVIS?requestRef=${encodeURIComponent(request.reference)}`}
                          className="rounded-lg bg-[#0055B8] px-3 py-2 text-xs font-bold text-white hover:bg-[#00479A]"
                        >
                          Créer dans Ventes
                        </Link>
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {kind === 'quotes' && !readOnly && (
          <section className="surface-card p-5 sm:p-6">
            <h2 className="text-lg font-bold text-slate-900">Créer un devis</h2>
            <p className="mt-1 text-sm text-slate-500">Choisissez une demande client et vérifiez les lignes du devis avant sa création.</p>
            {quoteableRequests.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Aucune demande avec un plan média n’est disponible pour créer un devis.</p>
            ) : (
              <form onSubmit={(event) => void createQuote(event)} className="mt-4 space-y-4">
                <label className="block text-xs font-semibold text-slate-600">Demande client
                  <select required value={quoteRequestReference} onChange={(event) => {
                    const reference = event.target.value;
                    setQuoteRequestReference(reference);
                    const request = quoteableRequests.find((item) => item.reference === reference);
                    setQuoteDiscounts(request?.plan.map(() => 0) ?? []);
                  }} className="form-control mt-2">
                    <option value="">Sélectionner une demande</option>
                    {quoteableRequests.map((request) => (
                      <option key={request.reference} value={request.reference}>{request.reference} · {request.companyName}</option>
                    ))}
                  </select>
                </label>
                {selectedQuoteRequest && (
                  <div className="space-y-2">
                    {selectedQuoteRequest.plan.map((line, index) => (
                      <div key={`${line.formatId}-${index}`} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-[1fr_auto_100px] sm:items-center">
                        <div>
                          <p className="text-sm font-semibold text-slate-800">{line.formatLabel}</p>
                          <p className="text-xs text-slate-500">{line.quantity} passage(s) · {money(line.grossTotal, line.currency)}</p>
                        </div>
                        <label className="text-xs font-semibold text-slate-600">Remise max. {line.discountMaxPct ?? 0}%
                          <input type="number" min="0" max={line.discountMaxPct ?? 0} step="0.5" value={quoteDiscounts[index] ?? 0}
                            onChange={(event) => setQuoteDiscounts((current) => current.map((value, position) => position === index ? Number(event.target.value) : value))}
                            className="form-control mt-1 !min-h-[36px]" />
                        </label>
                      </div>
                    ))}
                  </div>
                )}
                <button type="submit" disabled={busy || !selectedQuoteRequest} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
                  {busy ? 'Création…' : 'Créer le devis PDF'}
                </button>
              </form>
            )}
          </section>
        )}

        {kind === 'quotes' && role === 'COMMERCIAL' && (
          <ConversationCenter viewer="commercial" readOnly={readOnly} />
        )}

        {kind === 'orders' && !readOnly && (
          <section className="surface-card p-5 sm:p-6">
            <h2 className="text-lg font-bold text-slate-900">Créer un bon de commande</h2>
            <p className="mt-1 text-sm text-slate-500">Sélectionnez un devis accepté qui n’a pas encore de commande et indiquez la référence du bon client.</p>
            {eligibleOrderQuotes.length === 0 ? (
              <p className="mt-4 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">Aucun devis accepté n’est disponible pour une nouvelle commande.</p>
            ) : (
              <form onSubmit={(event) => void createOrder(event)} className="mt-4 grid gap-3 md:grid-cols-[1fr_260px_auto] md:items-end">
                <label className="text-xs font-semibold text-slate-600">Devis accepté
                  <select required value={orderQuoteId} onChange={(event) => setOrderQuoteId(event.target.value)} className="form-control mt-2">
                    <option value="">Sélectionner un devis</option>
                    {eligibleOrderQuotes.map((quote) => <option key={quote.id} value={quote.id}>{quote.quote_number} · {quote.company_name} · {money(quote.total_ttc, quote.currency)}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Référence du bon client
                  <input required maxLength={80} value={clientOrderNumber} onChange={(event) => setClientOrderNumber(event.target.value)} className="form-control mt-2" />
                </label>
                <button type="submit" disabled={busy || !orderQuoteId || !clientOrderNumber.trim()} className="rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Création…' : 'Créer la commande'}</button>
              </form>
            )}
          </section>
        )}

        {kind === 'clients' && !readOnly && (
          <form onSubmit={(event) => void createClient(event)} className="surface-card grid gap-3 p-5 md:grid-cols-2 xl:grid-cols-3">
            <div className="md:col-span-2 xl:col-span-3">
              <h2 className="text-sm font-bold text-slate-800">Créer un client et son accès à l’espace client</h2>
              <p className="mt-1 text-xs text-slate-500">Le contact pourra utiliser son adresse e-mail sur /espace-client pour recevoir un code de connexion.</p>
            </div>
            <label className="text-xs font-semibold text-slate-600">Nom du client
              <input required maxLength={150} value={clientName} onChange={(event) => setClientName(event.target.value)} className="form-control mt-2" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Secteur d’activité (facultatif)
              <input maxLength={50} value={clientSector} onChange={(event) => setClientSector(event.target.value)} className="form-control mt-2" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Nom du contact principal
              <input required maxLength={150} value={clientContactName} onChange={(event) => setClientContactName(event.target.value)} className="form-control mt-2" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Adresse e-mail de connexion
              <input required type="email" maxLength={150} value={clientEmail} onChange={(event) => setClientEmail(event.target.value)} className="form-control mt-2" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Téléphone (facultatif)
              <input type="tel" maxLength={30} value={clientPhone} onChange={(event) => setClientPhone(event.target.value)} className="form-control mt-2" />
            </label>
            <button type="submit" disabled={busy || !clientName.trim() || !clientContactName.trim() || !clientEmail.trim()} className="self-end rounded-lg bg-[#0055B8] px-5 py-3 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Création…' : 'Créer le client'}</button>
          </form>
        )}

        {kind === 'creditNotes' && !readOnly && (
          <form onSubmit={(event) => void createCredit(event)} className="surface-card grid gap-3 p-5 md:grid-cols-[1fr_180px_1.2fr_auto] md:items-end">
            <label className="text-xs font-semibold text-slate-600">Facture émise
              <select required value={invoiceId} onChange={(event) => setInvoiceId(event.target.value)} className="form-control mt-2">
                <option value="">Choisir une facture</option>
                {invoices.filter((invoice) => ['ISSUED', 'PARTIAL', 'PAID', 'OVERDUE'].includes(invoice.status)).map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>{invoice.invoice_number} · {invoice.company_name} · {money(invoice.amount_ttc)}</option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Montant HT
              <input required type="number" min="0.01" step="0.01" value={amountHT} onChange={(event) => setAmountHT(event.target.value)} className="form-control mt-2" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Motif
              <input required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} className="form-control mt-2" />
            </label>
            <button type="submit" disabled={busy || !invoiceId || Number(amountHT) <= 0 || !reason.trim()} className="rounded-lg bg-[#0055B8] px-4 py-3 text-xs font-bold text-white disabled:opacity-50">{busy ? 'Enregistrement…' : 'Créer en brouillon'}</button>
          </form>
        )}

        <section className="surface-card overflow-hidden">
          {loading ? <p className="p-10 text-center text-sm text-slate-500">Chargement…</p> : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[720px] text-left text-sm">
                <thead className="bg-slate-50 text-[10px] uppercase text-slate-400"><tr>{exported.headers.map((header) => <th key={header} className="px-4 py-3">{header}</th>)}{(kind === 'quotes' || kind === 'orders' || kind === 'invoices') && <th className="px-4 py-3">Document</th>}{kind === 'creditNotes' && !readOnly && <th className="px-4 py-3">Action</th>}</tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {kind === 'orders' && orders.map((item) => <tr key={item.id}><Cell>{item.order_number}</Cell><Cell>{item.client_order_number}</Cell><Cell>{item.company_name}</Cell><Cell>{item.quote_number}</Cell><Cell>{money(item.amount_ttc, item.currency)}</Cell><Cell>{item.status}</Cell><Cell>{date(item.created_at)}</Cell><Cell><div className="flex flex-wrap gap-1.5"><button type="button" onClick={() => void downloadBusinessDocument('orders', item.id, item.order_number)} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-[#0055B8]">Télécharger PDF</button>{!readOnly && item.quote_id && <button type="button" disabled={busy} onClick={() => void createInvoiceFromOrder(item)} className="rounded-md bg-[#0055B8] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50">Créer la facture</button>}</div></Cell></tr>)}
                  {kind === 'invoices' && invoices.map((item) => <tr key={item.id}><Cell>{item.invoice_number}</Cell><Cell>{item.company_name}</Cell><Cell>{item.quote_number}</Cell><Cell>{money(item.amount_ttc)}</Cell><Cell>{money(item.paid_amount)}</Cell><Cell>{money(item.balance)}</Cell><Cell>{item.status}</Cell><Cell><button type="button" onClick={() => void downloadBusinessDocument('invoices', item.id, item.invoice_number)} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-[#0055B8]">Télécharger PDF</button></Cell></tr>)}
                  {kind === 'quotes' && quotes.map((item) => (
                    <tr key={item.id}>
                      <Cell>{item.number ?? 'Devis'} · V{item.version}</Cell>
                      <Cell>{item.reference}</Cell>
                      <Cell>{item.companyName}</Cell>
                      <Cell>{money(item.totalHT, item.currency)}</Cell>
                      <Cell>{money(item.totalTTC, item.currency)}</Cell>
                      <Cell>{QUOTE_DOC_STATUS_LABELS[item.status] ?? item.status}</Cell>
                      <Cell>{item.validUntil ? date(item.validUntil) : '—'}</Cell>
                      <Cell>{date(item.createdAt)}</Cell>
                      <Cell>
                        <div className="flex flex-wrap gap-1.5">
                          <button type="button" disabled={busy} onClick={() => void downloadQuote(item)} className="rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-bold text-[#0055B8] disabled:opacity-50">PDF</button>
                          {role === 'ADMIN' && item.status === 'DRAFT' && (
                            <button type="button" disabled={busy} onClick={() => void approveQuote(item)} className="rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 disabled:opacity-50">Approuver</button>
                          )}
                          {!readOnly && item.status === 'APPROVED' && (
                            <button type="button" disabled={busy} onClick={() => void sendQuote(item)} className="rounded-md bg-[#0055B8] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50">Transmettre</button>
                          )}
                          {!readOnly && item.status === 'ACCEPTED' && !orderedQuoteIds.has(item.id) && (
                            <button type="button" disabled={busy} onClick={() => void createOrderFromQuote(item)} className="rounded-md bg-[#0055B8] px-2.5 py-1.5 text-xs font-bold text-white disabled:opacity-50">Créer la commande</button>
                          )}
                        </div>
                      </Cell>
                    </tr>
                  ))}
                  {kind === 'creditNotes' && creditNotes.map((item) => <tr key={item.id}><Cell>{item.credit_note_number}</Cell><Cell>{item.company_name}</Cell><Cell>{item.invoice_number}</Cell><Cell>{money(item.amount_ht, item.currency)}</Cell><Cell>{item.tva_rate}% / {money(item.amount_tva, item.currency)}</Cell><Cell>{item.css_rate}% / {money(item.amount_css, item.currency)}</Cell><Cell>{money(item.amount_ttc, item.currency)}</Cell><Cell>{item.status}</Cell><Cell>{item.reason}</Cell>{!readOnly && <Cell>{item.status === 'DRAFT' && <button type="button" disabled={busy} onClick={() => void issueCredit(item)} className="rounded-md border border-blue-200 px-2.5 py-1.5 text-xs font-bold text-[#0055B8]">Émettre</button>}</Cell>}</tr>)}
                  {kind === 'clients' && clients.map((item) => <tr key={item.id}><Cell>{item.name}</Cell><Cell>{item.sector || '—'}</Cell><Cell>{item.contactName || '—'}</Cell><Cell>{item.email || '—'}</Cell></tr>)}
                  {kind === 'catalogues' && catalog?.lines.map((item, index) => <tr key={`${item.formatId}-${item.daypart}-${item.channel}-${index}`}><Cell>{item.formatLabel}</Cell><Cell>{item.category}</Cell><Cell>{item.channel}</Cell><Cell>{item.daypart}</Cell><Cell>{money(item.grossPrice, item.currency)}</Cell><Cell>{item.discountMaxPct}%</Cell></tr>)}
                  {!loading && exported.rows.length === 0 && <tr><td colSpan={exported.headers.length + ((kind === 'quotes' || kind === 'orders' || kind === 'invoices') ? 1 : 0) + (kind === 'creditNotes' && !readOnly ? 1 : 0)} className="px-4 py-10 text-center text-sm text-slate-500">Aucune donnée à afficher.</td></tr>}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </main>
    </AppShell>
  );
}

function Cell({ children }: { children: React.ReactNode }) {
  return <td className="max-w-[280px] px-4 py-3 text-slate-700">{children}</td>;
}

function exportRows(kind: BusinessRecordKind, data: {
  orders: BusinessOrderDto[]; invoices: InvoiceDto[]; creditNotes: CreditNoteDto[];
  clients: ClientDto[]; quotes: QuoteDocumentDto[]; catalog: VisitorCatalogDto | null;
}): { headers: string[]; rows: ExportCell[][] } {
  switch (kind) {
    case 'orders': return { headers: ['Bon GTV', 'Référence client', 'Client', 'Devis', 'Montant TTC', 'Statut', 'Créé le'], rows: data.orders.map((x) => [x.order_number, x.client_order_number, x.company_name, x.quote_number, x.amount_ttc, x.status, x.created_at]) };
    case 'invoices': return { headers: ['Facture', 'Client', 'Devis', 'Montant TTC', 'Payé', 'Solde', 'Statut'], rows: data.invoices.map((x) => [x.invoice_number, x.company_name, x.quote_number, x.amount_ttc, x.paid_amount, x.balance, x.status]) };
    case 'creditNotes': return { headers: ['Avoir', 'Client', 'Facture', 'Montant HT', 'TVA', 'CSS', 'Montant TTC', 'Statut', 'Motif'], rows: data.creditNotes.map((x) => [x.credit_note_number, x.company_name, x.invoice_number, x.amount_ht, `${x.tva_rate}% · ${x.amount_tva}`, `${x.css_rate}% · ${x.amount_css}`, x.amount_ttc, x.status, x.reason]) };
    case 'clients': return { headers: ['Client', 'Secteur', 'Contact principal', 'E-mail'], rows: data.clients.map((x) => [x.name, x.sector, x.contactName, x.email]) };
    case 'quotes': return { headers: ['Devis', 'Référence demande', 'Client', 'Montant HT', 'Montant TTC', 'Statut', 'Validité', 'Créé le'], rows: data.quotes.map((x) => [`${x.number ?? 'Devis'} · V${x.version}`, x.reference, x.companyName, x.totalHT, x.totalTTC, x.status, x.validUntil, x.createdAt]) };
    case 'catalogues': return { headers: ['Format', 'Catégorie', 'Canal', 'Tranche', 'Prix brut', 'Remise max'], rows: (data.catalog?.lines ?? []).map((x) => [x.formatLabel, x.category, x.channel, x.daypart, x.grossPrice, x.discountMaxPct]) };
  }
}

function money(value: number, currency = 'XAF') {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value)} ${currency}`;
}
function date(value: string) { return new Date(value).toLocaleDateString('fr-FR'); }
function fileName(kind: BusinessRecordKind) { return TITLES[kind].toLocaleLowerCase('fr').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, 'gtv'); }
