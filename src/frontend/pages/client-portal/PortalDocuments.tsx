import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  clientPortalApi,
  downloadProtectedPdf,
  type ClientPortalSalesDocumentDetailDto,
  type ClientPortalSalesDocumentDto,
  type ClientPortalDocumentType,
} from '../../services/api';
import {
  PortalDate,
  PortalEmpty,
  PortalMoney,
  PortalSourceBadge,
  PortalStatusBadge,
  portalDocumentLabel,
} from './portalUi';

const TYPE_DESCRIPTIONS: Record<ClientPortalDocumentType, string> = {
  DEVIS: 'Propositions commerciales reçues, en attente de votre réponse ou déjà traitées.',
  BON_COMMANDE: 'Bons de commande confirmés par GTV Media Sales.',
  FACTURE: 'Factures émises, encaissements enregistrés et soldes restant à régler.',
  AVOIR: 'Avoirs émis sur vos factures et imputations correspondantes.',
};

function pdfFileName(document: ClientPortalSalesDocumentDto): string {
  const base = document.number || `${document.documentType}-${document.id.slice(0, 8)}`;
  return `${base.replace(/[^A-Za-z0-9._-]+/g, '-')}.pdf`;
}

function isInvoice(document: ClientPortalSalesDocumentDto): boolean {
  return document.documentType === 'FACTURE';
}

