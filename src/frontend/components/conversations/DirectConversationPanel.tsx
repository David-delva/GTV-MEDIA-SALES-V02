import React, { useEffect, useRef } from 'react';

export interface DirectMessageView {
  id: string;
  authorType: 'CLIENT' | 'SALES' | 'SYSTEM';
  body: string;
  createdAt: string;
}

/**
 * Fil de discussion direct entre un annonceur et l’équipe commerciale.
 * Contrairement à `ConversationPanel`, il n’y a pas de liste de demandes de
 * devis : le client écrit directement à son interlocuteur GTV.
 */
export function DirectConversationPanel({
  viewer,
  title,
  subtitle,
  messages,
  draft,
  onDraftChange,
  onSend,
  sending,
  error,
  placeholder = 'Écrire un message…',
  emptyTitle = 'Écrivez votre premier message',
  emptyText = 'Votre message sera transmis directement à l’équipe commerciale GTV Media Sales.',
}: {
  viewer: 'client' | 'commercial';
  title: string;
  subtitle?: string;
  messages: DirectMessageView[];
  draft: string;
  onDraftChange: (value: string) => void;
  onSend: () => void;
  sending: boolean;
  error: string | null;
  placeholder?: string;
  emptyTitle?: string;
  emptyText?: string;
}) {
  const endOfMessages = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endOfMessages.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  return (
    <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-4">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[#008060]">GTV Media Sales</p>
          <h2 className="mt-1 text-lg font-bold text-slate-900">{title}</h2>
          {subtitle && <p className="mt-1 text-[11px] text-slate-500">{subtitle}</p>}
        </div>
        <span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-bold text-emerald-800">
          {viewer === 'client' ? 'Client · Équipe GTV' : 'Commercial · Client'}
        </span>
      </header>

      <div className="flex min-h-[420px] flex-col">
        <div className="flex-1 space-y-3 overflow-y-auto bg-[#f6f7f8] px-4 py-5 sm:px-6">
          {messages.length === 0 ? (
            <div className="mx-auto mt-10 max-w-sm rounded-xl border border-slate-200 bg-white p-5 text-center shadow-sm">
              <p className="text-sm font-bold text-slate-800">{emptyTitle}</p>
              <p className="mt-2 text-xs leading-5 text-slate-500">{emptyText}</p>
            </div>
          ) : messages.map((message) => {
            const isOwn = viewer === 'client'
              ? message.authorType === 'CLIENT'
              : message.authorType === 'SALES';
            if (message.authorType === 'SYSTEM') {
              return (
                <p key={message.id} className="text-center text-[11px] text-slate-500">
                  {message.body}
                </p>
              );
            }
            return (
              <div key={message.id} className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}>
                <article className={`max-w-[min(88%,560px)] rounded-2xl px-4 py-3 shadow-sm ${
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
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(event) => onDraftChange(event.target.value)}
              maxLength={4000}
              rows={2}
              placeholder={placeholder}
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
        </form>
      </div>
    </section>
  );
}
