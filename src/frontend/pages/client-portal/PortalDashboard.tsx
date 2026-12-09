import { Link } from 'react-router-dom';
import type { ClientPortalSalesDocumentDto, ClientPortalSalesSummaryDto } from '../../services/api';
import {
  PortalDate,
  PortalEmpty,
  PortalKpi,
  PortalMoney,
  PortalSourceBadge,
  PortalStatusBadge,
  portalDocumentLabel,
  type PortalTab,
} from './portalUi';

/**
 * Tableau de bord : synthèse financière réelle (module Ventes + historique)
 * et derniers mouvements commerciaux du dossier annonceur.
 */
export function PortalDashboard({
  summary,
  unreadMessages,
  companyName,
  requestDevisState,
  onNavigate,
  onOpenDocument,
}: {
  summary: ClientPortalSalesSummaryDto | null;
  unreadMessages: number;
  companyName: string;
  requestDevisState: { email: string; clientPortalToken: string };
  onNavigate: (tab: PortalTab) => void;
  onOpenDocument: (document: ClientPortalSalesDocumentDto) => void;
}) {
  const counts = summary?.counts;
  const financials = summary?.financials;
  const currency = summary?.currency ?? 'XAF';

  return (
    <section className="space-y-4">
      <div className="rounded-2xl border border-slate-200 bg-white p-5">
        <p className="text-xs font-bold uppercase tracking-wide text-[#009A44]">Tableau de bord client</p>
        <h3 className="mt-1 text-lg font-bold text-slate-900">{companyName}</h3>
        <p className="mt-1 text-sm text-slate-500">
          Vos devis, bons de commande, factures et avoirs sont regroupés ici, qu’ils proviennent du module Ventes
          ou de l’historique de votre dossier.
        </p>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <PortalKpi
          label="Devis en attente"
          value={String(counts?.pendingQuotes ?? 0)}
          hint={`${counts?.quotes ?? 0} devis au total`}
          accent="blue"
        />
        <PortalKpi
          label="Commandes"
          value={String(counts?.orders ?? 0)}
          hint="Bons de commande enregistrés"
          accent="slate"
        />
        <PortalKpi
          label="Factures"
          value={String(counts?.invoices ?? 0)}
          hint={`${PortalMoney(financials?.invoicedTtc, currency)} facturés TTC`}
          accent="green"
        />
        <PortalKpi
          label="Solde à régler"
          value={PortalMoney(financials?.balance, currency)}
          hint={
            financials && financials.overdue > 0
              ? `${PortalMoney(financials.overdue, currency)} en retard`
              : 'Aucune facture en retard'
          }
          accent={financials && financials.overdue > 0 ? 'red' : 'amber'}
        />
        <PortalKpi
          label="Avoirs"
          value={String(counts?.creditNotes ?? 0)}
          hint={`${PortalMoney(financials?.creditedTtc, currency)} crédités`}
          accent="slate"
        />
        <PortalKpi
          label="Déjà payé"
          value={PortalMoney(financials?.paidTtc, currency)}
          hint="Encaissements enregistrés"
          accent="green"
        />
        <PortalKpi label="Messages non lus" value={String(unreadMessages)} accent={unreadMessages ? 'blue' : 'slate'} />
        <PortalKpi
          label="Documents"
          value={String(counts?.totalDocuments ?? 0)}
          hint="Toutes sources confondues"
          accent="slate"
        />
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => onNavigate('invoices')}
          className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white"
        >
          Voir mes factures
        </button>
        <Link
          to="/campagne"
          state={requestDevisState}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-[#0055B8]"
        >
          Créer une demande de devis
        </Link>
        <button
          type="button"
          onClick={() => onNavigate('catalogues')}
          className="rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-bold text-slate-600"
        >
          Consulter les tarifs
        </button>
      </div>

      <div className="rounded-2xl border border-slate-200 bg-white">
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
          <h3 className="font-bold text-slate-900">Derniers documents</h3>
          <button
            type="button"
            onClick={() => onNavigate('quotes')}
            className="text-xs font-bold text-[#0055B8] hover:underline"
          >
            Tout consulter
          </button>
        </div>
        {!summary?.recentDocuments.length ? (
          <div className="p-5">
            <PortalEmpty>Aucun document commercial n’est encore rattaché à votre dossier.</PortalEmpty>
          </div>
        ) : (
          <ul className="divide-y divide-slate-100">
            {summary.recentDocuments.map((document) => (
              <li key={`${document.source}-${document.id}`}>
                <button
                  type="button"
                  onClick={() => onOpenDocument(document)}
                  className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3 text-left transition hover:bg-slate-50"
                >
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wide text-[#0055B8]">
                        {portalDocumentLabel(document.documentType)}
                      </span>
                      <PortalSourceBadge source={document.source} />
                    </span>
                    <span className="mt-1 block truncate text-sm font-semibold text-slate-900">
                      {document.number || 'Sans numéro'} · {PortalDate(document.documentDate)}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {document.subject || document.externalReference || 'Document commercial'}
                    </span>
                  </span>
                  <span className="flex items-center gap-3">
                    <span className="text-sm font-bold text-slate-900">
                      {PortalMoney(document.totalTtc, document.currency)}
                    </span>
                    <PortalStatusBadge status={document.displayStatus} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
