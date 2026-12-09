import React, { useState } from 'react';
import { clientPortalApi } from '../../services/api';

type LoginMode = 'otp' | 'password';
type LinkPurpose = 'activation' | 'reset';

function initialLink(): { token: string; purpose: LinkPurpose } {
  const params = new URLSearchParams(window.location.search);
  const activation = params.get('activation');
  if (activation) return { token: activation, purpose: 'activation' };
  return { token: params.get('reset') ?? '', purpose: 'reset' };
}

/**
 * Connexion au portail annonceur : code à usage unique envoyé par e-mail,
 * mot de passe, ou lien d’activation/réinitialisation reçu par e-mail.
 * Le composant ne conserve aucun secret : il transmet le jeton de session
 * à la page qui le stocke et charge l’espace client.
 */
export function PortalLogin({
  initialEmail = '',
  onAuthenticated,
}: {
  initialEmail?: string;
  onAuthenticated: (token: string, method: LoginMode) => Promise<void>;
}) {
  const [email, setEmail] = useState(initialEmail);
  const [mode, setMode] = useState<LoginMode>('otp');
  const [challengeId, setChallengeId] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [link, setLink] = useState(initialLink);
  const [linkPassword, setLinkPassword] = useState('');
  const [linkConfirmation, setLinkConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const switchMode = (next: LoginMode) => {
    setMode(next);
    setChallengeId('');
    setCode('');
    setPassword('');
    setError(null);
    setNotice(null);
  };

  const startOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const result = await clientPortalApi.startAuth(email.trim());
      setChallengeId(result.data.challengeId);
      setNotice(result.data.devCode
        ? `Code de démonstration : ${result.data.devCode} (valable 10 minutes).`
        : `${result.data.message} Consultez votre boîte mail.`);
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Impossible de demander un code de connexion.');
    } finally {
      setLoading(false);
    }
  };

  const verifyOtp = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!challengeId) return;
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const result = await clientPortalApi.verifyAuth(challengeId, code.trim());
      await onAuthenticated(result.data.token, 'otp');
      setNotice(`Connexion établie. Votre session expire dans ${result.data.expiresInDays} jours.`);
      setCode('');
      window.history.replaceState({}, '', window.location.pathname);
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Code invalide ou expiré.');
    } finally {
      setLoading(false);
    }
  };

  const verifyPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const result = await clientPortalApi.loginWithPassword(email.trim(), password);
      await onAuthenticated(result.data.token, 'password');
      setPassword('');
      setNotice('Connexion établie par mot de passe.');
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Adresse e-mail ou mot de passe incorrect.');
    } finally {
      setLoading(false);
    }
  };

  const requestReset = async (event?: React.FormEvent) => {
    event?.preventDefault();
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const result = await clientPortalApi.requestPasswordReset(email.trim());
      if (result.data.devToken) {
        setLink({ token: result.data.devToken, purpose: 'reset' });
        setNotice('Lien de démonstration prêt. Choisissez votre nouveau mot de passe ci-dessous.');
      } else {
        setNotice(result.data.message);
      }
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Impossible de demander la réinitialisation.');
    } finally {
      setLoading(false);
    }
  };

  const consumeLink = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!link.token) return;
    setError(null);
    setNotice(null);
    if (linkPassword.length < 12 || new TextEncoder().encode(linkPassword).length > 72) {
      setError('Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum.');
      return;
    }
    if (linkPassword !== linkConfirmation) {
      setError('Les deux mots de passe ne correspondent pas.');
      return;
    }
    setLoading(true);
    try {
      const result = link.purpose === 'activation'
        ? await clientPortalApi.activate(link.token, linkPassword)
        : await clientPortalApi.resetPassword(link.token, linkPassword);
      await onAuthenticated(result.data.token, 'password');
      setLinkPassword('');
      setLinkConfirmation('');
      setLink({ token: '', purpose: 'reset' });
      window.history.replaceState({}, '', window.location.pathname);
      setNotice('Votre mot de passe est enregistré. Votre espace client est ouvert.');
    } catch (authError) {
      setError(authError instanceof Error ? authError.message : 'Ce lien est invalide ou expiré.');
    } finally {
      setLoading(false);
    }
  };

  const resetLink = () => {
    setLink({ token: '', purpose: 'reset' });
    setLinkPassword('');
    setLinkConfirmation('');
    setError(null);
    setNotice(null);
    window.history.replaceState({}, '', window.location.pathname);
  };

  return (
    <section className="mx-auto max-w-xl rounded-xl border border-[#e7e3da] bg-white p-6 sm:p-8">
      <div className="mb-5">
        <h2 className="text-xl font-semibold text-[#23353c]">
          {link.token
            ? link.purpose === 'activation' ? 'Activez votre espace client' : 'Choisissez un nouveau mot de passe'
            : 'Connexion par e-mail'}
        </h2>
        <p className="mt-1 text-sm text-slate-500">
          {link.token
            ? 'Définissez le mot de passe qui protégera l’accès à vos devis, commandes, factures et messages.'
            : 'Un code à usage unique sera envoyé à l’adresse e-mail associée à votre dossier annonceur.'}
        </p>
      </div>

      {!link.token && (
        <div className="mb-4 flex gap-2 border-b border-[#e7e3da]" role="tablist" aria-label="Mode de connexion">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'otp'}
            onClick={() => switchMode('otp')}
            className={`flex-1 border-b-2 px-3 py-3 text-sm font-medium ${mode === 'otp' ? 'border-[#477367] text-[#315d53]' : 'border-transparent text-slate-500'}`}
          >
            Code e-mail
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'password'}
            onClick={() => switchMode('password')}
            className={`flex-1 border-b-2 px-3 py-3 text-sm font-medium ${mode === 'password' ? 'border-[#477367] text-[#315d53]' : 'border-transparent text-slate-500'}`}
          >
            Mot de passe
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800">
          {notice}
        </p>
      )}

      {link.token ? (
        <form onSubmit={consumeLink} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-600">
            Nouveau mot de passe
            <input
              type="password"
              required
              minLength={12}
              value={linkPassword}
              onChange={(event) => setLinkPassword(event.target.value)}
              className="form-control mt-2"
              autoComplete="new-password"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Confirmation
            <input
              type="password"
              required
              minLength={12}
              value={linkConfirmation}
              onChange={(event) => setLinkConfirmation(event.target.value)}
              className="form-control mt-2"
              autoComplete="new-password"
            />
          </label>
          <button
            type="submit"
            disabled={loading || linkPassword.length < 12 || linkPassword !== linkConfirmation}
            className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {loading ? 'Enregistrement…' : 'Ouvrir mon espace'}
          </button>
          <button
            type="button"
            onClick={resetLink}
            className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-[#0055B8]"
          >
            Revenir à la connexion
          </button>
        </form>
      ) : mode === 'password' ? (
        <form onSubmit={verifyPassword} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-600">
            Adresse e-mail
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="form-control mt-2"
              autoComplete="email"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Mot de passe
            <input
              type="password"
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              className="form-control mt-2"
              autoComplete="current-password"
            />
          </label>
          <button
            type="submit"
            disabled={loading || !email || !password}
            className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {loading ? 'Connexion…' : 'Se connecter'}
          </button>
          <button
            type="button"
            onClick={() => { switchMode('otp'); }}
            className="w-full py-1 text-xs font-semibold text-[#0055B8] hover:underline"
          >
            Mot de passe oublié ? Recevoir un code de connexion
          </button>
        </form>
      ) : !challengeId ? (
        <form onSubmit={startOtp} className="space-y-4">
          <label className="block text-xs font-semibold text-slate-600">
            Adresse e-mail professionnelle
            <input
              type="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="form-control mt-2"
              placeholder="nom@entreprise.com"
              autoComplete="email"
            />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {loading ? 'Envoi…' : 'Recevoir mon code'}
          </button>
          <button
            type="button"
            onClick={() => void requestReset()}
            disabled={loading || !email}
            className="w-full py-1 text-xs font-semibold text-[#0055B8] hover:underline disabled:opacity-50"
          >
            Je n’ai jamais défini de mot de passe · recevoir un lien
          </button>
        </form>
      ) : (
        <form onSubmit={verifyOtp} className="space-y-4">
          <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            Code demandé pour <strong>{email}</strong>. Il expire après 10 minutes.
          </p>
          <label className="block text-xs font-semibold text-slate-600">
            Code à 6 chiffres
            <input
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              maxLength={6}
              pattern="[0-9]{6}"
              value={code}
              onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              className="form-control mt-2 text-center text-xl tracking-[0.35em]"
              placeholder="000000"
            />
          </label>
          <button
            type="submit"
            disabled={loading || code.length !== 6}
            className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {loading ? 'Vérification…' : 'Ouvrir mon espace'}
          </button>
          <button
            type="button"
            onClick={() => { setChallengeId(''); setCode(''); }}
            className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-[#0055B8]"
          >
            Changer d’adresse ou demander un nouveau code
          </button>
        </form>
      )}

      <p className="mt-5 text-[11px] leading-5 text-slate-400">
        Réservé aux adresses e-mail déjà associées à un annonceur dans les dossiers GTV Media Sales.
      </p>
    </section>
  );
}
