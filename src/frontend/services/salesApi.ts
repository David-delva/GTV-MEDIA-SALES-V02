// =============================================================================
// GTV Media Sales — API du domaine Ventes
// Client HTTP dédié au module ventes (clients, catalogue, documents, paiements).
// =============================================================================

import { useAuthStore } from '../store/authStore';

const BASE_URL = import.meta.env.VITE_API_URL ?? '/api';
const getStaffToken = () => sessionStorage.getItem('gtv_token');

async function request<T>(path: string, options: RequestInit = {}): Promise<{ data: T; status: number }> {
  const token = getStaffToken();
  const response = await fetch(`${BASE_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...options.headers,
    },
  });
  const text = await response.text();
  let body: { data?: T; error?: { code?: string; message?: string } } = {};
  if (text) {
    try { body = JSON.parse(text) as typeof body; }
    catch {
      if (response.ok) throw new Error('Réponse invalide du serveur.');
    }
  }
  if (!response.ok) {
    if (response.status === 401) {
      useAuthStore.getState().logout();
      if (typeof window !== 'undefined' && window.location.pathname !== '/login') window.location.replace('/login');
    }
    throw new Error(body.error?.message ?? `La requête a échoué (${response.status}).`);
  }
  return { data: body.data as T, status: response.status };
}

export type SalesDocumentType = 'DEVIS' | 'BON_COMMANDE' | 'FACTURE' | 'AVOIR';
export type SalesDocumentStatus =
  | 'BROUILLON' | 'ENVOYE' | 'ACCEPTE' | 'REFUSE' | 'ANNULE'
  | 'VALIDE' | 'RECU' | 'FACTURE' | 'IMPUTE';

export interface SalesSettingsDto {
  businessName: string;
  businessTaxId: string;
  businessAddress: string;
  businessPhone: string;
  businessRccm: string;
  businessBank: string;
  businessRib: string;
  businessFooter: string;
  terms: string;
  signatory: string;
  quoteValidityDays: number;
  invoiceDueDays: number;
  defaultTvaRate: number;
  defaultCssRate: number;
  currency: string;
}

export interface SalesClientDto {
  id: string;
  code: string | null;
  companyName: string;
  kind: string | null;
  sector: string | null;
  taxId: string | null;
  rccm: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  country: string | null;
  notes: string | null;
  archivedAt: string | null;
  contactId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  contactFunction: string | null;
  invoicedTtc: number;
  paidTtc: number;
  creditedTtc: number;
  balance: number;
  documentCount: number;
  lastDocumentAt: string | null;
  createdAt: string | null;
}

export interface SalesClientInput {
  companyName: string;
  kind?: string | null;
  sector?: string | null;
  taxId?: string | null;
  rccm?: string | null;
  phone?: string | null;
  address?: string | null;
  city?: string | null;
  country?: string | null;
  notes?: string | null;
  contactName: string;
  contactEmail: string;
  contactPhone?: string | null;
  contactFunction?: string | null;
}

export interface SalesCatalogueItemDto {
  id: string;
  code: string | null;
  name: string;
  category: string | null;
  usage: 'vente' | 'achat' | 'les_deux';
  unit: string;
  unitPrice: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface SalesCatalogueInput {
  code?: string | null;
  name: string;
  category?: string | null;
  usage?: 'vente' | 'achat' | 'les_deux';
  unit?: string;
  unitPrice: number;
  description?: string | null;
  isActive?: boolean;
}

export interface SalesDocumentLineDto {
  id: string;
  position: number;
  catalogueItemId: string | null;
  description: string;
  quantity: number;
  unit: string | null;
  unitPrice: number;
  discountPct: number;
  lineTotal: number;
}

export interface SalesPaymentDto {
  id: string;
  paymentDate: string;
  amount: number;
  method: string;
  reference: string | null;
  notes: string | null;
  createdAt: string;
  createdByName: string | null;
}

export interface SalesDocumentLinkDto {
  id: string;
  documentType: SalesDocumentType;
  number: string | null;
  totalTtc: number;
  status: string;
  displayStatus: string;
  documentDate: string;
}

export interface SalesDocumentEventDto {
  id: string;
  eventType: string;
  details: Record<string, unknown>;
  createdAt: string;
  actorName: string | null;
}

export interface SalesDocumentDto {
  id: string;
  documentType: SalesDocumentType;
  number: string | null;
  status: SalesDocumentStatus;
  displayStatus: string;
  clientId: string;
  clientCode: string | null;
  clientName: string;
  clientTaxId: string | null;
  clientRccm: string | null;
  clientAddress: string | null;
  clientCity: string | null;
  clientCountry: string | null;
  contactId: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  parentId: string | null;
  sourceQuoteId: string | null;
  documentDate: string;
  dueDate: string | null;
  subject: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  externalReference: string | null;
  globalDiscountPct: number;
  commissionPct: number;
  applyTva: boolean;
  tvaRate: number;
  applyCss: boolean;
  cssRate: number;
  totalGross: number;
  totalDiscount: number;
  totalCommission: number;
  totalHt: number;
  totalTva: number;
  totalCss: number;
  totalTtc: number;
  paidAmount: number;
  creditedAmount: number;
  balance: number;
  terms: string | null;
  notes: string | null;
  currency: string;
  createdAt: string | null;
  updatedAt: string | null;
  validatedAt: string | null;
  lines: SalesDocumentLineDto[];
  payments: SalesPaymentDto[];
  parent: SalesDocumentLinkDto | null;
  children: SalesDocumentLinkDto[];
  events: SalesDocumentEventDto[];
}

export interface SalesDocumentListItemDto {
  id: string;
  documentType: SalesDocumentType;
  number: string | null;
  status: SalesDocumentStatus;
  displayStatus: string;
  documentDate: string;
  dueDate: string | null;
  subject: string | null;
  externalReference: string | null;
  totalTtc: number;
  paidAmount: number;
  creditedAmount: number;
  balance: number;
  clientId: string;
  clientName: string;
  clientCode: string | null;
  contactName: string | null;
  hasChildren: boolean;
}

export interface SalesDocumentListDto {
  items: SalesDocumentListItemDto[];
  summary: {
    total: number;
    issued: number;
    amountTotal: number;
    paid: number;
    credited: number;
    due: number;
    overdue: number;
  };
  years: number[];
}

export interface SalesDocumentLineInput {
  catalogueItemId?: string | null;
  description: string;
  quantity: number;
  unit?: string | null;
  unitPrice: number;
  discountPct: number;
}

export interface SalesDocumentInput {
  type: SalesDocumentType;
  clientId: string;
  contactId?: string | null;
  parentId?: string | null;
  documentDate: string;
  dueDate?: string | null;
  subject?: string | null;
  periodStart?: string | null;
  periodEnd?: string | null;
  externalReference?: string | null;
  globalDiscountPct: number;
  commissionPct: number;
  applyTva: boolean;
  tvaRate: number;
  applyCss: boolean;
  cssRate: number;
  terms?: string | null;
  notes?: string | null;
  lines: SalesDocumentLineInput[];
}

export interface SalesPaymentInput {
  paymentDate: string;
  amount: number;
  method: 'VIREMENT' | 'CHEQUE' | 'ESPECES' | 'MOBILE_MONEY' | 'COMPENSATION' | 'AUTRE';
  reference?: string | null;
  notes?: string | null;
}

export interface SalesDashboardDto {
  kpis: {
    invoicedTtc: number;
    paidTtc: number;
    creditedTtc: number;
    balance: number;
    collectionRate: number;
    quoteTotal: number;
    quoteIssued: number;
    quoteAccepted: number;
    quoteConversionRate: number;
    invoiceCount: number;
    clientCount: number;
    catalogueCount: number;
    draftCount: number;
  };
  monthly: Array<{ month: string; invoiced: number; paid: number }>;
  topClients: Array<{ id: string; companyName: string; code: string | null; invoiced: number }>;
  recent: Array<{
    id: string; documentType: SalesDocumentType; number: string | null; displayStatus: string;
    documentDate: string; totalTtc: number; balance: number; clientName: string;
  }>;
  overdue: Array<{
    id: string; number: string | null; dueDate: string | null;
    totalTtc: number; balance: number; clientName: string;
  }>;
}

const queryString = (params: Record<string, string | number | boolean | null | undefined>): string => {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    search.set(key, String(value));
  }
  const suffix = search.toString();
  return suffix ? `?${suffix}` : '';
};

export const salesApi = {
  settings: {
    get: () => request<SalesSettingsDto>('/sales/settings'),
    update: (payload: Partial<SalesSettingsDto>) => request<SalesSettingsDto>('/sales/settings', {
      method: 'PUT', body: JSON.stringify(payload),
    }),
  },
  dashboard: () => request<SalesDashboardDto>('/sales/dashboard'),
  clients: {
    list: (params: { search?: string; includeArchived?: boolean } = {}) =>
      request<SalesClientDto[]>(`/sales/clients${queryString(params)}`),
    get: (id: string) => request<SalesClientDto>(`/sales/clients/${encodeURIComponent(id)}`),
    create: (payload: SalesClientInput) => request<SalesClientDto>('/sales/clients', {
      method: 'POST', body: JSON.stringify(payload),
    }),
    update: (id: string, payload: SalesClientInput) => request<SalesClientDto>(`/sales/clients/${encodeURIComponent(id)}`, {
      method: 'PUT', body: JSON.stringify(payload),
    }),
    archive: (id: string, archived: boolean) => request<SalesClientDto>(`/sales/clients/${encodeURIComponent(id)}/archive`, {
      method: 'PATCH', body: JSON.stringify({ archived }),
    }),
  },
  catalogue: {
    list: (params: { search?: string; category?: string; includeInactive?: boolean } = {}) =>
      request<SalesCatalogueItemDto[]>(`/sales/catalogue${queryString(params)}`),
    create: (payload: SalesCatalogueInput) => request<SalesCatalogueItemDto>('/sales/catalogue', {
      method: 'POST', body: JSON.stringify(payload),
    }),
    update: (id: string, payload: SalesCatalogueInput) => request<SalesCatalogueItemDto>(`/sales/catalogue/${encodeURIComponent(id)}`, {
      method: 'PUT', body: JSON.stringify(payload),
    }),
    setActive: (id: string, active: boolean) => request<{ id: string; active: boolean }>(`/sales/catalogue/${encodeURIComponent(id)}/active`, {
      method: 'PATCH', body: JSON.stringify({ active }),
    }),
    importRateCards: () => request<{ imported: number; skipped: number }>('/sales/catalogue/import-rate-cards', {
      method: 'POST', body: JSON.stringify({}),
    }),
  },
  documents: {
    list: (type: SalesDocumentType, params: { year?: number | null; search?: string; status?: string } = {}) =>
      request<SalesDocumentListDto>(`/sales/documents${queryString({ type, ...params })}`),
    get: (id: string) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}`),
    create: (payload: SalesDocumentInput) => request<SalesDocumentDto>('/sales/documents', {
      method: 'POST', body: JSON.stringify(payload),
    }),
    update: (id: string, payload: SalesDocumentInput) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}`, {
      method: 'PUT', body: JSON.stringify(payload),
    }),
    remove: (id: string) => request<{ id: string; deleted: boolean }>(`/sales/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
    validate: (id: string) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}/validate`, {
      method: 'POST', body: JSON.stringify({}),
    }),
    setStatus: (id: string, status: SalesDocumentStatus) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}/status`, {
      method: 'PATCH', body: JSON.stringify({ status }),
    }),
    convert: (id: string, targetType: SalesDocumentType) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}/convert`, {
      method: 'POST', body: JSON.stringify({ targetType }),
    }),
    duplicate: (id: string) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}/duplicate`, {
      method: 'POST', body: JSON.stringify({}),
    }),
    addPayment: (id: string, payload: SalesPaymentInput) => request<SalesDocumentDto>(`/sales/documents/${encodeURIComponent(id)}/payments`, {
      method: 'POST', body: JSON.stringify(payload),
    }),
    deletePayment: (paymentId: string) => request<{ id: string; documentId: string; deleted: boolean }>(`/sales/payments/${encodeURIComponent(paymentId)}`, {
      method: 'DELETE',
    }),
    quoteRequestPrefill: (reference: string) => request<{
      reference: string;
      clientId: string;
      contactId: string | null;
      subject: string;
      periodStart: string | null;
      periodEnd: string | null;
      externalReference: string;
      lines: SalesDocumentLineInput[];
    }>(`/sales/quote-requests/${encodeURIComponent(reference)}`),
  },
};

