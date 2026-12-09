import { useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  ConversationPanel,
  type ConversationMessage,
  type ConversationSummary,
} from './ConversationPanel';
import {
  quoteWorkflowApi,
  type QuoteConversationDto,
  type QuoteMessageDto,
} from '../../services/api';

/**
 * Centre de conversations partagé par l’espace commercial et l’administration.
 * Les deux rôles lisent les mêmes fils rattachés aux demandes de devis ; le
 * commercial ne voit que son portefeuille, l’administration voit tout.
 */
export function ConversationCenter({
  viewer,
  readOnly = false,
}: {
  viewer: 'commercial' | 'admin';
  readOnly?: boolean;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const routeReference = searchParams.get('conversation');
  const [selectedReference, setSelectedReference] = useState<string | null>(routeReference);
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [messages, setMessages] = useState<ConversationMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const selectedConversation = conversations.find((item) => item.reference === selectedReference) ?? null;

  useEffect(() => {
    if (routeReference && conversations.some((item) => item.reference === routeReference)) {
      setSelectedReference(routeReference);
    }
  }, [routeReference, conversations]);

  useEffect(() => {
    let cancelled = false;
    const refresh = async () => {
      try {
        const result = await quoteWorkflowApi.conversations();
        if (!cancelled) {
          setConversations(result.data.map((item: QuoteConversationDto) => ({
            reference: item.reference,
            title: item.companyName || item.reference,
            subtitle: item.objective || item.status,
            preview: item.lastMessage ?? '',
            updatedAt: item.lastMessageAt,
            unreadCount: item.unreadCount,
          })));
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Impossible de charger les conversations.');
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    if (!selectedReference) {
      setMessages([]);
      return () => { cancelled = true; };
    }
    const refresh = async () => {
      try {
        const result = await quoteWorkflowApi.messages(selectedReference);
        if (!cancelled) {
          setMessages(result.data.map((message: QuoteMessageDto) => ({
            id: message.id,
            authorType: message.authorType,
            body: message.body,
            createdAt: message.createdAt,
            reference: message.reference,
          })));
          setConversations((current) => current.map((item) =>
            item.reference === selectedReference ? { ...item, unreadCount: 0 } : item
          ));
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) setError(loadError instanceof Error ? loadError.message : 'Impossible de charger cette conversation.');
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [selectedReference]);

  const selectConversation = (reference: string) => {
    setSelectedReference(reference);
    const next = new URLSearchParams(searchParams);
    next.set('conversation', reference);
    setSearchParams(next, { replace: true });
    setConversations((current) => current.map((item) =>
      item.reference === reference ? { ...item, unreadCount: 0 } : item
    ));
    setDraft('');
    setError(null);
  };

  const sendMessage = async () => {
    if (readOnly || !selectedConversation || !selectedReference || !draft.trim()) return;
    setSending(true);
    setError(null);
    try {
      const { data } = await quoteWorkflowApi.sendMessage(selectedReference, draft.trim());
      setMessages((current) => [...current, {
        id: data.id,
        authorType: data.authorType,
        body: data.body,
        createdAt: data.createdAt,
        reference: data.reference,
      }]);
      setConversations((current) => current.map((item) =>
        item.reference === selectedReference
          ? { ...item, preview: data.body, updatedAt: data.createdAt }
          : item
      ));
      setDraft('');
    } catch (sendError) {
      setError(sendError instanceof Error ? sendError.message : 'Impossible d’envoyer ce message.');
    } finally {
      setSending(false);
    }
  };

  return (
    <ConversationPanel
      viewer={viewer}
      conversations={conversations}
      selectedReference={selectedReference}
      messages={messages}
      draft={draft}
      onDraftChange={setDraft}
      onSelect={selectConversation}
      onSend={() => void sendMessage()}
      sending={sending}
      error={error}
      canReply={!readOnly}
    />
  );
}
