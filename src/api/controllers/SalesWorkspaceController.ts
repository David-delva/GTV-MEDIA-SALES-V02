// =============================================================================
// GTV Media Sales — Contrôleur du domaine Ventes
// -----------------------------------------------------------------------------
// Valide les entrées HTTP, applique les règles d’accès et délègue la
// persistance au SalesWorkspaceRepository. Les montants et statuts ne sont
// jamais acceptés tels quels depuis le navigateur : ils sont recalculés.
// =============================================================================

import { Request, Response, NextFunction } from 'express';
import { Errors } from '../errors/AppError';
import {
  SalesDocumentInput,
  SalesDocumentLineInput,
  SalesDocumentStatus,
  SalesDocumentType,
  SalesWorkspaceRepository,
} from '../repositories/SalesWorkspaceRepository';
import {
  buildSalesWorkspacePdfFromDocument,
  salesWorkspacePdfFileName,
} from '../services/SalesWorkspacePdfService';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const DOCUMENT_TYPES: SalesDocumentType[] = ['DEVIS', 'BON_COMMANDE', 'FACTURE', 'AVOIR'];
const STATUSES: SalesDocumentStatus[] = [
  'BROUILLON', 'ENVOYE', 'ACCEPTE', 'REFUSE', 'ANNULE', 'VALIDE', 'RECU', 'FACTURE', 'IMPUTE',
];
const PAYMENT_METHODS = ['VIREMENT', 'CHEQUE', 'ESPECES', 'MOBILE_MONEY', 'COMPENSATION', 'AUTRE'] as const;

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function text(value: unknown, field: string, max: number, required = false): string {
  if (typeof value !== 'string') {
    if (required) throw Errors.validation({ field, message: `${field} est obligatoire.` });
    return '';
  }
  const trimmed = value.trim();
  if (required && !trimmed) throw Errors.validation({ field, message: `${field} est obligatoire.` });
  if (trimmed.length > max) throw Errors.validation({ field, message: `${field} dépasse ${max} caractères.` });
  return trimmed;
}

function optionalText(value: unknown, field: string, max: number): string | null {
  if (value === null || value === undefined) return null;
  const result = text(value, field, max);
  return result || null;
}

function numberValue(value: unknown, field: string, min: number, max: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    throw Errors.validation({ field, message: `${field} doit être compris entre ${min} et ${max}.` });
  }
  return parsed;
}

