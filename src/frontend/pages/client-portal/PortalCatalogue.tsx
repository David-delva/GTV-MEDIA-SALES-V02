import { Link } from 'react-router-dom';
import type { VisitorCatalogDto } from '../../services/api';
import { PortalEmpty, PortalMoney } from './portalUi';

/**
 * Catalogue et tarifs publiés, consultables depuis l’espace client.
 */
export function PortalCatalogue({
  catalog,
  requestDevisState,
}: {
  catalog: VisitorCatalogDto | null;
  requestDevisState: { email: string; clientPortalToken: string };
}) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Catalogues et tarifs</h2>
          <p className="mt-1 text-sm text-slate-500">Formats, horaires et tarifs actuellement publiés.</p>
        </div>
        <Link
          to="/campagne"
          state={requestDevisState}
          className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white"
        >
          Lancer une demande de devis
        </Link>
      </div>

      {!catalog?.lines.length ? (
        <PortalEmpty>Aucun tarif publié pour le moment.</PortalEmpty>
      ) : (
        <div className="grid gap-3 md:grid-cols-2">
          {catalog.lines.map((line, index) => (
            <article
              key={`${line.formatId}-${line.daypart}-${line.channel}-${index}`}
              className="rounded-xl border border-slate-200 bg-white p-4"
            >
              <div className="flex justify-between gap-3">
                <div>
                  <h3 className="font-bold text-slate-900">{line.formatLabel}</h3>
                  <p className="mt-1 text-xs text-slate-500">
                    {line.category} · {line.channel} · {line.daypart}
                  </p>
                </div>
                <strong className="shrink-0 text-sm text-[#0055B8]">
                  {PortalMoney(line.grossPrice, line.currency)}
                </strong>
              </div>
              <p className="mt-3 text-xs text-slate-400">
                Remise maximale indicative : {line.discountMaxPct}%
              </p>
            </article>
          ))}
        </div>
      )}
    </section>
  );
}