function DocumentDetailPanel({
  detail,
  loading,
  error,
}: {
  detail: ClientPortalSalesDocumentDetailDto | null;
  loading: boolean;
  error: string | null;
}) {
  if (loading) {
    return <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">Chargement du détail…</div>;
  }
  if (error) {
    return <div className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4 text-xs text-red-700">{error}</div>;
  }
  if (!detail) return null;

  return (
    <div className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50/60 p-4">
      {detail.lines.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-left text-xs">
            <thead className="text-[10px] uppercase tracking-wide text-slate-400">
              <tr>
                <th className="pb-2">Prestation</th>
                <th className="pb-2 text-right">Qté</th>
                <th className="pb-2 text-right">Prix unitaire</th>
                <th className="pb-2 text-right">Remise</th>
                <th className="pb-2 text-right">Total HT</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {detail.lines.map((line) => (
                <tr key={line.id}>
                  <td className="py-2 pr-3 text-slate-700">
                    {line.description}
                    {line.unit ? <span className="text-slate-400"> · {line.unit}</span> : null}
                  </td>
                  <td className="py-2 text-right text-slate-600">{line.quantity}</td>
                  <td className="py-2 text-right text-slate-600">{PortalMoney(line.unitPrice, detail.currency)}</td>
                  <td className="py-2 text-right text-slate-600">{line.discountPct}%</td>
                  <td className="py-2 text-right font-semibold text-slate-800">{PortalMoney(line.lineTotal, detail.currency)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p className="text-xs text-slate-500">
          Le détail ligne à ligne n’est pas disponible pour ce document historique. Le PDF reste téléchargeable
          lorsqu’il est proposé.
        </p>
      )}

      {detail.payments.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-bold text-slate-700">Encaissements</p>
          <ul className="space-y-1">
            {detail.payments.map((payment) => (
              <li key={payment.id} className="text-xs text-slate-500">
                {PortalDate(payment.paymentDate)} · {PortalMoney(payment.amount, detail.currency)} · {payment.method}
                {payment.reference ? ` · ${payment.reference}` : ''}
              </li>
            ))}
          </ul>
        </div>
      )}

      {detail.children.length > 0 && (
        <div>
          <p className="mb-2 text-xs font-bold text-slate-700">Documents liés</p>
          <div className="flex flex-wrap gap-2">
            {detail.children.map((child) => (
              <span
                key={child.id}
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] text-slate-600"
              >
                <strong className="text-slate-800">{portalDocumentLabel(child.documentType as ClientPortalDocumentType)}</strong>{' '}
                {child.number || 'sans numéro'} · {PortalMoney(child.totalTtc, detail.currency)}
              </span>
            ))}
          </div>
        </div>
      )}

      {detail.terms && (
        <div>
          <p className="mb-1 text-xs font-bold text-slate-700">Conditions</p>
          <p className="whitespace-pre-line text-xs leading-5 text-slate-500">{detail.terms}</p>
        </div>
      )}
    </div>
  );
}

/**
 * Chronologie unifiée des documents commerciaux d’un annonceur.
 * Les documents du module Ventes peuvent être ouverts en détail, téléchargés
 * en PDF et, pour les devis envoyés, acceptés ou refusés directement.
 */
export function PortalDocuments({
  token,
  documents,
  type,
  loading,
  requestDevisState,
  onChanged,
  onError,
  onNotice,
}: {
  token: string;
  documents: ClientPortalSalesDocumentDto[];
  type: ClientPortalDocumentType;
  loading: boolean;
  requestDevisState: { email: string; clientPortalToken: string };
  onChanged: () => Promise<void>;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const [search, setSearch] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<ClientPortalSalesDocumentDetailDto | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [decisionTarget, setDecisionTarget] = useState<ClientPortalSalesDocumentDto | null>(null);
  const [decision, setDecision] = useState<'ACCEPTE' | 'REFUSE'>('ACCEPTE');
  const [reason, setReason] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const detailRequest = useRef(0);

  useEffect(() => {
    detailRequest.current += 1;
    setOpenId(null);
    setDetail(null);
    setDetailError(null);
    setDecisionTarget(null);
    setReason('');
    setSearch('');
    onError(null);
    // Le changement d’onglet doit repartir d’une vue propre.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [type]);

  const filtered = useMemo(() => {
    const needle = search.trim().toLocaleLowerCase('fr');
    return documents.filter((document) => {
      if (document.documentType !== type) return false;
      if (!needle) return true;
      return [document.number, document.subject, document.externalReference, document.parentNumber]
        .filter(Boolean)
        .some((value) => String(value).toLocaleLowerCase('fr').includes(needle));
    });
  }, [documents, search, type]);

  const openDetail = async (document: ClientPortalSalesDocumentDto) => {
    setDecisionTarget(null);
    if (openId === document.id) {
      setOpenId(null);
      setDetail(null);
      setDetailError(null);
      return;
    }
    detailRequest.current += 1;
    const requestId = detailRequest.current;
    setOpenId(document.id);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(true);
    try {
      const result = await clientPortalApi.salesDocument(token, document.id);
      if (detailRequest.current === requestId) setDetail(result.data);
    } catch (loadError) {
      if (detailRequest.current === requestId) {
        setDetailError(loadError instanceof Error ? loadError.message : 'Impossible de charger le détail de ce document.');
      }
    } finally {
      if (detailRequest.current === requestId) setDetailLoading(false);
    }
  };

  const download = async (document: ClientPortalSalesDocumentDto) => {
    if (!document.pdfUrl) {
      onError('Aucun PDF n’est disponible pour ce document.');
      return;
    }
    setDownloadingId(document.id);
    onError(null);
    try {
      await downloadProtectedPdf(document.pdfUrl, pdfFileName(document), token);
    } catch (downloadError) {
      onError(downloadError instanceof Error ? downloadError.message : 'Téléchargement impossible.');
    } finally {
      setDownloadingId(null);
    }
  };

  const askDecision = (document: ClientPortalSalesDocumentDto, next: 'ACCEPTE' | 'REFUSE') => {
    setDecisionTarget(document);
    setDecision(next);
    setReason('');
    onError(null);
    onNotice(null);
  };

  const submitDecision = async () => {
    if (!decisionTarget) return;
    setDeciding(true);
    onError(null);
    try {
      await clientPortalApi.decideSalesQuote(token, decisionTarget.id, decision, reason.trim() || undefined);
      onNotice(
        decision === 'ACCEPTE'
          ? `Votre acceptation du devis ${decisionTarget.number || 'sans numéro'} a été enregistrée.`
          : `Votre refus du devis ${decisionTarget.number || 'sans numéro'} a été enregistré.`
      );
      setDecisionTarget(null);
      setReason('');
      setOpenId(null);
      setDetail(null);
      await onChanged();
    } catch (decisionError) {
      onError(decisionError instanceof Error ? decisionError.message : 'Impossible d’enregistrer votre réponse.');
    } finally {
      setDeciding(false);
    }
  };

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">{portalDocumentLabel(type)}</h2>
          <p className="mt-1 text-sm text-slate-500">{TYPE_DESCRIPTIONS[type]}</p>
        </div>
        <Link
          to="/campagne"
          state={requestDevisState}
          className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white"
        >
          Créer une demande de devis
        </Link>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-4 py-3">
        <label className="flex min-w-[220px] flex-1 items-center gap-2 text-xs text-slate-500">
          <span className="sr-only">Rechercher un document</span>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher par numéro, objet ou référence…"
            className="form-control w-full"
          />
        </label>
        <p className="text-xs text-slate-500">
          {filtered.length} document{filtered.length > 1 ? 's' : ''}
        </p>
      </div>

      {loading ? (
        <div className="rounded-xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500">
          Chargement de vos documents…
        </div>
      ) : filtered.length === 0 ? (
        <PortalEmpty>
          {search.trim()
            ? 'Aucun document ne correspond à votre recherche.'
            : `Aucun ${portalDocumentLabel(type).toLocaleLowerCase('fr')} n’est encore rattaché à votre dossier.`}
        </PortalEmpty>
      ) : (
        <div className="space-y-3">
          {filtered.map((document) => {
            const expanded = openId === document.id;
            const panelId = `portal-document-${document.source}-${document.id}`;
            return (
              <article key={`${document.source}-${document.id}`} className="rounded-2xl border border-slate-200 bg-white p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wide text-[#0055B8]">
                      {portalDocumentLabel(document.documentType)}
                      <PortalSourceBadge source={document.source} />
                    </p>
                    <h3 className="mt-1 break-words font-bold text-slate-900">{document.number || 'Sans numéro'}</h3>
                    <p className="mt-1 text-xs text-slate-500">
                      {PortalDate(document.documentDate)}
                      {document.dueDate ? ` · Échéance ${PortalDate(document.dueDate)}` : ''}
                      {document.parentNumber ? ` · Réf. ${document.parentNumber}` : ''}
                    </p>
                    {document.subject && <p className="mt-2 text-sm text-slate-600">{document.subject}</p>}
                    {document.externalReference && (
                      <p className="mt-1 text-xs text-slate-400">Référence client : {document.externalReference}</p>
                    )}
                  </div>
                  <div className="text-right">
                    <PortalStatusBadge status={document.displayStatus} />
                    <p className="mt-2 text-lg font-bold text-slate-900">{PortalMoney(document.totalTtc, document.currency)}</p>
                    <p className="text-[10px] uppercase tracking-wide text-slate-400">TTC</p>
                  </div>
                </div>

                {isInvoice(document) ? (
                  <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Payé</p>
                      <p className="mt-1 text-sm font-bold text-slate-800">{PortalMoney(document.paidAmount, document.currency)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Avoirs</p>
                      <p className="mt-1 text-sm font-bold text-slate-800">{PortalMoney(document.creditedAmount, document.currency)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Solde</p>
                      <p className={`mt-1 text-sm font-bold ${document.balance > 0 ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {PortalMoney(document.balance, document.currency)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Encaissements</p>
                      <p className="mt-1 text-sm font-bold text-slate-800">{document.payments.length}</p>
                    </div>
                  </div>
                ) : (
                  <div className="mt-4 grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">Total HT</p>
                      <p className="mt-1 text-sm font-bold text-slate-800">{PortalMoney(document.totalHt, document.currency)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">TVA</p>
                      <p className="mt-1 text-sm font-bold text-slate-800">{PortalMoney(document.totalTva, document.currency)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">CSS</p>
                      <p className="mt-1 text-sm font-bold text-slate-800">{PortalMoney(document.totalCss, document.currency)}</p>
                    </div>
                    <div className="rounded-lg bg-slate-50 p-3">
                      <p className="text-[10px] font-bold uppercase text-slate-400">
                        {document.documentType === 'AVOIR' ? 'Imputé sur' : 'Total TTC'}
                      </p>
                      <p className="mt-1 break-words text-sm font-bold text-slate-800">
                        {document.documentType === 'AVOIR'
                          ? document.parentNumber || '—'
                          : PortalMoney(document.totalTtc, document.currency)}
                      </p>
                    </div>
                  </div>
                )}

                <div className="mt-4 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void openDetail(document)}
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50"
                  >
                    {expanded ? 'Masquer le détail' : 'Voir le détail'}
                  </button>
                  <button
                    type="button"
                    disabled={!document.pdfUrl || downloadingId === document.id}
                    onClick={() => void download(document)}
                    className="rounded-lg border border-[#0055B8]/20 px-3 py-2 text-xs font-bold text-[#0055B8] hover:bg-blue-50 disabled:opacity-40"
                  >
                    {downloadingId === document.id ? 'Téléchargement…' : 'Télécharger le PDF'}
                  </button>
                  {document.canDecide && (
                    <>
                      <button
                        type="button"
                        onClick={() => askDecision(document, 'ACCEPTE')}
                        className="rounded-lg bg-[#009A44] px-3 py-2 text-xs font-bold text-white"
                      >
                        Accepter ce devis
                      </button>
                      <button
                        type="button"
                        onClick={() => askDecision(document, 'REFUSE')}
                        className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-700 hover:bg-red-50"
                      >
                        Refuser
                      </button>
                    </>
                  )}
                </div>

                {expanded && (
                  <div id={panelId}>
                    <DocumentDetailPanel detail={detail} loading={detailLoading} error={detailError} />
                  </div>
                )}

                {decisionTarget?.id === document.id && (
                  <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
                    <p className="text-sm font-bold text-slate-900">
                      {decision === 'ACCEPTE' ? 'Accepter' : 'Refuser'} le devis {document.number || 'sans numéro'}
                    </p>
                    <p className="mt-1 text-xs text-slate-600">
                      Votre réponse sera transmise à l’équipe commerciale et horodatée dans votre dossier.
                    </p>
                    <label className="mt-3 block text-xs font-semibold text-slate-600">
                      Motif {decision === 'REFUSE' ? '(facultatif)' : '(facultatif)'}
                      <textarea
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        maxLength={1000}
                        rows={3}
                        className="form-control mt-2"
                        placeholder="Précisez éventuellement votre décision…"
                      />
                    </label>
                    <div className="mt-3 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={deciding}
                        onClick={() => void submitDecision()}
                        className={
                          'rounded-lg px-3 py-2 text-xs font-bold text-white disabled:opacity-50 ' +
                          (decision === 'ACCEPTE' ? 'bg-[#009A44]' : 'bg-red-600')
                        }
                      >
                        {deciding ? 'Enregistrement…' : decision === 'ACCEPTE' ? 'Confirmer l’acceptation' : 'Confirmer le refus'}
                      </button>
                      <button
                        type="button"
                        disabled={deciding}
                        onClick={() => { setDecisionTarget(null); setReason(''); }}
                        className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-slate-600 disabled:opacity-50"
                      >
                        Annuler
                      </button>
                    </div>
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
