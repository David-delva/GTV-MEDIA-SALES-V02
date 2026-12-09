// =============================================================================
// GTV Media Sales — Couche service API (client HTTP centralisé)
// POURQUOI centraliser : un seul endroit pour gérer le token JWT,
// les erreurs réseau, et le baseURL. Aucun composant ne fait de fetch direct.
// =============================================================================

import { useAuthStore } from '../store/authStore';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';
const getStaffToken = () => sessionStorage.getItem('gtv_token');

async function request<T>(
  path: string,
  options: RequestInit = {}
): Promise<{ data: T; status: number }> {
  const token = getStaffToken();

  const res = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });

  const responseText = await res.text();
  let body: { data?: T; error?: { code?: string; message?: string } } = {};
  if (responseText) {
    try {
      body = JSON.parse(responseText) as typeof body;
    } catch {
      if (res.ok) {
        throw new ApiError('INVALID_RESPONSE', 'Réponse invalide du serveur', res.status);
      }
    }
  }

  // 206 = mode dégradé → on laisse passer, le composant gère l'avertissement
  if (!res.ok && res.status !== 206) {
    if (res.status === 401) {
      useAuthStore.getState().logout();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') {
        window.location.replace('/login');
      }
    }
    throw new ApiError(
      body.error?.code ?? 'UNKNOWN',
      body.error?.message ?? `La requête a échoué (${res.status}).`,
      res.status
    );
  }

  return { data: body.data as T, status: res.status };
}

export class ApiError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: number
  ) {
    super(message);
  }
}

// ── Formats ──────────────────────────────────────────────────────────────────

export interface FormatDto {
  id: string;
  code: string;
  label: string;
  category: string;
  durationSec: number | null;
  hasImage: boolean;
}

export const formatsApi = {
  list: () => request<FormatDto[]>('/formats'),
  imageUrl: (id: string) => `${BASE_URL}/formats/${encodeURIComponent(id)}/image`,
  uploadImage: (id: string, imageDataUrl: string) =>
    request<{ id: string }>(`/admin/formats/${encodeURIComponent(id)}/image`, {
      method: 'PUT',
      body: JSON.stringify({ imageDataUrl }),
    }),
};

// ── Rate Cards ────────────────────────────────────────────────────────────────

export interface RateCardLineDto {
  id: string;
  formatId: string;
  daypart: string;
  channel: string;
  grossPrice: number;
  discountMaxPct: number;
  currency: string;
  isNegotiable: boolean;
}

export interface ActiveRateCardDto {
  id: string;
  name: string;
  validFrom: string;
  lines: RateCardLineDto[];
}

export interface AdminRateCardDto {
  id: string;
  name: string;
  validFrom: string;
  validTo: string | null;
  status: 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
  isDefault: boolean;
  createdAt: string;
  lines: RateCardLineDto[];
}

