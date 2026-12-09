import { Pool } from 'pg';
import { AppError } from '../errors/AppError';
import { SalesWorkspaceRepository } from './SalesWorkspaceRepository';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export type PortalDocumentType = 'DEVIS' | 'BON_COMMANDE' | 'FACTURE' | 'AVOIR';
export type PortalQuoteDecision = 'ACCEPTE' | 'REFUSE';

export interface ClientPortalPayment {
  id: string;
  paymentDate: string;
  amount: number;
  method: string;
  reference: string | null;
}

export interface ClientPortalDocument {
  id: string;
  source: string;
  documentType: PortalDocumentType;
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
  payments: ClientPortalPayment[];
}

export interface ClientPortalSummary {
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
  recentDocuments: ClientPortalDocument[];
  currency: string;
}

export interface ClientPortalDocumentDetail extends ClientPortalDocument {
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

function num(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function nullable(value: unknown): string | null {
  return value === null || value === undefined || value === '' ? null : String(value);
}

function dateOnly(value: unknown): string {
  if (!value) return '';
  if (value instanceof Date) return value.toISOString().slice(0, 10);
  const text = String(value);
  return text.length > 10 ? text.slice(0, 10) : text;
}

/**
 * Lecture strictement cadrée par l’adresse de connexion du portail.
 * L’adresse identifie un contact, donc un annonceur : le client voit tous les
 * documents commerciaux de sa société, jamais ceux d’un autre annonceur.
 */
export class ClientPortalSalesRepository {
  private readonly sales: SalesWorkspaceRepository;

  constructor(private readonly db: Pool) {
    this.sales = new SalesWorkspaceRepository(db);
  }

  private advertiserScopeSql(): string {
    return `SELECT c.advertiser_id
            FROM contact c
            JOIN advertiser a ON a.id = c.advertiser_id
            WHERE lower(c.email) = lower($1)
              AND c.deleted_at IS NULL
              AND a.deleted_at IS NULL`;
  }

  async listDocuments(email: string, type?: PortalDocumentType | null): Promise<ClientPortalDocument[]> {
    const { rows } = await this.db.query(
      `SELECT d.*
       FROM v_client_portal_document d
       WHERE d.advertiser_id IN (${this.advertiserScopeSql()})
         AND ($2::text IS NULL OR d.document_type = $2)
       ORDER BY d.document_date DESC NULLS LAST, d.created_at DESC
       LIMIT 500`,
      [email, type ?? null]
    );
    return rows.map((row) => this.mapDocument(row));
  }

  async summary(email: string): Promise<ClientPortalSummary> {
    const documents = await this.listDocuments(email);
    const active = documents.filter((document) => document.displayStatus !== 'ANNULE');
    const invoices = active.filter((document) => document.documentType === 'FACTURE');
    const quotes = documents.filter((document) => document.documentType === 'DEVIS');
    const orders = documents.filter((document) => document.documentType === 'BON_COMMANDE');
    const creditNotes = documents.filter((document) => document.documentType === 'AVOIR');

    return {
      counts: {
        quotes: quotes.length,
        pendingQuotes: quotes.filter((document) => document.displayStatus === 'ENVOYE').length,
        orders: orders.length,
        invoices: invoices.length,
        creditNotes: creditNotes.length,
        totalDocuments: documents.length,
      },
      financials: {
        invoicedTtc: invoices.reduce((sum, document) => sum + document.totalTtc, 0),
        paidTtc: invoices.reduce((sum, document) => sum + document.paidAmount, 0),
        creditedTtc: invoices.reduce((sum, document) => sum + document.creditedAmount, 0),
        balance: invoices.reduce((sum, document) => sum + document.balance, 0),
        overdue: invoices
          .filter((document) => document.displayStatus === 'RETARD')
          .reduce((sum, document) => sum + document.balance, 0),
      },
      recentDocuments: documents.slice(0, 6),
      currency: documents[0]?.currency ?? 'XAF',
    };
  }

  async findVisibleDocument(email: string, id: string): Promise<ClientPortalDocument | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await this.db.query(
      `SELECT d.*
       FROM v_client_portal_document d
       WHERE d.id = $2
         AND d.advertiser_id IN (${this.advertiserScopeSql()})
       LIMIT 1`,
      [email, id]
    );
    return rows[0] ? this.mapDocument(rows[0]) : null;
  }

  async detail(email: string, id: string): Promise<ClientPortalDocumentDetail | null> {
    const visible = await this.findVisibleDocument(email, id);
    if (!visible) return null;

    // Les documents historiques n’ont pas de lignes structurées dans le
    // module Ventes : on renvoie leur en-tête unifié, sans inventer de détail.
    if (visible.source !== 'SALES') {
      return { ...visible, lines: [], terms: null, children: [] };
    }

    const full = await this.sales.getDocument(id);
    if (!full) return null;

    const lines = Array.isArray(full.lines) ? full.lines as Array<Record<string, unknown>> : [];
    const children = Array.isArray(full.children) ? full.children as Array<Record<string, unknown>> : [];
    return {
      ...visible,
      lines: lines.map((line) => ({
        id: String(line.id),
        description: String(line.description),
        quantity: num(line.quantity),
        unit: nullable(line.unit),
        unitPrice: num(line.unitPrice),
        discountPct: num(line.discountPct),
        lineTotal: num(line.lineTotal),
      })),
      terms: nullable(full.terms),
      children: children.map((child) => ({
        id: String(child.id),
        documentType: String(child.documentType),
        number: String(child.number ?? ''),
        totalTtc: num(child.totalTtc),
        status: String(child.status),
        displayStatus: String(child.displayStatus),
        documentDate: dateOnly(child.documentDate),
      })),
    };
  }

  async decideQuote(
    email: string,
    id: string,
    decision: PortalQuoteDecision,
    reason: string | null
  ): Promise<{ id: string; number: string | null; status: PortalQuoteDecision } | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(
        `SELECT d.id, d.number, d.status
         FROM sales_document d
         WHERE d.id = $2
           AND d.document_type = 'DEVIS'
           AND d.advertiser_id IN (${this.advertiserScopeSql()})
         FOR UPDATE`,
        [email, id]
      );
      if (!rows[0]) {
        const legacy = await connection.query(
          `SELECT q.id, q.quote_number, q.status, q.quote_request_id, qr.reference
           FROM quote q
           JOIN quote_request qr ON qr.id = q.quote_request_id
           WHERE q.id = $2
             AND qr.deleted_at IS NULL
             AND qr.advertiser_id IN (${this.advertiserScopeSql()})
           FOR UPDATE OF q`,
          [email, id]
        );
        if (!legacy.rows[0]) {
          await connection.query('ROLLBACK');
          return null;
        }
        const quoteRow = legacy.rows[0];
        if (String(quoteRow.status) !== 'SENT') {
          throw new AppError(
            'QUOTE_ALREADY_DECIDED',
            'Ce devis a déjà reçu une réponse ou n’est plus disponible.',
            409
          );
        }
        const legacyStatus = decision === 'ACCEPTE' ? 'ACCEPTED' : 'REFUSED';
        await connection.query(
          `UPDATE quote SET status = $2, client_decision_at = NOW(), decision_reason = $3 WHERE id = $1`,
          [id, legacyStatus, reason]
        );
        await connection.query(
          `UPDATE quote_request SET status = $2, last_activity_at = NOW() WHERE id = $1`,
          [quoteRow.quote_request_id, decision]
        );
        await connection.query(
          `INSERT INTO quote_request_activity (quote_request_id, activity_type, to_status, note, metadata)
           VALUES ($1, 'CLIENT_DECISION', $2, $3, $4::jsonb)`,
          [
            quoteRow.quote_request_id,
            decision,
            reason ?? `Le client a ${decision === 'ACCEPTE' ? 'accepté' : 'refusé'} le devis depuis son espace client.`,
            JSON.stringify({ source: 'CLIENT_PORTAL', email, quoteId: id, decision: legacyStatus }),
          ]
        );
        await connection.query('COMMIT');
        return { id, number: nullable(quoteRow.quote_number), status: decision };
      }
      if (String(rows[0].status) !== 'ENVOYE') {
        throw new AppError(
          'QUOTE_ALREADY_DECIDED',
          'Ce devis a déjà reçu une réponse ou n’est plus disponible.',
          409
        );
      }

      await connection.query(
        `UPDATE sales_document SET status = $2, updated_at = NOW() WHERE id = $1`,
        [id, decision]
      );
      await connection.query(
        `INSERT INTO sales_document_event(document_id, actor_id, event_type, details)
         VALUES ($1, NULL, $2, $3::jsonb)`,
        [
          id,
          decision === 'ACCEPTE' ? 'ACCEPTED' : 'REFUSED',
          JSON.stringify({
            source: 'CLIENT_PORTAL',
            email,
            decision,
            reason: reason ?? null,
          }),
        ]
      );
      await connection.query('COMMIT');
      return { id, number: nullable(rows[0].number), status: decision };
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  }

