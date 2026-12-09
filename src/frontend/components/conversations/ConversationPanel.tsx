import React, { useEffect, useMemo, useRef } from 'react';

export interface ConversationSummary {
  reference: string;
  title: string;
  subtitle: string;
  preview: string;
  updatedAt: string | null;
  unreadCount: number;
}

export interface ConversationMessage {
  id: string;
  authorType: string;
  body: string;
  createdAt: string;
  reference: string;
}

export function ConversationPanel({
  viewer,
  conversations,
  selectedReference,
  messages,
  draft,
  onDraftChange,
  onSelect,
  onSend,
  sending,
  error,
  canReply = true,
  heading = 'Conversations',
  sidebarTitle = 'Demandes de devis',
  emptyListText,
}: {
  viewer: 'client' | 'commercial' | 'admin';
  conversations: ConversationSummary[];
  selectedReference: string | null;
  messages: ConversationMessage[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSelect: (reference: string) => void;
  onSend: () => void;
  sending: boolean;
  error: string | null;
  canReply?: boolean;
  heading?: string;
  sidebarTitle?: string;
  emptyListText?: string;
}) {
  const endOfMessages = useRef<HTMLDivElement>(null);
  const selected = conversations.find((item) => item.reference === selectedReference) ?? null;
  const filteredMessages = useMemo(
    () => selectedReference ? messages.filter((message) => message.reference === selectedReference) : [],
    [messages, selectedReference]
  );

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [filteredMessages.length, selectedReference]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#008060]">GTV Media Sales</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{heading}</h2>
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-800">
          {viewer === 'client' ? 'Client · Équipe GTV' : viewer === 'admin' ? 'Administration · Client' : 'Commercial · Client'}
        </span>
      </header>

      <div className="grid min-h-[520px] lg:grid-cols-[310px_minmax(0,1fr)]">
        <aside className="border-b border-slate-200 bg-slate-50/70 lg:border-b-0 lg:border-r">
          <div className="border-b border-slate-200 px-4 py-3">
            <p className="text-xs font-bold text-slate-800">{sidebarTitle}</p>
            <p className="mt-1 text-[11px] text-slate-500">{conversations.length} conversation(s)</p>
          </div>
          <div className="max-h-[220px] overflow-y-auto lg:max-h-[470px]">
            {conversations.length === 0 ? (
              <p className="px-4 py-8 text-center text-xs leading-5 text-slate-500">
                {emptyListText ?? (viewer === 'client'
                  ? 'Aucune demande de devis n’est encore associée à votre compte.'
                  : viewer === 'admin'
                    ? 'Aucune conversation n’est encore ouverte sur les demandes de devis.'
                    : 'Aucune demande ne figure dans votre portefeuille commercial.')}
              </p>
            ) : conversations.map((item) => (
              <button
                key={item.reference}
                type="button"
                onClick={() => onSelect(item.reference)}
                aria-current={selectedReference === item.reference ? 'true' : undefined}
                className={`block w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-white ${
                  selectedReference === item.reference ? 'bg-white shadow-[inset_3px_0_0_#008060]' : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="min-w-0 truncate text-xs font-bold text-slate-800">{item.title}</span>
                  {item.unreadCount > 0 && (
                    <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#008060] px-1 text-[10px] font-bold text-white">
                      {item.unreadCount > 99 ? '99+' : item.unreadCount}
                    </span>
                  )}
                </div>
                <p className="mt-1 truncate text-[10px] font-semibold text-slate-500">{item.subtitle}</p>
                <p className="mt-1 truncate text-[11px] text-slate-500">{item.preview || 'Démarrer la conversation'}</p>
              </button>
            ))}
          </div>
        </aside>

        <div className="flex min-h-[520px] min-w-0 flex-col">
          {selected ? (
            <>
              <div className="border-b border-slate-200 px-4 py-3 sm:px-5">
                <p className="text-sm font-bold text-slate-900">{selected.title}</p>
                <p className="mt-1 text-[11px] text-slate-500">{selected.reference} · {selected.subtitle}</p>
              </div>
              <div className="flex-1 space-y-3 overflow-y-auto bg-[#f6f7f8] px-4 py-5 sm:px-6">
                {filteredMessages.length === 0 ? (
                  <div className="mx-auto mt-12 max-w-xs rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm">
                    <p className="text-sm font-bold text-slate-800">La conversation commence ici</p>
                    <p className="mt-2 text-xs leading-5 text-slate-500">Échangez au sujet de cette demande avec votre interlocuteur GTV.</p>
                  </div>
                ) : filteredMessages.map((message) => {
                  const isOwn = viewer === 'client'
                    ? message.authorType === 'PROSPECT'
                    : message.authorType === 'SALES';
                  return (
                    <div key={message.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                      <article className={`max-w-[min(88%,520px)] rounded-2xl px-4 py-3 shadow-sm ${
                        isOwn
                          ? 'rounded-br-md bg-[#008060] text-white'
                          : 'rounded-bl-md border border-slate-200 bg-white text-slate-800'
                      }`}>
                        <p className={`mb-1 text-[10px] font-bold ${isOwn ? 'text-emerald-50' : 'text-slate-500'}`}>
                          {isOwn ? 'Vous' : viewer === 'client' ? 'Équipe commerciale GTV' : 'Client'}
                        </p>
                        <p className="whitespace-pre-wrap break-words text-sm leading-5">{message.body}</p>
                        <time className={`mt-2 block text-right text-[9px] ${isOwn ? 'text-emerald-100' : 'text-slate-400'}`}>
                          {new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(message.createdAt))}
                        </time>
                      </article>
                    </div>
                  );
                })}
                <div ref={endOfMessages} />
              </div>
              <form
                className="border-t border-slate-200 bg-white p-3 sm:p-4"
                onSubmit={(event) => { event.preventDefault(); onSend(); }}
              >
                {error && <p role="alert" className="mb-2 text-xs text-red-600">{error}</p>}
                {canReply ? (
                  <>
                    <div className="flex items-end gap-2">
                      <textarea
                        value={draft}
                        onChange={(event) => onDraftChange(event.target.value)}
                        maxLength={4000}
                        rows={2}
                        placeholder="Écrire un message…"
                        aria-label="Votre message"
                        className="min-h-[48px] flex-1 resize-y rounded-xl border border-slate-300 px-3 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#008060] focus:ring-2 focus:ring-emerald-100"
                      />
                      <button
                        type="submit"
                        disabled={sending || !draft.trim()}
                        className="rounded-xl bg-[#008060] px-4 py-3 text-xs font-bold text-white transition hover:bg-[#006e52] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {sending ? 'Envoi…' : 'Envoyer'}
                      </button>
                    </div>
                    <p className="mt-2 text-right text-[10px] text-slate-400">{draft.length}/4000</p>
                  </>
                ) : (
                  <p className="text-center text-xs text-slate-500" role="status">
                    Consultation en lecture seule : la réponse est réservée aux rôles commerciaux et administrateurs.
                  </p>
                )}
              </form>
            </>
          ) : (
            <div className="grid flex-1 place-items-center bg-[#f6f7f8] p-8 text-center">
              <div className="max-w-sm">
                <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-emerald-50 text-[#008060]">
                  <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
                    <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3h11A2.5 2.5 0 0 1 20 5.5v9a2.5 2.5 0 0 1-2.5 2.5H10l-5 4v-4.5a2.5 2.5 0 0 1-1-2V5.5Z" strokeLinejoin="round" />
                  </svg>
                </div>
                <p className="mt-4 text-sm font-bold text-slate-800">Sélectionnez une conversation</p>
                <p className="mt-1 text-xs leading-5 text-slate-500">Choisissez une demande dans la liste pour consulter ou envoyer des messages.</p>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