export const rateCardsApi = {
  getActive: () => request<ActiveRateCardDto>('/rate-cards/active'),
  listAdmin: () => request<AdminRateCardDto[]>('/admin/rate-cards'),
  create: (payload: { name: string; validFrom: string; validTo?: string }) =>
    request<{ id: string }>('/rate-cards', { method: 'POST', body: JSON.stringify(payload) }),
  addLine: (rateCardId: string, payload: {
    formatId: string;
    daypart: string;
    channel: string;
    grossPrice: number;
    discountMaxPct: number;
    currency: string;
    isNegotiable: boolean;
  }) => request<RateCardLineDto>(`/admin/rate-cards/${rateCardId}/lines`, {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updateLine: (rateCardId: string, lineId: string, payload: {
    formatId: string;
    daypart: string;
    channel: string;
    grossPrice: number;
    discountMaxPct: number;
    currency: string;
    isNegotiable: boolean;
  }) => request<RateCardLineDto>(`/admin/rate-cards/${rateCardId}/lines/${lineId}`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  }),
  deleteLine: (rateCardId: string, lineId: string) =>
    request<never>(`/admin/rate-cards/${rateCardId}/lines/${lineId}`, { method: 'DELETE' }),
  activate: (id: string) =>
    request<never>(`/rate-cards/${id}/activate`, { method: 'PATCH' }),
  setDefault: (id: string) =>
    request<never>(`/rate-cards/${id}/default`, { method: 'PATCH' }),
  unpublish: (id: string) =>
    request<never>(`/rate-cards/${id}/unpublish`, { method: 'PATCH' }),
  archive: (id: string) =>
    request<never>(`/rate-cards/${id}/archive`, { method: 'PATCH' }),
};

// ── Scoring ───────────────────────────────────────────────────────────────────

export interface ScoringBatchRequestItem {
  formatId: string;
  daypart: import('../../types').Daypart;
  channel: string;
  rateCardId?: string;
}

export interface ScoredOptionDto {
  option: ScoringBatchRequestItem;
  scoring: import('../../types').ScoringResult;
}

export const scoringApi = {
  batch: (
    options: ScoringBatchRequestItem[],
    targetSegment: string,
    rateCardId?: string
  ) =>
    request<ScoredOptionDto[]>('/scoring/batch', {
      method: 'POST',
      body: JSON.stringify({ options, targetSegment, rateCardId }),
    }),
};

// ── Audience ──────────────────────────────────────────────────────────────────

export const audienceApi = {
  segments: (formatId: string, daypart: string, channel: string) =>
    request<string[]>(
      `/audience/segments?formatId=${formatId}&daypart=${daypart}&channel=${channel}`
    ),

  // Segments disponibles tous formats confondus pour un projet
  allSegments: (rateCardId: string) =>
    request<string[]>(`/audience/segments/all?rateCardId=${rateCardId}`),
};

// ── Projects ──────────────────────────────────────────────────────────────────

export interface ClientDto {
  id: string;
  name: string;
  sector: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
}

export interface ClientInput {
  name: string;
  sector: string | null;
  contactName: string;
  email: string;
  phone: string | null;
}

export const clientsApi = {
  list: () => request<ClientDto[]>('/clients'),
  listAdmin: () => request<AdminClientDto[]>('/admin/clients'),
  create: (payload: ClientInput) =>
    request<AdminClientDto>('/admin/clients', { method: 'POST', body: JSON.stringify(payload) }),
  update: (id: string, payload: ClientInput) =>
    request<AdminClientDto>(`/admin/clients/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  setActive: (id: string, isActive: boolean) =>
    request<{ id: string; isActive: boolean }>(`/admin/clients/${id}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  inviteToPortal: (id: string) =>
    request<{ email: string; expiresAt: string; invitationUrl: string; emailSent: boolean }>(
      `/admin/clients/${id}/portal-invitation`,
      { method: 'POST' }
    ),
};

export interface AdminClientDto extends ClientDto {
  isActive: boolean;
  createdAt: string;
  portalPasswordConfigured?: boolean;
  portalLastLoginAt?: string | null;
  portalInvitationPending?: boolean;
}

export interface ProjectDto {
  id: string;
  reference: string;
  title: string;
  clientId: string;
  clientName: string;
  status: string;
  campaignStart: string | null;
  campaignEnd: string | null;
  budgetTarget: number | null;
  rateCardId: string;
  scoringSnapshot: unknown | null;
  updatedAt: string;
}

export interface ProjectFollowUpDto {
  id: string;
  projectId: string;
  note: string;
  dueDate: string;
  completedAt: string | null;
  createdAt: string;
  projectTitle?: string;
  projectReference?: string;
}

export const projectsApi = {
  list:   ()           => request<ProjectDto[]>('/projects'),
  getOne: (id: string) => request<ProjectDto>(`/projects/${id}`),
  update: (id: string, payload: {
    title: string;
    clientId: string;
    campaignStart: string | null;
    campaignEnd: string | null;
    budgetTarget: number | null;
  }) => request<{ id: string }>(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }),
  updateStatus: (id: string, status: string) =>
    request<{ id: string; status: string }>(`/projects/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  create: (payload: {
    title: string;
    clientId: string;
    campaignStart?: string;
    campaignEnd?: string;
    budgetTarget?: number;
  }) => request<{ id: string }>('/projects', { method: 'POST', body: JSON.stringify(payload) }),

  submit: (id: string, scoringSnapshot: unknown) =>
    request<never>(`/projects/${id}/submit`, {
      method: 'POST',
      body: JSON.stringify({ scoringSnapshot }),
    }),
};

export const projectFollowUpsApi = {
  list: () => request<ProjectFollowUpDto[]>('/projects/follow-ups'),
  listForProject: (projectId: string) =>
    request<ProjectFollowUpDto[]>(`/projects/${projectId}/follow-ups`),
  create: (projectId: string, payload: { note: string; dueDate: string }) =>
    request<ProjectFollowUpDto>(`/projects/${projectId}/follow-ups`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  setCompleted: (projectId: string, followUpId: string, completed: boolean) =>
    request<{ id: string; completed: boolean }>(`/projects/${projectId}/follow-ups/${followUpId}`, {
      method: 'PATCH',
      body: JSON.stringify({ completed }),
    }),
};

// ── Administration ────────────────────────────────────────────────────────────

export interface AdminUserDto {
  id: string;
  email: string;
  name: string;
  role: import('../../api/types').UserRole;
  isActive: boolean;
  createdAt: string;
}

export const adminUsersApi = {
  list: () => request<AdminUserDto[]>('/admin/users'),
  create: (payload: { email: string; name: string; role: AdminUserDto['role']; password: string }) =>
    request<AdminUserDto>('/admin/users', { method: 'POST', body: JSON.stringify(payload) }),
  setActive: (id: string, isActive: boolean) =>
    request<{ id: string; isActive: boolean }>(`/admin/users/${id}/active`, {
      method: 'PATCH',
      body: JSON.stringify({ isActive }),
    }),
  setRole: (id: string, role: AdminUserDto['role']) =>
    request<{ id: string; role: AdminUserDto['role'] }>(`/admin/users/${id}/role`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  resetPassword: (id: string, password: string) =>
    request<{ id: string }>(`/admin/users/${id}/password`, {
      method: 'PATCH',
      body: JSON.stringify({ password }),
    }),
};

// ── Espace visiteur public ────────────────────────────────────────────────────

export interface VisitorCatalogLine {
    rateCardId: string;
    rateCardName: string;
    formatId: string;
    formatLabel: string;
    category: string;
    hasImage: boolean;
    durationSec: number | null;
    daypart: string;
    channel: string;
    grossPrice: number;
    discountMaxPct: number;
    currency: string;
}

export interface VisitorCatalogDto {
    rateCards: Array<{ id: string; name: string; validFrom: string }>;
    lines: VisitorCatalogLine[];
    segments: string[];
}

export interface VisitorRequestPayload {
    rateCardId: string | null;
    emailVerification: { challengeId: string; token: string };
    brief: {
      objective: string;
      targetSegment: string | null;
      budgetHT: number | null;
      periodStart: string | null;
      periodEnd: string | null;
      sectorCode: string | null;
    };
    contact: {
      companyName: string;
      fullName: string;
      firstName: string | null;
      lastName: string | null;
      email: string;
      phone: string | null;
      city: string | null;
      consentMarketing: boolean;
      saveProfile: boolean;
    };
    selections: Array<{
      rateCardId: string;
      formatId: string;
      daypart: string;
      channel: string;
      quantity: number;
    }>;
    message: string | null;
}

export interface VisitorTrackedRequest {
    reference: string;
    status: string;
    submittedAt: string;
    brief: VisitorRequestPayload['brief'];
    latestQuote?: { id: string; number: string | null; version: number; status: string; totalHT: number; totalTTC: number; currency: string; validUntil: string | null } | null;
    plan: Array<Omit<VisitorRequestPayload['selections'][number], 'rateCardId'> & {
      rateCardId?: string;
      formatLabel: string;
      rateCardName?: string;
      grossPriceUnit: number;
      grossTotal: number;
      currency: string;
    }>;
}

export interface VisitorInboxItem extends VisitorTrackedRequest {
  objective: string | null;
  companyName: string;
  fullName: string;
  email: string;
  phone: string | null;
}

export interface VisitorEmailStartDto {
  challengeId: string;
  message: string;
}

export interface VisitorEmailVerifyDto {
  email: string;
  isExisting: boolean;
  profile: {
    fullName: string;
    companyName: string;
    phone: string | null;
    city: string | null;
  } | null;
  verificationToken: string;
}

export const visitorApi = {
    catalog: () => request<VisitorCatalogDto>('/public/catalog'),
    startEmailVerification: (email: string) =>
      request<VisitorEmailStartDto>('/public/email/start', {
        method: 'POST',
        body: JSON.stringify({ email }),
      }),
    verifyEmailCode: (challengeId: string, code: string) =>
      request<VisitorEmailVerifyDto>('/public/email/verify', {
        method: 'POST',
        body: JSON.stringify({ challengeId, code }),
      }),
    score: (
      rateCardId: string | null,
      targetSegment: string | null,
      options: Array<ScoringBatchRequestItem & { rateCardId: string }>
    ) => request<ScoredOptionDto[]>('/public/scoring/batch', {
      method: 'POST',
      body: JSON.stringify({ rateCardId, targetSegment, options }),
    }),
    submit: (payload: VisitorRequestPayload) =>
      request<{ reference: string; trackingToken: string }>('/public/quote-requests', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    track: (token: string) =>
      request<VisitorTrackedRequest>(`/public/quote-requests/${encodeURIComponent(token)}`),
    inbox: () => request<VisitorInboxItem[]>('/visitor/quote-requests'),
    updateStatus: (reference: string, status: string) =>
      request<{ reference: string; status: string }>(
        `/visitor/quote-requests/${encodeURIComponent(reference)}/status`,
        { method: 'PATCH', body: JSON.stringify({ status }) }
      ),
    decideQuote: (token: string, quoteId: string, decision: 'ACCEPTED' | 'REFUSED', reason?: string) =>
      request<{ reference: string; quoteId: string; status: string }>(
        `/public/quotes/${encodeURIComponent(token)}/decision`,
        { method: 'POST', body: JSON.stringify({ quoteId, decision, reason }) }
      ),
};

// ── Inventaire publicitaire ──────────────────────────────────────────────────

export interface InventoryRateLineDto {
  id: string;
  rateCardId: string;
  rateCardName: string;
  formatId: string;
  formatLabel: string;
  category: string;
  channel: string;
  daypart: string;
  grossPrice: number;
  currency: string;
  supportId: string | null;
  supportLabel: string;
}

export interface InventoryProgramDto {
  id: string;
  label: string;
  supportId: string;
  supportLabel: string;
}

export interface InventoryScheduleSlotDto {
  id: string;
  programId: string;
  daypart: string;
  startTime: string | null;
  endTime: string | null;
  days: string[];
}

export interface InventoryReferenceDataDto {
  rateLines: InventoryRateLineDto[];
  programs: InventoryProgramDto[];
  slots: InventoryScheduleSlotDto[];
}

export interface InventorySlotDto {
  id: string;
  rateCardLineId: string;
  programId: string | null;
  slotId: string | null;
  serviceDate: string;
  startTime: string;
  endTime: string;
  capacity: number;
  reservedUnits: number;
  availableUnits: number;
  status: 'OPEN' | 'CLOSED';
  notes: string | null;
  formatLabel: string;
  category: string;
  rateCardName: string;
  channel: string;
  daypart: string;
  grossPrice: number;
  currency: string;
  supportLabel: string;
  programLabel: string | null;
}

export interface InventoryReservationDto {
  id: string;
  inventorySlotId: string;
  quoteRequestId: string;
  quantity: number;
  status: 'HELD' | 'CONFIRMED' | 'EXPIRED';
  expiresAt: string | null;
  notes: string | null;
  reference: string;
  companyName: string;
  serviceDate: string;
  startTime: string;
  endTime: string;
  formatLabel: string;
  supportLabel: string;
}

export const inventoryApi = {
  referenceData: () => request<InventoryReferenceDataDto>('/inventory/reference-data'),
  slots: (from: string, to: string, status?: 'OPEN' | 'CLOSED') => {
    const params = new URLSearchParams({ from, to });
    if (status) params.set('status', status);
    return request<InventorySlotDto[]>(`/inventory/slots?${params.toString()}`);
  },
  createSlot: (payload: {
    rateCardLineId: string;
    programId: string | null;
    slotId: string | null;
    serviceDate: string;
    startTime: string;
    endTime: string;
    capacity: number;
    notes: string | null;
  }) => request<{ id: string }>('/inventory/slots', {
    method: 'POST',
    body: JSON.stringify(payload),
  }),
  updateSlot: (id: string, payload: { capacity: number; status: 'OPEN' | 'CLOSED'; notes: string | null }) =>
    request<{ id: string; capacity: number; status: string }>(`/inventory/slots/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  reservations: () => request<InventoryReservationDto[]>('/inventory/reservations'),
  createReservation: (slotId: string, payload: { reference: string; quantity: number; notes: string | null }) =>
    request<{ id: string }>(`/inventory/slots/${slotId}/reservations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateReservation: (id: string, status: 'CONFIRMED' | 'RELEASED') =>
    request<{ id: string; status: string }>(`/inventory/reservations/${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
};

// ── Tableau de bord décisionnel ──────────────────────────────────────────────

export interface ExecutiveDashboardDto {
  period: { from: string; to: string };
  currency: string;
  kpis: {
    acceptedAmountHT: number;
    sentPipelineHT: number;
    acceptedQuotes: number;
    sentQuotes: number;
    quoteConversionRate: number;
    requestsTotal: number;
    requestsPending: number;
    projectsWon: number;
    projectsOpen: number;
    inventoryCapacity: number;
    inventoryReserved: number;
    inventoryAvailable: number;
    inventoryOccupancyRate: number;
    inventoryOpenSlots: number;
    inventoryClosedSlots: number;
  };
  monthlyTrend: Array<{ month: string; acceptedAmountHT: number }>;
  topClients: Array<{ name: string; acceptedAmountHT: number; acceptedQuotes: number }>;
  commercialPerformance: Array<{
    name: string;
    sentQuotes: number;
    acceptedQuotes: number;
    acceptedAmountHT: number;
  }>;
  quoteStatuses: Array<{ status: string; count: number }>;
  inventoryBySupport: Array<{
    label: string;
    capacity: number;
    reserved: number;
    available: number;
    occupancyRate: number;
  }>;
}

export const executiveDashboardApi = {
  overview: (from: string, to: string) => {
    const params = new URLSearchParams({ from, to });
    return request<ExecutiveDashboardDto>(`/executive-dashboard/overview?${params.toString()}`);
  },
};


// ── Pipeline commercial et devis PDF ─────────────────────────────────────────

export interface QuoteWorkflowDto {
  id: string;
  reference: string;
  status: string;
  submittedAt: string | null;
  firstReplyAt: string | null;
  slaDueAt: string | null;
  nextFollowUpAt: string | null;
  objective: string | null;
  brief: Record<string, unknown>;
  plan: Array<{
    formatId: string;
    formatLabel: string;
    channel: string;
    daypart: string;
    quantity: number;
    grossPriceUnit: number;
    grossTotal: number;
    discountMaxPct?: number;
    currency: string;
  }>;
  assignedTo: string | null;
  assigneeName: string | null;
  companyName: string;
  city: string | null;
  fullName: string;
  email: string;
  phone: string | null;
  responseOverdue: boolean;
  followUpOverdue: boolean;
  latestQuote: {
    id: string;
    number: string | null;
    version: number;
    status: string;
    totalHT: number;
    totalTTC: number;
    currency: string;
    validUntil: string | null;
  } | null;
}

export interface QuotePipelineMetrics {
  total: number;
  unassigned: number;
  overdueResponses: number;
  overdueFollowUps: number;
  activeQuotes: number;
  won: number;
  lost: number;
}

export interface QuoteActivityDto {
  id: string;
  type: string;
  fromStatus: string | null;
  toStatus: string | null;
  note: string | null;
  metadata: unknown;
  actorName: string | null;
  createdAt: string;
}

export interface QuoteFollowUpDto {
  id: string;
  reference: string;
  companyName: string;
  note: string;
  dueAt: string;
  automatic: boolean;
  assigneeName: string | null;
}

export interface CommercialUserDto {
  id: string;
  name: string;
  email: string;
  role: string;
}

export interface QuoteVersionDto {
  id: string;
  number: string | null;
  version: number;
  status: string;
  totalHT: number;
  totalTTC: number;
  tvaRate: number;
  cssRate: number;
  currency: string;
  validUntil: string | null;
  createdAt: string;
  approvedAt: string | null;
  sentAt: string | null;
}

export interface QuoteDocumentDto {
  id: string;
  number: string | null;
  version: number;
  status: string;
  totalHT: number;
  totalTTC: number;
  currency: string;
  validUntil: string | null;
  createdAt: string;
  reference: string;
  companyName: string;
}

export interface CommercialTargetDto {
  userId: string;
  name: string;
  targetWonCount: number;
  targetAmountHT: number;
  wonCount: number;
  wonAmountHT: number;
  monthStart: string;
}

export interface CreatedQuoteDto {
  id: string;
  number: string;
  version: number;
  totalHT: number;
  totalTTC: number;
  tvaRate: number;
  cssRate: number;
  currency: string;
  validUntil: string;
  status: string;
}

export interface QuoteMessageDto {
  id: string;
  quoteRequestId: string;
  authorType: 'PROSPECT' | 'SALES' | 'SYSTEM';
  body: string;
  createdAt: string;
  readAt: string | null;
  reference: string;
}

export interface QuoteConversationDto {
  reference: string;
  objective: string | null;
  status: string;
  companyName: string;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export interface DirectMessageDto {
  id: string;
  advertiserId: string;
  authorType: 'CLIENT' | 'SALES' | 'SYSTEM';
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface ClientDirectConversationDto {
  advertiserId: string;
  companyName: string;
  contactName: string | null;
  contactEmail: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

export const quoteWorkflowApi = {
  list: (search = '') => request<{ items: QuoteWorkflowDto[]; metrics: QuotePipelineMetrics }>(
    `/commercial/pipeline${search ? `?search=${encodeURIComponent(search)}` : ''}`
  ),
  documents: () => request<QuoteDocumentDto[]>('/commercial/quotes'),
  users: () => request<CommercialUserDto[]>('/commercial/pipeline/users'),
  quoteVersions: (reference: string) => request<QuoteVersionDto[]>(`/commercial/pipeline/${encodeURIComponent(reference)}/quotes`),
  targets: (monthStart?: string) => request<CommercialTargetDto[]>(`/commercial/pipeline/targets${monthStart ? `?month=${encodeURIComponent(monthStart)}` : ''}`),
  setTarget: (userId: string, payload: { monthStart: string; targetWonCount: number; targetAmountHT: number }) =>
    request<CommercialTargetDto>(`/commercial/pipeline/targets/${userId}`, { method: 'PUT', body: JSON.stringify(payload) }),
  updateStatus: (reference: string, status: string, note?: string) =>
    request<{ reference: string; status: string }>(`/commercial/pipeline/${encodeURIComponent(reference)}/status`, {
      method: 'PATCH', body: JSON.stringify({ status, note }),
    }),
  assign: (reference: string, assignedTo: string) =>
    request<{ reference: string; assignedTo: string }>(`/commercial/pipeline/${encodeURIComponent(reference)}/assignment`, {
      method: 'PATCH', body: JSON.stringify({ assignedTo }),
    }),
  activities: (reference: string) =>
    request<QuoteActivityDto[]>(`/commercial/pipeline/${encodeURIComponent(reference)}/activities`),
  addActivity: (reference: string, note: string) =>
    request<QuoteActivityDto>(`/commercial/pipeline/${encodeURIComponent(reference)}/activities`, {
      method: 'POST', body: JSON.stringify({ note }),
    }),
  messages: (reference: string) =>
    request<QuoteMessageDto[]>(`/commercial/pipeline/${encodeURIComponent(reference)}/messages`),
  conversations: () => request<QuoteConversationDto[]>('/commercial/conversations'),
  clientConversations: () => request<ClientDirectConversationDto[]>('/commercial/client-conversations'),
  clientMessages: (advertiserId: string) =>
    request<DirectMessageDto[]>(`/commercial/client-conversations/${encodeURIComponent(advertiserId)}/messages`),
  sendClientMessage: (advertiserId: string, body: string) =>
    request<DirectMessageDto>(`/commercial/client-conversations/${encodeURIComponent(advertiserId)}/messages`, {
      method: 'POST', body: JSON.stringify({ body }),
    }),
  sendMessage: (reference: string, body: string) =>
    request<QuoteMessageDto>(`/commercial/pipeline/${encodeURIComponent(reference)}/messages`, {
      method: 'POST', body: JSON.stringify({ body }),
    }),
  followUps: () => request<QuoteFollowUpDto[]>('/commercial/follow-ups'),
  createFollowUp: (reference: string, dueAt: string, note: string) =>
    request<QuoteFollowUpDto>(`/commercial/pipeline/${encodeURIComponent(reference)}/follow-ups`, {
      method: 'POST', body: JSON.stringify({ dueAt, note }),
    }),
  completeFollowUp: (id: string) =>
    request<{ id: string; reference: string; completed: boolean }>(`/commercial/follow-ups/${id}/complete`, { method: 'PATCH' }),
  createQuote: (reference: string, payload: { discounts: number[]; validityDays: number; conditions: string | null }) =>
    request<CreatedQuoteDto>(`/commercial/pipeline/${encodeURIComponent(reference)}/quotes`, {
      method: 'POST', body: JSON.stringify(payload),
    }),
  approveQuote: (id: string) => request<{ id: string; status: string }>(`/commercial/quotes/${id}/approve`, { method: 'POST' }),
  sendQuote: (id: string) => request<{ id: string; status: string }>(`/commercial/quotes/${id}/send`, { method: 'POST' }),
};

export async function downloadQuotePdf(id: string, publicToken?: string): Promise<void> {
  const token = getStaffToken();
  const path = publicToken
    ? `/public/quotes/${encodeURIComponent(publicToken)}/${encodeURIComponent(id)}/pdf`
    : `/commercial/quotes/${encodeURIComponent(id)}/pdf`;
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: !publicToken && token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    let message = `Impossible de télécharger le devis (${response.status}).`;
    try {
      const body = await response.json() as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch { /* PDF endpoints may return an empty error body. */ }
    throw new ApiError('QUOTE_PDF_DOWNLOAD_FAILED', message, response.status);
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `devis-${id}.pdf`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}



// ── Intelligence audience ────────────────────────────────────────────────────

export interface AudienceDatasetDto {
  id: string;
  format_code: string;
  format_label: string;
  daypart: string;
  channel: string;
  period_start: string;
  period_end: string;
  source: string;
  target_segment: string;
  grp: number | null;
  reach_pct: number | null;
  affinity_index: number | null;
  dataset_version: number;
  imported_at: string;
  file_name: string | null;
  batch_id: string | null;
}

export interface AudienceImportBatchDto {
  id: string;
  file_name: string;
  source: string;
  period_start: string;
  period_end: string;
  status: string;
  rows_total: number;
  rows_ok: number;
  rows_error: number;
  error_report: Array<{ row: number; message: string }>;
  created_at: string;
  activated_at: string | null;
}

export interface AudienceImportPreviewDto {
  id: string;
  status: string;
  rows_total: number;
  rows_ok: number;
  rows_error: number;
  sample: Array<{
    formatCode: string; daypart: string; channel: string; periodStart: string; periodEnd: string;
    source: string; targetSegment: string; grp: number | null; reachPct: number | null; affinityIndex: number | null;
  }>;
  issues: Array<{ row: number; message: string }>;
}

export const audienceImportApi = {
  datasets: () => request<AudienceDatasetDto[]>('/admin/audience/datasets'),
  history: () => request<AudienceImportBatchDto[]>('/admin/audience/imports'),
  preview: (fileName: string, fileBase64: string, source?: string) =>
    request<AudienceImportPreviewDto>('/admin/audience/imports/preview', {
      method: 'POST', body: JSON.stringify({ fileName, fileBase64, source }),
    }),
  activate: (id: string) =>
    request<{ id: string; inserted: number; status: string }>(`/admin/audience/imports/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
};

// ── Campagnes et performance de diffusion ────────────────────────────────────

export interface CampaignDto {
  id: string;
  title: string;
  status: 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
  reference: string;
  advertiser: string;
  contactEmail: string;
  commercialName: string | null;
  assignedTo: string | null;
  startDate: string | null;
  endDate: string | null;
  plannedBudgetHT: number;
  billedBudgetHT: number;
  plannedInsertions: number;
  actualInsertions: number;
  placementsCount: number;
}

export interface CampaignPlacementDto {
  id: string;
  label: string;
  channel: string;
  daypart: string;
  planned_insertions: number;
  actual_insertions: number;
  estimated_grp: number | null;
  actual_grp: number | null;
  estimated_reach_pct: number | null;
  actual_reach_pct: number | null;
  target_audience: number | null;
  reached_audience: number | null;
  scheduled_start: string | null;
  scheduled_end: string | null;
  notes: string | null;
}

export interface CampaignDetailDto {
  id: string;
  title: string;
  status: CampaignDto['status'];
  reference: string;
  company_name: string;
  start_date: string | null;
  end_date: string | null;
  planned_budget_ht: number;
  billed_budget_ht: number;
  placements: CampaignPlacementDto[];
}

export const campaignsApi = {
  list: () => request<CampaignDto[]>('/campaigns'),
  detail: (id: string) => request<CampaignDetailDto>(`/campaigns/${encodeURIComponent(id)}`),
  update: (id: string, payload: {
    status: CampaignDto['status'];
    billedBudgetHT: number;
    placements: Array<{
      id: string; actualInsertions: number; actualGrp: number | null; actualReachPct: number | null;
      targetAudience: number | null; reachedAudience: number | null; notes: string | null;
    }>;
  }) => request<{ id: string; status: string }>(`/campaigns/${encodeURIComponent(id)}`, {
    method: 'PATCH', body: JSON.stringify(payload),
  }),
};

export async function downloadProtectedPdf(path: string, fileName: string, clientToken?: string): Promise<void> {
  const token = clientToken ?? getStaffToken();
  const response = await fetch(`${BASE_URL}${path}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (!response.ok) {
    let message = `Téléchargement impossible (${response.status}).`;
    try {
      const body = await response.json() as { error?: { message?: string } };
      message = body.error?.message ?? message;
    } catch { /* binary endpoint */ }
    throw new ApiError('FILE_DOWNLOAD_FAILED', message, response.status);
  }
  const blob = await response.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = objectUrl;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
}

// ── Facturation et paiements ──────────────────────────────────────────────────

export interface InvoiceDto {
  id: string;
  invoice_number: string;
  status: string;
  amount_ht: number;
  tva_rate: number;
  amount_tva: number;
  css_rate: number;
  amount_css: number;
  amount_ttc: number;
  issued_at: string | null;
  due_date: string | null;
  company_name: string;
  email: string;
  quote_number: string;
  paid_amount: number;
  credited_amount: number;
  balance: number;
  payments: Array<{ id: string; amount: number; method: string; reference: string | null; paidAt: string }>;
}

export interface EligibleQuoteDto {
  id: string;
  quote_number: string;
  total_ht: number;
  total_ttc: number;
  currency: string;
  reference: string;
  company_name: string;
}

export const billingApi = {
  invoices: () => request<InvoiceDto[]>('/billing/invoices'),
  eligibleQuotes: () => request<EligibleQuoteDto[]>('/billing/eligible-quotes'),
  createInvoice: (quoteId: string, dueDate: string | null) =>
    request<{ id: string; invoice_number: string; status: string }>('/billing/invoices', {
      method: 'POST', body: JSON.stringify({ quoteId, dueDate }),
    }),
  issue: (id: string) =>
    request<{ id: string; invoice_number: string; status: string }>(`/billing/invoices/${encodeURIComponent(id)}/issue`, { method: 'PATCH' }),
  addPayment: (id: string, payload: { amount: number; method: string; reference: string | null; notes: string | null }) =>
    request<{ id: string; invoiceStatus: string; balance: number }>(`/billing/invoices/${encodeURIComponent(id)}/payments`, {
      method: 'POST', body: JSON.stringify(payload),
    }),
};

export interface BusinessOrderDto {
  id: string;
  order_number: string;
  client_order_number: string;
  quote_id?: string;
  quote_number: string;
  status: string;
  amount_ht: number;
  tva_rate: number;
  amount_tva: number;
  css_rate: number;
  amount_css: number;
  amount_ttc: number;
  currency: string;
  created_at: string;
  company_name?: string;
  reference?: string;
}

export type CreatedBusinessOrderDto = Omit<BusinessOrderDto, 'quote_number'>;

export interface CreditNoteDto {
  id: string;
  credit_note_number: string;
  invoice_id?: string;
  invoice_number: string;
  status: string;
  amount_ht: number;
  tva_rate: number;
  amount_tva: number;
  css_rate: number;
  amount_css: number;
  amount_ttc: number;
  currency: string;
  reason: string;
  issued_at: string | null;
  created_at: string;
  company_name?: string;
}

export const businessOrdersApi = {
  list: () => request<BusinessOrderDto[]>('/sales-orders'),
  eligibleQuotes: () => request<EligibleOrderQuoteDto[]>('/sales-orders/eligible-quotes'),
  create: (quoteId: string, clientOrderNumber: string) =>
    request<CreatedBusinessOrderDto>('/sales-orders', {
      method: 'POST', body: JSON.stringify({ quoteId, clientOrderNumber }),
    }),
};

export interface EligibleOrderQuoteDto {
  id: string;
  quote_number: string;
  total_ht: number;
  total_ttc: number;
  currency: string;
  reference: string;
  company_name: string;
}

export const creditNotesApi = {
  list: () => request<CreditNoteDto[]>('/sales-credit-notes'),
  create: (payload: { invoiceId: string; amountHT: number; reason: string }) =>
    request<CreditNoteDto>('/sales-credit-notes', { method: 'POST', body: JSON.stringify(payload) }),
  issue: (id: string) => request<CreditNoteDto>(`/sales-credit-notes/${encodeURIComponent(id)}/issue`, { method: 'PATCH' }),
};

export interface CommercialSettingsDto {
  tvaRate: number;
  cssRate: number;
  businessName: string;
  taxId: string;
  address: string;
}

export const commercialSettingsApi = {
  get: () => request<CommercialSettingsDto>('/admin/commercial-settings'),
  update: (payload: CommercialSettingsDto) =>
    request<CommercialSettingsDto>('/admin/commercial-settings', { method: 'PUT', body: JSON.stringify(payload) }),
};

// ── Portail client ────────────────────────────────────────────────────────────

async function clientPortalRequest<T>(clientToken: string, path: string, options: RequestInit = {}): Promise<{ data: T; status: number }> {
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${clientToken}`,
      ...options.headers,
    },
  });
  const raw = await response.text();
  let body: { data?: T; error?: { code?: string; message?: string } } = {};
  if (raw) {
    try { body = JSON.parse(raw) as typeof body; }
    catch { if (response.ok) throw new ApiError('INVALID_RESPONSE', 'Réponse invalide du serveur.', response.status); }
  }
  if (!response.ok) {
    throw new ApiError(body.error?.code ?? 'CLIENT_PORTAL_ERROR',
      body.error?.message ?? `La requête a échoué (${response.status}).`, response.status);
  }
  return { data: body.data as T, status: response.status };
}

export interface ClientPortalRequestDto {
  id: string;
  reference: string;
  status: string;
  objective: string | null;
  submittedAt: string | null;
}

export interface ClientPortalQuoteDto {
  id: string;
  quote_number: string;
  version: number;
  status: string;
  total_ht: number;
  total_ttc: number;
  currency: string;
  valid_until: string | null;
  reference: string;
  objective: string;
  requestId: string;
  downloadUrl: string;
}

export interface ClientPortalCampaignDto {
  id: string;
  title: string;
  status: string;
  start_date: string | null;
  end_date: string | null;
  planned_budget_ht: number;
  billed_budget_ht: number;
  planned_insertions: number;
  actual_insertions: number;
  reportUrl: string;
}

export interface ClientPortalInvoiceDto {
  id: string;
  invoice_number: string;
  status: string;
  amount_ht: number;
  tva_rate: number;
  amount_tva: number;
  css_rate: number;
  amount_css: number;
  amount_ttc: number;
  paid_amount: number;
  credited_amount: number;
  balance: number;
  due_date: string | null;
  reference: string;
  payments: Array<{ id: string; amount: number; method: string; reference: string | null; paidAt: string }>;
}

export interface ClientPortalOrderDto extends BusinessOrderDto {}

export interface ClientPortalCreditNoteDto extends CreditNoteDto {}

export interface ClientPortalDocumentDto {
  id: string;
  owner_type: string;
  kind: string;
  mime: string;
  size_bytes: number;
  version: number;
  created_at: string;
  reference: string;
  downloadUrl: string;
}

export interface ClientPortalMessageDto {
  id: string;
  quote_request_id: string;
  author_type: string;
  body: string;
  created_at: string;
  read_at: string | null;
  reference: string;
}

export interface ClientPortalNotificationDto {
  id: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
  reference: string;
}

export type ClientPortalDocumentSource =
  | 'SALES'
  | 'LEGACY_QUOTE'
  | 'LEGACY_ORDER'
  | 'LEGACY_INVOICE'
  | 'LEGACY_CREDIT_NOTE';

export type ClientPortalDocumentType = 'DEVIS' | 'BON_COMMANDE' | 'FACTURE' | 'AVOIR';

export interface ClientPortalSalesPaymentDto {
  id: string;
  paymentDate: string;
  amount: number;
  method: string;
  reference: string | null;
}

export interface ClientPortalSalesDocumentDto {
  id: string;
  source: ClientPortalDocumentSource;
  documentType: ClientPortalDocumentType;
  number: string;
  status: string;
  displayStatus: string;
  documentDate: string;
  dueDate: string | null;
  subject: string | null;
  externalReference: string | null;
  totalHt: number;
  totalTva: number;
  totalCss: number;
  totalTtc: number;
  paidAmount: number;
  creditedAmount: number;
  balance: number;
  currency: string;
  parentNumber: string | null;
  pdfUrl: string | null;
  canDecide: boolean;
  payments: ClientPortalSalesPaymentDto[];
}

export interface ClientPortalSalesSummaryDto {
  counts: {
    quotes: number;
    pendingQuotes: number;
    orders: number;
    invoices: number;
    creditNotes: number;
    totalDocuments: number;
  };
  financials: {
    invoicedTtc: number;
    paidTtc: number;
    creditedTtc: number;
    balance: number;
    overdue: number;
  };
  recentDocuments: ClientPortalSalesDocumentDto[];
  currency: string;
}

export interface ClientPortalSalesDocumentDetailDto extends ClientPortalSalesDocumentDto {
  lines: Array<{
    id: string;
    description: string;
    quantity: number;
    unit: string | null;
    unitPrice: number;
    discountPct: number;
    lineTotal: number;
  }>;
  terms: string | null;
  children: Array<{
    id: string;
    documentType: string;
    number: string;
    totalTtc: number;
    status: string;
    displayStatus: string;
    documentDate: string;
  }>;
}

export const clientPortalApi = {
  startAuth: (email: string) =>
    request<{ challengeId: string; message: string; devCode?: string }>('/client-portal/auth/start', {
      method: 'POST', body: JSON.stringify({ email }),
    }),
  verifyAuth: (challengeId: string, code: string) =>
    request<{ token: string; email: string; expiresInDays: number }>('/client-portal/auth/verify', {
      method: 'POST', body: JSON.stringify({ challengeId, code }),
    }),
  loginWithPassword: (email: string, password: string) =>
    request<{ token: string; email: string; expiresInDays: number }>('/client-portal/auth/password', {
      method: 'POST', body: JSON.stringify({ email, password }),
    }),
  requestPasswordReset: (email: string) =>
    request<{ message: string; devToken?: string }>('/client-portal/auth/request-reset', {
      method: 'POST', body: JSON.stringify({ email }),
    }),
  activate: (token: string, password: string) =>
    request<{ token: string; email: string; expiresInDays: number }>('/client-portal/auth/activate', {
      method: 'POST', body: JSON.stringify({ token, password }),
    }),
  resetPassword: (token: string, password: string) =>
    request<{ token: string; email: string; expiresInDays: number }>('/client-portal/auth/reset', {
      method: 'POST', body: JSON.stringify({ token, password }),
    }),
  changePassword: (token: string, payload: { currentPassword?: string; newPassword: string }) =>
    clientPortalRequest<{ updated: boolean }>(token, '/client-portal/password', {
      method: 'PUT', body: JSON.stringify(payload),
    }),
  logout: (token: string) => clientPortalRequest<{ loggedOut: boolean }>(token, '/client-portal/auth/logout', { method: 'POST' }),
  me: (token: string) => clientPortalRequest<{ email: string; contacts: Array<Record<string, string | null>>; passwordConfigured: boolean; authMethod: 'OTP' | 'PASSWORD' }>(token, '/client-portal/me'),
  salesSummary: (token: string) => clientPortalRequest<ClientPortalSalesSummaryDto>(token, '/client-portal/sales/summary'),
  salesDocuments: (token: string, type?: ClientPortalDocumentType) =>
    clientPortalRequest<ClientPortalSalesDocumentDto[]>(token, `/client-portal/sales/documents${type ? `?type=${encodeURIComponent(type)}` : ''}`),
  salesDocument: (token: string, id: string) =>
    clientPortalRequest<ClientPortalSalesDocumentDetailDto>(token, `/client-portal/sales/documents/${encodeURIComponent(id)}`),
  decideSalesQuote: (token: string, id: string, decision: 'ACCEPTE' | 'REFUSE', reason?: string) =>
    clientPortalRequest<{ id: string; number: string | null; status: 'ACCEPTE' | 'REFUSE' }>(
      token,
      `/client-portal/sales/documents/${encodeURIComponent(id)}/decision`,
      { method: 'POST', body: JSON.stringify({ decision, reason: reason || undefined }) }
    ),
  requests: (token: string) => clientPortalRequest<ClientPortalRequestDto[]>(token, '/client-portal/requests'),
  quotes: (token: string) => clientPortalRequest<ClientPortalQuoteDto[]>(token, '/client-portal/quotes'),
  campaigns: (token: string) => clientPortalRequest<ClientPortalCampaignDto[]>(token, '/client-portal/campaigns'),
  invoices: (token: string) => clientPortalRequest<ClientPortalInvoiceDto[]>(token, '/client-portal/invoices'),
  orders: (token: string) => clientPortalRequest<ClientPortalOrderDto[]>(token, '/client-portal/orders'),
  creditNotes: (token: string) => clientPortalRequest<ClientPortalCreditNoteDto[]>(token, '/client-portal/credit-notes'),
  documents: (token: string) => clientPortalRequest<ClientPortalDocumentDto[]>(token, '/client-portal/documents'),
  messages: (token: string) => clientPortalRequest<ClientPortalMessageDto[]>(token, '/client-portal/messages'),
  directMessages: (token: string) => clientPortalRequest<DirectMessageDto[]>(token, '/client-portal/direct-messages'),
  sendDirectMessage: (token: string, body: string) =>
    clientPortalRequest<DirectMessageDto>(token, '/client-portal/direct-messages', {
      method: 'POST', body: JSON.stringify({ body }),
    }),
  markDirectMessagesRead: (token: string) =>
    clientPortalRequest<{ read: boolean; count: number }>(token, '/client-portal/direct-messages/read', { method: 'PATCH' }),
  notifications: (token: string) => clientPortalRequest<ClientPortalNotificationDto[]>(token, '/client-portal/notifications'),
  markMessagesRead: (token: string, reference: string) =>
    clientPortalRequest<{ reference: string; read: boolean }>(token, `/client-portal/messages/${encodeURIComponent(reference)}/read`, { method: 'PATCH' }),
  sendMessage: (token: string, quoteRequestId: string, body: string) =>
    clientPortalRequest<ClientPortalMessageDto>(token, '/client-portal/messages', {
      method: 'POST', body: JSON.stringify({ quoteRequestId, body }),
    }),
  submitQuoteRequest: (token: string, payload: Omit<VisitorRequestPayload, 'emailVerification'>) =>
    clientPortalRequest<{ reference: string; trackingToken: string }>(token, '/client-portal/quote-requests', {
      method: 'POST', body: JSON.stringify(payload),
    }),
};

export const notificationsApi = {
  list: () => request<Array<{ id: string; title: string; body: string; event_code: string; reference: string | null; created_at: string; read_at: string | null }>>('/notifications'),
  unreadCount: () => request<{ count: number }>('/notifications/unread-count'),
  markRead: (id: string) => request<{ id: string; read: boolean }>(`/notifications/${encodeURIComponent(id)}/read`, { method: 'PATCH' }),
};
