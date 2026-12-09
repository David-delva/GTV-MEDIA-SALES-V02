import {
  ConversationPanel,
  type ConversationMessage,
  type ConversationSummary,
} from '../../components/conversations/ConversationPanel';
import {
  DirectConversationPanel,
  type DirectMessageView,
} from '../../components/conversations/DirectConversationPanel';

/**
 * Messagerie du portail.
 *
 * La discussion directe est proposée en premier : le client écrit à l’équipe
 * commerciale sans devoir choisir une demande de devis. Les conversations
 * historiques par demande restent disponibles dans le second onglet.
 */
export function PortalMessages({
  mode,
  onModeChange,
  directMessages,
  directDraft,
  directSending,
  directError,
  directUnreadCount,
  onDirectDraftChange,
  onDirectSend,
  conversations,
  messages,
  selectedReference,
  draft,
  sending,
  error,
  onDraftChange,
  onSelect,
  onSend,
}: {
  mode: 'direct' | 'requests';
  onModeChange: (mode: 'direct' | 'requests') => void;
  directMessages: DirectMessageView[];
  directDraft: string;
  directSending: boolean;
  directError: string | null;
  directUnreadCount: number;
  onDirectDraftChange: (value: string) => void;
  onDirectSend: () => void;
  conversations: ConversationSummary[];
  messages: ConversationMessage[];
  selectedReference: string | null;
  draft: string;
  sending: boolean;
  error: string | null;
  onDraftChange: (value: string) => void;
  onSelect: (reference: string) => void;
  onSend: () => void;
}) {
  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold text-slate-900">Messages</h2>
          <p className="mt-1 text-sm text-slate-500">
            Écrivez directement à l’équipe GTV Media Sales, sans passer par une demande de devis.
          </p>
        </div>
        <div className="flex rounded-xl border border-slate-200 bg-slate-50 p-1" role="tablist" aria-label="Type de messagerie">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'direct'}
            onClick={() => onModeChange('direct')}
            className={`flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-bold transition ${
              mode === 'direct' ? 'bg-white text-[#008060] shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Discussion directe
            {directUnreadCount > 0 && (
              <span className="grid h-4 min-w-4 place-items-center rounded-full bg-[#008060] px-1 text-[9px] text-white">
                {directUnreadCount > 99 ? '99+' : directUnreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'requests'}
            onClick={() => onModeChange('requests')}
            className={`rounded-lg px-3 py-2 text-xs font-bold transition ${
              mode === 'requests' ? 'bg-white text-[#008060] shadow-sm' : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            Par demande de devis
          </button>
        </div>
      </div>

      {mode === 'direct' ? (
        <DirectConversationPanel
          viewer="client"
          title="Équipe GTV Media Sales"
          subtitle="Votre interlocuteur commercial dédié"
          messages={directMessages}
          draft={directDraft}
          onDraftChange={onDirectDraftChange}
          onSend={onDirectSend}
          sending={directSending}
          error={directError}
          emptyTitle="Écrivez à votre équipe commerciale"
          emptyText="Votre message sera transmis à l’équipe GTV Media Sales. Aucune demande de devis n’est nécessaire."
        />
      ) : (
        <ConversationPanel
          viewer="client"
          conversations={conversations}
          selectedReference={selectedReference}
          messages={messages}
          draft={draft}
          onDraftChange={onDraftChange}
          onSelect={onSelect}
          onSend={onSend}
          sending={sending}
          error={error}
        />
      )}
    </section>
  );
}