export const SALES_DOCUMENT_LABELS: Record<SalesDocumentType, string> = {
  DEVIS: 'Devis',
  BON_COMMANDE: 'Bon de commande',
  FACTURE: 'Facture',
  AVOIR: 'Avoir',
};

export const SALES_DOCUMENT_PLURALS: Record<SalesDocumentType, string> = {
  DEVIS: 'Devis',
  BON_COMMANDE: 'Bons de commande',
  FACTURE: 'Factures',
  AVOIR: 'Avoirs',
};

export const SALES_STATUS_LABELS: Record<string, string> = {
  BROUILLON: 'Brouillon',
  ENVOYE: 'Envoyé',
  ACCEPTE: 'Accepté',
  REFUSE: 'Refusé',
  ANNULE: 'Annulé',
  VALIDE: 'Validé',
  RECU: 'Reçu',
  FACTURE: 'Facturé',
  IMPUTE: 'Imputé',
  A_ENCAISSER: 'À encaisser',
  PARTIEL: 'Partiel',
  PAYE: 'Payé',
  RETARD: 'En retard',
};

export const SALES_PAYMENT_METHODS = [
  { value: 'VIREMENT', label: 'Virement' },
  { value: 'CHEQUE', label: 'Chèque' },
  { value: 'ESPECES', label: 'Espèces' },
  { value: 'MOBILE_MONEY', label: 'Mobile Money' },
  { value: 'COMPENSATION', label: 'Compensation' },
  { value: 'AUTRE', label: 'Autre' },
] as const;
