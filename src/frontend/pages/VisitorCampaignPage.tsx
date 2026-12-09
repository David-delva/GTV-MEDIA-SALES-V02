import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { ScoreBadge } from '../components/ui/ScoreBadge';
import { VisitorShell } from '../components/ui/AppShell';
import { clientPortalApi, formatsApi, visitorApi } from '../services/api';
import { catalogChannelName, catalogDaypartName, catalogProductName } from '../utils/catalogDisplay';
import { mediaImageForCategory } from '../utils/mediaAssets';
import type {
  ScoredOptionDto,
  VisitorCatalogDto,
  VisitorCatalogLine,
  VisitorRequestPayload,
} from '../services/api';
import type { Daypart } from '../../types';

const OBJECTIVES = [
  ['NOTORIETE', 'Faire connaître ma marque'],
  ['TRAFIC', 'Générer du trafic'],
  ['LANCEMENT', 'Lancer un produit ou service'],
  ['PROMOTION', 'Communiquer sur une promotion'],
  ['IMAGE', 'Développer mon image de marque'],
  ['SENSIBILISATION', 'Sensibiliser le public'],
  ['RECRUTEMENT', 'Recruter ou mobiliser'],
  ['EVENEMENT', 'Promouvoir un événement'],
] as const;

const CATEGORY_LABELS: Record<string, string> = {
  SPOT: 'Spots publicitaires',
  PARRAINAGE: 'Parrainage',
  HABILLAGE: 'Habillage antenne',
  AUTRE: 'Autres formats',
};
const CATEGORY_ORDER = ['SPOT', 'PARRAINAGE', 'HABILLAGE', 'AUTRE'];
const CAMPAIGN_STEPS = [
  'Découvrez et choisissez les formats',
  'Décrivez votre campagne',
  'Vérifiez',
  'Vérifier l’e-mail',
  'Transmettez votre demande',
] as const;
const CLIENT_CAMPAIGN_STEPS = [
  'Découvrez et choisissez les formats',
  'Décrivez votre campagne',
  'Vérifiez',
  'Transmettez votre demande',
] as const;

type BriefState = {
  objective: string;
  targetSegment: string;
  budgetHT: string;
  periodStart: string;
  periodEnd: string;
  sectorCode: string;
};

type ContactState = {
  companyName: string;
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  city: string;
  consentMarketing: boolean;
  saveProfile: boolean;
};

type EmailStage = 'email' | 'personal' | 'campaign';

const EMPTY_BRIEF: BriefState = {
  objective: '',
  targetSegment: '',
  budgetHT: '',
  periodStart: '',
  periodEnd: '',
  sectorCode: '',
};

const EMPTY_CONTACT: ContactState = {
  companyName: '',
  fullName: '',
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  city: '',
  consentMarketing: false,
  saveProfile: false,
};

const optionKey = (line: Pick<VisitorCatalogLine, 'formatId' | 'daypart' | 'channel'> & { rateCardId?: string }) =>
  `${line.rateCardId ?? ''}|${line.formatId}|${line.daypart}|${line.channel}`;

