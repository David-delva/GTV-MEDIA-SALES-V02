import React, { useState } from 'react';
import { clientPortalApi } from '../../services/api';

/**
 * Réglages du compte client : définition et renouvellement du mot de passe.
 */
export function PortalProfile({
  token,
  passwordConfigured,
  authMethod,
  onPasswordConfigured,
  onError,
  onNotice,
}: {
  token: string;
  passwordConfigured: boolean;
  authMethod: 'OTP' | 'PASSWORD';
  onPasswordConfigured: () => void;
  onError: (message: string | null) => void;
  onNotice: (message: string | null) => void;
}) {
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    onError(null);
    onNotice(null);
    if (newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72) {
      onError('Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setSaving(true);
    try {
      await clientPortalApi.changePassword(token, {
        ...(passwordConfigured ? { currentPassword } : {}),
        newPassword,
      });
      onPasswordConfigured();
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onNotice('Votre mot de passe a été enregistré.');
    } catch (changeError) {
      onError(changeError instanceof Error ? changeError.message : 'Modification du mot de passe impossible.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="space-y-4">
      <div>
        <h2 className="text-lg font-bold text-slate-900">Interface client</h2>
        <p className="mt-1 text-sm text-slate-500">Gérez vos identifiants d’accès au portail annonceur.</p>
      </div>

      <div className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
        <h3 className="font-bold text-slate-900">Modifier mon mot de passe</h3>
        <p className="mt-1 text-sm text-slate-500">
          {passwordConfigured
            ? authMethod === 'PASSWORD'
              ? 'Saisissez votre mot de passe actuel avant de le remplacer.'
              : 'Votre connexion par code e-mail permet de modifier le mot de passe ou de le réinitialiser.'
            : 'Aucun mot de passe n’est encore configuré. Après enregistrement, vous pourrez vous connecter par code e-mail ou mot de passe.'}
        </p>
        <form onSubmit={(event) => void submit(event)} className="mt-4 space-y-3">
          {passwordConfigured && authMethod === 'PASSWORD' && (
            <label className="block text-xs font-semibold text-slate-600">
              Mot de passe actuel
              <input
                required
                type="password"
                autoComplete="current-password"
                value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)}
                className="form-control mt-2"
              />
            </label>
          )}
          <label className="block text-xs font-semibold text-slate-600">
            Nouveau mot de passe
            <input
              required
              type="password"
              minLength={12}
              maxLength={72}
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="form-control mt-2"
            />
          </label>
          <label className="block text-xs font-semibold text-slate-600">
            Confirmer le nouveau mot de passe
            <input
              required
              type="password"
              minLength={12}
              maxLength={72}
              autoComplete="new-password"
              value={confirmNewPassword}
              onChange={(event) => setConfirmNewPassword(event.target.value)}
              className="form-control mt-2"
            />
          </label>
          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50"
          >
            {saving ? 'Enregistrement…' : 'Enregistrer mon mot de passe'}
          </button>
        </form>
      </div>
    </section>
  );
}
