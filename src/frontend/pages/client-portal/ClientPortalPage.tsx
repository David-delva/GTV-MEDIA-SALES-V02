import { useEffect, useMemo, useState } from 'react';
import { VisitorShell } from '../../components/ui/AppShell';
import {
  ApiError,
  clientPortalApi,
  visitorApi,
  type ClientPortalDocumentType,
  type ClientPortalMessageDto,
  type ClientPortalRequestDto,
  type ClientPortalSalesDocumentDto,
  type ClientPortalSalesSummaryDto,
  type DirectMessageDto,
  type VisitorCatalogDto,
} from '../../services/api';
import { downloadXlsx, printTableAsPdf, type ExportCell } from '../../../utils/exports';
import { PortalCatalogue } from './PortalCatalogue';
import { PortalDashboard } from './PortalDashboard';
import { PortalDocuments } from './PortalDocuments';
import { PortalHeader } from './PortalHeader';
import { PortalLogin } from './PortalLogin';
import { PortalMessages } from './PortalMessages';
import { PortalProfile } from './PortalProfile';
import { PortalTabs, portalDocumentLabel, type PortalTab } from './portalUi';

const CLIENT_PORTAL_TOKEN_KEY = 'gtv_client_portal_token';

type ClientProfile = {
  email: string;
  contacts: Array<Record<string, string | null>>;
  passwordConfigured: boolean;
  authMethod: 'OTP' | 'PASSWORD';
};

const DOCUMENT_TAB_TYPE: Partial<Record<PortalTab, ClientPortalDocumentType>> = {
  quotes: 'DEVIS',
  orders: 'BON_COMMANDE',
  invoices: 'FACTURE',
  creditNotes: 'AVOIR',
};

const TYPE_TAB: Record<ClientPortalDocumentType, PortalTab> = {
  DEVIS: 'quotes',
  BON_COMMANDE: 'orders',
  FACTURE: 'invoices',
  AVOIR: 'creditNotes',
};

/**
 * Espace client annonceur.
 *
 * La page orchestre la session, les données et les exports ; l’affichage est
 * réparti dans des composants dédiés sous `pages/client-portal`. Les documents
 * proviennent d’une lecture unifiée (module Ventes + historique) filtrée par
 * l’annonceur de l’adresse authentifiée.
 */
