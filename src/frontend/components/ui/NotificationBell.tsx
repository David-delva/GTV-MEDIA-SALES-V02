import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { clientPortalApi, notificationsApi, type ClientPortalNotificationDto } from '../../services/api';

type NotificationItem = {
  id: string;
  title: string;
  body: string;
  event_code?: string;
  created_at: string;
  read_at: string | null;
  reference: string | null;
};

const SOUND_URL = encodeURI('/notifications/Shopify Sales Sound Effect  NO COPYRIGHT 🎤🎶.mp3');
const SOUND_SETTING_KEY = 'gtv_notifications_sound';

export function NotificationBell({
  mode = 'staff',
  tone = 'on-light',
  token,
  onClientMessage,
}: {
  mode?: 'staff' | 'client';
  tone?: 'on-light' | 'on-dark';
  token?: string;
  onClientMessage?: (reference: string) => void;
}) {
  const navigate = useNavigate();
  const audioRef = useRef<HTMLAudioElement>(null);
  const knownIds = useRef(new Set<string>());
  const initialized = useRef(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(
    () => window.localStorage.getItem(SOUND_SETTING_KEY) === 'on'
  );
  const [soundError, setSoundError] = useState<string | null>(null);

  const playSound = useCallback(async () => {
    if (!soundEnabled || !audioRef.current) return;
    try {
      audioRef.current.currentTime = 0;
      await audioRef.current.play();
      setSoundError(null);
    } catch {
      setSoundError('Le navigateur bloque le son. Cliquez sur « Activer le son » pour l’autoriser.');
    }
  }, [soundEnabled]);

  const refresh = useCallback(async () => {
    if (mode === 'client' && !token) return;
    try {
      let nextItems: NotificationItem[];
      let unreadCount: number;
      if (mode === 'client') {
        const result = await clientPortalApi.notifications(token!);
        nextItems = result.data.map((item: ClientPortalNotificationDto) => ({ ...item, reference: item.reference }));
        unreadCount = nextItems.length;
      } else {
        const [list, unread] = await Promise.all([notificationsApi.list(), notificationsApi.unreadCount()]);
        nextItems = list.data;
        unreadCount = unread.data.count;
      }

      const newUnread = nextItems.filter((item) => !item.read_at && !knownIds.current.has(item.id));
      if (initialized.current && newUnread.length) void playSound();
      nextItems.forEach((item) => knownIds.current.add(item.id));
      if (knownIds.current.size > 300) {
        knownIds.current = new Set(Array.from(knownIds.current).slice(-200));
      }
      initialized.current = true;
      setItems(nextItems);
      setCount(unreadCount);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Notifications indisponibles.');
    }
  }, [mode, token, playSound]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 15_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const toggleSound = async () => {
    if (soundEnabled) {
      setSoundEnabled(false);
      setSoundError(null);
      window.localStorage.setItem(SOUND_SETTING_KEY, 'off');
      return;
    }
    try {
      if (!audioRef.current) throw new Error('Audio indisponible.');
      audioRef.current.currentTime = 0;
      await audioRef.current.play();
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      setSoundEnabled(true);
      setSoundError(null);
      window.localStorage.setItem(SOUND_SETTING_KEY, 'on');
    } catch {
      setSoundEnabled(false);
      setSoundError('Impossible de lire le son. Vérifiez le volume et réessayez.');
    }
  };

  const markRead = async (item: NotificationItem) => {
    try {
      if (mode === 'client') {
        if (!token || !item.reference) return;
        if (item.reference === 'DIRECT') {
          await clientPortalApi.markDirectMessagesRead(token);
          const directUnread = items.filter((entry) => entry.reference === 'DIRECT' && !entry.read_at).length;
          setItems((current) => current.filter((entry) => entry.reference !== 'DIRECT'));
          setCount((current) => Math.max(0, current - directUnread));
          onClientMessage?.('DIRECT');
        } else {
          await clientPortalApi.markMessagesRead(token, item.reference);
          setItems((current) => current.filter((entry) => entry.reference !== item.reference));
          setCount((current) => Math.max(0, current - currentItemsForReference(item.reference!)));
          onClientMessage?.(item.reference);
        }
      } else {
        await notificationsApi.markRead(item.id);
        setItems((current) => current.map((entry) => entry.id === item.id ? { ...entry, read_at: new Date().toISOString() } : entry));
        setCount((current) => Math.max(0, current - 1));
        if (item.event_code === 'DIRECT_CLIENT_MESSAGE' && item.reference) {
          navigate(`/messagerie?client=${encodeURIComponent(item.reference)}`);
        } else if (item.event_code === 'CLIENT_MESSAGE' && item.reference) {
          navigate(`/messagerie?conversation=${encodeURIComponent(item.reference)}`);
        }
      }
      setOpen(false);
      setError(null);
    } catch (markError) {
      setError(markError instanceof Error ? markError.message : 'Impossible de marquer cette notification comme lue.');
    }
  };

  const currentItemsForReference = (reference: string) =>
    items.filter((item) => item.reference === reference && !item.read_at).length;

  return (
    <div className="relative">
      <audio ref={audioRef} src={SOUND_URL} preload="none" />
      <button
        type="button"
        aria-label={`Notifications, ${count} non lue(s)`}
        aria-expanded={open}
        onClick={() => { setOpen((value) => !value); if (!open) void refresh(); }}
        className={`relative grid h-9 w-9 place-items-center rounded-full border transition ${
          tone === 'on-dark'
            ? 'border-white/25 bg-white/10 text-white hover:bg-white/20'
            : 'border-slate-200 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50'
        }`}
      >
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9M10 21h4" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        {count > 0 && <span className="absolute -right-1 -top-1 grid min-h-4 min-w-4 place-items-center rounded-full bg-[#009A44] px-1 text-[9px] font-bold text-white ring-2 ring-white">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <div className="absolute right-0 top-12 z-50 w-[min(92vw,380px)] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3.5">
            <div>
              <strong className="text-sm text-slate-900">Notifications</strong>
              <p className="mt-0.5 text-[10px] text-slate-500">{count ? `${count} non lue(s)` : 'Tout est à jour'}</p>
            </div>
            <div className="flex items-center gap-3">
              <button type="button" onClick={() => void toggleSound()} className="text-[10px] font-bold text-[#008060] hover:underline">
                {soundEnabled ? 'Son activé' : 'Activer le son'}
              </button>
              <button type="button" onClick={() => void refresh()} aria-label="Actualiser les notifications" className="text-xs font-semibold text-slate-500 hover:text-slate-900">↻</button>
            </div>
          </div>
          {error && <p role="alert" className="px-4 py-2 text-xs text-red-600">{error}</p>}
          {soundError && <p role="status" className="border-b border-amber-100 bg-amber-50 px-4 py-2 text-[10px] leading-4 text-amber-800">{soundError}</p>}
          <div className="max-h-[420px] overflow-y-auto">
            {items.length === 0 ? (
              <p className="px-4 py-10 text-center text-sm text-slate-500">Aucune notification.</p>
            ) : items.map((item) => (
              <article key={item.id} className={`border-b border-slate-100 px-4 py-3 ${item.read_at ? 'bg-white' : 'bg-emerald-50/40'}`}>
                <div className="flex items-start gap-3">
                  <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${item.read_at ? 'bg-slate-200' : 'bg-[#008060]'}`} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-slate-800">{item.title}</p>
                    <p className="mt-1 line-clamp-3 whitespace-pre-wrap text-xs leading-5 text-slate-600">{item.body}</p>
                    <div className="mt-2 flex items-center justify-between gap-2">
                      <time className="text-[10px] text-slate-400">{new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(item.created_at))}</time>
                      {!item.read_at && (
                        <button type="button" onClick={() => void markRead(item)} className="text-[10px] font-bold text-[#008060] hover:underline">
                          {mode === 'client' || item.event_code === 'CLIENT_MESSAGE' || item.event_code === 'DIRECT_CLIENT_MESSAGE' ? 'Ouvrir' : 'Marquer comme lue'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <div className="border-t border-slate-100 px-4 py-2 text-[10px] text-slate-400">Actualisation automatique toutes les 15 secondes.</div>
        </div>
      )}
    </div>
  );
}
