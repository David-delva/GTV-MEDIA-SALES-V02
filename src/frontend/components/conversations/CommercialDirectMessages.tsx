import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  quoteWorkflowApi,
  type ClientDirectConversationDto,
  type DirectMessageDto,
} from '../../services/api';
import { DirectConversationPanel, type DirectMessageView } from './DirectConversationPanel';

const REFRESH_MS = 15_000;

/**
 * Messagerie directe du commercial : une conversation par client, sans passer
 * par les demandes de devis. Le même fil est affiché dans l’espace annonceur.
 */
export function CommercialDirectMessages() {
  const [searchParams, setSearchParams] = useSearchParams();
  const routeClient = searchParams.get('client');
  const [conversations, setConversations] = useState<ClientDirectConversationDto[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(routeClient);
  const [messages, setMessages] = useState<DirectMessageDto[]>([]);
  const [search, setSearch] = useState('');
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = conversations.find((item) => item.advertiserId === selectedId) ?? null;
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    if (!needle) return conversations;
    return conversations.filter((item) =>
      item.companyName.toLowerCase().includes(needle) ||
      (item.contactName ?? '').toLowerCase().includes(needle) ||
      (item.contactEmail ?? '').toLowerCase().includes(needle)
    );
  }, [conversations, search]);

  const loadConversations = useCallback(async () => {
    try {
      const result = await quoteWorkflowApi.clientConversations();
      setConversations(result.data);
      setError(null);
      return result.data;
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les conversations.');
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      const rows = await loadConversations();
      if (!cancelled && rows && !selectedId && rows.length) {
        setSelectedId(rows.find((item) => item.unreadCount > 0)?.advertiserId ?? rows[0].advertiserId);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [loadConversations, selectedId]);

  useEffect(() => {
    if (!routeClient) return;
    if (routeClient !== selectedId) setSelectedId(routeClient);
  }, [routeClient, selectedId]);

  useEffect(() => {
    let cancelled = false;
    if (!selectedId) {
      setMessages([]);
      return () => { cancelled = true; };
    }
    const refresh = async () => {
      try {
        const result = await quoteWorkflowApi.clientMessages(selectedId);
        if (!cancelled) {
          setMessages(result.data);
          setConversations((current) => current.map((item) =>
            item.advertiserId === selectedId ? { ...item, unreadCount: 0 } : item
          ));
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Impossible de charger cette conversation.');
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), REFRESH_MS);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedId]);

  const selectConversation = (advertiserId: string) => {
    setSelectedId(advertiserId);
    const next = new URLSearchParams(searchParams);
    next.set('client', advertiserId);
    next.delete('conversation');
    setSearchParams(next, { replace: true });
    setConversations((current) => current.map((item) =>
      item.advertiserId === advertiserId ? { ...item, unreadCount: 0 } : item
    ));
    setDraft('');
    setError(null);
  };

  const sendMessage = async () => {
    if (!selectedId || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const { data } = await quoteWorkflowApi.sendClientMessage(selectedId, draft.trim());
      setMessages((current) => [...current, data]);
      setConversations((current) => current.map((item) =>
        item.advertiserId === selectedId
          ? { ...item, lastMessage: data.body, lastMessageAt: data.createdAt }
          : item
      ));
      setDraft('');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Impossible d’envoyer ce message.');
    } finally {
      setSending(false);
    }
  };

  const messageViews: DirectMessageView[] = messages.map((message) => ({
    id: message.id,
    authorType: message.authorType,
    body: message.body,
    createdAt: message.createdAt,
  }));

  return (
    <section className="grid gap-4 lg:grid-cols-[310px_minmax(0,1fr)]">
      <aside className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <div className="border-b border-slate-200 px-4 py-3">
          <p className="text-xs font-bold text-slate-800">Clients</p>
          <p className="mt-1 text-[11px] text-slate-500">{conversations.length} client(s)</p>
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Rechercher un client…"
            aria-label="Rechercher un client"
            className="mt-3 w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-[#008060] focus:ring-2 focus:ring-emerald-100"
          />
        </div>
        <div className="max-h-[560px] overflow-y-auto">
          {filtered.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs leading-5 text-slate-500">
              {conversations.length === 0
                ? 'Aucun client actif n’est encore disponible.'
                : 'Aucun client ne correspond à votre recherche.'}
            </p>
          ) : filtered.map((item) => (
            <button
              key={item.advertiserId}
              type="button"
              onClick={() => selectConversation(item.advertiserId)}
              aria-current={selectedId === item.advertiserId ? 'true' : undefined}
              className={`block w-full border-b border-slate-100 px-4 py-3 text-left transition hover:bg-slate-50 ${
                selectedId === item.advertiserId ? 'bg-emerald-50/40 shadow-[inset_3px_0_0_#008060]' : ''
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="min-w-0 truncate text-xs font-bold text-slate-800">{item.companyName}</span>
                {item.unreadCount > 0 && (
                  <span className="grid h-5 min-w-5 shrink-0 place-items-center rounded-full bg-[#008060] px-1 text-[10px] font-bold text-white">
                    {item.unreadCount > 99 ? '99+' : item.unreadCount}
                  </span>
                )}
              </div>
              <p className="mt-1 truncate text-[10px] font-semibold text-slate-500">
                {item.contactName ?? item.contactEmail ?? 'Contact principal'}
              </p>
              <p className="mt-1 truncate text-[11px] text-slate-500">
                {item.lastMessage || 'Démarrer la conversation'}
              </p>
            </button>
          ))}
        </div>
      </aside>

      {selected ? (
        <DirectConversationPanel
          viewer="commercial"
          title={selected.companyName}
          subtitle={selected.contactEmail ?? selected.contactName ?? 'Conversation directe'}
          messages={messageViews}
          draft={draft}
          onDraftChange={setDraft}
          onSend={() => void sendMessage()}
          sending={sending}
          error={error}
          emptyTitle="Démarrez la conversation"
          emptyText="Écrivez directement au contact principal de ce client, sans passer par une demande de devis."
        />
      ) : (
        <div className="grid min-h-[420px] place-items-center rounded-2xl border border-slate-200 bg-white p-8 text-center shadow-sm">
          <div className="max-w-sm">
            <p className="text-sm font-bold text-slate-800">Sélectionnez un client</p>
            <p className="mt-1 text-xs leading-5 text-slate-500">
              Choisissez un client dans la liste pour consulter la conversation ou lui écrire directement.
            </p>
          </div>
        </div>
      )}
    </section>
  );
}
