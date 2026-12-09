import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { AppShell } from '../../components/ui/AppShell';
import { useAuthStore } from '../../store/authStore';
import { downloadProtectedPdf } from '../../services/api';
import {
  SALES_DOCUMENT_LABELS, SALES_PAYMENT_METHODS, SALES_STATUS_LABELS,
  salesApi, type SalesCatalogueItemDto, type SalesClientDto, type SalesDocumentDto,
  type SalesDocumentInput, type SalesDocumentType, type SalesPaymentDto, type SalesSettingsDto,
} from '../../services/salesApi';
import {
  SalesEmpty, SalesNotice, SalesStatusBadge, SalesTabs, salesDate, salesMoney,
} from './salesUi';

interface DraftLine {
  key: string;
  catalogueItemId: string;
  description: string;
  quantity: string;
  unit: string;
  unitPrice: string;
  discountPct: string;
}

interface FormState {
  clientId: string;
  contactId: string;
  documentDate: string;
  dueDate: string;
  subject: string;
  periodStart: string;
  periodEnd: string;
  externalReference: string;
  globalDiscountPct: string;
  commissionPct: string;
  applyTva: boolean;
  tvaRate: string;
  applyCss: boolean;
  cssRate: string;
  terms: string;
  notes: string;
  lines: DraftLine[];
}

const TYPES: SalesDocumentType[] = ['DEVIS', 'BON_COMMANDE', 'FACTURE', 'AVOIR'];
const CONVERSIONS: Record<SalesDocumentType, Array<{ target: SalesDocumentType; label: string }>> = {
  DEVIS: [
    { target: 'BON_COMMANDE', label: 'Transformer en commande' },
    { target: 'FACTURE', label: 'Facturer le devis' },
  ],
  BON_COMMANDE: [{ target: 'FACTURE', label: 'Transformer en facture' }],
  FACTURE: [{ target: 'AVOIR', label: 'Créer un avoir' }],
  AVOIR: [],
};

const EVENT_LABELS: Record<string, string> = {
  CREATED: 'Document créé', UPDATED: 'Document modifié', VALIDATED: 'Document validé',
  SENT: 'Document envoyé', ACCEPTED: 'Devis accepté', REFUSED: 'Devis refusé',
  RECEIVED: 'Document reçu', CONVERTED: 'Document converti', DUPLICATED: 'Document dupliqué',
  PAYMENT_ADDED: 'Encaissement enregistré', PAYMENT_REMOVED: 'Encaissement supprimé',
  CANCELLED: 'Document annulé', DELETED: 'Document supprimé',
};

const round2 = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
const toNumber = (value: string | number) => {
  const parsed = typeof value === 'number' ? value : Number(String(value).replace(',', '.'));
  return Number.isFinite(parsed) ? parsed : 0;
};
const localToday = () => {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
};
const addDays = (date: string, days: number) => {
  const parsed = new Date(`${date.slice(0, 10)}T12:00:00`);
  parsed.setDate(parsed.getDate() + days);
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
};
const lineKey = () => `${Date.now()}-${Math.random().toString(16).slice(2)}`;

function emptyLine(): DraftLine {
  return { key: lineKey(), catalogueItemId: '', description: '', quantity: '1', unit: '', unitPrice: '0', discountPct: '0' };
}

function computeTotals(form: FormState) {
  const lineTotals = form.lines.map((line) =>
    round2(toNumber(line.quantity) * toNumber(line.unitPrice) * (1 - toNumber(line.discountPct) / 100))
  );
  const totalGross = round2(lineTotals.reduce((sum, value) => sum + value, 0));
  const totalDiscount = round2((totalGross * toNumber(form.globalDiscountPct)) / 100);
  const net = round2(totalGross - totalDiscount);
  const totalCommission = round2((net * toNumber(form.commissionPct)) / 100);
  const totalHt = round2(net - totalCommission);
  const totalTva = form.applyTva ? round2((totalHt * toNumber(form.tvaRate)) / 100) : 0;
  const totalCss = form.applyCss ? round2((totalHt * toNumber(form.cssRate)) / 100) : 0;
  return {
    lineTotals, totalGross, totalDiscount, totalCommission, totalHt, totalTva, totalCss,
    totalTtc: round2(totalHt + totalTva + totalCss),
  };
}

function formFromDocument(document: SalesDocumentDto): FormState {
  return {
    clientId: document.clientId,
    contactId: document.contactId ?? '',
    documentDate: document.documentDate,
    dueDate: document.dueDate ?? '',
    subject: document.subject ?? '',
    periodStart: document.periodStart ?? '',
    periodEnd: document.periodEnd ?? '',
    externalReference: document.externalReference ?? '',
    globalDiscountPct: String(document.globalDiscountPct),
    commissionPct: String(document.commissionPct),
    applyTva: document.applyTva,
    tvaRate: String(document.tvaRate),
    applyCss: document.applyCss,
    cssRate: String(document.cssRate),
    terms: document.terms ?? '',
    notes: document.notes ?? '',
    lines: document.lines.length
      ? document.lines.map((line) => ({
          key: line.id,
          catalogueItemId: line.catalogueItemId ?? '',
          description: line.description,
          quantity: String(line.quantity),
          unit: line.unit ?? '',
          unitPrice: String(line.unitPrice),
          discountPct: String(line.discountPct),
        }))
      : [emptyLine()],
  };
}