function booleanValue(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

function dateValue(value: unknown, field: string): string {
  const result = text(value, field, 10, true);
  if (!DATE.test(result) || Number.isNaN(new Date(`${result}T12:00:00`).getTime())) {
    throw Errors.validation({ field, message: `${field} doit être une date au format AAAA-MM-JJ.` });
  }
  return result;
}

function optionalDate(value: unknown, field: string): string | null {
  if (value === null || value === undefined || value === '') return null;
  return dateValue(value, field);
}

function documentType(value: unknown): SalesDocumentType {
  if (typeof value !== 'string' || !DOCUMENT_TYPES.includes(value as SalesDocumentType)) {
    throw Errors.validation({ field: 'type', message: 'Type de document invalide.' });
  }
  return value as SalesDocumentType;
}

function statusValue(value: unknown): SalesDocumentStatus {
  if (typeof value !== 'string' || !STATUSES.includes(value as SalesDocumentStatus)) {
    throw Errors.validation({ field: 'status', message: 'Statut invalide.' });
  }
  return value as SalesDocumentStatus;
}

function parseDocumentInput(body: Record<string, unknown>): SalesDocumentInput {
  const type = documentType(body.type);
  const clientId = text(body.clientId, 'clientId', 36, true);
  if (!UUID.test(clientId)) throw Errors.validation({ field: 'clientId' });
  const contactId = optionalText(body.contactId, 'contactId', 36);
  if (contactId && !UUID.test(contactId)) throw Errors.validation({ field: 'contactId' });
  const parentId = optionalText(body.parentId, 'parentId', 36);
  if (parentId && !UUID.test(parentId)) throw Errors.validation({ field: 'parentId' });
  const documentDate = dateValue(body.documentDate, 'documentDate');
  const dueDate = optionalDate(body.dueDate, 'dueDate');
  if (dueDate && dueDate < documentDate) {
    throw Errors.validation({ field: 'dueDate', message: 'L’échéance ne peut pas précéder la date du document.' });
  }
  const periodStart = optionalDate(body.periodStart, 'periodStart');
  const periodEnd = optionalDate(body.periodEnd, 'periodEnd');
  if (periodStart && periodEnd && periodEnd < periodStart) {
    throw Errors.validation({ field: 'periodEnd', message: 'La fin de période doit suivre le début.' });
  }

  const rawLines = Array.isArray(body.lines) ? body.lines : [];
  if (rawLines.length === 0) {
    throw Errors.validation({ field: 'lines', message: 'Ajoutez au moins une ligne au document.' });
  }
  if (rawLines.length > 200) {
    throw Errors.validation({ field: 'lines', message: 'Un document ne peut pas dépasser 200 lignes.' });
  }
  const lines: SalesDocumentLineInput[] = rawLines.map((value, index) => {
    const line = (value ?? {}) as Record<string, unknown>;
    const description = text(line.description, `lines[${index}].description`, 2000, true);
    const catalogueItemId = optionalText(line.catalogueItemId, `lines[${index}].catalogueItemId`, 36);
    if (catalogueItemId && !UUID.test(catalogueItemId)) {
      throw Errors.validation({ field: `lines[${index}].catalogueItemId` });
    }
    return {
      catalogueItemId,
      description,
      quantity: numberValue(line.quantity, `lines[${index}].quantity`, 0.001, 1_000_000),
      unit: optionalText(line.unit, `lines[${index}].unit`, 30),
      unitPrice: numberValue(line.unitPrice, `lines[${index}].unitPrice`, 0, 1_000_000_000_000),
      discountPct: numberValue(line.discountPct, `lines[${index}].discountPct`, 0, 100),
    };
  });

  return {
    type,
    clientId,
    contactId,
    parentId,
    documentDate,
    dueDate,
    subject: optionalText(body.subject, 'subject', 255),
    periodStart,
    periodEnd,
    externalReference: optionalText(body.externalReference, 'externalReference', 100),
    globalDiscountPct: numberValue(body.globalDiscountPct ?? 0, 'globalDiscountPct', 0, 100),
    commissionPct: numberValue(body.commissionPct ?? 0, 'commissionPct', 0, 100),
    applyTva: booleanValue(body.applyTva, true),
    tvaRate: numberValue(body.tvaRate ?? 0, 'tvaRate', 0, 100),
    applyCss: booleanValue(body.applyCss, true),
    cssRate: numberValue(body.cssRate ?? 0, 'cssRate', 0, 100),
    terms: optionalText(body.terms, 'terms', 4000),
    notes: optionalText(body.notes, 'notes', 4000),
    lines,
  };
}

export class SalesWorkspaceController {
  constructor(private readonly repository: SalesWorkspaceRepository) {}

  // ── Paramétrage ────────────────────────────────────────────────────────────

  getSettings = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ success: true, data: await this.repository.getSettings() });
    } catch (error) { next(error); }
  };

  updateSettings = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const settings = await this.repository.updateSettings({
        businessName: body.businessName === undefined ? undefined : text(body.businessName, 'businessName', 150, true),
        businessTaxId: body.businessTaxId === undefined ? undefined : text(body.businessTaxId, 'businessTaxId', 80),
        businessAddress: body.businessAddress === undefined ? undefined : text(body.businessAddress, 'businessAddress', 300),
        businessPhone: body.businessPhone === undefined ? undefined : text(body.businessPhone, 'businessPhone', 30),
        businessRccm: body.businessRccm === undefined ? undefined : text(body.businessRccm, 'businessRccm', 50),
        businessBank: body.businessBank === undefined ? undefined : text(body.businessBank, 'businessBank', 120),
        businessRib: body.businessRib === undefined ? undefined : text(body.businessRib, 'businessRib', 60),
        businessFooter: body.businessFooter === undefined ? undefined : text(body.businessFooter, 'businessFooter', 300),
        terms: body.terms === undefined ? undefined : text(body.terms, 'terms', 4000),
        signatory: body.signatory === undefined ? undefined : text(body.signatory, 'signatory', 120),
        quoteValidityDays: body.quoteValidityDays === undefined ? undefined : numberValue(body.quoteValidityDays, 'quoteValidityDays', 1, 365),
        invoiceDueDays: body.invoiceDueDays === undefined ? undefined : numberValue(body.invoiceDueDays, 'invoiceDueDays', 0, 365),
        defaultTvaRate: body.defaultTvaRate === undefined ? undefined : numberValue(body.defaultTvaRate, 'defaultTvaRate', 0, 100),
        defaultCssRate: body.defaultCssRate === undefined ? undefined : numberValue(body.defaultCssRate, 'defaultCssRate', 0, 100),
      }, req.user!.id);
      res.json({ success: true, data: settings });
    } catch (error) { next(error); }
  };

  // ── Clients ────────────────────────────────────────────────────────────────

  listClients = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const search = typeof req.query.search === 'string' ? req.query.search : '';
      const includeArchived = req.query.includeArchived === 'true';
      res.json({ success: true, data: await this.repository.listClients({ search, includeArchived }) });
    } catch (error) { next(error); }
  };

  getClient = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const client = await this.repository.getClient(req.params.id);
      if (!client) return next(Errors.notFound('client', req.params.id));
      res.json({ success: true, data: client });
    } catch (error) { next(error); }
  };

  createClient = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = text(body.contactEmail, 'contactEmail', 150, true);
      if (!EMAIL.test(email)) throw Errors.validation({ field: 'contactEmail', message: 'Adresse e-mail invalide.' });
      const client = await this.repository.createClient({
        companyName: text(body.companyName, 'companyName', 150, true),
        kind: optionalText(body.kind, 'kind', 60),
        sector: optionalText(body.sector, 'sector', 50),
        taxId: optionalText(body.taxId, 'taxId', 50),
        rccm: optionalText(body.rccm, 'rccm', 50),
        phone: optionalText(body.phone, 'phone', 30),
        address: optionalText(body.address, 'address', 255),
        city: optionalText(body.city, 'city', 80),
        country: optionalText(body.country, 'country', 80) ?? 'Gabon',
        notes: optionalText(body.notes, 'notes', 4000),
        contactName: text(body.contactName, 'contactName', 150, true),
        contactEmail: email.toLowerCase(),
        contactPhone: optionalText(body.contactPhone, 'contactPhone', 30),
        contactFunction: optionalText(body.contactFunction, 'contactFunction', 100),
      });
      res.status(201).json({ success: true, data: client });
    } catch (error) { next(error); }
  };

  updateClient = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = text(body.contactEmail, 'contactEmail', 150, true);
      if (!EMAIL.test(email)) throw Errors.validation({ field: 'contactEmail', message: 'Adresse e-mail invalide.' });
      const client = await this.repository.updateClient(req.params.id, {
        companyName: text(body.companyName, 'companyName', 150, true),
        kind: optionalText(body.kind, 'kind', 60),
        sector: optionalText(body.sector, 'sector', 50),
        taxId: optionalText(body.taxId, 'taxId', 50),
        rccm: optionalText(body.rccm, 'rccm', 50),
        phone: optionalText(body.phone, 'phone', 30),
        address: optionalText(body.address, 'address', 255),
        city: optionalText(body.city, 'city', 80),
        country: optionalText(body.country, 'country', 80) ?? 'Gabon',
        notes: optionalText(body.notes, 'notes', 4000),
        contactName: text(body.contactName, 'contactName', 150, true),
        contactEmail: email.toLowerCase(),
        contactPhone: optionalText(body.contactPhone, 'contactPhone', 30),
        contactFunction: optionalText(body.contactFunction, 'contactFunction', 100),
      });
      if (!client) return next(Errors.notFound('client', req.params.id));
      res.json({ success: true, data: client });
    } catch (error) { next(error); }
  };

  archiveClient = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const archived = req.body?.archived !== false;
      const client = await this.repository.setClientArchived(req.params.id, archived);
      if (!client) return next(Errors.notFound('client', req.params.id));
      res.json({ success: true, data: client });
    } catch (error) { next(error); }
  };

  // ── Catalogue ──────────────────────────────────────────────────────────────

  listCatalogue = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({
        success: true,
        data: await this.repository.listCatalogue({
          search: typeof req.query.search === 'string' ? req.query.search : '',
          category: typeof req.query.category === 'string' ? req.query.category : '',
          includeInactive: req.query.includeInactive === 'true',
        }),
      });
    } catch (error) { next(error); }
  };

  createCatalogueItem = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const item = await this.repository.createCatalogueItem(this.parseCatalogue(body), req.user!.id);
      res.status(201).json({ success: true, data: item });
    } catch (error) { next(error); }
  };

  updateCatalogueItem = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const item = await this.repository.updateCatalogueItem(req.params.id, this.parseCatalogue(body));
      if (!item) return next(Errors.notFound('catalogue_item', req.params.id));
      res.json({ success: true, data: item });
    } catch (error) { next(error); }
  };

  toggleCatalogueItem = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const active = req.body?.active !== false;
      const updated = await this.repository.setCatalogueItemActive(req.params.id, active);
      if (!updated) return next(Errors.notFound('catalogue_item', req.params.id));
      res.json({ success: true, data: { id: req.params.id, active } });
    } catch (error) { next(error); }
  };

  importRateCards = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      res.json({ success: true, data: await this.repository.importRateCardItems(req.user!.id) });
    } catch (error) { next(error); }
  };

  private parseCatalogue(body: Record<string, unknown>) {
    const usage = typeof body.usage === 'string' && ['vente', 'achat', 'les_deux'].includes(body.usage)
      ? body.usage as 'vente' | 'achat' | 'les_deux'
      : 'vente';
    return {
      code: optionalText(body.code, 'code', 30),
      name: text(body.name, 'name', 200, true),
      category: optionalText(body.category, 'category', 80),
      usage,
      unit: text(body.unit ?? 'unité', 'unit', 30) || 'unité',
      unitPrice: numberValue(body.unitPrice ?? 0, 'unitPrice', 0, 1_000_000_000_000),
      description: optionalText(body.description, 'description', 2000),
      isActive: body.isActive !== false,
    };
  }

  // ── Tableau de bord ────────────────────────────────────────────────────────

  dashboard = async (_req: Request, res: Response, next: NextFunction): Promise<void> => {
    try { res.json({ success: true, data: await this.repository.dashboard() }); }
    catch (error) { next(error); }
  };

  // ── Documents ──────────────────────────────────────────────────────────────

  listDocuments = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const type = documentType(req.query.type);
      const yearRaw = req.query.year;
      const year = typeof yearRaw === 'string' && yearRaw.trim() ? Number(yearRaw) : null;
      if (year !== null && (!Number.isInteger(year) || year < 2000 || year > 9999)) {
        throw Errors.validation({ field: 'year' });
      }
      const data = await this.repository.listDocuments(type, {
        year,
        search: typeof req.query.search === 'string' ? req.query.search : '',
        status: typeof req.query.status === 'string' ? req.query.status : '',
      });
      res.json({ success: true, data });
    } catch (error) { next(error); }
  };

  getDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.getDocument(req.params.id);
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  createDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.createDocument(
        parseDocumentInput((req.body ?? {}) as Record<string, unknown>),
        req.user!.id
      );
      res.status(201).json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  updateDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.updateDocument(
        req.params.id,
        parseDocumentInput((req.body ?? {}) as Record<string, unknown>),
        req.user!.id
      );
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  deleteDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const deleted = await this.repository.deleteDocument(req.params.id, req.user!.id);
      if (!deleted) return next(Errors.notFound('document', req.params.id));
      res.json({ success: true, data: { id: req.params.id, deleted: true } });
    } catch (error) { next(error); }
  };

  validateDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.validateDocument(req.params.id, req.user!.id);
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  updateStatus = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.updateDocumentStatus(
        req.params.id,
        statusValue(req.body?.status),
        req.user!.id
      );
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  convertDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.convertDocument(
        req.params.id,
        documentType(req.body?.targetType),
        req.user!.id
      );
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.status(201).json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  duplicateDocument = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const document = await this.repository.duplicateDocument(req.params.id, req.user!.id);
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.status(201).json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  addPayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const method = text(body.method, 'method', 20, true) as typeof PAYMENT_METHODS[number];
      if (!PAYMENT_METHODS.includes(method)) throw Errors.validation({ field: 'method', message: 'Mode de paiement invalide.' });
      const document = await this.repository.addPayment(req.params.id, {
        paymentDate: dateValue(body.paymentDate, 'paymentDate'),
        amount: numberValue(body.amount, 'amount', 0.01, 1_000_000_000_000),
        method,
        reference: optionalText(body.reference, 'reference', 120),
        notes: optionalText(body.notes, 'notes', 1000),
      }, req.user!.id);
      if (!document) return next(Errors.notFound('document', req.params.id));
      res.status(201).json({ success: true, data: document });
    } catch (error) { next(error); }
  };

  deletePayment = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const documentId = await this.repository.deletePayment(req.params.paymentId, req.user!.id);
      if (!documentId) return next(Errors.notFound('payment', req.params.paymentId));
      res.json({ success: true, data: { id: req.params.paymentId, documentId, deleted: true } });
    } catch (error) { next(error); }
  };

  getQuoteRequestPrefill = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const reference = text(req.params.reference, 'reference', 40, true);
      if (!/^GTV-\d{4}-[A-Z0-9_-]{8}$/i.test(reference)) {
        throw Errors.validation({ field: 'reference', message: 'Référence de demande invalide.' });
      }
      const data = await this.repository.getQuoteRequestPrefill(reference);
      if (!data) return next(Errors.notFound('quote_request', reference));
      res.json({ success: true, data });
    } catch (error) { next(error); }
  };

  downloadPdf = async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    try {
      const [document, settings] = await Promise.all([
        this.repository.getDocument(req.params.id),
        this.repository.getSettings(),
      ]);
      if (!document) return next(Errors.notFound('document', req.params.id));

      const pdf = buildSalesWorkspacePdfFromDocument(document, settings);
      const fileName = salesWorkspacePdfFileName(document);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.setHeader('Content-Length', String(pdf.length));
      res.end(pdf);
    } catch (error) { next(error); }
  };
}
