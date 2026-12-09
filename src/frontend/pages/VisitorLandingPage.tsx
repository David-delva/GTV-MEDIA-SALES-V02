import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { VisitorShell } from '../components/ui/AppShell';
import { formatsApi, visitorApi, type VisitorCatalogDto, type VisitorCatalogLine } from '../services/api';
import { catalogChannelName, catalogDaypartName, catalogProductName } from '../utils/catalogDisplay';
import { mediaImageForCategory } from '../utils/mediaAssets';

const STEPS = [
  {
    number: '01',
    title: 'Découvrez et choisissez les formats',
    body: 'Parcourez les catégories et sélectionnez les options qui vous intéressent.',
  },
  {
    number: '02',
    title: 'Décrivez votre campagne',
    body: 'Précisez votre objectif, votre audience, votre période et votre budget si vous les connaissez.',
  },
  {
    number: '03',
    title: 'Vérifiez et transmettez votre demande',
    body: 'Consultez le récapitulatif puis envoyez votre demande à l’équipe GTV, sans créer de compte.',
  },
];

const CATEGORY_LABELS: Record<string, string> = {
  SPOT: 'Spots publicitaires',
  PARRAINAGE: 'Parrainage',
  HABILLAGE: 'Habillage antenne',
  AUTRE: 'Autres formats',
};

const CATEGORY_ORDER = ['SPOT', 'PARRAINAGE', 'HABILLAGE', 'AUTRE'];