function defaultForm(type: SalesDocumentType, settings: SalesSettingsDto): FormState {
  const today = localToday();
  const dueDate = type === 'DEVIS' ? addDays(today, settings.quoteValidityDays)
    : type === 'FACTURE' ? addDays(today, settings.invoiceDueDays) : '';
  return {
    clientId: '', contactId: '', documentDate: today, dueDate,
    subject: '', periodStart: '', periodEnd: '', externalReference: '',
    globalDiscountPct: '0', commissionPct: '0',
    applyTva: true, tvaRate: String(settings.defaultTvaRate),
    applyCss: true, cssRate: String(settings.defaultCssRate),
    terms: settings.terms, notes: '', lines: [emptyLine()],
  };
}

export function SalesDocumentEditorPage() {
  const { id, type: typeParam } = useParams<{ id?: string; type?: string }>();
  const [searchParams] = useSearchParams();
  const requestRef = searchParams.get('requestRef');
  const navigate = useNavigate();
  const role = useAuthStore((state) => state.user?.role);
  const isNew = !id;
  const newType: SalesDocumentType = TYPES.includes(typeParam as SalesDocumentType) ? typeParam as SalesDocumentType : 'DEVIS';

  const [document, setDocument] = useState<SalesDocumentDto | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [parentId, setParentId] = useState<string | null>(null);
  const [clients, setClients] = useState<SalesClientDto[]>([]);
  const [catalogue, setCatalogue] = useState<SalesCatalogueItemDto[]>([]);
  const [settings, setSettings] = useState<SalesSettingsDto | null>(null);
  const [invoices, setInvoices] = useState<SalesDocumentDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showPayment, setShowPayment] = useState(false);
  const [paymentForm, setPaymentForm] = useState({ paymentDate: localToday(), amount: '', method: 'VIREMENT', reference: '', notes: '' });

  const docType = document?.documentType ?? newType;
  const locked = Boolean(document && document.status !== 'BROUILLON');
  const readOnly = role === 'VIEWER' || locked || !form;

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [clientsResponse, catalogueResponse, settingsResponse] = await Promise.all([
        salesApi.clients.list({ includeArchived: true }),
        salesApi.catalogue.list({ includeInactive: true }),
        salesApi.settings.get(),
      ]);
      setClients(clientsResponse.data);
      setCatalogue(catalogueResponse.data);
      setSettings(settingsResponse.data);

      const loadCreditableInvoices = async () => {
        const invoiceList = (await salesApi.documents.list('FACTURE')).data;
        const eligible = invoiceList.items
          .filter((invoice) => invoice.displayStatus !== 'ANNULE' && invoice.displayStatus !== 'BROUILLON')
          .filter((invoice) => invoice.totalTtc - invoice.creditedAmount > 0.01)
          .slice(0, 40);
        const details = await Promise.all(
          eligible.map((invoice) => salesApi.documents.get(invoice.id).then((response) => response.data).catch(() => null))
        );
        setInvoices(details.filter((value): value is SalesDocumentDto => Boolean(value)));
      };

      if (id) {
        const loaded = (await salesApi.documents.get(id)).data;
        setDocument(loaded);
        setForm(formFromDocument(loaded));
        setParentId(loaded.parentId);
        if (loaded.documentType === 'AVOIR' && !loaded.parentId) {
          await loadCreditableInvoices();
        }
      } else {
        setDocument(null);
        let initialForm = defaultForm(newType, settingsResponse.data);
        if (newType === 'DEVIS' && requestRef) {
          try {
            const prefill = (await salesApi.documents.quoteRequestPrefill(requestRef)).data;
            initialForm = {
              ...initialForm,
              clientId: prefill.clientId,
              contactId: prefill.contactId ?? '',
              subject: prefill.subject,
              periodStart: prefill.periodStart ?? '',
              periodEnd: prefill.periodEnd ?? '',
              externalReference: prefill.externalReference,
              lines: prefill.lines.map((line) => ({
                key: lineKey(),
                catalogueItemId: line.catalogueItemId ?? '',
                description: line.description,
                quantity: String(line.quantity),
                unit: line.unit ?? '',
                unitPrice: String(line.unitPrice),
                discountPct: String(line.discountPct),
              })),
            };
            const refreshedClients = (await salesApi.clients.list({ includeArchived: true })).data;
            setClients(refreshedClients);
            setNotice(`Demande ${prefill.reference} préchargée : vérifiez les lignes puis enregistrez.`);
          } catch (prefillError) {
            setError(prefillError instanceof Error ? prefillError.message : 'Impossible de précharger la demande client.');
          }
        }
        setForm(initialForm);
        setParentId(null);
        if (newType === 'AVOIR') {
          await loadCreditableInvoices();
        } else {
          setInvoices([]);
        }
      }
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger le document.');
    } finally {
      setLoading(false);
    }
  }, [id, newType, requestRef]);

  useEffect(() => { void load(); }, [load]);

  const totals = useMemo(() => form ? computeTotals(form) : null, [form]);
  const selectedClient = clients.find((client) => client.id === form?.clientId) ?? null;
  const availableConversions = document
    ? CONVERSIONS[docType].filter((conversion) => {
        if (docType === 'DEVIS') return ['ENVOYE', 'ACCEPTE'].includes(document.status);
        if (docType === 'BON_COMMANDE') return ['VALIDE', 'RECU'].includes(document.status);
        return docType === 'FACTURE' && document.status === 'VALIDE' && (document.totalTtc - document.creditedAmount > 0.01);
      })
    : [];
  const hasActiveChildren = Boolean(document?.children.some((child) => child.status !== 'ANNULE'));

  const setField = <K extends keyof FormState>(field: K, value: FormState[K]) => {
    setForm((current) => current ? { ...current, [field]: value } : current);
  };

  const updateLine = (key: string, patch: Partial<DraftLine>) => {
    setForm((current) => current ? {
      ...current,
      lines: current.lines.map((line) => line.key === key ? { ...line, ...patch } : line),
    } : current);
  };

  const selectCatalogue = (line: DraftLine, itemId: string) => {
    const item = catalogue.find((value) => value.id === itemId);
    if (!item) {
      updateLine(line.key, { catalogueItemId: itemId });
      return;
    }
    updateLine(line.key, {
      catalogueItemId: item.id,
      description: item.description ? `${item.name}\n${item.description}` : item.name,
      unit: item.unit,
      unitPrice: String(item.unitPrice),
    });
  };

  const selectClient = (clientId: string) => {
    const client = clients.find((value) => value.id === clientId);
    setForm((current) => current ? {
      ...current,
      clientId,
      contactId: client?.contactId ?? '',
    } : current);
  };

  const buildPayload = (): SalesDocumentInput => {
    if (!form) throw new Error('Formulaire indisponible.');
    if (!form.clientId) throw new Error('Sélectionnez un client.');
    const lines = form.lines
      .filter((line) => line.description.trim() || toNumber(line.unitPrice) > 0)
      .map((line) => ({
        catalogueItemId: line.catalogueItemId || null,
        description: line.description.trim() || 'Prestation',
        quantity: toNumber(line.quantity),
        unit: line.unit.trim() || null,
        unitPrice: toNumber(line.unitPrice),
        discountPct: toNumber(line.discountPct),
      }));
    if (!lines.length) throw new Error('Ajoutez au moins une ligne.');
    return {
      type: docType,
      clientId: form.clientId,
      contactId: form.contactId || null,
      parentId: parentId || document?.parentId || null,
      documentDate: form.documentDate,
      dueDate: form.dueDate || null,
      subject: form.subject.trim() || null,
      periodStart: form.periodStart || null,
      periodEnd: form.periodEnd || null,
      externalReference: form.externalReference.trim() || null,
      globalDiscountPct: toNumber(form.globalDiscountPct),
      commissionPct: toNumber(form.commissionPct),
      applyTva: form.applyTva,
      tvaRate: toNumber(form.tvaRate),
      applyCss: form.applyCss,
      cssRate: toNumber(form.cssRate),
      terms: form.terms.trim() || null,
      notes: form.notes.trim() || null,
      lines,
    };
  };

  const save = async (options: { quiet?: boolean } = {}): Promise<SalesDocumentDto | null> => {
    setBusy(true);
    setError(null);
    if (!options.quiet) setNotice(null);
    try {
      const payload = buildPayload();
      if (document) {
        const updated = (await salesApi.documents.update(document.id, payload)).data;
        setDocument(updated);
        setForm(formFromDocument(updated));
        if (!options.quiet) setNotice('Brouillon enregistré.');
        return updated;
      }
      const created = (await salesApi.documents.create(payload)).data;
      setNotice('Brouillon créé.');
      navigate(`/ventes/documents/${created.id}`, { replace: true });
      return created;
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'Enregistrement impossible.');
      return null;
    } finally {
      setBusy(false);
    }
  };

  const validate = async () => {
    if (!window.confirm(`Valider ce ${SALES_DOCUMENT_LABELS[docType].toLowerCase()} ? Un numéro définitif sera attribué et le document ne sera plus modifiable.`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const current = locked ? document : await save({ quiet: true });
      if (!current) return;
      setBusy(true);
      const validated = (await salesApi.documents.validate(current.id)).data;
      setDocument(validated);
      setForm(formFromDocument(validated));
      setNotice(`Document validé : ${validated.number}.`);
    } catch (validateError) {
      setError(validateError instanceof Error ? validateError.message : 'Validation impossible.');
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (status: 'ACCEPTE' | 'REFUSE' | 'RECU' | 'ANNULE') => {
    if (!document) return;
    const labels: Record<string, string> = { ACCEPTE: 'accepter', REFUSE: 'refuser', RECU: 'marquer comme reçu', ANNULE: 'annuler' };
    if (!window.confirm(`Confirmer : ${labels[status]} ce document ?`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = (await salesApi.documents.setStatus(document.id, status)).data;
      setDocument(updated);
      setNotice('Statut mis à jour.');
    } catch (statusError) {
      setError(statusError instanceof Error ? statusError.message : 'Changement de statut impossible.');
    } finally {
      setBusy(false);
    }
  };

  const duplicate = async () => {
    if (!document) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const copy = (await salesApi.documents.duplicate(document.id)).data;
      navigate(`/ventes/documents/${copy.id}`);
    } catch (duplicateError) {
      setError(duplicateError instanceof Error ? duplicateError.message : 'Duplication impossible.');
      setBusy(false);
    }
  };

  const convert = async (target: SalesDocumentType) => {
    if (!document) return;
    if (!window.confirm(`Créer un brouillon de ${SALES_DOCUMENT_LABELS[target].toLowerCase()} à partir de ce document ?`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = (await salesApi.documents.convert(document.id, target)).data;
      navigate(`/ventes/documents/${created.id}`);
    } catch (convertError) {
      setError(convertError instanceof Error ? convertError.message : 'Conversion impossible.');
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!document || !window.confirm('Supprimer définitivement ce brouillon et ses lignes ?')) return;
    setBusy(true);
    setError(null);
    try {
      await salesApi.documents.remove(document.id);
      navigate(`/ventes/${document.documentType === 'BON_COMMANDE' ? 'commandes' : document.documentType === 'FACTURE' ? 'factures' : document.documentType === 'AVOIR' ? 'avoirs' : 'devis'}`);
    } catch (removeError) {
      setError(removeError instanceof Error ? removeError.message : 'Suppression impossible.');
      setBusy(false);
    }
  };

  const downloadPdf = async () => {
    if (!document) return;
    setError(null);
    try {
      await downloadProtectedPdf(`/sales/documents/${document.id}/pdf`, `${document.number ?? 'brouillon'}.pdf`);
    } catch (downloadError) {
      setError(downloadError instanceof Error ? downloadError.message : 'Téléchargement impossible.');
    }
  };

  const addPayment = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!document) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = (await salesApi.documents.addPayment(document.id, {
        paymentDate: paymentForm.paymentDate,
        amount: toNumber(paymentForm.amount),
        method: paymentForm.method as typeof SALES_PAYMENT_METHODS[number]['value'],
        reference: paymentForm.reference.trim() || null,
        notes: paymentForm.notes.trim() || null,
      })).data;
      setDocument(updated);
      setShowPayment(false);
      setPaymentForm({ paymentDate: localToday(), amount: '', method: 'VIREMENT', reference: '', notes: '' });
      setNotice('Encaissement enregistré.');
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : 'Encaissement impossible.');
    } finally {
      setBusy(false);
    }
  };

  const removePayment = async (payment: SalesPaymentDto) => {
    const targetId = document?.id;
    if (!targetId) return;
    if (!window.confirm(`Supprimer l’encaissement de ${salesMoney(payment.amount)} ? Le montant redeviendra dû.`)) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await salesApi.documents.deletePayment(payment.id);
      const refreshed = (await salesApi.documents.get(targetId)).data;
      setDocument(refreshed);
      setNotice('Encaissement supprimé.');
    } catch (paymentError) {
      setError(paymentError instanceof Error ? paymentError.message : 'Suppression impossible.');
    } finally {
      setBusy(false);
    }
  };

  const selectInvoiceForCredit = async (invoiceId: string) => {
    setParentId(invoiceId || null);
    if (!invoiceId) return;
    setBusy(true);
    setError(null);
    try {
      const invoice = (await salesApi.documents.get(invoiceId)).data;
      setForm((current) => current ? {
        ...current,
        clientId: invoice.clientId,
        contactId: invoice.contactId ?? '',
        subject: `Avoir sur facture ${invoice.number ?? ''}${invoice.subject ? ` — ${invoice.subject}` : ''}`,
        globalDiscountPct: String(invoice.globalDiscountPct),
        commissionPct: String(invoice.commissionPct),
        applyTva: invoice.applyTva,
        tvaRate: String(invoice.tvaRate),
        applyCss: invoice.applyCss,
        cssRate: String(invoice.cssRate),
        terms: '',
        lines: invoice.lines.map((line) => ({
          key: lineKey(),
          catalogueItemId: line.catalogueItemId ?? '',
          description: line.description,
          quantity: String(line.quantity),
          unit: line.unit ?? '',
          unitPrice: String(line.unitPrice),
          discountPct: String(line.discountPct),
        })),
      } : current);
      setNotice(`Facture ${invoice.number} chargée : vérifiez les lignes avant validation de l’avoir.`);
    } catch (invoiceError) {
      setError(invoiceError instanceof Error ? invoiceError.message : 'Chargement de la facture impossible.');
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <AppShell eyebrow="Ventes" title="Document commercial">
        <main className="mx-auto max-w-7xl px-4 py-10 text-center text-sm text-slate-400">Chargement du document…</main>
      </AppShell>
    );
  }

  if (!form || !settings) {
    return (
      <AppShell eyebrow="Ventes" title="Document commercial">
        <main className="mx-auto max-w-3xl space-y-4 px-4 py-10">
          <SalesNotice error={error ?? 'Document introuvable.'} />
          <Link to="/ventes" className="text-sm font-bold text-[#0055B8]">Retour au tableau de bord</Link>
        </main>
      </AppShell>
    );
  }

  const title = document?.number
    ? `${document.number}${document.subject ? ` — ${document.subject}` : ''}`
    : `${isNew ? 'Nouveau' : 'Brouillon'} ${SALES_DOCUMENT_LABELS[docType].toLowerCase()}`;

  return (
    <AppShell eyebrow="Ventes" title={title}>
      <SalesTabs />
      <main className="mx-auto max-w-7xl space-y-5 px-4 py-6 sm:px-5 lg:px-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/ventes/${docType === 'BON_COMMANDE' ? 'commandes' : docType === 'FACTURE' ? 'factures' : docType === 'AVOIR' ? 'avoirs' : 'devis'}`} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600">← Retour</Link>
            <SalesStatusBadge status={document?.displayStatus ?? 'BROUILLON'} label={SALES_STATUS_LABELS[document?.displayStatus ?? 'BROUILLON'] ?? 'Brouillon'} />
            <span className="text-xs text-slate-400">{SALES_DOCUMENT_LABELS[docType]}{document ? ` · créé le ${salesDate(document.createdAt)}` : ''}</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {document && (
              <button type="button" onClick={() => void downloadPdf()} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Télécharger le PDF</button>
            )}
            {!readOnly && (
              <button type="button" onClick={() => void save()} disabled={busy} className="rounded-lg border border-[#0055B8] px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">
                {busy ? 'Enregistrement…' : 'Enregistrer le brouillon'}
              </button>
            )}
            {!locked && !readOnly && (
              <button type="button" onClick={() => void validate()} disabled={busy} className="rounded-lg bg-[#009A44] px-4 py-2 text-xs font-bold text-white disabled:opacity-50">Valider et numéroter</button>
            )}
          </div>
        </div>

        <SalesNotice error={error} notice={notice} />

        {locked && (
          <p className="rounded-lg bg-blue-50 p-3 text-sm text-[#0055B8]">
            Ce document est validé : les montants et lignes sont figés. Pour corriger une facture, créez un avoir depuis ce document.
          </p>
        )}

        <section className="surface-card p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-bold text-slate-900">Informations du document</h2>
            <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">{SALES_DOCUMENT_LABELS[docType]}</span>
          </div>

          {docType === 'AVOIR' && !locked && !parentId && (
            <label className="mt-4 block text-xs font-semibold text-slate-600">Facture d’origine
              <select value={parentId ?? ''} onChange={(event) => void selectInvoiceForCredit(event.target.value)} className="form-control mt-2" disabled={busy}>
                <option value="">Sélectionner une facture validée</option>
                {invoices.map((invoice) => (
                  <option key={invoice.id} value={invoice.id}>
                    {invoice.number} · {invoice.clientName} · créditable {salesMoney(Math.max(0, invoice.totalTtc - invoice.creditedAmount))}
                  </option>
                ))}
              </select>
            </label>
          )}

          {document?.parent && (
            <p className="mt-3 text-xs text-slate-500">
              Document d’origine : <Link to={`/ventes/documents/${document.parent.id}`} className="font-bold text-[#0055B8] hover:underline">{SALES_DOCUMENT_LABELS[document.parent.documentType]} {document.parent.number ?? '(brouillon)'}</Link>
            </p>
          )}

          <div className="mt-5 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            <label className="text-xs font-semibold text-slate-600">Client *
              <select required value={form.clientId} onChange={(event) => selectClient(event.target.value)} className="form-control mt-2" disabled={readOnly}>
                <option value="">Sélectionner un client</option>
                {clients
                  .filter((client) => !client.archivedAt || client.id === form.clientId)
                  .map((client) => (
                  <option key={client.id} value={client.id}>
                    {client.companyName}{client.code ? ` · ${client.code}` : ''}{client.archivedAt ? ' (archivé)' : ''}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-xs font-semibold text-slate-600">Contact destinataire
              <input readOnly value={selectedClient?.contactName ?? ''} className="form-control mt-2 bg-slate-50" placeholder="Contact principal du client" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Référence client
              <input maxLength={100} value={form.externalReference} onChange={(event) => setField('externalReference', event.target.value)} className="form-control mt-2" disabled={readOnly} />
            </label>
            <label className="text-xs font-semibold text-slate-600">Date du document *
              <input required type="date" value={form.documentDate} onChange={(event) => setField('documentDate', event.target.value)} className="form-control mt-2" disabled={readOnly} />
            </label>
            <label className="text-xs font-semibold text-slate-600">{docType === 'DEVIS' ? 'Valable jusqu’au' : 'Échéance'}
              <input type="date" value={form.dueDate} onChange={(event) => setField('dueDate', event.target.value)} className="form-control mt-2" disabled={readOnly} />
            </label>
            <label className="text-xs font-semibold text-slate-600">Objet
              <input maxLength={255} value={form.subject} onChange={(event) => setField('subject', event.target.value)} className="form-control mt-2" disabled={readOnly} placeholder="Campagne, événement, parrainage…" />
            </label>
            <label className="text-xs font-semibold text-slate-600">Début de période
              <input type="date" value={form.periodStart} onChange={(event) => setField('periodStart', event.target.value)} className="form-control mt-2" disabled={readOnly} />
            </label>
            <label className="text-xs font-semibold text-slate-600">Fin de période
              <input type="date" value={form.periodEnd} onChange={(event) => setField('periodEnd', event.target.value)} className="form-control mt-2" disabled={readOnly} />
            </label>
          </div>
        </section>

        <section className="surface-card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-5 py-4">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Lignes du document</h2>
              <p className="text-xs text-slate-400">Le total de ligne est calculé automatiquement (quantité × prix − remise).</p>
            </div>
            {!readOnly && (
              <button type="button" onClick={() => setForm((current) => current ? { ...current, lines: [...current.lines, emptyLine()] } : current)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8]">+ Ajouter une ligne</button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full min-w-[1050px] text-left text-sm">
              <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-400">
                <tr>
                  <th className="w-52 px-3 py-3 font-bold">Prestation</th>
                  <th className="px-3 py-3 font-bold">Désignation</th>
                  <th className="w-24 px-3 py-3 font-bold">Qté</th>
                  <th className="w-28 px-3 py-3 font-bold">Unité</th>
                  <th className="w-36 px-3 py-3 font-bold">P.U. HT</th>
                  <th className="w-24 px-3 py-3 font-bold">Remise</th>
                  <th className="w-32 px-3 py-3 text-right font-bold">Total HT</th>
                  {!readOnly && <th className="w-12 px-3 py-3" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {form.lines.map((line, index) => (
                  <tr key={line.key} className="align-top">
                    <td className="px-3 py-3">
                      <select value={line.catalogueItemId} onChange={(event) => selectCatalogue(line, event.target.value)} className="form-control !min-h-[38px] !py-1.5 text-xs" disabled={readOnly}>
                        <option value="">Libre</option>
                        {catalogue.map((item) => <option key={item.id} value={item.id}>{item.code ? `${item.code} · ` : ''}{item.name}</option>)}
                      </select>
                    </td>
                    <td className="px-3 py-3">
                      <textarea rows={2} value={line.description} onChange={(event) => updateLine(line.key, { description: event.target.value })} className="form-control !min-h-[38px] !py-1.5 text-xs" placeholder={`Ligne ${index + 1}`} disabled={readOnly} />
                    </td>
                    <td className="px-3 py-3">
                      <input type="number" min={0.001} step="0.001" value={line.quantity} onChange={(event) => updateLine(line.key, { quantity: event.target.value })} className="form-control !min-h-[38px] !py-1.5 text-right text-xs" disabled={readOnly} />
                    </td>
                    <td className="px-3 py-3">
                      <input value={line.unit} onChange={(event) => updateLine(line.key, { unit: event.target.value })} className="form-control !min-h-[38px] !py-1.5 text-xs" placeholder="passage" disabled={readOnly} />
                    </td>
                    <td className="px-3 py-3">
                      <input type="number" min={0} step="0.01" value={line.unitPrice} onChange={(event) => updateLine(line.key, { unitPrice: event.target.value })} className="form-control !min-h-[38px] !py-1.5 text-right text-xs" disabled={readOnly} />
                    </td>
                    <td className="px-3 py-3">
                      <input type="number" min={0} max={100} step="0.01" value={line.discountPct} onChange={(event) => updateLine(line.key, { discountPct: event.target.value })} className="form-control !min-h-[38px] !py-1.5 text-right text-xs" disabled={readOnly} />
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right text-sm font-semibold text-slate-800">{salesMoney(totals?.lineTotals[index] ?? 0)}</td>
                    {!readOnly && (
                      <td className="px-3 py-3 text-right">
                        <button type="button" onClick={() => setForm((current) => current ? { ...current, lines: current.lines.length > 1 ? current.lines.filter((value) => value.key !== line.key) : current.lines } : current)} className="rounded-lg px-2 py-1 text-xs font-bold text-red-500 hover:bg-red-50" aria-label={`Supprimer la ligne ${index + 1}`}>✕</button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="space-y-4">
            <section className="surface-card p-5">
              <h2 className="text-base font-bold text-slate-900">Conditions et notes</h2>
              <label className="mt-4 block text-xs font-semibold text-slate-600">Conditions de règlement
                <textarea rows={3} maxLength={4000} value={form.terms} onChange={(event) => setField('terms', event.target.value)} className="form-control mt-2" disabled={readOnly} />
              </label>
              <label className="mt-4 block text-xs font-semibold text-slate-600">Note interne
                <textarea rows={2} maxLength={4000} value={form.notes} onChange={(event) => setField('notes', event.target.value)} className="form-control mt-2" disabled={readOnly} placeholder="Visible uniquement par l’équipe commerciale" />
              </label>
            </section>

            {document && (
              <section className="surface-card p-5">
                <h2 className="text-base font-bold text-slate-900">Documents liés</h2>
                {!document.parent && document.children.length === 0 ? (
                  <div className="mt-4"><SalesEmpty>Aucun document lié.</SalesEmpty></div>
                ) : (
                  <ul className="mt-4 space-y-2 text-sm">
                    {document.parent && (
                      <li className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-400">Origine</span>
                        <Link to={`/ventes/documents/${document.parent.id}`} className="flex-1 font-semibold text-[#0055B8] hover:underline">{SALES_DOCUMENT_LABELS[document.parent.documentType]} {document.parent.number ?? '(brouillon)'}</Link>
                        <span className="font-semibold text-slate-700">{salesMoney(document.parent.totalTtc)}</span>
                      </li>
                    )}
                    {document.children.map((child) => (
                      <li key={child.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <span className="text-xs font-bold uppercase tracking-wide text-slate-400">Créé ensuite</span>
                        <Link to={`/ventes/documents/${child.id}`} className="flex-1 font-semibold text-[#0055B8] hover:underline">{SALES_DOCUMENT_LABELS[child.documentType]} {child.number ?? '(brouillon)'}</Link>
                        <SalesStatusBadge status={child.displayStatus} label={SALES_STATUS_LABELS[child.displayStatus] ?? child.displayStatus} />
                        <span className="font-semibold text-slate-700">{salesMoney(child.totalTtc)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}

            {document && (
              <section className="surface-card p-5">
                <h2 className="text-base font-bold text-slate-900">Historique</h2>
                <ol className="mt-4 space-y-3">
                  {document.events.slice(0, 10).map((event) => (
                    <li key={event.id} className="flex gap-3 text-sm">
                      <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#0055B8]" aria-hidden="true" />
                      <div>
                        <p className="font-semibold text-slate-700">{EVENT_LABELS[event.eventType] ?? event.eventType}</p>
                        <p className="text-xs text-slate-400">{salesDate(event.createdAt)}{event.actorName ? ` · ${event.actorName}` : ''}</p>
                      </div>
                    </li>
                  ))}
                </ol>
              </section>
            )}
          </div>

          <aside className="space-y-4">
            <section className="surface-card p-5">
              <h2 className="text-base font-bold text-slate-900">Récapitulatif</h2>
              <div className="mt-3 space-y-2 text-sm">
                {(totals?.totalDiscount ?? 0) > 0 && (
                  <>
                    <div className="flex justify-between text-slate-500"><span>Total brut</span><span>{salesMoney(totals?.totalGross ?? 0)}</span></div>
                    <div className="flex justify-between text-slate-500"><span>Remise globale</span><span>− {salesMoney(totals?.totalDiscount ?? 0)}</span></div>
                  </>
                )}
                {(totals?.totalCommission ?? 0) > 0 && (
                  <div className="flex justify-between text-slate-500"><span>Commission d’agence</span><span>− {salesMoney(totals?.totalCommission ?? 0)}</span></div>
                )}
                <div className="flex justify-between font-semibold text-slate-700"><span>Total HT</span><span>{salesMoney(totals?.totalHt ?? 0)}</span></div>
                {form.applyTva && <div className="flex justify-between text-slate-500"><span>TVA {toNumber(form.tvaRate)} %</span><span>{salesMoney(totals?.totalTva ?? 0)}</span></div>}
                {form.applyCss && <div className="flex justify-between text-slate-500"><span>CSS {toNumber(form.cssRate)} %</span><span>{salesMoney(totals?.totalCss ?? 0)}</span></div>}
                <div className="flex justify-between border-t border-slate-100 pt-2 text-base font-bold text-[#0055B8]"><span>Total TTC</span><span>{salesMoney(totals?.totalTtc ?? 0)}</span></div>
              </div>

              {!readOnly && (
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-xs font-semibold text-slate-600">Remise globale %
                      <input type="number" min={0} max={100} step="0.01" value={form.globalDiscountPct} onChange={(event) => setField('globalDiscountPct', event.target.value)} className="form-control mt-1 !min-h-[36px] text-right" />
                    </label>
                    <label className="text-xs font-semibold text-slate-600">Commission %
                      <input type="number" min={0} max={100} step="0.01" value={form.commissionPct} onChange={(event) => setField('commissionPct', event.target.value)} className="form-control mt-1 !min-h-[36px] text-right" />
                    </label>
                  </div>
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                    <span className="flex items-center gap-2"><input type="checkbox" checked={form.applyTva} onChange={(event) => setField('applyTva', event.target.checked)} className="h-4 w-4 rounded border-slate-300" /> TVA</span>
                    <input type="number" min={0} max={100} step="0.01" value={form.tvaRate} onChange={(event) => setField('tvaRate', event.target.value)} className="form-control !min-h-[34px] w-20 text-right" disabled={!form.applyTva} />
                  </label>
                  <label className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-600">
                    <span className="flex items-center gap-2"><input type="checkbox" checked={form.applyCss} onChange={(event) => setField('applyCss', event.target.checked)} className="h-4 w-4 rounded border-slate-300" /> CSS</span>
                    <input type="number" min={0} max={100} step="0.01" value={form.cssRate} onChange={(event) => setField('cssRate', event.target.value)} className="form-control !min-h-[34px] w-20 text-right" disabled={!form.applyCss} />
                  </label>
                </div>
              )}

              {document && document.documentType === 'FACTURE' && document.status === 'VALIDE' && (
                <div className="mt-4 space-y-2 border-t border-slate-100 pt-4 text-sm">
                  <div className="flex justify-between text-slate-500"><span>Encaissé</span><span>{salesMoney(document.paidAmount)}</span></div>
                  <div className="flex justify-between text-slate-500"><span>Avoirs</span><span>{salesMoney(document.creditedAmount)}</span></div>
                  <div className="flex justify-between font-bold text-amber-600"><span>Reste dû</span><span>{salesMoney(document.balance)}</span></div>
                </div>
              )}
            </section>

            {!readOnly && (
              <section className="surface-card p-5">
                <h2 className="text-base font-bold text-slate-900">Actions</h2>
                <div className="mt-3 grid gap-2">
                  {document && docType === 'DEVIS' && ['ENVOYE', 'ACCEPTE', 'REFUSE'].includes(document.status) && !hasActiveChildren && (
                    <div className="grid grid-cols-2 gap-2">
                      {document.status !== 'ACCEPTE' && <button type="button" onClick={() => void changeStatus('ACCEPTE')} disabled={busy} className="rounded-lg bg-emerald-50 px-3 py-2 text-xs font-bold text-emerald-700 disabled:opacity-40">Marquer accepté</button>}
                      {document.status !== 'REFUSE' && <button type="button" onClick={() => void changeStatus('REFUSE')} disabled={busy} className="rounded-lg bg-red-50 px-3 py-2 text-xs font-bold text-red-600 disabled:opacity-40">Marquer refusé</button>}
                    </div>
                  )}
                  {document && docType === 'BON_COMMANDE' && document.status === 'VALIDE' && (
                    <button type="button" onClick={() => void changeStatus('RECU')} disabled={busy} className="rounded-lg bg-cyan-50 px-3 py-2 text-xs font-bold text-cyan-700 disabled:opacity-40">Marquer reçu</button>
                  )}
                  {document && availableConversions.map((conversion) => (
                    <button key={conversion.target} type="button" onClick={() => void convert(conversion.target)} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">{conversion.label}</button>
                  ))}
                  {document && docType !== 'AVOIR' && <button type="button" onClick={() => void duplicate()} disabled={busy} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-40">Dupliquer en brouillon</button>}
                  {document && (docType === 'DEVIS' || docType === 'BON_COMMANDE' || docType === 'FACTURE') && document.status !== 'ANNULE' && document.status !== 'BROUILLON' && !hasActiveChildren && document.paidAmount === 0 && (
                    <button type="button" onClick={() => void changeStatus('ANNULE')} disabled={busy} className="rounded-lg border border-red-100 px-3 py-2 text-xs font-bold text-red-500 disabled:opacity-40">Annuler le document</button>
                  )}
                  {document && document.status === 'BROUILLON' && (
                    <button type="button" onClick={() => void remove()} disabled={busy} className="rounded-lg border border-red-100 px-3 py-2 text-xs font-bold text-red-500 disabled:opacity-40">Supprimer le brouillon</button>
                  )}
                </div>
                {document && docType === 'AVOIR' && document.status === 'BROUILLON' && !document.parentId && (
                  <p className="mt-2 text-xs text-amber-600">Sélectionnez la facture d’origine en haut du formulaire avant de valider.</p>
                )}
              </section>
            )}

            {document && docType === 'FACTURE' && document.status === 'VALIDE' && (
              <section className="surface-card p-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-base font-bold text-slate-900">Encaissements</h2>
                  {!readOnly && document.balance > 0 && (
                    <button type="button" onClick={() => {
                      setShowPayment(true);
                      setPaymentForm({ paymentDate: localToday(), amount: String(document.balance), method: 'VIREMENT', reference: '', notes: '' });
                    }} className="rounded-lg bg-[#009A44] px-3 py-1.5 text-xs font-bold text-white">+ Encaisser</button>
                  )}
                </div>
                {document.payments.length === 0 ? (
                  <div className="mt-3"><SalesEmpty>Aucun encaissement.</SalesEmpty></div>
                ) : (
                  <ul className="mt-3 space-y-2 text-sm">
                    {document.payments.map((payment) => (
                      <li key={payment.id} className="flex flex-wrap items-center gap-2 rounded-lg bg-slate-50 px-3 py-2">
                        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700">{SALES_PAYMENT_METHODS.find((method) => method.value === payment.method)?.label ?? payment.method}</span>
                        <span className="flex-1 text-xs text-slate-500">{salesDate(payment.paymentDate)}{payment.reference ? ` · ${payment.reference}` : ''}</span>
                        <span className="font-bold text-slate-800">{salesMoney(payment.amount)}</span>
                        {!readOnly && <button type="button" onClick={() => void removePayment(payment)} disabled={busy} className="text-xs font-bold text-red-500">✕</button>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            )}
          </aside>
        </div>

        {showPayment && document && (
          <div className="fixed inset-0 z-50 grid place-items-center bg-slate-900/40 p-4" role="dialog" aria-modal="true" aria-label="Encaissement">
            <form onSubmit={(event) => void addPayment(event)} className="w-full max-w-md rounded-2xl bg-white p-5 shadow-2xl">
              <h2 className="text-lg font-bold text-slate-900">Encaissement — {document.number}</h2>
              <p className="mt-1 text-xs text-slate-500">Reste dû : {salesMoney(document.balance)}</p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="text-xs font-semibold text-slate-600">Date
                  <input required type="date" value={paymentForm.paymentDate} onChange={(event) => setPaymentForm((current) => ({ ...current, paymentDate: event.target.value }))} className="form-control mt-1" />
                </label>
                <label className="text-xs font-semibold text-slate-600">Montant (XAF)
                  <input required type="number" min={0.01} step="0.01" max={document.balance} value={paymentForm.amount} onChange={(event) => setPaymentForm((current) => ({ ...current, amount: event.target.value }))} className="form-control mt-1 text-right" />
                </label>
                <label className="text-xs font-semibold text-slate-600">Mode
                  <select value={paymentForm.method} onChange={(event) => setPaymentForm((current) => ({ ...current, method: event.target.value }))} className="form-control mt-1">
                    {SALES_PAYMENT_METHODS.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
                  </select>
                </label>
                <label className="text-xs font-semibold text-slate-600">Référence
                  <input maxLength={120} value={paymentForm.reference} onChange={(event) => setPaymentForm((current) => ({ ...current, reference: event.target.value }))} className="form-control mt-1" />
                </label>
                <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Note
                  <input maxLength={1000} value={paymentForm.notes} onChange={(event) => setPaymentForm((current) => ({ ...current, notes: event.target.value }))} className="form-control mt-1" />
                </label>
              </div>
              <div className="mt-4 flex gap-2">
                <button type="submit" disabled={busy} className="rounded-lg bg-[#009A44] px-4 py-2.5 text-sm font-bold text-white disabled:opacity-50">{busy ? 'Enregistrement…' : 'Enregistrer l’encaissement'}</button>
                <button type="button" onClick={() => setShowPayment(false)} className="rounded-lg border border-slate-200 px-4 py-2.5 text-sm font-bold text-slate-600">Annuler</button>
              </div>
            </form>
          </div>
        )}
      </main>
    </AppShell>
  );
}
