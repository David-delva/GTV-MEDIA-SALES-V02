import { NotificationBell } from '../../components/ui/NotificationBell';

/**
 * Bandeau de session du portail : identité de l’annonceur, notifications,
 * actualisation des données et déconnexion.
 */
export function PortalHeader({
  companyName,
  email,
  token,
  loading,
  onLogout,
  onOpenConversation,
  onRefresh,
}: {
  companyName: string;
  email: string;
  token: string;
  loading: boolean;
  onLogout: () => void;
  onOpenConversation: (reference: string) => void;
  onRefresh: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[#e7e3da] bg-white p-4 sm:p-5">
      <div>
        <p className="text-sm font-medium text-[#477367]">Connecté à votre espace</p>
        <h2 className="mt-1 font-semibold text-[#23353c]">{companyName}</h2>
        <p className="text-xs text-slate-500">{email}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <NotificationBell
          mode="client"
          token={token}
          onClientMessage={(reference) => onOpenConversation(reference)}
        />
        <button
          type="button"
          disabled={loading}
          onClick={onRefresh}
          className="rounded-md border border-[#dedbd2] px-3 py-2 text-xs font-medium text-slate-600 hover:bg-[#f6f5f1] disabled:opacity-50"
        >
          Actualiser
        </button>
        <button
          type="button"
          disabled={loading}
          onClick={onLogout}
          className="rounded-md border border-[#dedbd2] px-3 py-2 text-xs font-medium text-slate-600 hover:bg-[#f6f5f1] disabled:opacity-50"
        >
          Se déconnecter
        </button>
      </div>
    </div>
  );
}