export function VisitorLandingPage() {
  const [catalog, setCatalog] = useState<VisitorCatalogDto | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState(false);

  useEffect(() => {
    let active = true;
    visitorApi.catalog()
      .then(({ data }) => { if (active) setCatalog(data); })
      .catch(() => { if (active) setCatalogError(true); })
      .finally(() => { if (active) setCatalogLoading(false); });
    return () => { active = false; };
  }, []);

  const categories = useMemo(() => {
    const groups = (catalog?.lines ?? []).reduce<Record<string, VisitorCatalogLine[]>>((result, line) => {
      (result[line.category] ??= []).push(line);
      return result;
    }, {});

    return Object.entries(groups)
      .sort(([left], [right]) => CATEGORY_ORDER.indexOf(left) - CATEGORY_ORDER.indexOf(right))
      .map(([category, lines]) => {
        const formatIds = [...new Set(lines.map((line) => line.formatId))];
        return {
          category,
          label: CATEGORY_LABELS[category] ?? category,
          optionCount: lines.length,
          startingPrices: [...new Set(lines.map((line) => line.currency))].map((currency) => ({
            currency,
            amount: Math.min(...lines.filter((line) => line.currency === currency).map((line) => line.grossPrice)),
          })),
          formats: formatIds.map((formatId) => {
            const formatLines = lines.filter((line) => line.formatId === formatId);
            return {
              formatId,
              label: catalogProductName(formatLines[0].formatLabel),
              durationSec: formatLines[0].durationSec,
              hasImage: formatLines[0].hasImage,
              channels: [...new Set(formatLines.map((line) => catalogChannelName(line.channel)))],
              dayparts: [...new Set(formatLines.map((line) => catalogDaypartName(line.daypart)))],
            };
          }),
        };
      });
  }, [catalog]);

  return (
    <VisitorShell>
      <main>
        <section className="bg-[#efeee8]">
          <div className="mx-auto grid max-w-6xl gap-10 px-5 py-12 sm:py-16 lg:grid-cols-[1fr_0.95fr] lg:items-center lg:px-8 lg:py-20">
            <div className="max-w-2xl">
              <p className="mb-4 text-sm font-medium text-[#477367]">
                Gabon Télévisions · Espace annonceurs
              </p>
              <h1 className="text-[2.4rem] font-semibold leading-[1.12] tracking-tight text-[#23353c] sm:text-5xl">
                Choisissez vos espaces publicitaires sur les chaînes GTV.
              </h1>
              <p className="mt-5 max-w-xl text-base leading-7 text-slate-600">
                Parcourez les formats, comparez les tarifs indicatifs et composez votre sélection. L’équipe commerciale de Gabon Télévisions vous accompagne jusqu’au devis adapté à votre campagne.
              </p>
              <div className="mt-8 flex flex-col gap-3 sm:flex-row">
                <Link
                  to="/campagne"
                  className="inline-flex h-11 items-center justify-center rounded-md bg-[#0055B8] px-5 text-sm font-semibold text-white transition hover:bg-[#003f89]"
                >
                  Découvrir les offres
                </Link>
                <a
                  href="#nos-formats"
                  className="inline-flex h-11 items-center justify-center rounded-md border border-[#c9cec7] px-5 text-sm font-medium text-slate-700 transition hover:bg-white"
                >
                  Voir les formats
                </a>
              </div>
              <p className="mt-4 text-sm text-slate-500">
                Sans compte · Demande de devis sans engagement
              </p>
            </div>

            <div className="w-full">
              <figure className="overflow-hidden rounded-xl border border-[#e3dfd6] bg-white">
                <img
                  src="/images/broadcast-control-room.jpg"
                  alt="Des techniciens préparent une émission dans une régie de production."
                  className="h-64 w-full object-cover sm:h-80"
                />
                <figcaption className="px-4 py-3">
                  <p className="text-sm font-semibold text-[#23353c]">Une équipe à vos côtés</p>
                  <p className="mt-1 text-sm text-slate-500">De la préparation de votre campagne à sa diffusion.</p>
                </figcaption>
              </figure>
              <div className="mt-4 border-t border-[#d9d5cc] pt-4">
                <p className="text-sm font-medium text-[#477367]">Catalogue publicitaire</p>
                {catalogLoading ? (
                  <p className="mt-1 text-sm text-slate-500">Chargement des formats disponibles…</p>
                ) : catalogError ? (
                  <p className="mt-1 text-sm text-slate-600">Le catalogue pourra être consulté dans le parcours campagne.</p>
                ) : catalog?.rateCards.length ? (
                  <p className="mt-1 text-sm text-slate-600">
                    {catalog.lines.length} option{catalog.lines.length > 1 ? 's' : ''} publiées dans {catalog.rateCards.length} grille{catalog.rateCards.length > 1 ? 's' : ''}.
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-slate-600">Les formats seront présentés par l’équipe GTV.</p>
                )}
                {catalog?.rateCards.some((card) => card.name.includes('DEMO_FICTIF')) && (
                  <p className="mt-2 text-xs text-amber-800">Catalogue de démonstration · données fictives</p>
                )}
              </div>
            </div>
          </div>
        </section>

        <section id="nos-formats" className="mx-auto max-w-6xl px-5 py-14 lg:px-8 lg:py-16">
          <div className="mb-8 flex flex-col justify-between gap-5 md:flex-row md:items-end">
            <div className="max-w-2xl">
              <p className="text-sm font-medium text-[#477367]">Nos offres</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#23353c]">Choisissez vos espaces média</h2>
              <p className="mt-3 text-sm leading-6 text-slate-500">
                Comparez les offres du catalogue et ajoutez vos préférées à une demande de devis, sans paiement en ligne.
              </p>
            </div>
            <Link to="/campagne" className="inline-flex h-11 shrink-0 items-center justify-center rounded-md bg-[#0055B8] px-5 text-sm font-semibold text-white transition hover:bg-[#003f89]">
              Composer ma sélection
            </Link>
          </div>

          {catalogError ? (
            <div className="rounded-2xl border border-amber-200 bg-amber-50 p-5 text-sm leading-6 text-amber-900">
              Le catalogue est momentanément indisponible. Vous pourrez tout de même transmettre votre brief à l’équipe GTV.
            </div>
          ) : catalogLoading ? (
            <div className="grid gap-4 md:grid-cols-3">
              {[1, 2, 3].map((item) => <div key={item} className="h-52 animate-pulse rounded-2xl bg-slate-100" />)}
            </div>
          ) : categories.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 bg-slate-50 p-5 text-sm leading-6 text-slate-600">
              Aucun format n’est publié dans le catalogue pour le moment. Envoyez votre brief; un commercial GTV pourra vous présenter les options disponibles.
            </div>
          ) : (
            <>
              {catalog?.rateCards.some((card) => card.name.includes('DEMO_FICTIF')) && (
                <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
                  Aperçu de démonstration : tarifs et données d’audience fictifs, à ne pas utiliser comme grille commerciale réelle.
                </div>
              )}
              <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                {categories.map((category) => {
                  const fallbackImage = mediaImageForCategory(category.category);
                  const imageFormat = category.formats.find((format) => format.hasImage);
                  const imageSrc = imageFormat ? formatsApi.imageUrl(imageFormat.formatId) : fallbackImage.src;
                  return (
                  <article key={category.category} className="group flex flex-col overflow-hidden rounded-xl border border-[#e7e3da] bg-white transition hover:border-[#b8c8c0]">
                    <div className="relative flex h-36 items-end justify-between overflow-hidden bg-[#00338D] p-5 text-white">
                      <img
                        src={imageSrc}
                        alt={imageFormat ? `Visuel du format ${imageFormat.label}` : fallbackImage.alt}
                        loading="lazy"
                        onError={(event) => {
                          event.currentTarget.onerror = null;
                          event.currentTarget.src = fallbackImage.src;
                        }}
                        className="absolute inset-0 h-full w-full object-cover"
                      />
                      <div className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent" />
                      <span className="relative z-10 text-sm font-bold">{category.label}</span>
                    </div>
                    <div className="flex flex-1 flex-col p-5">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <h3 className="text-lg font-semibold text-[#23353c]">{category.label}</h3>
                        </div>
                        <span className="rounded-md bg-[#f1f0eb] px-2 py-1 text-xs font-medium text-slate-600">
                          {category.optionCount} option{category.optionCount > 1 ? 's' : ''}
                        </span>
                      </div>
                      <div className="mt-4 flex-1 space-y-3">
                        {category.formats.slice(0, 3).map((format) => (
                          <div key={format.formatId} className="flex items-center gap-3 border-l-2 border-[#d6dfd8] py-2 pl-3">
                            {format.hasImage && (
                              <img
                                src={formatsApi.imageUrl(format.formatId)}
                                alt=""
                                loading="lazy"
                                onError={(event) => { event.currentTarget.remove(); }}
                                className="h-12 w-14 shrink-0 rounded-md object-cover"
                              />
                            )}
                            <div>
                              <p className="text-sm font-semibold text-slate-800">{format.label}</p>
                              {format.durationSec && <p className="mt-1 text-xs text-slate-500">Durée : {format.durationSec} secondes</p>}
                              <p className="mt-1 text-xs leading-5 text-slate-500">
                                Chaînes : {format.channels.join(', ')} · Périodes : {format.dayparts.join(', ')}
                              </p>
                            </div>
                          </div>
                        ))}
                        {category.formats.length > 3 && (
                          <p className="text-xs font-medium text-slate-500">Et {category.formats.length - 3} autre(s) format(s) dans cette catégorie.</p>
                        )}
                      </div>
                      <div className="mt-5 flex items-end justify-between gap-3 border-t border-slate-100 pt-4">
                        <div>
                          <p className="text-xs font-medium text-slate-500">À partir de</p>
                          <p className="mt-0.5 text-lg font-semibold text-[#174f58]">
                            {category.startingPrices.map((price) =>
                              `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(price.amount)} ${price.currency}`
                            ).join(' · ')}
                          </p>
                          <p className="text-[11px] text-slate-400">par diffusion · tarif indicatif</p>
                        </div>
                        <Link to="/campagne" className="inline-flex min-h-10 items-center justify-center rounded-md bg-[#0055B8] px-3 text-xs font-semibold text-white transition hover:bg-[#003f89]">
                          Découvrir
                        </Link>
                      </div>
                    </div>
                  </article>
                  );
                })}
              </div>
            </>
          )}
        </section>

        <section id="comment-ca-marche" className="border-y border-[#e7e3da] bg-white">
          <div className="mx-auto max-w-6xl px-5 py-14 lg:px-8 lg:py-16">
            <div className="mb-8 max-w-2xl">
              <p className="text-sm font-medium text-[#477367]">Votre parcours</p>
              <h2 className="mt-2 text-3xl font-semibold tracking-tight text-[#23353c]">De la découverte à la demande de devis.</h2>
              <p className="mt-3 text-sm leading-6 text-slate-500">
                Vous choisissez les formats; l’équipe GTV examine votre brief et confirme les disponibilités et les conditions.
              </p>
            </div>
            <div className="grid gap-6 md:grid-cols-3">
              {STEPS.map((step) => (
                <article key={step.number} className="border-t border-[#cbd4ce] pt-4">
                  <span className="text-sm font-semibold text-[#477367]">{step.number}</span>
                  <h3 className="mt-3 text-base font-semibold text-[#23353c]">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-500">{step.body}</p>
                </article>
              ))}
            </div>
            <div className="mt-8 flex flex-col gap-4 border-t border-[#e7e3da] pt-6 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="font-semibold text-[#23353c]">Prêt à préparer votre campagne ?</p>
                <p className="mt-1 text-sm leading-5 text-slate-500">Aucun compte requis. Votre demande ne vaut pas réservation ni commande ferme.</p>
              </div>
              <Link to="/campagne" className="inline-flex h-11 shrink-0 items-center justify-center rounded-md bg-[#0055B8] px-5 text-sm font-semibold text-white transition hover:bg-[#003f89]">
                Commencer
              </Link>
            </div>
          </div>
        </section>
      </main>
    </VisitorShell>
  );
}