  private mapDocument(row: Record<string, unknown>): ClientPortalDocument {
    const payments = Array.isArray(row.payments)
      ? (row.payments as Array<Record<string, unknown>>).map((payment) => ({
          id: String(payment.id),
          paymentDate: dateOnly(payment.paymentDate),
          amount: num(payment.amount),
          method: String(payment.method ?? 'VIREMENT'),
          reference: nullable(payment.reference),
        }))
      : [];
    return {
      id: String(row.id),
      source: String(row.source),
      documentType: String(row.document_type) as PortalDocumentType,
      number: String(row.number ?? ''),
      status: String(row.status ?? ''),
      displayStatus: String(row.display_status ?? row.status ?? ''),
      documentDate: dateOnly(row.document_date),
      dueDate: row.due_date ? dateOnly(row.due_date) : null,
      subject: nullable(row.subject),
      externalReference: nullable(row.external_reference),
      totalHt: num(row.total_ht),
      totalTva: num(row.total_tva),
      totalCss: num(row.total_css),
      totalTtc: num(row.total_ttc),
      paidAmount: num(row.paid_amount),
      creditedAmount: num(row.credited_amount),
      balance: num(row.balance),
      currency: String(row.currency || 'XAF'),
      parentNumber: nullable(row.parent_number),
      pdfUrl: nullable(row.pdf_url),
      canDecide: Boolean(row.can_decide),
      payments,
    };
  }
}