export function ClientPortalPage() {
  const [token, setToken] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    // Un lien d’activation ou de réinitialisation doit toujours ouvrir le
    // formulaire, même si une session existe déjà dans cet onglet.
    if (params.get('activation') || params.get('reset')) return '';
    return window.sessionStorage.getItem(CLIENT_PORTAL_TOKEN_KEY) ?? '';
  });
  const [loginEmail] = useState(
    () => new URLSearchParams(window.location.search).get('email') ?? ''
  );
  const [activeTab, setActiveTab] = useState<PortalTab>('dashboard');
  const [profile, setProfile] = useState<ClientProfile | null>(null);
  const [summary, setSummary] = useState<ClientPortalSalesSummaryDto | null>(null);
  const [documents, setDocuments] = useState<ClientPortalSalesDocumentDto[]>([]);
  const [requests, setRequests] = useState<ClientPortalRequestDto[]>([]);
  const [messages, setMessages] = useState<ClientPortalMessageDto[]>([]);
  const [directMessages, setDirectMessages] = useState<DirectMessageDto[]>([]);
  const [catalog, setCatalog] = useState<VisitorCatalogDto | null>(null);
  const [selectedReference, setSelectedReference] = useState<string | null>(null);
  const [messageMode, setMessageMode] = useState<'direct' | 'requests'>('direct');
  const [messageDraft, setMessageDraft] = useState('');
  const [messageSending, setMessageSending] = useState(false);
  const [messageError, setMessageError] = useState<string | null>(null);
  const [directDraft, setDirectDraft] = useState('');
  const [directSending, setDirectSending] = useState(false);
  const [directError, setDirectError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const loadPortal = async (session: string): Promise<boolean> => {
    setLoading(true);
    try {
      const [me, summaryResult, documentResult, catalogResult, requestResult, messageResult, directResult] = await Promise.all([
        clientPortalApi.me(session),
        clientPortalApi.salesSummary(session),
        clientPortalApi.salesDocuments(session),
        visitorApi.catalog(),
        clientPortalApi.requests(session),
        clientPortalApi.messages(session),
        clientPortalApi.directMessages(session),
      ]);
      setProfile(me.data);
      setSummary(summaryResult.data);
      setDocuments(documentResult.data);
      setCatalog(catalogResult.data);
      setRequests(requestResult.data);
      setMessages(messageResult.data);
      setDirectMessages(directResult.data);
      setError(null);
      return true;
    } catch (loadError) {
      if (loadError instanceof ApiError && loadError.status === 401) {
        window.sessionStorage.removeItem(CLIENT_PORTAL_TOKEN_KEY);
        setToken('');
        setProfile(null);
      }
      setError(loadError instanceof Error ? loadError.message : 'Impossible de charger votre espace annonceur.');
      return false;
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (token) void loadPortal(token);
    // Chargement initial de la session restaurée depuis l’onglet courant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const refreshMessages = async () => {
      try {
        const [result, direct] = await Promise.all([
          clientPortalApi.messages(token),
          clientPortalApi.directMessages(token),
        ]);
        if (!cancelled) {
          setMessages(result.data);
          setDirectMessages(direct.data);
        }
      } catch (loadError) {
        if (!cancelled && loadError instanceof ApiError && loadError.status === 401) {
          window.sessionStorage.removeItem(CLIENT_PORTAL_TOKEN_KEY);
          setToken('');
          setProfile(null);
        }
      }
    };
    const timer = window.setInterval(() => void refreshMessages(), 20_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [token]);

  const handleAuthenticated = async (nextToken: string, method: 'otp' | 'password') => {
    setToken(nextToken);
    window.sessionStorage.setItem(CLIENT_PORTAL_TOKEN_KEY, nextToken);
    const loaded = await loadPortal(nextToken);
    if (loaded) {
      setNotice(
        method === 'password'
          ? 'Connexion établie par mot de passe.'
          : 'Connexion établie. Votre espace annonceur est à jour.'
      );
    }
  };

  const logout = async () => {
    setLoading(true);
    setError(null);
    setNotice(null);
    let revocationFailed = false;
    try {
      if (token) await clientPortalApi.logout(token);
    } catch (logoutError) {
      revocationFailed = true;
      setError(logoutError instanceof Error ? logoutError.message : 'La session serveur n’a pas pu être révoquée.');
    } finally {
      window.sessionStorage.removeItem(CLIENT_PORTAL_TOKEN_KEY);
      setToken('');
      setProfile(null);
      setSummary(null);
      setDocuments([]);
      setRequests([]);
      setMessages([]);
      setDirectMessages([]);
      setCatalog(null);
      setSelectedReference(null);
      setMessageMode('direct');
      setMessageDraft('');
      setMessageError(null);
      setDirectDraft('');
      setDirectError(null);
      setActiveTab('dashboard');
      if (!revocationFailed) setNotice('Vous êtes déconnecté de votre espace annonceur.');
      setLoading(false);
    }
  };

  const refreshDocuments = async () => {
    if (!token) return;
    const [summaryResult, documentResult] = await Promise.all([
      clientPortalApi.salesSummary(token),
      clientPortalApi.salesDocuments(token),
    ]);
    setSummary(summaryResult.data);
    setDocuments(documentResult.data);
  };

  const openConversation = async (reference: string) => {
    setActiveTab('messages');
    setMessageMode('requests');
    setSelectedReference(reference);
    setMessageError(null);
    if (!token) return;
    try {
      await clientPortalApi.markMessagesRead(token, reference);
      setMessages((current) =>
        current.map((message) =>
          message.reference === reference && message.author_type === 'SALES'
            ? { ...message, read_at: message.read_at ?? new Date().toISOString() }
            : message
        )
      );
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

  const openDirectConversation = async () => {
    setActiveTab('messages');
    setMessageMode('direct');
    setDirectError(null);
    if (!token) return;
    try {
      await clientPortalApi.markDirectMessagesRead(token);
      setDirectMessages((current) =>
        current.map((message) =>
          message.authorType === 'SALES'
            ? { ...message, readAt: message.readAt ?? new Date().toISOString() }
            : message
        )
      );
    } catch (readError) {
      setDirectError(readError instanceof Error ? readError.message : 'Impossible de marquer la conversation comme lue.');
    }
  };

  const openClientNotification = async (reference: string) => {
    if (reference === 'DIRECT') {
      await openDirectConversation();
      return;
    }
    await openConversation(reference);
  };

  const sendDirectClientMessage = async () => {
    if (!directDraft.trim()) return;
    setDirectSending(true);
    setDirectError(null);
    try {
      const result = await clientPortalApi.sendDirectMessage(token, directDraft.trim());
      setDirectMessages((current) => [...current, result.data]);
      setDirectDraft('');
    } catch (sendError) {
      setDirectError(sendError instanceof Error ? sendError.message : 'Impossible d’envoyer ce message.');
    } finally {
      setDirectSending(false);
    }
  };

  const companyName = profile?.contacts[0]?.company_name || 'Votre entreprise';
  const requestDevisState = useMemo(
    () => ({ email: profile?.email ?? loginEmail, clientPortalToken: token }),
    [profile?.email, loginEmail, token]
  );
  const directUnreadCount = directMessages.filter(
    (message) => message.authorType === 'SALES' && !message.readAt
  ).length;
  const unreadMessagesCount = messages.filter(
    (message) => message.author_type === 'SALES' && !message.read_at
  ).length + directUnreadCount;

  useEffect(() => {
    if (!token || activeTab !== 'messages' || messageMode !== 'direct' || directUnreadCount === 0) return;
    let cancelled = false;
    const markDirectRead = async () => {
      try {
        await clientPortalApi.markDirectMessagesRead(token);
        if (!cancelled) {
          setDirectMessages((current) =>
            current.map((message) =>
              message.authorType === 'SALES'
                ? { ...message, readAt: message.readAt ?? new Date().toISOString() }
                : message
            )
          );
        }
      } catch (readError) {
        if (!cancelled) setDirectError(readError instanceof Error ? readError.message : 'Impossible de marquer les messages comme lus.');
      }
    };
    void markDirectRead();
    return () => { cancelled = true; };
  }, [token, activeTab, messageMode, directUnreadCount]);

  const conversations = useMemo(
    () =>
      requests.map((request) => {
        const conversationMessages = messages.filter((message) => message.reference === request.reference);
        const lastMessage = conversationMessages[conversationMessages.length - 1];
        return {
          reference: request.reference,
          title: request.objective || request.reference,
          subtitle: request.status,
          preview: lastMessage?.body ?? '',
          updatedAt: lastMessage?.created_at ?? request.submittedAt,
          unreadCount: conversationMessages.filter(
            (message) => message.author_type === 'SALES' && !message.read_at
          ).length,
        };
      }),
    [requests, messages]
  );

  const tabs = useMemo(
    () => [
      { id: 'dashboard' as PortalTab, label: 'Tableau de bord', count: 0 },
      { id: 'quotes' as PortalTab, label: 'Devis', count: summary?.counts.quotes ?? 0 },
      { id: 'orders' as PortalTab, label: 'Commandes', count: summary?.counts.orders ?? 0 },
      { id: 'invoices' as PortalTab, label: 'Factures', count: summary?.counts.invoices ?? 0 },
      { id: 'creditNotes' as PortalTab, label: 'Avoirs', count: summary?.counts.creditNotes ?? 0 },
      { id: 'messages' as PortalTab, label: 'Messages', count: unreadMessagesCount },
      { id: 'catalogues' as PortalTab, label: 'Catalogues et tarifs', count: catalog?.lines.length ?? 0 },
      { id: 'profile' as PortalTab, label: 'Interface client', count: 0 },
    ],
    [summary, unreadMessagesCount, catalog]
  );

  const activeExport = useMemo(
    () => clientExportRows(activeTab, documents, catalog),
    [activeTab, documents, catalog]
  );

  const exportActiveTab = (format: 'xlsx' | 'pdf') => {
    if (!activeExport) return;
    try {
      const title = tabs.find((tab) => tab.id === activeTab)?.label ?? activeTab;
      if (format === 'xlsx') {
        downloadXlsx(`espace-client-${activeTab}.xlsx`, title, activeExport.headers, activeExport.rows);
      } else {
        printTableAsPdf(title, activeExport.headers, activeExport.rows);
      }
    } catch (exportError) {
      setError(exportError instanceof Error ? exportError.message : 'Export impossible.');
    }
  };

  const openDocument = (document: ClientPortalSalesDocumentDto) => {
    setActiveTab(TYPE_TAB[document.documentType]);
  };

  const documentType = DOCUMENT_TAB_TYPE[activeTab];

  return (
    <VisitorShell>
      <main className="mx-auto max-w-6xl px-4 py-10 sm:px-6 lg:px-8">
        <header className="mb-7 max-w-2xl">
            <p className="text-sm font-medium text-[#477367]">Espace annonceur sécurisé</p>
            <h1 className="mt-2 text-3xl font-semibold tracking-tight text-[#23353c]">Votre espace client</h1>
            <p className="mt-3 text-sm leading-6 text-slate-600">
              Consultez vos devis, commandes, factures et avoirs, suivez vos soldes et préparez une nouvelle demande
              à partir du catalogue GTV.
            </p>
        </header>

        {error && (
          <p role="alert" className="mb-4 rounded-xl border border-red-100 bg-red-50 p-3 text-sm text-red-700">
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className="mb-4 rounded-xl border border-emerald-100 bg-emerald-50 p-3 text-sm text-emerald-800">
            {notice}
          </p>
        )}

        {!token ? (
          <PortalLogin initialEmail={loginEmail} onAuthenticated={handleAuthenticated} />
        ) : (
          <section className="space-y-5">
            <PortalHeader
              companyName={companyName}
              email={profile?.email ?? ''}
              token={token}
              loading={loading}
              onLogout={() => void logout()}
              onOpenConversation={(reference) => void openClientNotification(reference)}
              onRefresh={() => void loadPortal(token)}
            />

            <PortalTabs tabs={tabs} active={activeTab} onChange={setActiveTab} />

            {activeExport && (
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  disabled={!activeExport.rows.length}
                  onClick={() => exportActiveTab('xlsx')}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40"
                >
                  Exporter Excel
                </button>
                <button
                  type="button"
                  disabled={!activeExport.rows.length}
                  onClick={() => exportActiveTab('pdf')}
                  className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-bold text-[#0055B8] disabled:opacity-40"
                >
                  Exporter PDF
                </button>
              </div>
            )}

            {loading ? (
              <div className="rounded-xl border border-slate-200 bg-white p-12 text-center text-sm text-slate-500">
                Chargement de votre espace…
              </div>
            ) : (
              <>
                {activeTab === 'dashboard' && (
                  <PortalDashboard
                    summary={summary}
                    unreadMessages={unreadMessagesCount}
                    companyName={companyName}
                    requestDevisState={requestDevisState}
                    onNavigate={setActiveTab}
                    onOpenDocument={openDocument}
                  />
                )}

                {documentType && (
                  <PortalDocuments
                    key={activeTab}
                    token={token}
                    documents={documents}
                    type={documentType}
                    loading={loading}
                    requestDevisState={requestDevisState}
                    onChanged={refreshDocuments}
                    onError={setError}
                    onNotice={setNotice}
                  />
                )}

                {activeTab === 'messages' && (
                  <PortalMessages
                    mode={messageMode}
                    onModeChange={setMessageMode}
                    directMessages={directMessages.map((message) => ({
                      id: message.id,
                      authorType: message.authorType,
                      body: message.body,
                      createdAt: message.createdAt,
                    }))}
                    directDraft={directDraft}
                    directSending={directSending}
                    directError={directError}
                    directUnreadCount={directUnreadCount}
                    onDirectDraftChange={setDirectDraft}
                    onDirectSend={() => void sendDirectClientMessage()}
                    conversations={conversations}
                    messages={messages.map((message) => ({
                      id: message.id,
                      authorType: message.author_type,
                      body: message.body,
                      createdAt: message.created_at,
                      reference: message.reference,
                    }))}
                    selectedReference={selectedReference}
                    draft={messageDraft}
                    sending={messageSending}
                    error={messageError}
                    onDraftChange={setMessageDraft}
                    onSelect={(reference) => void openConversation(reference)}
                    onSend={() => void sendClientMessage()}
                  />
                )}

                {activeTab === 'catalogues' && (
                  <PortalCatalogue catalog={catalog} requestDevisState={requestDevisState} />
                )}

                {activeTab === 'profile' && (
                  <PortalProfile
                    token={token}
                    passwordConfigured={profile?.passwordConfigured ?? false}
                    authMethod={profile?.authMethod ?? 'OTP'}
                    onPasswordConfigured={() =>
                      setProfile((current) => (current ? { ...current, passwordConfigured: true } : current))
                    }
                    onError={setError}
                    onNotice={setNotice}
                  />
                )}
              </>
            )}
          </section>
        )}
      </main>
    </VisitorShell>
  );
}

function clientExportRows(
  tab: PortalTab,
  documents: ClientPortalSalesDocumentDto[],
  catalog: VisitorCatalogDto | null
): { headers: string[]; rows: ExportCell[][] } | null {
  const documentType = DOCUMENT_TAB_TYPE[tab];
  if (documentType) {
    const rows = documents
      .filter((document) => document.documentType === documentType)
      .map((document) => [
        portalDocumentLabel(document.documentType),
        document.number,
        document.source === 'SALES' ? 'Module Ventes' : 'Historique',
        document.documentDate,
        document.subject ?? '',
        document.totalTtc,
        document.paidAmount,
        document.creditedAmount,
        document.balance,
        document.displayStatus,
      ]);
    return {
      headers: ['Type', 'Numéro', 'Source', 'Date', 'Objet', 'Montant TTC', 'Payé', 'Avoirs', 'Solde', 'Statut'],
      rows,
    };
  }
  if (tab === 'catalogues') {
    return {
      headers: ['Format', 'Canal', 'Tranche', 'Prix brut', 'Remise max'],
      rows: (catalog?.lines ?? []).map((item) => [
        item.formatLabel,
        item.channel,
        item.daypart,
        item.grossPrice,
        item.discountMaxPct,
      ]),
    };
  }
  return null;
}
