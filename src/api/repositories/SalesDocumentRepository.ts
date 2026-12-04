import { Pool } from 'pg';
import { SalesDocumentLine, SalesDocumentPdfData } from '../../utils/salesDocumentPdf';

type Access = { ownerId?: string | null; clientEmail?: string };

const documentFields = `
  a.company_name, a.tax_id AS client_tax_id, a.city, a.country,
  c.full_name AS contact_name, c.email AS contact_email, c.phone AS contact_phone,
  qr.reference, qr.objective,
  qr.campaign_brief->>'periodStart' AS period_start,
  qr.campaign_brief->>'periodEnd' AS period_end,
  q.quote_number, q.currency, q.conditions,
  COALESCE((SELECT json_agg(json_build_object(
    'label',ql.label,'quantity',ql.quantity,'unit','passage',
    'unitPriceHT',ql.unit_price_ht,'totalHT',ql.total_ht
  ) ORDER BY ql.sort_order,ql.id) FROM quote_line ql WHERE ql.quote_id=q.id),'[]'::json) AS lines,
  COALESCE((SELECT value #>> '{}' FROM setting WHERE key='business_name'),'Gabon Télévisions') AS issuer_name,
  NULLIF((SELECT value #>> '{}' FROM setting WHERE key='business_tax_id'),'') AS issuer_tax_id,
  NULLIF((SELECT value #>> '{}' FROM setting WHERE key='business_address'),'') AS issuer_address`;

export class SalesDocumentRepository {
  constructor(private readonly db: Pool) {}

  async invoice(id: string, access: Access): Promise<SalesDocumentPdfData | null> {
    const filter = access.clientEmail !== undefined
      ? 'AND lower(c.email)=lower($2) AND c.deleted_at IS NULL AND a.deleted_at IS NULL AND qr.deleted_at IS NULL AND i.status <> \'DRAFT\''
      : 'AND ($2::uuid IS NULL OR qr.assigned_to=$2 OR qr.assigned_to IS NULL)';
    const parameter = access.clientEmail !== undefined ? access.clientEmail : access.ownerId ?? null;
    const { rows } = await this.db.query(
      `SELECT i.invoice_number AS number,i.status,i.amount_ht,i.tva_rate,i.amount_tva,
              i.css_rate,i.amount_css,i.amount_ttc,i.issued_at,i.due_date,i.created_at,
              ${documentFields}
       FROM sales_invoice i JOIN advertiser a ON a.id=i.advertiser_id
       JOIN quote_request qr ON qr.id=i.quote_request_id
       JOIN contact c ON c.id=qr.contact_id JOIN quote q ON q.id=i.quote_id
       WHERE i.id=$1 ${filter}`,
      [id, parameter]
    );
    return rows[0] ? this.toPdfData(rows[0], 'INVOICE') : null;
  }

  async order(id: string, access: Access): Promise<SalesDocumentPdfData | null> {
    const filter = access.clientEmail !== undefined
      ? 'AND lower(c.email)=lower($2) AND c.deleted_at IS NULL AND a.deleted_at IS NULL AND qr.deleted_at IS NULL'
      : 'AND ($2::uuid IS NULL OR qr.assigned_to=$2 OR qr.assigned_to IS NULL)';
    const parameter = access.clientEmail !== undefined ? access.clientEmail : access.ownerId ?? null;
    const { rows } = await this.db.query(
      `SELECT o.order_number AS number,o.client_order_number AS client_reference,o.status,
              o.amount_ht,o.tva_rate,o.amount_tva,o.css_rate,o.amount_css,o.amount_ttc,o.created_at,
              ${documentFields}
       FROM sales_order o JOIN advertiser a ON a.id=o.advertiser_id
       JOIN quote_request qr ON qr.id=o.quote_request_id
       JOIN contact c ON c.id=qr.contact_id JOIN quote q ON q.id=o.quote_id
       WHERE o.id=$1 ${filter}`,
      [id, parameter]
    );
    return rows[0] ? this.toPdfData(rows[0], 'ORDER') : null;
  }

  private toPdfData(row: Record<string, unknown>, kind: SalesDocumentPdfData['kind']): SalesDocumentPdfData {
    const parsedLines = Array.isArray(row.lines) ? row.lines as Array<Record<string, unknown>> : [];
    return {
      kind,
      number: String(row.number),
      clientReference: row.client_reference ? String(row.client_reference) : null,
      quoteNumber: String(row.quote_number ?? ''),
      status: String(row.status),
      createdAt: new Date(String(row.issued_at ?? row.created_at)).toLocaleDateString('fr-FR'),
      dueDate: row.due_date ? String(row.due_date).slice(0, 10) : null,
      companyName: String(row.company_name),
      clientTaxId: row.client_tax_id ? String(row.client_tax_id) : null,
      city: row.city ? String(row.city) : null,
      country: row.country ? String(row.country) : null,
      contactName: String(row.contact_name),
      contactEmail: String(row.contact_email),
      contactPhone: row.contact_phone ? String(row.contact_phone) : null,
      objective: String(row.objective ?? ''),
      periodStart: row.period_start ? String(row.period_start) : null,
      periodEnd: row.period_end ? String(row.period_end) : null,
      currency: String(row.currency ?? 'XAF'),
      totalHT: Number(row.amount_ht),
      tvaRate: Number(row.tva_rate),
      amountTva: Number(row.amount_tva),
      cssRate: Number(row.css_rate),
      amountCss: Number(row.amount_css),
      totalTTC: Number(row.amount_ttc),
      conditions: row.conditions ? String(row.conditions) : null,
      issuerName: String(row.issuer_name ?? 'Gabon Télévisions'),
      issuerTaxId: row.issuer_tax_id ? String(row.issuer_tax_id) : null,
      issuerAddress: row.issuer_address ? String(row.issuer_address) : null,
      lines: parsedLines.map((item): SalesDocumentLine => ({
        label: String(item.label),
        quantity: Number(item.quantity),
        unit: String(item.unit),
        unitPriceHT: Number(item.unitPriceHT),
        totalHT: Number(item.totalHT),
      })),
    };
  }
}
