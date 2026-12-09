import { buildSalesWorkspacePdf } from '../../utils/salesWorkspacePdf';
import type { SalesSettings, SalesDocumentType } from '../repositories/SalesWorkspaceRepository';

/**
 * Transforme la représentation interne d’un document Ventes en données PDF.
 * Centralisé ici pour que l’espace commercial et le portail client produisent
 * exactement le même document, avec les mêmes totaux et mentions légales.
 */
export function buildSalesWorkspacePdfFromDocument(
  document: Record<string, unknown>,
  settings: SalesSettings
): Buffer {
  const lines = Array.isArray(document.lines)
    ? (document.lines as Array<Record<string, unknown>>).map((line) => ({
        description: String(line.description),
        quantity: Number(line.quantity),
        unit: line.unit ? String(line.unit) : null,
        unitPrice: Number(line.unitPrice),
        discountPct: Number(line.discountPct),
        lineTotal: Number(line.lineTotal),
      }))
    : [];

  return buildSalesWorkspacePdf({
    documentType: String(document.documentType) as SalesDocumentType,
    number: document.number ? String(document.number) : null,
    status: String(document.status),
    displayStatus: String(document.displayStatus),
    documentDate: String(document.documentDate),
    dueDate: document.dueDate ? String(document.dueDate) : null,
    subject: document.subject ? String(document.subject) : null,
    externalReference: document.externalReference ? String(document.externalReference) : null,
    periodStart: document.periodStart ? String(document.periodStart) : null,
    periodEnd: document.periodEnd ? String(document.periodEnd) : null,
    clientCode: document.clientCode ? String(document.clientCode) : null,
    clientName: String(document.clientName),
    clientTaxId: document.clientTaxId ? String(document.clientTaxId) : null,
    clientRccm: document.clientRccm ? String(document.clientRccm) : null,
    clientAddress: document.clientAddress ? String(document.clientAddress) : null,
    clientCity: document.clientCity ? String(document.clientCity) : null,
    clientCountry: document.clientCountry ? String(document.clientCountry) : null,
    contactName: document.contactName ? String(document.contactName) : null,
    contactEmail: document.contactEmail ? String(document.contactEmail) : null,
    contactPhone: document.contactPhone ? String(document.contactPhone) : null,
    lines,
    totalGross: Number(document.totalGross),
    totalDiscount: Number(document.totalDiscount),
    totalCommission: Number(document.totalCommission),
    totalHT: Number(document.totalHt),
    tvaRate: Number(document.tvaRate),
    totalTva: Number(document.totalTva),
    cssRate: Number(document.cssRate),
    totalCss: Number(document.totalCss),
    totalTtc: Number(document.totalTtc),
    paidAmount: Number(document.paidAmount),
    creditedAmount: Number(document.creditedAmount),
    balance: Number(document.balance),
    terms: document.terms ? String(document.terms) : null,
    notes: document.notes ? String(document.notes) : null,
    currency: String(document.currency || settings.currency),
    issuerName: settings.businessName,
    issuerTaxId: settings.businessTaxId || null,
    issuerAddress: settings.businessAddress || null,
    issuerPhone: settings.businessPhone || null,
    issuerRccm: settings.businessRccm || null,
    issuerBank: settings.businessBank || null,
    issuerRib: settings.businessRib || null,
    issuerFooter: settings.businessFooter || null,
    signatory: settings.signatory || null,
  });
}

export function salesWorkspacePdfFileName(document: Record<string, unknown> | null): string {
  if (!document) return 'document.pdf';
  const type = String(document.documentType ?? 'document').toLowerCase();
  const number = String(document.number ?? 'brouillon').replace(/[^A-Za-z0-9_-]/g, '_');
  return `${type}-${number}.pdf`;
}