export function VisitorCampaignPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const campaignState = location.state as { email?: unknown; clientPortalToken?: unknown } | null;
  const prefilledEmail = campaignState?.email;
  const statePortalToken = typeof campaignState?.clientPortalToken === 'string'
    ? campaignState.clientPortalToken
    : null;
  const storedPortalToken = typeof window !== 'undefined'
    ? window.sessionStorage.getItem('gtv_client_portal_token')
    : null;
  const [clientPortalToken, setClientPortalToken] = useState<string | null>(
    () => statePortalToken || storedPortalToken || null
  );
  const isClientPortal = Boolean(clientPortalToken);
  const [catalog, setCatalog] = useState<VisitorCatalogDto | null>(null);
  const [brief, setBrief] = useState<BriefState>(EMPTY_BRIEF);
  const [contact, setContact] = useState<ContactState>(EMPTY_CONTACT);
  const [message, setMessage] = useState('');
  const [selected, setSelected] = useState<Record<string, number>>({});
  const [activeCategory, setActiveCategory] = useState('TOUT');
  const [productSearch, setProductSearch] = useState('');
  const [scores, setScores] = useState<ScoredOptionDto[]>([]);
  const [step, setStep] = useState(1);
  const [emailStage, setEmailStage] = useState<EmailStage>(isClientPortal ? 'campaign' : 'email');
  const [emailDraft, setEmailDraft] = useState(typeof prefilledEmail === 'string' ? prefilledEmail : '');
  const [challengeEmail, setChallengeEmail] = useState('');
  const [emailChallengeId, setEmailChallengeId] = useState<string | null>(null);
  const [emailVerificationToken, setEmailVerificationToken] = useState<string | null>(null);
  const [otpCode, setOtpCode] = useState('');
  const [emailBusy, setEmailBusy] = useState(false);
  const [existingClient, setExistingClient] = useState(isClientPortal);
  const [clientPortalSessionStatus, setClientPortalSessionStatus] = useState<'loading' | 'valid' | 'invalid'>(
    isClientPortal ? 'loading' : 'valid'
  );
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [scoring, setScoring] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [mobileCartOpen, setMobileCartOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [catalogWarning, setCatalogWarning] = useState<string | null>(null);
  const mobileCartTriggerRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    let active = true;
    visitorApi.catalog()
      .then(({ data }) => { if (active) setCatalog(data); })
      .catch(() => {
        if (active) setCatalogWarning('Les offres ne sont pas accessibles pour le moment. Vous pouvez poursuivre votre brief sans sélection de format.');
      })
      .finally(() => { if (active) setLoadingCatalog(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!clientPortalToken) return;
    let active = true;
    clientPortalApi.me(clientPortalToken)
      .then(({ data }) => {
        if (!active) return;
        const accountContact = data.contacts[0] ?? {};
        const fullName = accountContact.full_name ?? '';
        const nameParts = fullName.trim().split(/\s+/);
        setEmailDraft(data.email);
        setChallengeEmail(data.email);
        setContact({
          ...EMPTY_CONTACT,
          companyName: accountContact.company_name ?? '',
          fullName,
          firstName: nameParts[0] ?? '',
          lastName: nameParts.slice(1).join(' '),
          email: data.email,
          phone: accountContact.phone ?? '',
          city: accountContact.city ?? '',
          saveProfile: true,
        });
        setEmailStage('campaign');
        setExistingClient(true);
        setClientPortalSessionStatus('valid');
      })
      .catch(() => {
        if (!active) return;
        window.sessionStorage.removeItem('gtv_client_portal_token');
        if (!statePortalToken) {
          setClientPortalToken(null);
          setEmailStage('email');
          setExistingClient(false);
          setClientPortalSessionStatus('valid');
          return;
        }
        setClientPortalSessionStatus('invalid');
        setError('Votre session client a expiré. Reconnectez-vous à votre espace client pour transmettre la demande.');
      });
    return () => { active = false; };
  }, [clientPortalToken, statePortalToken]);

  const selectedLines = useMemo(() => {
    if (!catalog) return [];
    return catalog.lines.flatMap((line) => {
      const quantity = selected[optionKey(line)];
      return quantity ? [{ line, quantity }] : [];
    });
  }, [catalog, selected]);

  const linesByCategory = useMemo(() => {
    return (catalog?.lines ?? []).reduce<Record<string, VisitorCatalogLine[]>>((groups, line) => {
      (groups[line.category] ??= []).push(line);
      return groups;
    }, {});
  }, [catalog]);

  const visibleLines = useMemo(() => {
    const search = productSearch.trim().toLocaleLowerCase('fr');
    return (catalog?.lines ?? [])
      .filter((line) => {
        const matchesCategory = activeCategory === 'TOUT' || line.category === activeCategory;
        const searchableText = [
          catalogProductName(line.formatLabel),
          line.rateCardName,
          catalogChannelName(line.channel),
          catalogDaypartName(line.daypart),
        ].join(' ').toLocaleLowerCase('fr');
        return matchesCategory && (!search || searchableText.includes(search));
      })
      .sort((left, right) =>
        CATEGORY_ORDER.indexOf(left.category) - CATEGORY_ORDER.indexOf(right.category)
        || left.currency.localeCompare(right.currency)
        || left.grossPrice - right.grossPrice
      );
  }, [activeCategory, catalog, productSearch]);

  const indicativeTotals = selectedLines.reduce<Record<string, number>>((totals, item) => {
    totals[item.line.currency] = (totals[item.line.currency] ?? 0)
      + Math.round(item.line.grossPrice * 100) * item.quantity / 100;
    return totals;
  }, {});
  const indicativeTotalLabel = Object.entries(indicativeTotals)
    .map(([currency, total]) => formatMoney(total, currency))
    .join(' + ');
  const diffusionCount = selectedLines.reduce((sum, item) => sum + item.quantity, 0);
  const stepLabels = isClientPortal ? CLIENT_CAMPAIGN_STEPS : CAMPAIGN_STEPS;
  const totalSteps = stepLabels.length;

  useEffect(() => {
    if (!mobileCartOpen) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMobileCartOpen(false);
    };
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
      mobileCartTriggerRef.current?.focus();
    };
  }, [mobileCartOpen]);
  const scoreByKey = new Map(
    scores.map((item) => [optionKey(item.option), item.scoring])
  );

  const runScoring = async () => {
    setError(null);
    if (!catalog?.rateCards.length || selectedLines.length === 0) {
      setStep(3);
      return;
    }
    setScoring(true);
    try {
      const result = await visitorApi.score(
        null,
        brief.targetSegment || null,
        selectedLines.map(({ line }) => ({
          rateCardId: line.rateCardId,
          formatId: line.formatId,
          daypart: line.daypart as Daypart,
          channel: line.channel,
        }))
      );
      setScores(result.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Le classement est momentanément indisponible.');
    } finally {
      setScoring(false);
      setStep(3);
    }
  };

  const updateQuantity = (line: VisitorCatalogLine, value: string) => {
    const quantity = Number(value);
    const key = optionKey(line);
    setScores([]);
    setError(null);
    setSelected((current) => {
      if (!Number.isInteger(quantity) || quantity <= 0) {
        const next = { ...current };
        delete next[key];
        return next;
      }
      return { ...current, [key]: Math.min(quantity, 100_000) };
    });
  };

  const startEmailVerification = async (event: React.FormEvent) => {
    event.preventDefault();
    const email = emailDraft.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      setError('Saisissez une adresse e-mail valide.');
      return;
    }
    setEmailBusy(true);
    setError(null);
    try {
      const { data } = await visitorApi.startEmailVerification(email);
      setEmailChallengeId(data.challengeId);
      setChallengeEmail(email);
      setOtpCode('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Le code de vérification ne peut pas être envoyé.');
    } finally {
      setEmailBusy(false);
    }
  };

  const verifyEmailCode = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!emailChallengeId || emailDraft.trim().toLowerCase() !== challengeEmail) {
      setError('L’adresse e-mail a changé. Demandez un nouveau code.');
      setEmailChallengeId(null);
      return;
    }
    if (!/^\d{6}$/.test(otpCode.trim())) {
      setError('Saisissez le code à six chiffres reçu par e-mail.');
      return;
    }
    setEmailBusy(true);
    setError(null);
    try {
      const { data } = await visitorApi.verifyEmailCode(emailChallengeId, otpCode.trim());
      setEmailVerificationToken(data.verificationToken);
      setEmailDraft(data.email);
      if (data.isExisting && data.profile) {
        const names = data.profile.fullName.trim().split(/\s+/);
        setContact({
          ...EMPTY_CONTACT,
          email: data.email,
          companyName: data.profile.companyName,
          fullName: data.profile.fullName,
          firstName: names[0] ?? '',
          lastName: names.slice(1).join(' '),
          phone: data.profile.phone ?? '',
          city: data.profile.city ?? '',
          saveProfile: true,
        });
        setExistingClient(true);
        setEmailStage('campaign');
      } else {
        setContact({ ...EMPTY_CONTACT, email: data.email });
        setExistingClient(false);
        setEmailStage('personal');
      }
      setStep(4);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Le code est invalide ou a expiré.');
    } finally {
      setEmailBusy(false);
    }
  };

  const submitPersonalInfo = (event: React.FormEvent) => {
    event.preventDefault();
    const firstName = contact.firstName.trim();
    const lastName = contact.lastName.trim();
    const phone = contact.phone.trim();
    const digits = phone.replace(/\D/g, '');
    if (!firstName || !lastName) {
      setError('Renseignez votre nom et votre prénom.');
      return;
    }
    if (!/^[+0-9().\s-]{7,30}$/.test(phone) || digits.length < 7 || digits.length > 15) {
      setError('Saisissez un numéro de téléphone valide.');
      return;
    }
    setContact({ ...contact, fullName: `${firstName} ${lastName}`, email: challengeEmail });
    setError(null);
    setStep(4);
    setEmailStage('campaign');
  };

  const changeEmail = () => {
    setEmailDraft(contact.email || emailDraft);
    setEmailChallengeId(null);
    setEmailVerificationToken(null);
    setChallengeEmail('');
    setOtpCode('');
    setExistingClient(false);
    setContact(EMPTY_CONTACT);
    setEmailStage('email');
    setStep(4);
    setError(null);
  };

  const submitRequest = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isClientPortal && clientPortalSessionStatus !== 'valid') {
      setError(clientPortalSessionStatus === 'loading'
        ? 'Vérification de votre session client en cours…'
        : 'Votre session client a expiré. Reconnectez-vous à votre espace client.');
      return;
    }
    if (!brief.objective) {
      setError('Choisissez l’objectif de votre campagne.');
      setStep(2);
      return;
    }
    if (!isClientPortal && (!emailChallengeId || !emailVerificationToken)) {
      setError('Vérifiez votre adresse e-mail avant de transmettre la demande.');
      setEmailStage('email');
      setStep(4);
      return;
    }
    if (!contact.email.trim() || (!isClientPortal && (!contact.fullName.trim() || (!existingClient && !contact.phone.trim())))) {
      setError('Vos coordonnées vérifiées sont incomplètes. Vérifiez votre profil.');
      setEmailStage('personal');
      setStep(4);
      return;
    }
    setSubmitting(true);
    setError(null);
    const selectedRateCardIds = [...new Set(selectedLines.map(({ line }) => line.rateCardId))];
    const payload: Omit<VisitorRequestPayload, 'emailVerification'> = {
      rateCardId: selectedRateCardIds.length === 1 ? selectedRateCardIds[0] : null,
      brief: {
        objective: brief.objective,
        targetSegment: brief.targetSegment || null,
        budgetHT: brief.budgetHT ? Number(brief.budgetHT) : null,
        periodStart: brief.periodStart || null,
        periodEnd: brief.periodEnd || null,
        sectorCode: brief.sectorCode.trim() || null,
      },
      contact: {
        companyName: contact.companyName.trim() || 'Particulier',
        fullName: contact.fullName.trim(),
        email: contact.email.trim().toLowerCase(),
        phone: contact.phone.trim(),
        firstName: contact.firstName.trim() || null,
        lastName: contact.lastName.trim() || null,
        city: contact.city.trim() || null,
        consentMarketing: contact.consentMarketing,
        saveProfile: contact.saveProfile,
      },
      selections: selectedLines.map(({ line, quantity }) => ({
        rateCardId: line.rateCardId,
        formatId: line.formatId,
        daypart: line.daypart,
        channel: line.channel,
        quantity,
      })),
      message: message.trim() || null,
    };

    try {
      const { data } = isClientPortal && clientPortalToken
        ? await clientPortalApi.submitQuoteRequest(clientPortalToken, payload)
        : await visitorApi.submit({
          ...payload,
          emailVerification: { challengeId: emailChallengeId!, token: emailVerificationToken! },
        });
      navigate(`/demande/${encodeURIComponent(data.trackingToken)}`, {
        replace: true,
        state: { reference: data.reference },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'La demande n’a pas pu être envoyée.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <VisitorShell>
      <main className="mx-auto max-w-5xl px-5 py-8 lg:px-8">
        <Link to="/espace-client" className="text-xs font-semibold text-slate-400 transition hover:text-[#0055B8]">
          ← Espace client
        </Link>
        <section className="mt-5 border-l-4 border-[#477367] bg-white px-5 py-6 sm:px-7">
          <div className="max-w-3xl">
            <p className="text-sm font-medium text-[#477367]">Gabon Télévisions · Espace annonceurs</p>
            <h1 className="mt-3 text-3xl font-semibold leading-tight tracking-tight text-[#23353c] sm:text-4xl">
              Créer une demande de devis.
            </h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-600 sm:text-base">
              Consultez les formats du catalogue, partagez votre besoin et transmettez votre demande. Un commercial GTV préparera une proposition adaptée.
            </p>
            <div className="mt-5 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-500">
              <span>{isClientPortal ? 'Depuis votre espace client' : 'Sans compte'}</span>
              <span>Tarifs indicatifs</span>
              <span>Demande sans engagement</span>
            </div>
          </div>
        </section>

        <div className="mt-6" aria-label={`Étape ${step} sur ${totalSteps}`}>
            <div className="mb-2 flex items-center justify-between gap-3 text-xs font-semibold text-slate-400">
              <span className="truncate">{contact.email ? `Votre demande de devis · ${contact.email}` : 'Préparez votre demande de devis'}</span>
              <span className="shrink-0">Étape {step} sur {totalSteps}</span>
            </div>
            <div className={`grid gap-2 ${isClientPortal ? 'grid-cols-4' : 'grid-cols-5'}`}>
              {stepLabels.map((label, index) => (
                <div key={label}>
                  <div className={`h-1 rounded-full ${index + 1 <= step ? 'bg-[#477367]' : 'bg-[#e2e0d9]'}`} />
                  <p className={`mt-2 hidden break-words text-[10px] font-medium sm:block ${index + 1 === step ? 'text-[#315d53]' : 'text-slate-400'}`}>
                    {label}
                  </p>
                </div>
              ))}
            </div>
            <p className="mt-2 text-[11px] font-medium text-[#315d53] sm:hidden">{stepLabels[step - 1]}</p>
        </div>

        {error && (
          <div role="alert" className="mt-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        {!isClientPortal && step === 4 && emailStage === 'email' && (
          <section className="surface-card mt-6 p-5 sm:p-7">
            <SectionHeading number="04" title="Vérifiez votre adresse e-mail" description="Un code à usage unique nous permet de confirmer votre adresse et de retrouver vos coordonnées si vous avez déjà un profil annonceur." />
            <form onSubmit={startEmailVerification} className="mt-6 max-w-xl space-y-4">
              <Field label="Adresse e-mail" required>
                <input
                  className="form-control"
                  type="email"
                  required
                  maxLength={150}
                  value={emailDraft}
                  onChange={(event) => {
                    setEmailDraft(event.target.value);
                    if (emailChallengeId) {
                      setEmailChallengeId(null);
                      setChallengeEmail('');
                      setOtpCode('');
                    }
                  }}
                  autoComplete="email"
                  placeholder="nom@entreprise.com"
                />
              </Field>
              <button type="submit" disabled={emailBusy} className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D] disabled:opacity-60">
                {emailBusy ? 'Envoi en cours…' : emailChallengeId ? 'Renvoyer un code' : 'Recevoir un code de vérification'}
              </button>
            </form>
            {emailChallengeId && (
              <form onSubmit={verifyEmailCode} className="mt-6 max-w-xl border-t border-slate-200 pt-5">
                <p className="text-sm leading-6 text-slate-600">Un code à six chiffres a été envoyé à <strong>{challengeEmail}</strong>. Il est valable pendant 10 minutes.</p>
                <div className="mt-4">
                  <Field label="Code de vérification" required>
                    <input
                      className="form-control max-w-xs tracking-[0.3em]"
                      inputMode="numeric"
                      autoComplete="one-time-code"
                      pattern="[0-9]{6}"
                      maxLength={6}
                      required
                      value={otpCode}
                      onChange={(event) => setOtpCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder="000000"
                    />
                  </Field>
                </div>
                <div className="mt-5 flex flex-wrap gap-3">
                  <button type="submit" disabled={emailBusy || otpCode.length !== 6} className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D] disabled:opacity-60">
                    {emailBusy ? 'Vérification…' : 'Vérifier mon adresse'}
                  </button>
                  <button type="button" onClick={() => { setEmailChallengeId(null); setChallengeEmail(''); setOtpCode(''); }} className="h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                    Modifier l’adresse
                  </button>
                </div>
              </form>
            )}
            <button type="button" onClick={() => setStep(3)} className="mt-5 h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
              Retour au récapitulatif
            </button>
          </section>
        )}

        {!isClientPortal && step === 4 && emailStage === 'personal' && (
          <form onSubmit={submitPersonalInfo} className="surface-card mt-6 p-5 sm:p-7">
            <SectionHeading number="04" title="Complétez vos coordonnées" description="Votre adresse e-mail est vérifiée. Ces informations permettront à l’équipe GTV de traiter votre demande." />
            <div className="mt-6 grid gap-5 sm:grid-cols-2">
              <Field label="Adresse e-mail" required>
                <input className="form-control cursor-not-allowed bg-slate-100 text-slate-500" type="email" value={contact.email} readOnly aria-readonly="true" />
              </Field>
              <Field label="Nom" required>
                <input className="form-control" required maxLength={75} value={contact.lastName} onChange={(event) => setContact({ ...contact, lastName: event.target.value })} autoComplete="family-name" />
              </Field>
              <Field label="Prénom" required>
                <input className="form-control" required maxLength={75} value={contact.firstName} onChange={(event) => setContact({ ...contact, firstName: event.target.value })} autoComplete="given-name" />
              </Field>
              <Field label="Numéro de téléphone" required>
                <input className="form-control" type="tel" required minLength={7} maxLength={30} value={contact.phone} onChange={(event) => setContact({ ...contact, phone: event.target.value })} autoComplete="tel" placeholder="+241 …" />
              </Field>
              <Field label="Organisation" optional>
                <input className="form-control" maxLength={200} value={contact.companyName} onChange={(event) => setContact({ ...contact, companyName: event.target.value })} autoComplete="organization" placeholder="Particulier ou nom de l’entreprise" />
              </Field>
              <Field label="Ville" optional>
                <input className="form-control" maxLength={100} value={contact.city} onChange={(event) => setContact({ ...contact, city: event.target.value })} autoComplete="address-level2" />
              </Field>
            </div>
            <label className="mt-5 flex cursor-pointer items-start gap-3 text-sm leading-6 text-slate-600">
              <input
                type="checkbox"
                checked={contact.saveProfile}
                onChange={(event) => setContact({ ...contact, saveProfile: event.target.checked })}
                className="mt-1 h-4 w-4 accent-[#0055B8]"
              />
              <span><strong>Mémoriser mes informations pour mes prochains devis.</strong> Cette option est facultative. Sans cette option, les informations restent associées à la demande de devis pour permettre son traitement.</span>
            </label>
            <div className="mt-7 flex flex-col-reverse justify-between gap-3 sm:flex-row">
              <button type="button" onClick={() => setStep(3)} className="h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 hover:bg-slate-50">Retour au récapitulatif</button>
              <button type="submit" className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D]">Continuer vers l’envoi</button>
            </div>
          </form>
        )}

        {!isClientPortal && step === 4 && emailStage === 'campaign' && (
          <section className="surface-card mt-6 p-5 sm:p-7">
            <SectionHeading number="04" title="Adresse e-mail vérifiée" description="Votre adresse e-mail et vos coordonnées sont prêtes. Vous pouvez passer à la transmission de votre demande." />
            <div className="mt-6 grid gap-4 rounded-xl border border-emerald-100 bg-emerald-50/60 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">E-mail vérifié</p>
                <p className="mt-1 break-all text-sm font-semibold text-slate-800">{contact.email}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">Contact</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{contact.fullName}</p>
              </div>
            </div>
            <div className="mt-6 flex flex-col-reverse justify-between gap-3 sm:flex-row">
              <button type="button" onClick={() => setStep(3)} className="h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                Retour au récapitulatif
              </button>
              <button type="button" onClick={() => setStep(5)} className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D]">
                Continuer pour transmettre
              </button>
            </div>
          </section>
        )}

        {step === 2 && (
          <section className="surface-card mt-6 p-5 sm:p-7">
            <SectionHeading number="02" title="Parlez-nous de votre campagne" description="Indiquez votre objectif et les informations que vous connaissez. Les champs facultatifs peuvent rester vides." />

            {loadingCatalog ? (
              <LoadingMessage text="Chargement des offres et segments disponibles…" />
            ) : (
              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <Field label="Objectif de campagne" required>
                  <select
                    className="form-control"
                    value={brief.objective}
                    onChange={(event) => setBrief({ ...brief, objective: event.target.value })}
                    required
                  >
                    <option value="">Choisir un objectif</option>
                    {OBJECTIVES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </Field>
                <Field label="Audience recherchée" optional>
                  <select
                    className="form-control"
                    value={brief.targetSegment}
                    onChange={(event) => setBrief({ ...brief, targetSegment: event.target.value })}
                  >
                    <option value="">Je ne sais pas / non communiqué</option>
                    {(catalog?.segments ?? []).map((segment) => <option key={segment} value={segment}>{segment}</option>)}
                  </select>
                </Field>
                <Field label="Budget indicatif (XAF)" optional>
                  <input
                    className="form-control"
                    type="number"
                    min="1"
                    value={brief.budgetHT}
                    onChange={(event) => setBrief({ ...brief, budgetHT: event.target.value })}
                    placeholder="Non communiqué"
                  />
                </Field>
                <Field label="Secteur d’activité" optional>
                  <input
                    className="form-control"
                    value={brief.sectorCode}
                    onChange={(event) => setBrief({ ...brief, sectorCode: event.target.value })}
                    placeholder="Votre secteur"
                    maxLength={50}
                  />
                </Field>
                <Field label="Début souhaité" optional>
                  <input className="form-control" type="date" value={brief.periodStart} onChange={(event) => setBrief({ ...brief, periodStart: event.target.value })} />
                </Field>
                <Field label="Fin souhaitée" optional>
                  <input className="form-control" type="date" value={brief.periodEnd} onChange={(event) => setBrief({ ...brief, periodEnd: event.target.value })} />
                </Field>
              </div>
            )}

            {!loadingCatalog && catalog && catalog.rateCards.length > 0 && (
              <p className="mt-5 text-xs text-slate-400">
                {catalog.rateCards.length} grille{catalog.rateCards.length > 1 ? 's' : ''} tarifaire{catalog.rateCards.length > 1 ? 's' : ''} publiée{catalog.rateCards.length > 1 ? 's' : ''} dans le catalogue.
              </p>
            )}
            {catalogWarning && (
              <p className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-800">
                {catalogWarning}
              </p>
            )}

            <div className="mt-7 flex flex-col-reverse justify-between gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                Retour aux formats
              </button>
              <button
                type="button"
                disabled={loadingCatalog || !brief.objective || scoring}
                onClick={runScoring}
                className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {scoring ? 'Analyse de votre sélection…' : 'Voir le récapitulatif'}
              </button>
            </div>
          </section>
        )}

        {step === 1 && (
          <section className="mt-6 pb-24 lg:pb-0">
            <div className="mb-5 flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
              <div>
                <p className="text-sm font-medium text-[#477367]">Nos offres</p>
                <h2 className="mt-1 text-2xl font-semibold tracking-tight text-[#23353c]">Choisissez vos espaces média</h2>
                <p className="mt-2 text-sm text-slate-500">Comparez les formats, les périodes et les tarifs avant de composer votre demande.</p>
              </div>
              {catalog?.rateCards.some((card) => card.name.includes('DEMO_FICTIF')) && (
                <span className="inline-flex w-fit items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-800">
                  Boutique démo · tarifs fictifs
                </span>
              )}
            </div>

            {loadingCatalog ? (
              <div className="surface-card min-w-0 p-5 sm:p-7">
                <SectionHeading number="01" title="Offres disponibles" description="Chargement du catalogue publicitaire…" />
                <LoadingMessage text="Chargement des formats disponibles…" />
              </div>
            ) : !catalog || catalog.rateCards.length === 0 || catalog.lines.length === 0 ? (
              <div className="surface-card p-5 sm:p-7">
                <SectionHeading number="01" title="Offres disponibles" description="Vous pouvez transmettre votre brief même sans choisir de format." />
                <div className="mt-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm leading-6 text-amber-800">
                  La grille tarifaire n’est pas disponible pour le moment. L’équipe GTV pourra vous présenter les options adaptées à votre projet.
                </div>
                <button type="button" onClick={() => setStep(2)} className="mt-5 h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D]">
                  Continuer sans sélection
                </button>
              </div>
            ) : (
              <div className="grid min-w-0 grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
                <div className="surface-card min-w-0 p-5 sm:p-7">
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
                    <p className="text-sm text-slate-500">
                      <span className="font-bold text-slate-800">{catalog.lines.length} offres</span>
                      {' · '}{catalog.rateCards.length} grilles publiées
                    </p>
                    <label className="relative w-full sm:w-64">
                      <span className="sr-only">Rechercher un format</span>
                      <input
                        type="search"
                        value={productSearch}
                        onChange={(event) => setProductSearch(event.target.value)}
                        placeholder="Rechercher un format…"
                        className="form-control !min-h-[40px] pl-9 text-sm"
                      />
                      <span className="pointer-events-none absolute left-3 top-2.5 text-slate-400" aria-hidden="true">⌕</span>
                    </label>
                  </div>

                  <nav aria-label="Catégories de formats" className="mb-6 flex gap-2 overflow-x-auto pb-1">
                    {[['TOUT', 'Tout'], ...Object.entries(linesByCategory)
                      .sort(([left], [right]) => CATEGORY_ORDER.indexOf(left) - CATEGORY_ORDER.indexOf(right))
                      .map(([category]) => [category, CATEGORY_LABELS[category] ?? category])]
                      .map(([category, label]) => (
                        <button
                          key={category}
                          type="button"
                          aria-pressed={activeCategory === category}
                          onClick={() => setActiveCategory(category)}
                          className={`shrink-0 rounded-md px-4 py-2 text-xs font-medium transition ${activeCategory === category ? 'bg-[#e9efec] text-[#315d53]' : 'border border-[#dedbd2] bg-white text-slate-600 hover:border-[#b8c8c0] hover:text-[#315d53]'}`}
                        >
                          {label}
                        </button>
                      ))}
                  </nav>

                  {visibleLines.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 px-5 py-10 text-center">
                      <p className="font-semibold text-slate-700">Aucune offre ne correspond à votre recherche.</p>
                      <button type="button" onClick={() => { setProductSearch(''); setActiveCategory('TOUT'); }} className="mt-2 text-sm font-bold text-[#0055B8]">
                        Effacer les filtres
                      </button>
                    </div>
                  ) : (
                    <div className="grid gap-4 sm:grid-cols-2">
                      {visibleLines.map((line) => {
                        const key = optionKey(line);
                        const quantity = selected[key] ?? 0;
                        const categoryImage = mediaImageForCategory(line.category);
                        const productImage = line.hasImage ? formatsApi.imageUrl(line.formatId) : categoryImage.src;
                        return (
                          <article key={key} className={`group overflow-hidden rounded-xl border bg-white transition ${quantity ? 'border-[#477367]' : 'border-[#e7e3da] hover:border-[#b8c8c0]'}`}>
                            <div className="relative flex h-28 items-end justify-between overflow-hidden bg-[#00338D] p-4 text-white">
                              <img
                                src={productImage}
                                alt=""
                                aria-hidden="true"
                                loading="lazy"
                                onError={(event) => {
                                  event.currentTarget.onerror = null;
                                  event.currentTarget.src = categoryImage.src;
                                }}
                                className="absolute inset-0 h-full w-full object-cover"
                              />
                              <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent" />
                              <span className="relative z-10 text-sm font-medium">
                                {CATEGORY_LABELS[line.category] ?? line.category}
                              </span>
                            </div>
                            <div className="p-4">
                              <div className="flex min-h-[72px] items-start justify-between gap-3">
                                <div>
                                  <h3 className="font-semibold leading-5 text-[#23353c]">{catalogProductName(line.formatLabel)}</h3>
                                  <p className="mt-1.5 text-xs leading-5 text-slate-500">
                                    {catalogChannelName(line.channel)} · {catalogDaypartName(line.daypart)}
                                    {line.durationSec ? ` · ${line.durationSec} s` : ''}
                                  </p>
                                  <p className="mt-1 text-[11px] text-slate-400">{line.rateCardName}</p>
                                </div>
                                {quantity > 0 && <span className="shrink-0 text-xs font-medium text-[#477367]">Ajouté</span>}
                              </div>
                              <div className="mt-3 flex items-end justify-between gap-2 border-t border-slate-100 pt-3">
                                <div>
                                  <p className="text-xs font-medium text-slate-500">Tarif indicatif</p>
                                  <p className="mt-0.5 text-lg font-semibold tracking-tight text-[#174f58]">{formatMoney(line.grossPrice, line.currency)}</p>
                                  <p className="text-[11px] text-slate-400">par diffusion</p>
                                </div>
                                <button
                                  type="button"
                                  aria-pressed={quantity > 0}
                                  onClick={() => updateQuantity(line, quantity ? '0' : '1')}
                                  className={`min-h-10 rounded-md px-3 text-xs font-medium transition ${quantity ? 'border border-[#dedbd2] bg-white text-slate-600 hover:border-red-200 hover:text-red-600' : 'bg-[#0055B8] text-white hover:bg-[#003f89]'}`}
                                >
                                  {quantity ? 'Retirer' : 'Ajouter au panier'}
                                </button>
                              </div>
                              {quantity > 0 && (
                                <label className="mt-3 flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-600">
                                  Nombre de diffusions
                                  <input
                                    type="number"
                                    min="1"
                                    max="100000"
                                    value={quantity}
                                    onChange={(event) => updateQuantity(line, event.target.value)}
                                    className="form-control !min-h-[34px] !w-20 !py-1 text-right"
                                    aria-label={`Nombre de diffusions pour ${catalogProductName(line.formatLabel)}`}
                                  />
                                </label>
                              )}
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  )}
                  <p className="mt-5 text-xs leading-5 text-slate-400">
                    Les tarifs affichés sont indicatifs. La sélection constitue une demande de devis, pas une réservation; GTV confirmera les disponibilités et les conditions.
                  </p>
                </div>

                <aside className="surface-card sticky top-4 hidden min-w-0 p-5 lg:block" aria-label="Votre panier de sélection">
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-[0.14em] text-[#009A44]">Votre sélection</p>
                      <h3 className="mt-1 text-lg font-bold text-slate-900">Panier de devis</h3>
                    </div>
                    <span className="grid h-10 w-10 place-items-center rounded-xl bg-[#eef3fb] text-sm font-extrabold text-[#0055B8]">{selectedLines.length}</span>
                  </div>

                  {selectedLines.length === 0 ? (
                    <div className="mt-5 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-4 py-6 text-center">
                      <p className="text-sm font-semibold text-slate-700">Votre panier est vide</p>
                      <p className="mt-1 text-xs leading-5 text-slate-500">Ajoutez les formats qui vous intéressent pour préparer votre devis.</p>
                    </div>
                  ) : (
                    <>
                      <div className="mt-4 max-h-72 space-y-3 overflow-y-auto">
                        {selectedLines.map(({ line, quantity }) => (
                          <div key={optionKey(line)} className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-bold text-slate-800">{catalogProductName(line.formatLabel)}</p>
                              <p className="mt-1 text-xs text-slate-500">{line.rateCardName} · {quantity} × {formatMoney(line.grossPrice, line.currency)}</p>
                            </div>
                            <button type="button" onClick={() => updateQuantity(line, '0')} className="shrink-0 text-xs font-semibold text-slate-400 hover:text-red-600" aria-label={`Retirer ${catalogProductName(line.formatLabel)} du panier`}>
                              Retirer
                            </button>
                          </div>
                        ))}
                      </div>
                      <div className="mt-4 flex items-end justify-between border-t border-slate-100 pt-4">
                        <span className="text-sm font-semibold text-slate-600">Total indicatif</span>
                        <span className="text-lg font-extrabold text-slate-900">{indicativeTotalLabel}</span>
                      </div>
                    </>
                  )}

                  <button
                    type="button"
                    disabled={loadingCatalog}
                    onClick={() => setStep(2)}
                    className="mt-5 flex min-h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#0055B8] px-4 text-sm font-bold text-white transition hover:bg-[#00338D] disabled:cursor-wait disabled:opacity-50"
                  >
                    Continuer vers mon brief <span aria-hidden="true">→</span>
                  </button>
                  <p className="mt-3 text-center text-[11px] leading-5 text-slate-400">Devis sans engagement · aucun paiement en ligne</p>
                </aside>
              </div>
            )}
            {!loadingCatalog && catalog && catalog.lines.length > 0 && (
              <>
                <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 p-3 pb-[calc(env(safe-area-inset-bottom)+0.75rem)] shadow-[0_-8px_24px_rgba(15,23,42,0.10)] backdrop-blur lg:hidden">
                  <div className="mx-auto flex max-w-3xl items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-bold text-slate-800">
                        {selectedLines.length === 0
                          ? 'Panier de devis'
                          : `${selectedLines.length} offre${selectedLines.length > 1 ? 's' : ''} · ${diffusionCount} diffusion${diffusionCount > 1 ? 's' : ''}`}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {selectedLines.length === 0 ? 'Aucune offre sélectionnée' : indicativeTotalLabel}
                      </p>
                    </div>
                    <button
                      ref={mobileCartTriggerRef}
                      type="button"
                      onClick={() => setMobileCartOpen(true)}
                      className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0055B8] px-4 text-sm font-bold text-white shadow-sm transition hover:bg-[#00338D] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0055B8]"
                      aria-haspopup="dialog"
                      aria-label={`Ouvrir le panier, ${selectedLines.length} offre(s), ${diffusionCount} diffusion(s)`}
                    >
                      Voir le panier
                      <span className="grid h-6 min-w-6 place-items-center rounded-full bg-white/20 px-1 text-xs">{selectedLines.length}</span>
                    </button>
                  </div>
                </div>

                {mobileCartOpen && (
                  <div className="fixed inset-0 z-50 flex items-end lg:hidden">
                    <button
                      type="button"
                      className="absolute inset-0 bg-slate-950/45 backdrop-blur-[2px]"
                      onClick={() => setMobileCartOpen(false)}
                      aria-label="Fermer le panier"
                    />
                    <section
                      role="dialog"
                      aria-modal="true"
                      aria-labelledby="mobile-cart-title"
                      className="relative flex max-h-[88dvh] w-full flex-col overflow-hidden rounded-t-3xl bg-white shadow-2xl"
                    >
                      <div className="mx-auto mt-3 h-1 w-10 rounded-full bg-slate-200" />
                      <header className="flex items-start justify-between gap-4 border-b border-slate-100 px-5 pb-4 pt-4">
                        <div>
                          <p className="text-[11px] font-bold uppercase tracking-[0.14em] text-[#009A44]">Votre sélection</p>
                          <h2 id="mobile-cart-title" className="mt-1 text-lg font-bold text-slate-900">Panier de devis</h2>
                          <p className="mt-1 text-xs text-slate-500">
                            {selectedLines.length} offre{selectedLines.length > 1 ? 's' : ''} · {diffusionCount} diffusion{diffusionCount > 1 ? 's' : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          autoFocus
                          onClick={() => setMobileCartOpen(false)}
                          className="grid h-10 w-10 shrink-0 place-items-center rounded-full border border-slate-200 text-lg text-slate-500 transition hover:bg-slate-50 hover:text-slate-800"
                          aria-label="Fermer le panier"
                        >
                          ×
                        </button>
                      </header>

                      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">
                        {selectedLines.length === 0 ? (
                          <div className="py-12 text-center">
                            <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-[#eef3fb] text-2xl text-[#0055B8]" aria-hidden="true">⌑</span>
                            <p className="mt-4 text-sm font-bold text-slate-800">Votre panier est vide</p>
                            <p className="mx-auto mt-1 max-w-xs text-xs leading-5 text-slate-500">Ajoutez une offre au catalogue pour préparer votre demande de devis.</p>
                          </div>
                        ) : (
                          <ul className="divide-y divide-slate-100">
                            {selectedLines.map(({ line, quantity }) => (
                              <li key={optionKey(line)} className="py-4">
                                <div className="flex items-start justify-between gap-3">
                                  <div className="min-w-0">
                                    <p className="break-words text-sm font-bold text-slate-800">{catalogProductName(line.formatLabel)}</p>
                                    <p className="mt-1 text-xs text-slate-500">{catalogChannelName(line.channel)} · {catalogDaypartName(line.daypart)}</p>
                                    <p className="mt-1 break-words text-[11px] text-slate-400">{line.rateCardName}</p>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => updateQuantity(line, '0')}
                                    className="shrink-0 rounded-lg px-2 py-1 text-xs font-semibold text-slate-500 hover:bg-red-50 hover:text-red-600"
                                    aria-label={`Retirer ${catalogProductName(line.formatLabel)} du panier`}
                                  >
                                    Retirer
                                  </button>
                                </div>
                                <div className="mt-3 flex items-center justify-between gap-3">
                                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-600">
                                    Quantité
                                    <input
                                      type="number"
                                      min="1"
                                      max="100000"
                                      value={quantity}
                                      onChange={(event) => updateQuantity(line, event.target.value)}
                                      className="form-control !min-h-[38px] !w-20 !py-1 text-right"
                                      aria-label={`Quantité pour ${catalogProductName(line.formatLabel)}`}
                                    />
                                  </label>
                                  <span className="text-sm font-extrabold text-[#0055B8]">
                                    {formatMoney(line.grossPrice * quantity, line.currency)}
                                  </span>
                                </div>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>

                      <footer className="border-t border-slate-100 bg-white px-5 pb-[calc(env(safe-area-inset-bottom)+1rem)] pt-4">
                        {selectedLines.length > 0 && (
                          <div className="mb-3 flex items-end justify-between gap-3">
                            <span className="text-sm font-semibold text-slate-600">Total indicatif</span>
                            <span className="text-lg font-extrabold text-slate-900">{indicativeTotalLabel}</span>
                          </div>
                        )}
                        <button
                          type="button"
                          disabled={loadingCatalog}
                          onClick={() => { setMobileCartOpen(false); setStep(2); }}
                          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-[#0055B8] px-4 text-sm font-bold text-white transition hover:bg-[#00338D] disabled:cursor-wait disabled:opacity-50"
                        >
                          {selectedLines.length > 0 ? 'Continuer vers mon brief' : 'Continuer sans sélection'}
                          <span aria-hidden="true">→</span>
                        </button>
                        <p className="mt-2 text-center text-[11px] text-slate-400">Demande de devis sans engagement · aucun paiement</p>
                      </footer>
                    </section>
                  </div>
                )}
              </>
            )}
          </section>
        )}

        {step === 3 && (
          <section className="surface-card mt-6 p-5 sm:p-7">
            <SectionHeading
              number="03"
              title="Vérifiez votre demande"
              description={isClientPortal
                ? 'Contrôlez les formats, les quantités et les informations de votre campagne avant de transmettre votre demande.'
                : 'Contrôlez les formats, les quantités et les informations de votre campagne avant de vérifier votre adresse e-mail.'}
            />

            {selectedLines.length === 0 ? (
              <div className="mt-6 rounded-xl border border-gtv-blue-light/20 bg-gtv-blue-light/10 p-4 text-sm leading-6 text-gtv-blue-dark">
                Vous n’avez sélectionné aucun format. Vous pouvez tout de même envoyer votre brief; un commercial GTV pourra vous orienter.
              </div>
            ) : (
              <div className="mt-6 space-y-3">
                {selectedLines.map(({ line, quantity }) => {
                  const score = scoreByKey.get(optionKey(line));
                  const lineTotal = Math.round(line.grossPrice * 100) * quantity / 100;
                  return (
                    <article key={optionKey(line)} className="flex flex-col gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:flex-row sm:items-center">
                      <div className="min-w-0 flex-1">
                        <h3 className="font-bold text-slate-800">{line.formatLabel}</h3>
                        <p className="mt-1 text-xs text-slate-500">
                          {line.channel} · {line.daypart}
                          {line.durationSec ? ` · ${line.durationSec} s` : ''}
                          {' · '}{quantity} passage{quantity > 1 ? 's' : ''}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-4 sm:justify-end">
                        <div className="text-right">
                          <p className="text-sm font-bold text-slate-800">{formatMoney(lineTotal, line.currency)}</p>
                          <p className="text-[11px] text-slate-400">{formatMoney(line.grossPrice, line.currency)} / passage</p>
                        </div>
                        <div className="text-right">
                          <span className="block text-[10px] font-semibold uppercase tracking-wide text-slate-400">Score indicatif</span>
                          <ScoreBadge scoring={score ?? null} />
                        </div>
                      </div>
                    </article>
                  );
                })}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-50 px-4 py-3">
                  <span className="text-sm font-semibold text-slate-600">
                    Total brut indicatif · {selectedLines.length} option{selectedLines.length > 1 ? 's' : ''}
                  </span>
                  <span className="text-base font-bold text-slate-900">
                    {indicativeTotalLabel}
                  </span>
                </div>
              </div>
            )}

            <div className="mt-5 grid gap-3 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Objectif</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {OBJECTIVES.find(([value]) => value === brief.objective)?.[1] ?? 'Non précisé'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Audience</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{brief.targetSegment || 'Non précisée'}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Période</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {brief.periodStart || brief.periodEnd ? `${brief.periodStart || '—'} → ${brief.periodEnd || '—'}` : 'Non précisée'}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Budget indicatif</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">
                  {brief.budgetHT ? formatMoney(Number(brief.budgetHT), 'XAF') : 'Non précisé'}
                </p>
              </div>
            </div>

            <div className="mt-5 rounded-lg border border-amber-100 bg-amber-50 px-4 py-3 text-xs leading-5 text-amber-900">
              Le classement et le montant sont indicatifs. Les scores reposent sur les données disponibles; l’équipe GTV confirmera les options, tarifs et disponibilités.
            </div>

            <div className="mt-7 flex flex-col-reverse justify-between gap-3 sm:flex-row">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 transition hover:bg-slate-50"
              >
                Modifier ma sélection
              </button>
              <button
                type="button"
                onClick={() => setStep(4)}
                className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D]"
              >
                {isClientPortal ? 'Continuer vers la transmission' : 'Vérifier mon adresse e-mail'}
              </button>
            </div>
          </section>
        )}

        {step === totalSteps && emailStage === 'campaign' && (
          <form onSubmit={submitRequest} className="surface-card mt-6 p-5 sm:p-7">
            <SectionHeading
              number={String(totalSteps).padStart(2, '0')}
              title="Transmettez votre demande"
              description={isClientPortal
                ? 'Vérifiez le récapitulatif et transmettez votre demande à l’équipe GTV.'
                : 'Vérifiez les coordonnées et le récapitulatif, puis transmettez votre brief à l’équipe GTV.'}
            />
            <div className="mt-6 grid gap-4 rounded-xl border border-slate-200 bg-slate-50 p-4 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{isClientPortal ? 'Adresse du compte client' : 'Adresse e-mail vérifiée'}</p>
                <p className="mt-1 break-all text-sm font-semibold text-slate-800">{contact.email}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Nom complet</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{contact.fullName}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Téléphone</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{contact.phone}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Organisation</p>
                <p className="mt-1 text-sm font-semibold text-slate-800">{contact.companyName || 'Particulier'}</p>
              </div>
            </div>

            {!isClientPortal && !existingClient && (
              <button type="button" onClick={() => { setEmailStage('personal'); setStep(4); }} className="mt-3 text-xs font-semibold text-[#0055B8] hover:underline">
                Modifier mes informations personnelles
              </button>
            )}
            {!isClientPortal && (
              <button type="button" onClick={changeEmail} className="ml-4 mt-3 text-xs font-semibold text-[#0055B8] hover:underline">
                Utiliser une autre adresse e-mail
              </button>
            )}

            <Field label="Précisions sur votre besoin" optional>
              <textarea
                className="form-control mt-2 min-h-28 resize-y"
                maxLength={2000}
                value={message}
                onChange={(event) => setMessage(event.target.value)}
                placeholder="Décrivez brièvement votre campagne ou vos questions."
                rows={4}
              />
            </Field>

            {!isClientPortal && (
              <label className="mt-5 flex cursor-pointer items-start gap-3 text-xs leading-5 text-slate-500">
                <input
                  type="checkbox"
                  checked={contact.consentMarketing}
                  onChange={(event) => setContact({ ...contact, consentMarketing: event.target.checked })}
                  className="mt-0.5 h-4 w-4 accent-[#0055B8]"
                />
                <span>J’accepte de recevoir des informations et actualités commerciales de Gabon Télévisions. Cette autorisation est facultative.</span>
              </label>
            )}

            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="text-slate-500">Formats sélectionnés</span>
                <span className="font-bold text-slate-800">{selectedLines.length || 'Aucun'}</span>
              </div>
              {selectedLines.length > 0 && (
                <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                  <span className="text-slate-500">Total indicatif brut</span>
                  <span className="font-bold text-slate-800">{indicativeTotalLabel}</span>
                </div>
              )}
              <p className="mt-3 text-xs leading-5 text-slate-400">
                La transmission de cette demande n’engage ni vous ni GTV à réserver ou diffuser un espace publicitaire.
              </p>
            </div>

            <div className="mt-7 flex flex-col-reverse justify-between gap-3 sm:flex-row">
              <button type="button" onClick={() => setStep(isClientPortal ? 3 : 4)} className="h-11 rounded-lg border border-slate-200 px-5 text-sm font-semibold text-slate-600 hover:bg-slate-50">
                {isClientPortal ? 'Retour au récapitulatif' : 'Retour à la vérification e-mail'}
              </button>
              <button
                type="submit"
                disabled={submitting || (isClientPortal && clientPortalSessionStatus !== 'valid')}
                className="h-11 rounded-lg bg-[#0055B8] px-5 text-sm font-bold text-white transition hover:bg-[#00338D] disabled:cursor-wait disabled:opacity-60"
              >
                {submitting ? 'Transmission en cours…' : 'Transmettre ma demande'}
              </button>
            </div>
          </form>
        )}
      </main>
    </VisitorShell>
  );
}

function SectionHeading({ number, title, description }: { number: string; title: string; description: string }) {
  return (
    <div className="flex gap-4">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-lg bg-[#eef3fb] text-xs font-bold text-[#0055B8]">{number}</span>
      <div>
        <h2 className="text-lg font-bold text-slate-800">{title}</h2>
        <p className="mt-1 text-sm leading-5 text-slate-500">{description}</p>
      </div>
    </div>
  );
}

function Field({ label, required, optional, children }: {
  label: string;
  required?: boolean;
  optional?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-xs font-bold text-slate-600">
      <span className="mb-2 flex items-center gap-2">
        {label}
        {required && <span className="text-red-500">*</span>}
        {optional && <span className="font-normal text-slate-400">Facultatif</span>}
      </span>
      {children}
    </label>
  );
}

function LoadingMessage({ text }: { text: string }) {
  return <div className="mt-6 rounded-xl bg-slate-50 px-4 py-6 text-sm text-slate-500">{text}</div>;
}

function formatMoney(value: number, currency: string) {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value)} ${currency}`;
}

function formatDate(value: string) {
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: 'long', year: 'numeric' }).format(date);
}
