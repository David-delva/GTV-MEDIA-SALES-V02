import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { AppShell } from '../components/ui/AppShell';
import { ConversationCenter } from '../components/conversations/ConversationCenter';
import { CommercialDirectMessages } from '../components/conversations/CommercialDirectMessages';

type MessagesTab = 'clients' | 'requests';

/**
 * Messagerie de l’espace commercial.
 *
 * - « Clients » : conversation directe par annonceur, sans passer par une
 *   demande de devis. C’est le fil partagé avec l’espace client.
 * - « Demandes de devis » : fils historiques rattachés au pipeline.
 */
export function CommercialMessagesPage() {
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<MessagesTab>(() =>
    searchParams.get('conversation') ? 'requests' : 'clients'
  );

  useEffect(() => {
    if (searchParams.get('conversation')) setTab('requests');
    else if (searchParams.get('client')) setTab('clients');
  }, [searchParams]);

  return (
    <AppShell eyebrow="Espace commercial" title="Messagerie">
      <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-5 lg:px-8">
        <section className="surface-card flex flex-wrap items-start justify-between gap-4 p-5 sm:p-6">
          <div className="max-w-2xl">
            <h2 className="text-lg font-bold text-slate-900">Échangez avec vos clients</h2>
            <p className="mt-1 text-sm leading-6 text-slate-500">
              Écrivez directement au contact principal d’un client, sans passer par une demande de devis.
              Le message apparaît dans l’espace annonceur ; les nouvelles réponses sont signalées par la
              cloche de notifications.
            </p>
          </div>
          <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Type de messagerie">
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'clients'}
              onClick={() => setTab('clients')}
              className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                tab === 'clients' ? 'bg-white text-[#008060] shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Clients
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={tab === 'requests'}
              onClick={() => setTab('requests')}
              className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
                tab === 'requests' ? 'bg-white text-[#008060] shadow-sm' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Demandes de devis
            </button>
          </div>
        </section>

        {tab === 'clients' ? (
          <CommercialDirectMessages />
        ) : (
          <ConversationCenter viewer="commercial" />
        )}
      </main>
    </AppShell>
  );
}
