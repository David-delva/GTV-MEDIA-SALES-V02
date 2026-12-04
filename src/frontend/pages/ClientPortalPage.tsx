import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { VisitorShell } from '../components/ui/AppShell';
import { NotificationBell } from '../components/ui/NotificationBell';
import { ConversationPanel, type ConversationMessage, type ConversationSummary } from '../components/conversations/ConversationPanel';
import {
  ApiError, clientPortalApi, downloadProtectedPdf,
  type ClientPortalInvoiceDto, type ClientPortalMessageDto, type ClientPortalQuoteDto, type ClientPortalRequestDto,
  type ClientPortalOrderDto, type ClientPortalCreditNoteDto, type VisitorCatalogDto,
  visitorApi,
} from '../services/api';
import { downloadXlsx, printTableAsPdf, type ExportCell } from '../../utils/exports';

type PortalTab = 'dashboard' | 'quotes' | 'messages' | 'orders' | 'invoices' | 'creditNotes' | 'catalogues' | 'profile';
const CLIENT_PORTAL_TOKEN_KEY = 'gtv_client_portal_token';

export function ClientPortalPage() {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [token, setToken] = useState(() => window.sessionStorage.getItem(CLIENT_PORTAL_TOKEN_KEY) ?? '');
  const [activeTab, setActiveTab] = useState<PortalTab>('dashboard');
  const [loginMode, setLoginMode] = useState<'otp' | 'password'>('otp');
  const [loginPassword, setLoginPassword] = useState('');
  const [passwordConfigured, setPasswordConfigured] = useState(false);
  const [authMethod, setAuthMethod] = useState<'OTP' | 'PASSWORD'>('OTP');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [profile, setProfile] = useState<{ email: string; contacts: Array<Record<string, string | null>> } | null>(null);
  const [quotes, setQuotes] = useState<ClientPortalQuoteDto[]>([]);
  const [requests, setRequests] = useState<ClientPortalRequestDto[]>([]);
  const [messages, setMessages] = useState<ClientPortalMessageDto[]>([]);
  const [selectedReference, setSelectedReference] = useState<string | null>(null);
  const [messageDraft, setMessageDraft] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [invoices, setInvoices] = useState<ClientPortalInvoiceDto[]>([]);
  const [orders, setOrders] = useState<ClientPortalOrderDto[]>([]);
  const [creditNotes, setCreditNotes] = useState<ClientPortalCreditNoteDto[]>([]);
  const [catalog, setCatalog] = useState<VisitorCatalogDto | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const initial = params.get('email');
    if (initial) setEmail(initial);
  }, []);

  const startLogin = async (event: React.FormEvent) => {
    event.preventDefault(); setLoading(true); setError(null); setNotice(null);
    try {
      const result = await clientPortalApi.startAuth(email.trim());
      setChallengeId(result.data.challengeId);
      setNotice(result.data.message + ' Consultez votre boîte mail.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Impossible de demander un code de connexion.');
    } finally { setLoading(false); }
  };

  const loadPortal = async (session: string) => {
    setLoading(true);
    try {
      const [me, quoteRows, invoiceRows, orderRows, creditNoteRows, catalogRows, requestRows, messageRows] = await Promise.all([
        clientPortalApi.me(session),
        clientPortalApi.quotes(session),
        clientPortalApi.invoices(session),
        clientPortalApi.orders(session),
        clientPortalApi.creditNotes(session),
        visitorApi.catalog(),
        clientPortalApi.requests(session),
        clientPortalApi.messages(session),
      ]);
      setProfile(me.data);
      setEmail(me.data.email);
      setPasswordConfigured(me.data.passwordConfigured);
      setAuthMethod(me.data.authMethod);
      setQuotes(quoteRows.data);
      setInvoices(invoiceRows.data);
      setOrders(orderRows.data);
      setCreditNotes(creditNoteRows.data);
      setCatalog(catalogRows.data);
      setRequests(requestRows.data);
      setMessages(messageRows.data);
      setError(null);
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        window.sessionStorage.removeItem(CLIENT_PORTAL_TOKEN_KEY);
        setToken('');
        setProfile(null);
      }
      setError(e instanceof Error ? e.message : 'Impossible de charger votre espace annonceur.');
    } finally { setLoading(false); }
  };

  useEffect(() => {
    if (token) void loadPortal(token);
  }, []);

  useEffect(() => {
    if (!token || activeTab !== 'messages' || !selectedReference) return;
    let cancelled = false;
    const refreshMessages = async () => {
      try {
        const result = await clientPortalApi.messages(token);
        if (!cancelled) setMessages(result.data);
      } catch (loadError) {
        if (!cancelled) setMessageError(loadError instanceof Error ? loadError.message : 'Impossible d’actualiser les messages.');
      }
    };
    const timer = window.setInterval(() => void refreshMessages(), 15_000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [token, activeTab, selectedReference]);

  const verifyLogin = async (event: React.FormEvent) => {
    event.preventDefault(); if (!challengeId) return;
    setLoading(true); setError(null); setNotice(null);
    try {
      const result = await clientPortalApi.verifyAuth(challengeId, code.trim());
      setToken(result.data.token);
      window.sessionStorage.setItem(CLIENT_PORTAL_TOKEN_KEY, result.data.token);
      await loadPortal(result.data.token);
      setNotice('Connexion établie. Votre session expire dans ' + result.data.expiresInDays + ' jours.');
      window.history.replaceState({}, '', window.location.pathname);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Code invalide ou expiré.');
    } finally { setLoading(false); }
  };

  const passwordLogin = async (event: React.FormEvent) => {
    event.preventDefault(); setLoading(true); setError(null); setNotice(null);
    try {
      const result = await clientPortalApi.loginWithPassword(email.trim(), loginPassword);
      setToken(result.data.token);
      window.sessionStorage.setItem(CLIENT_PORTAL_TOKEN_KEY, result.data.token);
      await loadPortal(result.data.token);
      setLoginPassword('');
      setNotice('Connexion établie par mot de passe.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Adresse e-mail ou mot de passe incorrect.');
    } finally { setLoading(false); }
  };

  const updateClientPassword = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null); setNotice(null);
    if (newPassword.length < 12 || new TextEncoder().encode(newPassword).length > 72) {
      setError('Le mot de passe doit contenir au moins 12 caractères et 72 octets maximum.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setError('Les deux nouveaux mots de passe ne correspondent pas.');
      return;
    }
    setLoading(true);
    try {
      await clientPortalApi.changePassword(token, {
        ...(passwordConfigured ? { currentPassword } : {}),
        newPassword,
      });
      setPasswordConfigured(true);
      setCurrentPassword(''); setNewPassword(''); setConfirmNewPassword('');
      setNotice('Votre mot de passe a été enregistré.');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Modification du mot de passe impossible.');
    } finally { setLoading(false); }
  };

  const download = async (path: string, name: string) => {
    try { await downloadProtectedPdf(path, name, token); }
    catch (e) { setError(e instanceof Error ? e.message : 'Téléchargement impossible.'); }
  };

  const logout = async () => {
    setLoading(true); setError(null); setNotice(null);
    let revocationFailed = false;
    try {
      if (token) await clientPortalApi.logout(token);
    } catch (e) {
      revocationFailed = true;
      setError(e instanceof Error ? e.message : 'La session serveur n’a pas pu être révoquée.');
    } finally {
      window.sessionStorage.removeItem(CLIENT_PORTAL_TOKEN_KEY);
      setToken(''); setProfile(null); setQuotes([]); setInvoices([]);
      setOrders([]); setCreditNotes([]); setCatalog(null); setRequests([]); setMessages([]);
      setSelectedReference(null); setMessageDraft('');
      setChallengeId(''); setCode(''); setPasswordConfigured(false); setAuthMethod('OTP');
      setLoginPassword(''); setCurrentPassword(''); setNewPassword(''); setConfirmNewPassword('');
      if (!revocationFailed) setNotice('Vous êtes déconnecté de votre espace annonceur.');
      setLoading(false);
    }
  };

  const requestDevisEmail = profile?.email ?? email;
  const unreadMessagesCount = messages.filter((message) => message.author_type === 'SALES' && !message.read_at).length;
  const openConversation = async (reference: string) => {
    setActiveTab('messages');
    setSelectedReference(reference);
    setMessageError(null);
    try {
      await clientPortalApi.markMessagesRead(token, reference);
      setMessages((current) => current.map((message) => (
        message.reference === reference && message.author_type === 'SALES'
          ? { ...message, read_at: message.read_at ?? new Date().toISOString() }
          : message
      )));
    } catch (readError) {
      setMessageError(readError instanceof Error ? readError.message : 'Impossible de marquer la conversation comme lue.');
    }
  };
  const sendClientMessage = async () => {
    const request = requests.find((item) => item.reference === selectedReference);
    if (!request || !messageDraft.trim()) return;
    setMessageSending(true);
    setMessageError(null);
    try {
      const result = await clientPortalApi.sendMessage(token, request.id, messageDraft.trim());
      setMessages((current) => [...current, result.data]);
      setMessageDraft('');
    } catch (sendError) {
      setMessageError(sendError instanceof Error ? sendError.message : 'Impossible d’envoyer ce message.');
    } finally {
      setMessageSending(false);
    }
  };
  const clientConversations: ConversationSummary[] = requests.map((request) => {
    const conversationMessages = messages.filter((message) => message.reference === request.reference);
    const lastMessage = conversationMessages[conversationMessages.length - 1];
    return {
      reference: request.reference,
      title: request.objective || request.reference,
      subtitle: request.status,
      preview: lastMessage?.body ?? '',
      updatedAt: lastMessage?.created_at ?? request.submittedAt,
      unreadCount: conversationMessages.filter((message) => message.author_type === 'SALES' && !message.read_at).length,
    };
  });

  const tabs: Array<{ id: PortalTab; label: string; count: number }> = [
    { id: 'dashboard', label: 'Dashboard', count: 0 },
    { id: 'quotes', label: 'Devis', count: quotes.length },
    { id: 'messages', label: 'Messages', count: unreadMessagesCount },
    { id: 'orders', label: 'Commandes', count: orders.length },
    { id: 'invoices', label: 'Factures', count: invoices.length },
    { id: 'creditNotes', label: 'Avoirs', count: creditNotes.length },
    { id: 'catalogues', label: 'Catalogues et tarifs', count: catalog?.lines.length ?? 0 },
    { id: 'profile', label: 'Interface client', count: 0 },
  ];
  const activeExport = useMemo(() => clientExportRows(activeTab, {
    quotes, orders, invoices, creditNotes, catalog,
  }), [activeTab, quotes, orders, invoices, creditNotes, catalog]);
  const exportActiveTab = (format: 'xlsx' | 'pdf') => {
    if (!activeExport) return;
    try {
      if (format === 'xlsx') downloadXlsx(`espace-client-${activeTab}.xlsx`, tabs.find((tab) => tab.id === activeTab)?.label ?? activeTab, activeExport.headers, activeExport.rows);
      else printTableAsPdf(tabs.find((tab) => tab.id === activeTab)?.label ?? activeTab, activeExport.headers, activeExport.rows);
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export impossible.');
    }
  };

  return (
    <VisitorShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <div className="mb-7 max-w-2xl">
          <p className="text-xs font-bold uppercase tracking-[0.18em] text-[#009A44]">Espace annonceur sécurisé</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-slate-900">Votre espace client</h1>
          <p className="mt-3 text-sm leading-6 text-slate-600">Consultez vos devis, commandes, factures et avoirs, puis préparez une nouvelle demande à partir du catalogue GTV.</p>
        </div>
        {error && <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">{error}</p>}
        {notice && <p role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</p>}

        {!token ? (
          <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
            <div className="mb-5"><h2 className="text-xl font-bold text-slate-900">Connexion par e-mail</h2><p className="mt-1 text-sm text-slate-500">Un code à usage unique sera envoyé à l’adresse e-mail associée à votre dossier annonceur.</p></div>
            <div className="mb-4 flex gap-2 rounded-lg bg-slate-50 p-1">
              <button type="button" onClick={() => { setLoginMode('otp'); setChallengeId(''); }} className={`flex-1 rounded-md px-3 py-2 text-xs font-bold ${loginMode === 'otp' ? 'bg-white text-[#0055B8] shadow-sm' : 'text-slate-500'}`}>Code e-mail</button>
              <button type="button" onClick={() => { setLoginMode('password'); setChallengeId(''); }} className={`flex-1 rounded-md px-3 py-2 text-xs font-bold ${loginMode === 'password' ? 'bg-white text-[#0055B8] shadow-sm' : 'text-slate-500'}`}>Mot de passe</button>
            </div>
            {loginMode === 'password' ? (
              <form onSubmit={passwordLogin} className="space-y-4">
                <label className="block text-xs font-semibold text-slate-600">Adresse e-mail
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="form-control mt-2" autoComplete="email" />
                </label>
                <label className="block text-xs font-semibold text-slate-600">Mot de passe
                  <input type="password" required value={loginPassword} onChange={(e) => setLoginPassword(e.target.value)} className="form-control mt-2" autoComplete="current-password" />
                </label>
                <button type="submit" disabled={loading || !email || !loginPassword} className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Connexion…' : 'Se connecter'}</button>
              </form>
            ) : !challengeId ? (
              <form onSubmit={startLogin} className="space-y-4">
                <label className="block text-xs font-semibold text-slate-600">Adresse e-mail professionnelle
                  <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="form-control mt-2" placeholder="nom@entreprise.com" />
                </label>
                <button type="submit" disabled={loading} className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Envoi…' : 'Recevoir mon code'}</button>
              </form>
            ) : (
              <form onSubmit={verifyLogin} className="space-y-4">
                <p className="rounded-lg bg-slate-50 p-3 text-xs text-slate-600">Code demandé pour <strong>{email}</strong>. Il expire après 10 minutes.</p>
                <label className="block text-xs font-semibold text-slate-600">Code à 6 chiffres
                  <input inputMode="numeric" autoComplete="one-time-code" required maxLength={6} pattern="[0-9]{6}" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} className="form-control mt-2 text-center text-xl tracking-[0.35em]" placeholder="000000" />
                </label>
                <button type="submit" disabled={loading || code.length !== 6} className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Vérification…' : 'Ouvrir mon espace'}</button>
                <button type="button" onClick={() => { setChallengeId(''); setCode(''); }} className="w-full py-2 text-xs font-semibold text-slate-500 hover:text-[#0055B8]">Changer d’adresse ou demander un nouveau code</button>
              </form>
            )}
            <p className="mt-5 text-[11px] leading-5 text-slate-400">Réservé aux adresses e-mail déjà associées à un annonceur dans les dossiers GTV Media Sales.</p>
          </section>
        ) : (
          <section className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
              <div><p className="text-xs font-bold uppercase tracking-wide text-[#009A44]">Session authentifiée</p><h2 className="mt-1 font-bold text-slate-900">{profile?.contacts[0]?.company_name ?? 'Annonceur'}</h2><p className="text-xs text-slate-500">{profile?.email ?? email}</p></div>
              <div className="flex items-center gap-2">
                <NotificationBell mode="client" token={token} onClientMessage={(reference) => { void openConversation(reference); }} />
                <button type="button" disabled={loading} onClick={() => void logout()} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-slate-600 hover:bg-slate-50 disabled:opacity-50">Se déconnecter</button>
              </div>
            </div>
            <div className="flex gap-1 overflow-x-auto rounded-xl border border-slate-200 bg-white p-1">
              {tabs.map((tab) => <button key={tab.id} type="button" onClick={() => setActiveTab(tab.id)} className={'shrink-0 rounded-lg px-3 py-2.5 text-xs font-bold ' + (activeTab === tab.id ? 'bg-[#0055B8] text-white' : 'text-slate-500 hover:bg-slate-50')}>{tab.label} <span className="ml-1 opacity-70">{tab.count}</span></button>)}
            </div>
            {activeExport && <div className="flex justify-end gap-2">
              <button type="button" disabled={!activeExport.rows.length} onClick={() => exportActiveTab('xlsx')} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter Excel</button>
              <button type="button" disabled={!activeExport.rows.length} onClick={() => exportActiveTab('pdf')} className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40">Exporter PDF</button>
            </div>}
            {loading ? <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">Chargement de votre espace…</div> : (
              <>
                {activeTab === 'dashboard' && <section className="space-y-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-5"><p className="text-xs font-bold uppercase tracking-wide text-[#009A44]">Tableau de bord client</p><h3 className="mt-1 text-lg font-bold text-slate-900">{profile?.contacts[0]?.company_name ?? 'Votre entreprise'}</h3><p className="mt-1 text-sm text-slate-500">Retrouvez ici vos devis, bons de commande, factures et avoirs.</p></div>
                  <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                    <Mini label="Devis" value={String(quotes.length)} />
                    <Mini label="Commandes" value={String(orders.length)} />
                    <Mini label="Factures à régler" value={money(invoices.reduce((sum, invoice) => sum + invoice.balance, 0), 'XAF')} />
                    <Mini label="Avoirs émis" value={String(creditNotes.length)} />
                    <Mini label="Messages non lus" value={String(unreadMessagesCount)} />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => setActiveTab('quotes')} className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white">Voir mes devis</button>
                    <Link to="/campagne" state={{ email: requestDevisEmail }} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-bold text-[#0055B8]">Créer une demande de devis</Link>
                    <button type="button" onClick={() => setActiveTab('catalogues')} className="rounded-lg border border-slate-200 px-4 py-2.5 text-xs font-bold text-slate-600">Consulter les tarifs</button>
                  </div>
                </section>}

                {activeTab === 'quotes' && <section className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-500">Consultez vos devis et créez une demande si nécessaire.</p><Link to="/campagne" state={{ email: requestDevisEmail }} className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white">Créer une demande de devis</Link></div>
                  {quotes.length === 0 ? <Empty text="Aucun devis n’est encore associé à votre adresse e-mail." /> : quotes.map((q) => (
                  <article key={q.id} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap items-start justify-between gap-3"><div><p className="text-xs font-bold uppercase text-[#0055B8]">{q.quote_number} · version {q.version}</p><h3 className="mt-1 font-bold text-slate-900">{q.objective || 'Proposition commerciale'}</h3><p className="mt-1 text-xs text-slate-500">Demande {q.reference} · Validité : {q.valid_until || 'non précisée'}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold">{q.status}</span></div>
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><strong className="text-lg text-slate-900">{money(q.total_ttc, q.currency)} TTC</strong><button type="button" onClick={() => void download('/client-portal/quotes/' + q.id + '/pdf', 'devis-' + q.quote_number + '.pdf')} className="rounded-lg border border-[#0055B8]/20 px-3 py-2 text-xs font-bold text-[#0055B8]">Télécharger le devis PDF</button></div>
                  </article>
                ))}</section>}

                {activeTab === 'messages' && (
                  <ConversationPanel
                    viewer="client"
                    conversations={clientConversations}
                    selectedReference={selectedReference}
                    messages={messages.map((message): ConversationMessage => ({
                      id: message.id,
                      authorType: message.author_type,
                      body: message.body,
                      createdAt: message.created_at,
                      reference: message.reference,
                    }))}
                    draft={messageDraft}
                    onDraftChange={setMessageDraft}
                    onSelect={(reference) => { void openConversation(reference); }}
                    onSend={() => { void sendClientMessage(); }}
                    sending={messageSending}
                    error={messageError}
                  />
                )}

                {activeTab === 'orders' && <section className="surface-card overflow-x-auto">{orders.length === 0 ? <Empty text="Aucun bon de commande enregistré." /> : <table className="w-full min-w-[820px] text-left text-sm"><thead className="bg-slate-50 text-[10px] uppercase text-slate-400"><tr><th className="px-4 py-3">Bon GTV</th><th>Votre référence</th><th>Devis</th><th>Montant TTC</th><th>Statut</th><th>Date</th><th>Document</th></tr></thead><tbody className="divide-y divide-slate-100">{orders.map((order) => <tr key={order.id}><td className="px-4 py-3 font-semibold">{order.order_number}</td><td>{order.client_order_number}</td><td>{order.quote_number}</td><td>{money(order.amount_ttc, order.currency)}</td><td>{order.status}</td><td>{new Date(order.created_at).toLocaleDateString('fr-FR')}</td><td><button type="button" onClick={() => void download(`/client-portal/orders/${order.id}/pdf`, `bon-commande-${order.order_number}.pdf`)} className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-bold text-[#0055B8]">Télécharger PDF</button></td></tr>)}</tbody></table>}</section>}

                {activeTab === 'creditNotes' && <section className="grid gap-3">{creditNotes.length === 0 ? <Empty text="Aucun avoir émis n’est disponible." /> : creditNotes.map((item) => <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-bold text-slate-900">{item.credit_note_number}</h3><p className="mt-1 text-xs text-slate-500">Facture {item.invoice_number} · {item.reason}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold">{item.status}</span></div><div className="mt-3 grid gap-3 sm:grid-cols-4"><Mini label="Montant HT" value={money(item.amount_ht, item.currency)} /><Mini label={`TVA ${item.tva_rate}%`} value={money(item.amount_tva, item.currency)} /><Mini label={`CSS ${item.css_rate}%`} value={money(item.amount_css, item.currency)} /><Mini label="Montant TTC" value={money(item.amount_ttc, item.currency)} /></div></article>)}</section>}

                {activeTab === 'catalogues' && <section className="space-y-4"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm text-slate-500">Formats, horaires et tarifs actuellement publiés.</p><Link to="/campagne" state={{ email: requestDevisEmail }} className="rounded-lg bg-[#0055B8] px-4 py-2.5 text-xs font-bold text-white">Lancer une demande de devis</Link></div>{!catalog?.lines.length ? <Empty text="Aucun tarif publié pour le moment." /> : <div className="grid gap-3 md:grid-cols-2">{catalog.lines.map((line, index) => <article key={`${line.formatId}-${line.daypart}-${line.channel}-${index}`} className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex justify-between gap-3"><div><h3 className="font-bold text-slate-900">{line.formatLabel}</h3><p className="mt-1 text-xs text-slate-500">{line.category} · {line.channel} · {line.daypart}</p></div><strong className="text-sm text-[#0055B8]">{money(line.grossPrice, line.currency)}</strong></div><p className="mt-3 text-xs text-slate-400">Remise maximale indicative : {line.discountMaxPct}%</p></article>)}</div>}</section>}

                {activeTab === 'profile' && <section className="mx-auto max-w-xl rounded-2xl border border-slate-200 bg-white p-5 sm:p-6">
                  <h3 className="font-bold text-slate-900">Modifier mon mot de passe</h3>
                  <p className="mt-1 text-sm text-slate-500">{passwordConfigured ? authMethod === 'PASSWORD' ? 'Saisissez votre mot de passe actuel avant de le remplacer.' : 'Votre connexion par code e-mail permet de modifier le mot de passe ou de le réinitialiser.' : 'Aucun mot de passe n’est encore configuré. Après enregistrement, vous pourrez vous connecter par code e-mail ou mot de passe.'}</p>
                  <form onSubmit={(event) => void updateClientPassword(event)} className="mt-4 space-y-3">
                    {passwordConfigured && authMethod === 'PASSWORD' && <label className="block text-xs font-semibold text-slate-600">Mot de passe actuel<input required type="password" autoComplete="current-password" value={currentPassword} onChange={(event) => setCurrentPassword(event.target.value)} className="form-control mt-2" /></label>}
                    <label className="block text-xs font-semibold text-slate-600">Nouveau mot de passe<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} className="form-control mt-2" /></label>
                    <label className="block text-xs font-semibold text-slate-600">Confirmer le nouveau mot de passe<input required type="password" minLength={12} maxLength={72} autoComplete="new-password" value={confirmNewPassword} onChange={(event) => setConfirmNewPassword(event.target.value)} className="form-control mt-2" /></label>
                    <button type="submit" disabled={loading} className="w-full rounded-lg bg-[#0055B8] px-4 py-3 text-sm font-bold text-white disabled:opacity-50">{loading ? 'Enregistrement…' : 'Enregistrer mon mot de passe'}</button>
                  </form>
                </section>}

                {activeTab === 'invoices' && <section className="grid gap-3">{invoices.length === 0 ? <Empty text="Aucune facture n’est disponible." /> : invoices.map((i) => (
                  <article key={i.id} className="rounded-xl border border-slate-200 bg-white p-5">
                    <div className="flex flex-wrap justify-between gap-2"><div><h3 className="font-bold text-slate-900">{i.invoice_number}</h3><p className="mt-1 text-xs text-slate-500">Demande {i.reference} · échéance {i.due_date || 'non définie'}</p></div><span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-bold">{i.status}</span></div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4"><Mini label="Montant TTC" value={money(i.amount_ttc, 'XAF')} /><Mini label="Payé" value={money(i.paid_amount, 'XAF')} /><Mini label="Avoirs émis" value={money(i.credited_amount, 'XAF')} /><Mini label="Solde" value={money(i.balance, 'XAF')} /></div>
                    <button type="button" onClick={() => void download(`/client-portal/invoices/${i.id}/pdf`, `facture-${i.invoice_number}.pdf`)} className="mt-4 rounded-lg border border-[#0055B8]/20 px-3 py-2 text-xs font-bold text-[#0055B8]">Télécharger la facture PDF</button>
                    {i.payments?.length > 0 && <div className="mt-4 border-t border-slate-100 pt-3"><p className="mb-2 text-xs font-bold text-slate-700">Historique des paiements</p>{i.payments.map((p) => <p key={p.id} className="py-1 text-xs text-slate-500">{new Date(p.paidAt).toLocaleDateString('fr-FR')} · {money(Number(p.amount), 'XAF')} · {p.method} {p.reference ? '· ' + p.reference : ''}</p>)}</div>}
                  </article>
                ))}</section>}

              </>
            )}
          </section>
        )}
      </main>
    </VisitorShell>
  );
}

function Empty({ text }: { text: string }) { return <div className="rounded-xl bg-slate-50 px-5 py-8 text-center text-sm text-slate-500">{text}</div>; }
function Mini({ label, value }: { label: string; value: string }) { return <div className="rounded-lg bg-slate-50 p-3"><p className="text-[10px] font-bold uppercase text-slate-400">{label}</p><p className="mt-1 break-words text-sm font-bold text-slate-800">{value}</p></div>; }
function money(value: number, currency: string) { return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 0 }).format(value) + ' ' + currency; }

function clientExportRows(tab: PortalTab, data: {
  quotes: ClientPortalQuoteDto[]; orders: ClientPortalOrderDto[]; invoices: ClientPortalInvoiceDto[];
  creditNotes: ClientPortalCreditNoteDto[]; catalog: VisitorCatalogDto | null;
}): { headers: string[]; rows: ExportCell[][] } | null {
  switch (tab) {
    case 'quotes': return { headers: ['Devis', 'Version', 'Objet', 'Référence', 'Montant HT', 'Montant TTC', 'Statut'], rows: data.quotes.map((item) => [item.quote_number, item.version, item.objective, item.reference, item.total_ht, item.total_ttc, item.status]) };
    case 'orders': return { headers: ['Bon GTV', 'Référence client', 'Devis', 'Montant TTC', 'Statut', 'Date'], rows: data.orders.map((item) => [item.order_number, item.client_order_number, item.quote_number, item.amount_ttc, item.status, item.created_at]) };
    case 'invoices': return { headers: ['Facture', 'Montant TTC', 'Payé', 'Avoirs', 'Solde', 'Échéance', 'Statut'], rows: data.invoices.map((item) => [item.invoice_number, item.amount_ttc, item.paid_amount, item.credited_amount, item.balance, item.due_date, item.status]) };
    case 'creditNotes': return { headers: ['Avoir', 'Facture', 'Montant HT', 'TVA', 'CSS', 'Montant TTC', 'Motif', 'Statut'], rows: data.creditNotes.map((item) => [item.credit_note_number, item.invoice_number, item.amount_ht, item.amount_tva, item.amount_css, item.amount_ttc, item.reason, item.status]) };
    case 'catalogues': return { headers: ['Format', 'Canal', 'Tranche', 'Prix brut', 'Remise max'], rows: (data.catalog?.lines ?? []).map((item) => [item.formatLabel, item.channel, item.daypart, item.grossPrice, item.discountMaxPct]) };
    default: return null;
  }
}
