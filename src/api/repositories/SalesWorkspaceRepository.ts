// =============================================================================
// GTV Media Sales — Dépôt du domaine Ventes
// -----------------------------------------------------------------------------
// Regroupe la persistance des clients, du catalogue, des documents commerciaux
// (devis, bons de commande, factures, avoirs), des encaissements et du tableau
// de bord. Tous les montants sont recalculés côté serveur : le client ne fait
// jamais foi. Les contraintes et triggers PostgreSQL restent le dernier rempart.
// =============================================================================

import { Pool, PoolClient } from 'pg';
import { AppError } from '../errors/AppError';

export type SalesDocumentType = 'DEVIS' | 'BON_COMMANDE' | 'FACTURE' | 'AVOIR';
export type SalesDocumentStatus =
  | 'BROUILLON' | 'ENVOYE' | 'ACCEPTE' | 'REFUSE' | 'ANNULE'
  | 'VALIDE' | 'RECU' | 'FACTURE' | 'IMPUTE';

export interface SalesSettings {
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

export interface SalesDocumentListQuery {
  year?: number | null;
  search?: string;
  status?: string;
}

export interface ComputedTotals {
  totalGross: number;
  totalDiscount: number;
  totalCommission: number;
  totalHt: number;
  totalTva: number;
  totalCss: number;
  totalTtc: number;
  lineTotals: number[];
}

const round2 = (value: number): number => Math.round((value + Number.EPSILON) * 100) / 100;
const num = (value: unknown): number => {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
};
const bool = (value: unknown): boolean => value === true || value === 't' || value === 'true' || value === 1;
const nullable = (value: unknown): string | null => (value === null || value === undefined ? null : String(value));
const dateOnly = (value: unknown): string | null => {
  if (!value) return null;
  if (value instanceof Date) {
    const year = value.getFullYear();
    const month = String(value.getMonth() + 1).padStart(2, '0');
    const day = String(value.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }
  return String(value).slice(0, 10);
};

function localToday(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

function addDays(date: string, days: number): string {
  const parsed = new Date(`${date.slice(0, 10)}T12:00:00`);
  parsed.setDate(parsed.getDate() + days);
  return `${parsed.getFullYear()}-${String(parsed.getMonth() + 1).padStart(2, '0')}-${String(parsed.getDate()).padStart(2, '0')}`;
}

export function computeSalesTotals(
  header: Pick<SalesDocumentInput, 'globalDiscountPct' | 'commissionPct' | 'applyTva' | 'tvaRate' | 'applyCss' | 'cssRate'>,
  lines: SalesDocumentLineInput[]
): ComputedTotals {
  const lineTotals = lines.map((line) => round2(num(line.quantity) * num(line.unitPrice) * (1 - num(line.discountPct) / 100)));
  const totalGross = round2(lineTotals.reduce((sum, value) => sum + value, 0));
  const totalDiscount = round2((totalGross * num(header.globalDiscountPct)) / 100);
  const net = round2(totalGross - totalDiscount);
  const totalCommission = round2((net * num(header.commissionPct)) / 100);
  const totalHt = round2(net - totalCommission);
  const totalTva = header.applyTva ? round2((totalHt * num(header.tvaRate)) / 100) : 0;
  const totalCss = header.applyCss ? round2((totalHt * num(header.cssRate)) / 100) : 0;
  return {
    lineTotals,
    totalGross,
    totalDiscount,
    totalCommission,
    totalHt,
    totalTva,
    totalCss,
    totalTtc: round2(totalHt + totalTva + totalCss),
  };
}

const PREFIX_SETTING: Record<SalesDocumentType, { key: string; fallback: string }> = {
  DEVIS: { key: 'sales_prefix_devis', fallback: 'DEV' },
  BON_COMMANDE: { key: 'sales_prefix_bon_commande', fallback: 'BC' },
  FACTURE: { key: 'sales_prefix_facture', fallback: 'FAC' },
  AVOIR: { key: 'sales_prefix_avoir', fallback: 'AV' },
};

const VALIDATED_STATUS: Record<SalesDocumentType, SalesDocumentStatus> = {
  DEVIS: 'ENVOYE',
  BON_COMMANDE: 'VALIDE',
  FACTURE: 'VALIDE',
  AVOIR: 'VALIDE',
};

const TYPE_LABEL: Record<SalesDocumentType, string> = {
  DEVIS: 'Devis',
  BON_COMMANDE: 'Bon de commande',
  FACTURE: 'Facture',
  AVOIR: 'Avoir',
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function dbError(error: unknown): never {
  const candidate = error as { code?: string; message?: string; constraint?: string };
  if (candidate?.code === 'P0001' && candidate.message) {
    throw new AppError('SALES_RULE_VIOLATION', candidate.message, 400);
  }
  if (candidate?.code === '23505') {
    throw new AppError('SALES_CONFLICT', 'Cette valeur existe déjà (code ou numéro en doublon).', 409);
  }
  throw error;
}

function mapDocument(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id),
    documentType: String(row.document_type),
    number: nullable(row.number),
    status: String(row.status),
    displayStatus: String(row.display_status ?? row.status),
    clientId: String(row.advertiser_id),
    clientCode: nullable(row.client_code),
    clientName: String(row.client_name ?? ''),
    contactId: nullable(row.contact_id),
    contactName: nullable(row.contact_name),
    contactEmail: nullable(row.contact_email),
    contactPhone: nullable(row.contact_phone),
    parentId: nullable(row.parent_id),
    sourceQuoteId: nullable(row.source_quote_id),
    documentDate: dateOnly(row.document_date),
    dueDate: dateOnly(row.due_date),
    subject: nullable(row.subject),
    periodStart: dateOnly(row.period_start),
    periodEnd: dateOnly(row.period_end),
    externalReference: nullable(row.external_reference),
    globalDiscountPct: num(row.global_discount_pct),
    commissionPct: num(row.commission_pct),
    applyTva: bool(row.apply_tva),
    tvaRate: num(row.tva_rate),
    applyCss: bool(row.apply_css),
    cssRate: num(row.css_rate),
    totalGross: num(row.total_gross),
    totalDiscount: num(row.total_discount),
    totalCommission: num(row.total_commission),
    totalHt: num(row.total_ht),
    totalTva: num(row.total_tva),
    totalCss: num(row.total_css),
    totalTtc: num(row.total_ttc),
    paidAmount: num(row.paid_amount),
    creditedAmount: num(row.credited_amount),
    balance: String(row.status) === 'ANNULE' ? 0 : num(row.balance),
    terms: nullable(row.terms),
    notes: nullable(row.notes),
    createdBy: nullable(row.created_by),
    createdAt: row.created_at ? String(row.created_at) : null,
    updatedAt: row.updated_at ? String(row.updated_at) : null,
    validatedAt: row.validated_at ? String(row.validated_at) : null,
    lineCount: num(row.line_count),
    currency: String(row.currency ?? 'XAF'),
  };
}

function mapClient(row: Record<string, unknown>): Record<string, unknown> {
  return {
    id: String(row.id),
    code: nullable(row.code),
    companyName: String(row.company_name),
    kind: nullable(row.kind),
    sector: nullable(row.sector_code),
    taxId: nullable(row.tax_id),
    rccm: nullable(row.rccm),
    phone: nullable(row.phone),
    address: nullable(row.address),
    city: nullable(row.city),
    country: nullable(row.country),
    notes: nullable(row.notes),
    archivedAt: row.archived_at ? String(row.archived_at) : null,
    contactId: nullable(row.contact_id),
    contactName: nullable(row.contact_name),
    contactEmail: nullable(row.contact_email),
    contactPhone: nullable(row.contact_phone),
    contactFunction: nullable(row.contact_function),
    invoicedTtc: num(row.invoiced_ttc),
    paidTtc: num(row.paid_ttc),
    creditedTtc: num(row.credited_ttc),
    balance: String(row.status) === 'ANNULE' ? 0 : num(row.balance),
    documentCount: num(row.document_count),
    lastDocumentAt: row.last_document_at ? String(row.last_document_at) : null,
    createdAt: row.created_at ? String(row.created_at) : null,
  };
}

export class SalesWorkspaceRepository {
  constructor(private readonly db: Pool) {}

  // ── Paramétrage ────────────────────────────────────────────────────────────

  async getSettings(): Promise<SalesSettings> {
    const { rows } = await this.db.query(`SELECT key, value FROM setting WHERE key = ANY($1::text[])`, [[
      'business_name', 'business_tax_id', 'business_address', 'business_phone', 'business_rccm',
      'business_bank', 'business_rib', 'business_footer', 'sales_terms', 'sales_signatory',
      'sales_quote_validity_days', 'sales_invoice_due_days', 'sales_default_tva_rate',
      'sales_default_css_rate', 'currency',
    ]]);
    const values = Object.fromEntries(rows.map((row) => [String(row.key), row.value]));
    const stringValue = (key: string, fallback = '') => {
      const value = values[key];
      return typeof value === 'string' ? value : fallback;
    };
    const numericValue = (key: string, fallback: number) => {
      const value = Number(values[key]);
      return Number.isFinite(value) ? value : fallback;
    };
    return {
      businessName: stringValue('business_name', 'Gabon Télévisions'),
      businessTaxId: stringValue('business_tax_id'),
      businessAddress: stringValue('business_address'),
      businessPhone: stringValue('business_phone'),
      businessRccm: stringValue('business_rccm'),
      businessBank: stringValue('business_bank'),
      businessRib: stringValue('business_rib'),
      businessFooter: stringValue('business_footer'),
      terms: stringValue('sales_terms', 'Paiement par virement ou chèque à l’ordre de l’établissement, à réception de facture.'),
      signatory: stringValue('sales_signatory', 'Le Directeur Commercial'),
      quoteValidityDays: numericValue('sales_quote_validity_days', 30),
      invoiceDueDays: numericValue('sales_invoice_due_days', 30),
      defaultTvaRate: numericValue('sales_default_tva_rate', 18),
      defaultCssRate: numericValue('sales_default_css_rate', 1),
      currency: stringValue('currency', 'XAF') || 'XAF',
    };
  }

  async updateSettings(input: Partial<SalesSettings>, userId: string): Promise<SalesSettings> {
    const mapping: Array<[keyof SalesSettings, string]> = [
      ['businessName', 'business_name'], ['businessTaxId', 'business_tax_id'],
      ['businessAddress', 'business_address'], ['businessPhone', 'business_phone'],
      ['businessRccm', 'business_rccm'], ['businessBank', 'business_bank'],
      ['businessRib', 'business_rib'], ['businessFooter', 'business_footer'],
      ['terms', 'sales_terms'], ['signatory', 'sales_signatory'],
      ['quoteValidityDays', 'sales_quote_validity_days'], ['invoiceDueDays', 'sales_invoice_due_days'],
      ['defaultTvaRate', 'sales_default_tva_rate'], ['defaultCssRate', 'sales_default_css_rate'],
    ];
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      for (const [field, key] of mapping) {
        if (input[field] === undefined) continue;
        const value = input[field];
        await connection.query(
          `INSERT INTO setting(key,value,label,updated_by,updated_at)
           VALUES($1,$2::jsonb,$3,$4,NOW())
           ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
          [key, JSON.stringify(value), `Paramètre Ventes — ${key}`, userId]
        );
        if (field === 'defaultTvaRate') {
          await connection.query(
            `INSERT INTO setting(key,value,label,updated_by,updated_at)
             VALUES('tva_rate',$1::jsonb,'Taux de taxe (%)',$2,NOW())
             ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
            [JSON.stringify(value), userId]
          );
        }
        if (field === 'defaultCssRate') {
          await connection.query(
            `INSERT INTO setting(key,value,label,updated_by,updated_at)
             VALUES('css_rate',$1::jsonb,'Taux de CSS (%)',$2,NOW())
             ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value, updated_by=EXCLUDED.updated_by, updated_at=NOW()`,
            [JSON.stringify(value), userId]
          );
        }
      }
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
    return this.getSettings();
  }

  // ── Clients ────────────────────────────────────────────────────────────────

  async listClients(query: { search?: string; includeArchived?: boolean } = {}): Promise<Record<string, unknown>[]> {
    const search = (query.search ?? '').trim();
    const { rows } = await this.db.query(
      `SELECT * FROM v_sales_customer_summary
       WHERE ($1::text = '' OR company_name ILIKE $2 OR code ILIKE $2 OR contact_name ILIKE $2
              OR tax_id ILIKE $2 OR rccm ILIKE $2 OR phone ILIKE $2)
         AND ($3::boolean OR archived_at IS NULL)
       ORDER BY (archived_at IS NOT NULL), company_name`,
      [search, `%${search}%`, query.includeArchived === true]
    );
    return rows.map(mapClient);
  }

  async getClient(id: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await this.db.query(`SELECT * FROM v_sales_customer_summary WHERE id=$1`, [id]);
    return rows[0] ? mapClient(rows[0]) : null;
  }

  async createClient(input: SalesClientInput): Promise<Record<string, unknown>> {
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const normalizedEmail = input.contactEmail.trim().toLowerCase();
      const existingContact = await connection.query(
        `SELECT c.id AS contact_id, c.advertiser_id, c.is_visitor_profile,
                EXISTS(SELECT 1 FROM client cl WHERE cl.advertiser_id = a.id) AS has_client,
                a.code
         FROM contact c
         JOIN advertiser a ON a.id = c.advertiser_id
         WHERE lower(c.email) = $1 AND c.deleted_at IS NULL AND a.deleted_at IS NULL
         ORDER BY c.is_visitor_profile ASC, c.created_at ASC
         LIMIT 1
         FOR UPDATE OF c, a`,
        [normalizedEmail]
      );

      let advertiserId: string;
      if (existingContact.rows[0]) {
        const match = existingContact.rows[0];
        if (match.has_client || match.code || !match.is_visitor_profile) {
          throw new AppError('SALES_CONFLICT', 'Un client utilise déjà cette adresse e-mail de contact.', 409);
        }
        advertiserId = String(match.advertiser_id);
        await connection.query(
          `UPDATE advertiser SET
             company_name=$2, sector_code=$3, kind=$4, phone=$5, address=$6, city=$7,
             country=$8, tax_id=$9, rccm=$10, notes=$11, archived_at=NULL,
             code=COALESCE(code, 'CLI-' || LPAD(nextval('sales_client_code_seq')::text,6,'0'))
           WHERE id=$1`,
          [
            advertiserId, input.companyName.trim(), nullable(input.sector), nullable(input.kind), nullable(input.phone),
            nullable(input.address), nullable(input.city), input.country?.trim() || 'Gabon',
            nullable(input.taxId), nullable(input.rccm), nullable(input.notes),
          ]
        );
        await connection.query(
          `UPDATE contact SET is_primary = (id = $2)
           WHERE advertiser_id=$1 AND deleted_at IS NULL AND (is_primary = TRUE OR id = $2)`,
          [advertiserId, String(match.contact_id)]
        );
        await connection.query(
          `UPDATE contact SET full_name=$2,"function"=$3,email=$4,phone=$5,is_visitor_profile=FALSE,is_primary=TRUE
           WHERE id=$1`,
          [String(match.contact_id), input.contactName.trim(), nullable(input.contactFunction), normalizedEmail, nullable(input.contactPhone)]
        );
        await connection.query(
          `INSERT INTO client(name,sector,advertiser_id,portal_contact_id)
           SELECT $1,$2,$3,$4
           WHERE NOT EXISTS (SELECT 1 FROM client WHERE advertiser_id=$3)`,
          [input.companyName.trim(), nullable(input.sector), advertiserId, String(match.contact_id)]
        );
      } else {
        const advertiser = await connection.query(
          `INSERT INTO advertiser(company_name,sector_code,kind,phone,address,city,country,tax_id,rccm,notes,code)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,
                  'CLI-' || LPAD(nextval('sales_client_code_seq')::text,6,'0'))
           RETURNING id`,
          [
            input.companyName.trim(), nullable(input.sector), nullable(input.kind), nullable(input.phone),
            nullable(input.address), nullable(input.city), input.country?.trim() || 'Gabon',
            nullable(input.taxId), nullable(input.rccm), nullable(input.notes),
          ]
        );
        advertiserId = String(advertiser.rows[0].id);
        const contact = await connection.query(
          `INSERT INTO contact(advertiser_id,full_name,"function",email,phone,is_visitor_profile,is_primary)
           VALUES($1,$2,$3,$4,$5,FALSE,TRUE)
           RETURNING id`,
          [advertiserId, input.contactName.trim(), nullable(input.contactFunction), normalizedEmail, nullable(input.contactPhone)]
        );
        await connection.query(
          `INSERT INTO client(name,sector,advertiser_id,portal_contact_id)
           SELECT $1,$2,$3,$4
           WHERE NOT EXISTS (SELECT 1 FROM client WHERE advertiser_id=$3)`,
          [input.companyName.trim(), nullable(input.sector), advertiserId, String(contact.rows[0].id)]
        );
      }
      await connection.query('COMMIT');
      return (await this.getClient(advertiserId))!;
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async updateClient(id: string, input: SalesClientInput): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const normalizedEmail = input.contactEmail.trim().toLowerCase();
      const emailConflict = await connection.query(
        `SELECT 1 FROM contact c
         JOIN advertiser a ON a.id = c.advertiser_id
         WHERE lower(c.email)=$1 AND c.advertiser_id<>$2 AND c.deleted_at IS NULL AND a.deleted_at IS NULL
         LIMIT 1`,
        [normalizedEmail, id]
      );
      if (emailConflict.rows[0]) {
        throw new AppError('SALES_CONFLICT', 'Un autre client utilise déjà cette adresse e-mail de contact.', 409);
      }
      const updated = await connection.query(
        `UPDATE advertiser SET
           company_name=$2, sector_code=$3, kind=$4, phone=$5, address=$6, city=$7,
           country=$8, tax_id=$9, rccm=$10, notes=$11
         WHERE id=$1 AND deleted_at IS NULL
         RETURNING id`,
        [
          id, input.companyName.trim(), nullable(input.sector), nullable(input.kind), nullable(input.phone),
          nullable(input.address), nullable(input.city), input.country?.trim() || 'Gabon',
          nullable(input.taxId), nullable(input.rccm), nullable(input.notes),
        ]
      );
      if (!updated.rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      const primary = await connection.query(
        `SELECT id FROM contact WHERE advertiser_id=$1 AND is_primary=TRUE AND deleted_at IS NULL LIMIT 1`,
        [id]
      );
      if (primary.rows[0]) {
        await connection.query(
          `UPDATE contact SET full_name=$2,"function"=$3,email=$4,phone=$5 WHERE id=$1`,
          [String(primary.rows[0].id), input.contactName.trim(), nullable(input.contactFunction), normalizedEmail, nullable(input.contactPhone)]
        );
      } else {
        await connection.query(
          `INSERT INTO contact(advertiser_id,full_name,"function",email,phone,is_visitor_profile,is_primary)
           VALUES($1,$2,$3,$4,$5,FALSE,TRUE)`,
          [id, input.contactName.trim(), nullable(input.contactFunction), normalizedEmail, nullable(input.contactPhone)]
        );
      }
      await connection.query(`UPDATE client SET name=$2, sector=$3 WHERE advertiser_id=$1`, [
        id, input.companyName.trim(), nullable(input.sector),
      ]);
      await connection.query('COMMIT');
      return this.getClient(id);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async setClientArchived(id: string, archived: boolean): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const { rowCount } = await this.db.query(
      `UPDATE advertiser SET archived_at = CASE WHEN $2 THEN NOW() ELSE NULL END
       WHERE id=$1 AND deleted_at IS NULL`,
      [id, archived]
    );
    if (rowCount !== 1) return null;
    await this.db.query(`UPDATE client SET is_active=$2 WHERE advertiser_id=$1`, [id, !archived]);
    if (archived) {
      await this.db.query(
        `UPDATE client_portal_session SET revoked_at=NOW()
         WHERE revoked_at IS NULL
           AND lower(email) IN (
             SELECT lower(c.email) FROM contact c
             WHERE c.advertiser_id=$1 AND c.deleted_at IS NULL AND c.email IS NOT NULL
           )`,
        [id]
      );
    }
    return this.getClient(id);
  }

  // ── Catalogue ──────────────────────────────────────────────────────────────

  async listCatalogue(query: { search?: string; category?: string; includeInactive?: boolean } = {}): Promise<Record<string, unknown>[]> {
    const search = (query.search ?? '').trim();
    const { rows } = await this.db.query(
      `SELECT * FROM sales_catalogue_item
       WHERE ($1::text = '' OR name ILIKE $2 OR code ILIKE $2 OR description ILIKE $2)
         AND ($3::text = '' OR category=$3)
         AND ($4::boolean OR is_active)
       ORDER BY is_active DESC, category NULLS LAST, name`,
      [search, `%${search}%`, (query.category ?? '').trim(), query.includeInactive === true]
    );
    return rows.map((row) => ({
      id: String(row.id),
      code: nullable(row.code),
      name: String(row.name),
      category: nullable(row.category),
      usage: String(row.usage),
      unit: String(row.unit),
      unitPrice: num(row.unit_price),
      description: nullable(row.description),
      isActive: bool(row.is_active),
      createdAt: String(row.created_at),
    }));
  }

  async createCatalogueItem(input: SalesCatalogueInput, userId: string): Promise<Record<string, unknown> | null> {
    const { rows } = await this.db.query(
      `INSERT INTO sales_catalogue_item(code,name,category,usage,unit,unit_price,description,is_active,created_by)
       VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        nullable(input.code)?.trim().toUpperCase() || null, input.name.trim(), nullable(input.category),
        input.usage ?? 'vente', input.unit?.trim() || 'unité', input.unitPrice,
        nullable(input.description), input.isActive !== false, userId,
      ]
    ).catch(dbError);
    if (!rows[0]) return null;
    const { rows: created } = await this.db.query(`SELECT * FROM sales_catalogue_item WHERE id=$1`, [rows[0].id]);
    return this.mapCatalogue(created[0]);
  }

  async updateCatalogueItem(id: string, input: SalesCatalogueInput): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await this.db.query(
      `UPDATE sales_catalogue_item SET
         code=$2, name=$3, category=$4, usage=$5, unit=$6, unit_price=$7,
         description=$8, is_active=$9, updated_at=NOW()
       WHERE id=$1 RETURNING id`,
      [
        id, nullable(input.code)?.trim().toUpperCase() || null, input.name.trim(), nullable(input.category),
        input.usage ?? 'vente', input.unit?.trim() || 'unité', input.unitPrice,
        nullable(input.description), input.isActive !== false,
      ]
    ).catch(dbError);
    if (!rows[0]) return null;
    const { rows: updated } = await this.db.query(`SELECT * FROM sales_catalogue_item WHERE id=$1`, [id]);
    return this.mapCatalogue(updated[0]);
  }

  async setCatalogueItemActive(id: string, active: boolean): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE sales_catalogue_item SET is_active=$2, updated_at=NOW() WHERE id=$1`,
      [id, active]
    );
    return rowCount === 1;
  }

  async importRateCardItems(userId: string): Promise<{ imported: number; skipped: number }> {
    const { rows } = await this.db.query(
      `SELECT f.code AS format_code, f.label AS format_label, f.category,
              rcl.daypart, rcl.channel, rcl.gross_price, rcl.currency,
              s.label AS support_name, s.code AS support_code
       FROM rate_card rc
       JOIN rate_card_line rcl ON rcl.rate_card_id=rc.id
       JOIN format f ON f.id=rcl.format_id
       LEFT JOIN support s ON s.id=rcl.support_id
       WHERE rc.status='ACTIVE' AND (rc.valid_to IS NULL OR rc.valid_to >= CURRENT_DATE)`
    );
    let imported = 0;
    let skipped = 0;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      for (const row of rows) {
        const slug = (value: unknown, max: number) =>
          String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, max);
        const identity = [row.format_code, row.daypart, row.channel, row.support_code]
          .filter(Boolean)
          .join('|');
        let hash = 0;
        for (let index = 0; index < identity.length; index += 1) {
          hash = (hash * 31 + identity.charCodeAt(index)) >>> 0;
        }
        const suffix = hash.toString(36).toUpperCase().padStart(5, '0').slice(-5);
        const code = `MEDIA-${slug(row.format_code, 8)}-${slug(row.daypart, 4)}-${suffix}`.slice(0, 30);
        const name = [
          String(row.format_label ?? 'Prestation média'),
          row.daypart ? String(row.daypart) : null,
          row.channel ? String(row.channel) : null,
          row.support_name ? String(row.support_name) : null,
        ].filter(Boolean).join(' — ').slice(0, 200);
        const exists = await connection.query(`SELECT 1 FROM sales_catalogue_item WHERE lower(code)=lower($1)`, [code]);
        if (exists.rows[0]) {
          skipped += 1;
          continue;
        }
        await connection.query(
          `INSERT INTO sales_catalogue_item(code,name,category,usage,unit,unit_price,description,is_active,created_by)
           VALUES($1,$2,$3,'vente','passage',$4,$5,TRUE,$6)`,
          [code, name, nullable(row.category), num(row.gross_price),
            `Prestation issue de la grille tarifaire média (${row.currency ?? 'XAF'}).`, userId]
        );
        imported += 1;
      }
      await connection.query('COMMIT');
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
    return { imported, skipped };
  }

  private mapCatalogue(row: Record<string, unknown>): Record<string, unknown> {
    return {
      id: String(row.id), code: nullable(row.code), name: String(row.name),
      category: nullable(row.category), usage: String(row.usage), unit: String(row.unit),
      unitPrice: num(row.unit_price), description: nullable(row.description),
      isActive: bool(row.is_active), createdAt: String(row.created_at),
    };
  }

  // ── Tableau de bord ────────────────────────────────────────────────────────

  async dashboard(): Promise<Record<string, unknown>> {
    const [
      invoiceAggregate, quoteAggregate, monthInvoices, monthPayments,
      topClients, recent, overdue, counts,
    ] = await Promise.all([
      this.db.query(
        `SELECT COALESCE(SUM(total_ttc),0) AS invoiced,
                COALESCE((SELECT SUM(p.amount) FROM sales_payment p
                          JOIN sales_document f ON f.id=p.document_id
                          WHERE f.document_type='FACTURE' AND f.status='VALIDE'),0) AS paid,
                COALESCE((SELECT SUM(a.total_ttc) FROM sales_document a
                          WHERE a.document_type='AVOIR' AND a.status IN ('VALIDE','IMPUTE')),0) AS credited,
                COALESCE((SELECT SUM(b.balance) FROM v_sales_document_balance b
                          WHERE b.document_type='FACTURE' AND b.status='VALIDE'),0) AS open_balance
         FROM sales_document
         WHERE document_type='FACTURE' AND status='VALIDE'`
      ),
      this.db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status NOT IN ('BROUILLON','ANNULE'))::int AS issued,
                COUNT(*) FILTER (WHERE status='ACCEPTE')::int AS accepted
         FROM sales_document WHERE document_type='DEVIS'`
      ),
      this.db.query(
        `SELECT to_char(date_trunc('month', document_date),'YYYY-MM') AS month,
                COALESCE(SUM(total_ttc),0) AS invoiced
         FROM sales_document
         WHERE document_type='FACTURE' AND status='VALIDE'
           AND document_date >= date_trunc('month', CURRENT_DATE) - interval '11 months'
         GROUP BY 1 ORDER BY 1`
      ),
      this.db.query(
        `SELECT to_char(date_trunc('month', p.payment_date),'YYYY-MM') AS month,
                COALESCE(SUM(p.amount),0) AS paid
         FROM sales_payment p
         JOIN sales_document f ON f.id=p.document_id
         WHERE f.document_type='FACTURE' AND f.status='VALIDE'
           AND p.payment_date >= date_trunc('month', CURRENT_DATE) - interval '11 months'
         GROUP BY 1 ORDER BY 1`
      ),
      this.db.query(
        `SELECT a.id, a.company_name, a.code,
                COALESCE(SUM(d.total_ttc),0) AS invoiced
         FROM sales_document d JOIN advertiser a ON a.id=d.advertiser_id
         WHERE d.document_type='FACTURE' AND d.status='VALIDE'
         GROUP BY a.id, a.company_name, a.code
         ORDER BY invoiced DESC LIMIT 5`
      ),
      this.db.query(
        `SELECT d.id,d.document_type,d.number,d.display_status,d.document_date,
                d.total_ttc,d.balance,a.company_name
         FROM v_sales_document_balance d
         JOIN advertiser a ON a.id=d.advertiser_id
         ORDER BY d.created_at DESC LIMIT 8`
      ),
      this.db.query(
        `SELECT d.id,d.number,d.due_date,d.total_ttc,d.balance,a.company_name
         FROM v_sales_document_balance d
         JOIN advertiser a ON a.id=d.advertiser_id
         WHERE d.document_type='FACTURE' AND d.display_status='RETARD'
         ORDER BY d.due_date LIMIT 8`
      ),
      this.db.query(
        `SELECT
           (SELECT COUNT(*)::int FROM advertiser WHERE deleted_at IS NULL AND archived_at IS NULL) AS clients,
           (SELECT COUNT(*)::int FROM sales_catalogue_item WHERE is_active) AS catalogue,
           (SELECT COUNT(*)::int FROM sales_document WHERE status='BROUILLON') AS drafts,
           (SELECT COUNT(*)::int FROM sales_document WHERE document_type='FACTURE' AND status='VALIDE') AS invoices`
      ),
    ]);

    const invoiced = num(invoiceAggregate.rows[0]?.invoiced);
    const paid = num(invoiceAggregate.rows[0]?.paid);
    const credited = num(invoiceAggregate.rows[0]?.credited);
    const openBalance = num(invoiceAggregate.rows[0]?.open_balance);
    const quoteTotal = num(quoteAggregate.rows[0]?.total);
    const quoteIssued = num(quoteAggregate.rows[0]?.issued);
    const quoteAccepted = num(quoteAggregate.rows[0]?.accepted);

    const monthMap = new Map<string, { month: string; invoiced: number; paid: number }>();
    for (const row of monthInvoices.rows) {
      monthMap.set(String(row.month), { month: String(row.month), invoiced: num(row.invoiced), paid: 0 });
    }
    for (const row of monthPayments.rows) {
      const key = String(row.month);
      const current = monthMap.get(key) ?? { month: key, invoiced: 0, paid: 0 };
      current.paid = num(row.paid);
      monthMap.set(key, current);
    }
    const monthly = [...monthMap.values()].sort((a, b) => a.month.localeCompare(b.month));

    return {
      kpis: {
        invoicedTtc: invoiced,
        paidTtc: paid,
        creditedTtc: credited,
        balance: openBalance,
        collectionRate: invoiced - credited > 0 ? round2((paid / (invoiced - credited)) * 100) : 0,
        quoteTotal,
        quoteIssued,
        quoteAccepted,
        quoteConversionRate: quoteIssued > 0 ? round2((quoteAccepted / quoteIssued) * 100) : 0,
        invoiceCount: num(counts.rows[0]?.invoices),
        clientCount: num(counts.rows[0]?.clients),
        catalogueCount: num(counts.rows[0]?.catalogue),
        draftCount: num(counts.rows[0]?.drafts),
      },
      monthly,
      topClients: topClients.rows.map((row) => ({
        id: String(row.id), companyName: String(row.company_name), code: nullable(row.code),
        invoiced: num(row.invoiced),
      })),
      recent: recent.rows.map((row) => ({
        id: String(row.id), documentType: String(row.document_type), number: nullable(row.number),
        displayStatus: String(row.display_status), documentDate: dateOnly(row.document_date),
        totalTtc: num(row.total_ttc), balance: num(row.balance), clientName: String(row.company_name),
      })),
      overdue: overdue.rows.map((row) => ({
        id: String(row.id), number: nullable(row.number), dueDate: dateOnly(row.due_date),
        totalTtc: num(row.total_ttc), balance: num(row.balance), clientName: String(row.company_name),
      })),
    };
  }

  // ── Documents : listes et lecture ──────────────────────────────────────────

  async listDocuments(type: SalesDocumentType, query: SalesDocumentListQuery = {}): Promise<Record<string, unknown>> {
    const search = (query.search ?? '').trim();
    const status = (query.status ?? '').trim();
    const year = query.year ?? null;

    const [documents, summary, years] = await Promise.all([
      this.db.query(
        `SELECT d.id,d.document_type,d.number,d.status,d.display_status,d.document_date,d.due_date,
                d.subject,d.external_reference,d.total_ttc,d.paid_amount,d.credited_amount,
                CASE WHEN d.status='ANNULE' THEN 0 ELSE d.balance END AS balance,
                d.created_at,a.id AS advertiser_id,a.company_name AS client_name,a.code AS client_code,
                c.full_name AS contact_name,
                EXISTS(SELECT 1 FROM sales_document child
                       WHERE child.parent_id=d.id AND child.status<>'ANNULE') AS has_children
         FROM v_sales_document_balance d
         JOIN advertiser a ON a.id=d.advertiser_id
         LEFT JOIN contact c ON c.id = COALESCE(
           d.contact_id,
           (SELECT pc.id FROM contact pc
            WHERE pc.advertiser_id=d.advertiser_id AND pc.is_primary AND pc.deleted_at IS NULL
            ORDER BY pc.created_at LIMIT 1)
         )
         WHERE d.document_type=$1
           AND ($2::int IS NULL OR EXTRACT(YEAR FROM d.document_date)=$2)
           AND ($3::text='' OR d.number ILIKE $4 OR a.company_name ILIKE $4 OR d.subject ILIKE $4
                OR d.external_reference ILIKE $4)
           AND ($5::text='' OR d.display_status=$5)
         ORDER BY d.document_date DESC, d.created_at DESC
         LIMIT 500`,
        [type, year, search, `%${search}%`, status]
      ),
      this.db.query(
        `SELECT COUNT(*)::int AS total,
                COUNT(*) FILTER (WHERE status NOT IN ('BROUILLON','ANNULE') AND display_status <> 'ANNULE')::int AS issued,
                COALESCE(SUM(total_ttc) FILTER (WHERE status NOT IN ('BROUILLON','ANNULE') AND display_status <> 'ANNULE'),0) AS amount_total,
                COALESCE(SUM(paid_amount),0) AS paid,
                COALESCE(SUM(credited_amount),0) AS credited,
                COALESCE(SUM(CASE WHEN status='ANNULE' THEN 0 ELSE balance END) FILTER (WHERE status NOT IN ('BROUILLON','ANNULE') AND display_status <> 'ANNULE'),0) AS due,
                COUNT(*) FILTER (WHERE display_status='RETARD')::int AS overdue
         FROM v_sales_document_balance
         WHERE document_type=$1 AND ($2::int IS NULL OR EXTRACT(YEAR FROM document_date)=$2)`,
        [type, year]
      ),
      this.db.query(
        `SELECT DISTINCT EXTRACT(YEAR FROM document_date)::int AS year
         FROM sales_document WHERE document_type=$1 ORDER BY year DESC`,
        [type]
      ),
    ]);

    return {
      items: documents.rows.map((row) => ({
        id: String(row.id),
        documentType: String(row.document_type),
        number: nullable(row.number),
        status: String(row.status),
        displayStatus: String(row.display_status),
        documentDate: dateOnly(row.document_date),
        dueDate: dateOnly(row.due_date),
        subject: nullable(row.subject),
        externalReference: nullable(row.external_reference),
        totalTtc: num(row.total_ttc),
        paidAmount: num(row.paid_amount),
        creditedAmount: num(row.credited_amount),
        balance: String(row.status) === 'ANNULE' ? 0 : num(row.balance),
        clientId: String(row.advertiser_id),
        clientName: String(row.client_name),
        clientCode: nullable(row.client_code),
        contactName: nullable(row.contact_name),
        hasChildren: Boolean(row.has_children),
      })),
      summary: {
        total: num(summary.rows[0]?.total),
        issued: num(summary.rows[0]?.issued),
        amountTotal: num(summary.rows[0]?.amount_total),
        paid: num(summary.rows[0]?.paid),
        credited: num(summary.rows[0]?.credited),
        due: num(summary.rows[0]?.due),
        overdue: num(summary.rows[0]?.overdue),
      },
      years: years.rows.map((row) => num(row.year)),
    };
  }

  async getDocument(id: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const { rows } = await this.db.query(
      `SELECT d.*,
              a.code AS client_code, a.company_name AS client_name, a.tax_id AS client_tax_id,
              a.rccm AS client_rccm, a.address AS client_address, a.city AS client_city,
              a.country AS client_country,
              c.full_name AS contact_name, c.email AS contact_email, c.phone AS contact_phone,
              (SELECT COUNT(*)::int FROM sales_document_line l WHERE l.document_id=d.id) AS line_count
       FROM v_sales_document_balance d
       JOIN advertiser a ON a.id=d.advertiser_id
       LEFT JOIN contact c ON c.id = COALESCE(
         d.contact_id,
         (SELECT pc.id FROM contact pc
          WHERE pc.advertiser_id=d.advertiser_id AND pc.is_primary AND pc.deleted_at IS NULL
          ORDER BY pc.created_at LIMIT 1)
       )
       WHERE d.id=$1`,
      [id]
    );
    if (!rows[0]) return null;

    const [lines, payments, parent, children, events] = await Promise.all([
      this.db.query(
        `SELECT id,position,catalogue_item_id,description,quantity,unit,unit_price,discount_pct,line_total
         FROM sales_document_line WHERE document_id=$1 ORDER BY position,id`,
        [id]
      ),
      this.db.query(
        `SELECT p.id,p.payment_date,p.amount,p.method,p.reference,p.notes,p.created_at,u.name AS created_by_name
         FROM sales_payment p LEFT JOIN "user" u ON u.id=p.created_by
         WHERE p.document_id=$1 ORDER BY p.payment_date DESC, p.created_at DESC`,
        [id]
      ),
      rows[0].parent_id
        ? this.db.query(
            `SELECT id,document_type,number,total_ttc,status,display_status,document_date
             FROM v_sales_document_balance WHERE id=$1`,
            [rows[0].parent_id]
          )
        : Promise.resolve({ rows: [] as Record<string, unknown>[] }),
      this.db.query(
        `SELECT id,document_type,number,total_ttc,status,display_status,document_date
         FROM v_sales_document_balance WHERE parent_id=$1 ORDER BY created_at`,
        [id]
      ),
      this.db.query(
        `SELECT e.id,e.event_type,e.details,e.created_at,u.name AS actor_name
         FROM sales_document_event e LEFT JOIN "user" u ON u.id=e.actor_id
         WHERE e.document_id=$1 ORDER BY e.created_at DESC LIMIT 50`,
        [id]
      ),
    ]);

    const document = mapDocument(rows[0]);
    return {
      ...document,
      clientTaxId: nullable(rows[0].client_tax_id),
      clientRccm: nullable(rows[0].client_rccm),
      clientAddress: nullable(rows[0].client_address),
      clientCity: nullable(rows[0].client_city),
      clientCountry: nullable(rows[0].client_country),
      lines: lines.rows.map((row) => ({
        id: String(row.id),
        position: num(row.position),
        catalogueItemId: nullable(row.catalogue_item_id),
        description: String(row.description),
        quantity: num(row.quantity),
        unit: nullable(row.unit),
        unitPrice: num(row.unit_price),
        discountPct: num(row.discount_pct),
        lineTotal: num(row.line_total),
      })),
      payments: payments.rows.map((row) => ({
        id: String(row.id),
        paymentDate: dateOnly(row.payment_date),
        amount: num(row.amount),
        method: String(row.method),
        reference: nullable(row.reference),
        notes: nullable(row.notes),
        createdAt: String(row.created_at),
        createdByName: nullable(row.created_by_name),
      })),
      parent: parent.rows[0] ? this.mapLink(parent.rows[0]) : null,
      children: children.rows.map((row) => this.mapLink(row)),
      events: events.rows.map((row) => ({
        id: String(row.id),
        eventType: String(row.event_type),
        details: row.details ?? {},
        createdAt: String(row.created_at),
        actorName: nullable(row.actor_name),
      })),
    };
  }

  private mapLink(row: Record<string, unknown>): Record<string, unknown> {
    return {
      id: String(row.id), documentType: String(row.document_type), number: nullable(row.number),
      totalTtc: num(row.total_ttc), status: String(row.status),
      displayStatus: String(row.display_status), documentDate: dateOnly(row.document_date),
    };
  }

  // ── Documents : écriture ───────────────────────────────────────────────────

  async createDocument(input: SalesDocumentInput, userId: string): Promise<Record<string, unknown>> {
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      await this.assertClient(connection, input.clientId, true);
      const contactId = await this.resolveContactId(connection, input.clientId, input.contactId);
      const totals = computeSalesTotals(input, input.lines);
      const parentId = input.parentId && UUID.test(input.parentId) ? input.parentId : null;
      const { rows } = await connection.query(
        `INSERT INTO sales_document(
           document_type,status,advertiser_id,contact_id,parent_id,document_date,due_date,
           subject,period_start,period_end,external_reference,global_discount_pct,commission_pct,
           apply_tva,tva_rate,apply_css,css_rate,total_gross,total_discount,total_commission,
           total_ht,total_tva,total_css,total_ttc,terms,notes,created_by)
         VALUES($26,'BROUILLON',$1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
                $16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
         RETURNING id`,
        [
          input.clientId, contactId, parentId,
          input.documentDate, input.dueDate || null, nullable(input.subject), input.periodStart || null,
          input.periodEnd || null, nullable(input.externalReference), input.globalDiscountPct,
          input.commissionPct, input.applyTva, input.tvaRate, input.applyCss, input.cssRate,
          totals.totalGross, totals.totalDiscount, totals.totalCommission, totals.totalHt,
          totals.totalTva, totals.totalCss, totals.totalTtc, nullable(input.terms), nullable(input.notes),
          userId, input.type,
        ]
      );
      const id = String(rows[0].id);
      await this.insertLines(connection, id, input.lines);
      await this.addEvent(connection, id, userId, 'CREATED', { type: input.type });
      await connection.query('COMMIT');
      return (await this.getDocument(id))!;
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async updateDocument(id: string, input: SalesDocumentInput, userId: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const existing = await connection.query(
        `SELECT document_type,status FROM sales_document WHERE id=$1 FOR UPDATE`,
        [id]
      );
      if (!existing.rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      if (String(existing.rows[0].status) !== 'BROUILLON') {
        throw new AppError('DOCUMENT_LOCKED', 'Seul un brouillon peut être modifié.', 409);
      }
      await this.assertClient(connection, input.clientId, true);
      const contactId = await this.resolveContactId(connection, input.clientId, input.contactId);
      const totals = computeSalesTotals(input, input.lines);
      await connection.query(
        `UPDATE sales_document SET
           advertiser_id=$2, contact_id=$3, parent_id=$4, document_date=$5, due_date=$6,
           subject=$7, period_start=$8, period_end=$9, external_reference=$10,
           global_discount_pct=$11, commission_pct=$12, apply_tva=$13, tva_rate=$14,
           apply_css=$15, css_rate=$16, total_gross=$17, total_discount=$18,
           total_commission=$19, total_ht=$20, total_tva=$21, total_css=$22, total_ttc=$23,
           terms=$24, notes=$25, updated_at=NOW()
         WHERE id=$1`,
        [
          id, input.clientId, contactId,
          input.parentId && UUID.test(input.parentId) ? input.parentId : null,
          input.documentDate, input.dueDate || null, nullable(input.subject), input.periodStart || null,
          input.periodEnd || null, nullable(input.externalReference), input.globalDiscountPct,
          input.commissionPct, input.applyTva, input.tvaRate, input.applyCss, input.cssRate,
          totals.totalGross, totals.totalDiscount, totals.totalCommission, totals.totalHt,
          totals.totalTva, totals.totalCss, totals.totalTtc, nullable(input.terms), nullable(input.notes),
        ]
      );
      await connection.query(`DELETE FROM sales_document_line WHERE document_id=$1`, [id]);
      await this.insertLines(connection, id, input.lines);
      await this.addEvent(connection, id, userId, 'UPDATED', {});
      await connection.query('COMMIT');
      return this.getDocument(id);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async validateDocument(id: string, userId: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(
        `SELECT d.*, (SELECT COUNT(*)::int FROM sales_document_line l WHERE l.document_id=d.id) AS line_count
         FROM sales_document d WHERE d.id=$1 FOR UPDATE`,
        [id]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      const document = rows[0];
      if (String(document.status) !== 'BROUILLON') {
        throw new AppError('DOCUMENT_LOCKED', 'Ce document est déjà validé.', 409);
      }
      if (num(document.line_count) === 0) {
        throw new AppError('DOCUMENT_EMPTY', 'Ajoutez au moins une ligne avant de valider.', 400);
      }
      if (num(document.total_ttc) <= 0) {
        throw new AppError('DOCUMENT_EMPTY', 'Le montant total doit être supérieur à zéro.', 400);
      }
      const type = String(document.document_type) as SalesDocumentType;
      if (type === 'AVOIR') {
        if (!document.parent_id) {
          throw new AppError('CREDIT_NOTE_PARENT_REQUIRED', 'Un avoir doit référencer une facture.', 400);
        }
        const parent = await connection.query(
          `SELECT status,document_type FROM sales_document WHERE id=$1`,
          [document.parent_id]
        );
        if (!parent.rows[0] || String(parent.rows[0].document_type) !== 'FACTURE' || String(parent.rows[0].status) !== 'VALIDE') {
          throw new AppError('CREDIT_NOTE_PARENT_REQUIRED', 'La facture d’origine doit être validée avant l’avoir.', 400);
        }
      }

      const prefixConfig = PREFIX_SETTING[type];
      const prefix = await connection.query(
        `SELECT COALESCE((SELECT value #>> '{}' FROM setting WHERE key=$1), $2) AS prefix`,
        [prefixConfig.key, prefixConfig.fallback]
      );
      const year = Number((dateOnly(document.document_date) ?? localToday()).slice(0, 4));
      const number = await connection.query(
        `SELECT next_sales_document_number($1,$2,$3) AS number`,
        [type, year, String(prefix.rows[0].prefix)]
      );
      const status = VALIDATED_STATUS[type];
      await connection.query(
        `UPDATE sales_document SET number=$2,status=$3,validated_at=NOW(),updated_at=NOW() WHERE id=$1`,
        [id, String(number.rows[0].number), status]
      );
      await this.addEvent(connection, id, userId, 'VALIDATED', { number: String(number.rows[0].number) });
      await connection.query('COMMIT');
      return this.getDocument(id);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async updateDocumentStatus(id: string, targetStatus: SalesDocumentStatus, userId: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(
        `SELECT * FROM sales_document WHERE id=$1 FOR UPDATE`,
        [id]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      const document = rows[0];
      const type = String(document.document_type) as SalesDocumentType;
      const current = String(document.status);
      const allowed =
        (type === 'DEVIS' && ['ENVOYE', 'ACCEPTE', 'REFUSE'].includes(current) && ['ACCEPTE', 'REFUSE', 'ANNULE'].includes(targetStatus)) ||
        (type === 'BON_COMMANDE' && ['VALIDE', 'RECU'].includes(current) && ['VALIDE', 'RECU', 'ANNULE'].includes(targetStatus)) ||
        (type === 'FACTURE' && current === 'VALIDE' && targetStatus === 'ANNULE');
      if (!allowed) {
        throw new AppError('INVALID_STATUS_TRANSITION', `Passage de ${current} à ${targetStatus} non autorisé pour un ${TYPE_LABEL[type]}.`, 409);
      }
      if (targetStatus === 'ANNULE' || (type === 'DEVIS' && targetStatus === 'REFUSE')) {
        const [payments, children] = await Promise.all([
          connection.query(`SELECT 1 FROM sales_payment WHERE document_id=$1 LIMIT 1`, [id]),
          connection.query(
            `SELECT 1 FROM sales_document WHERE parent_id=$1 AND status <> 'ANNULE' LIMIT 1`,
            [id]
          ),
        ]);
        if (payments.rows[0] || children.rows[0]) {
          throw new AppError('DOCUMENT_HAS_ACTIVITY', 'Ce document a des encaissements ou des documents liés actifs : ce changement de statut est impossible.', 409);
        }
      }
      await connection.query(`UPDATE sales_document SET status=$2,updated_at=NOW() WHERE id=$1`, [id, targetStatus]);
      if (type === 'FACTURE' && targetStatus === 'ANNULE' && document.parent_id) {
        await connection.query(
          `UPDATE sales_document parent
           SET status='VALIDE', updated_at=NOW()
           WHERE parent.id=$1
             AND parent.document_type='BON_COMMANDE'
             AND parent.status='FACTURE'
             AND NOT EXISTS (
               SELECT 1 FROM sales_document child
               WHERE child.parent_id=parent.id AND child.document_type='FACTURE' AND child.status <> 'ANNULE'
             )`,
          [document.parent_id]
        );
      }
      const eventType = targetStatus === 'ACCEPTE' ? 'ACCEPTED'
        : targetStatus === 'REFUSE' ? 'REFUSED'
        : targetStatus === 'RECU' ? 'RECEIVED'
        : targetStatus === 'ANNULE' ? 'CANCELLED'
        : 'UPDATED';
      await this.addEvent(connection, id, userId, eventType, { status: targetStatus });
      await connection.query('COMMIT');
      return this.getDocument(id);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async convertDocument(id: string, targetType: SalesDocumentType, userId: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(`SELECT * FROM sales_document WHERE id=$1 FOR UPDATE`, [id]);
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      const source = rows[0];
      const sourceType = String(source.document_type) as SalesDocumentType;
      const sourceContactId = await this.resolveContactId(connection, String(source.advertiser_id), nullable(source.contact_id));
      const allowed =
        (sourceType === 'DEVIS' && ['BON_COMMANDE', 'FACTURE'].includes(targetType) && ['ENVOYE', 'ACCEPTE'].includes(String(source.status))) ||
        (sourceType === 'BON_COMMANDE' && targetType === 'FACTURE' && ['VALIDE', 'RECU'].includes(String(source.status))) ||
        (sourceType === 'FACTURE' && targetType === 'AVOIR' && String(source.status) === 'VALIDE');
      if (!allowed) {
        throw new AppError('INVALID_CONVERSION', `Conversion ${TYPE_LABEL[sourceType]} → ${TYPE_LABEL[targetType]} impossible dans l’état actuel.`, 409);
      }
      if (sourceType === 'FACTURE' && targetType === 'AVOIR') {
        const creditSum = await connection.query(
          `SELECT COALESCE(SUM(total_ttc),0) AS credited
           FROM sales_document
           WHERE parent_id=$1 AND document_type='AVOIR' AND status IN ('VALIDE','IMPUTE')`,
          [id]
        );
        if (num(source.total_ttc) - num(creditSum.rows[0]?.credited) <= 0.01) {
          throw new AppError('CREDIT_LIMIT_REACHED', 'Cette facture est déjà intégralement créditée.', 409);
        }
      }

      const lines = await connection.query(
        `SELECT catalogue_item_id,description,quantity,unit,unit_price,discount_pct
         FROM sales_document_line WHERE document_id=$1 ORDER BY position,id`,
        [id]
      );
      if (!lines.rows.length) {
        throw new AppError('DOCUMENT_EMPTY', 'Le document d’origine ne contient aucune ligne.', 400);
      }
      const settings = await this.getSettings();
      const today = localToday();
      const dueDate = targetType === 'FACTURE' ? addDays(today, settings.invoiceDueDays)
        : targetType === 'DEVIS' ? addDays(today, settings.quoteValidityDays) : null;
      const subject = targetType === 'AVOIR'
        ? `Avoir sur facture ${source.number ?? ''}${source.subject ? ` — ${source.subject}` : ''}`.slice(0, 255)
        : nullable(source.subject);
      const terms = targetType === 'AVOIR' ? null : nullable(source.terms);
      const totalTtc = num(source.total_ttc);

      const inserted = await connection.query(
        `INSERT INTO sales_document(
           document_type,status,advertiser_id,contact_id,parent_id,document_date,due_date,
           subject,period_start,period_end,external_reference,global_discount_pct,commission_pct,
           apply_tva,tva_rate,apply_css,css_rate,total_gross,total_discount,total_commission,
           total_ht,total_tva,total_css,total_ttc,terms,notes,created_by)
         VALUES($1,'BROUILLON',$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,
                $17,$18,$19,$20,$21,$22,$23,$24,NULL,$25)
         RETURNING id`,
        [
          targetType, source.advertiser_id, sourceContactId, id, today, dueDate, subject,
          source.period_start, source.period_end, source.external_reference,
          num(source.global_discount_pct), num(source.commission_pct), bool(source.apply_tva),
          num(source.tva_rate), bool(source.apply_css), num(source.css_rate),
          num(source.total_gross), num(source.total_discount), num(source.total_commission),
          num(source.total_ht), num(source.total_tva), num(source.total_css), totalTtc,
          terms, userId,
        ]
      );
      const newId = String(inserted.rows[0].id);
      for (let index = 0; index < lines.rows.length; index += 1) {
        const line = lines.rows[index];
        await connection.query(
          `INSERT INTO sales_document_line(
             document_id,position,catalogue_item_id,description,quantity,unit,unit_price,discount_pct)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [
            newId, index, line.catalogue_item_id, line.description, line.quantity,
            line.unit, line.unit_price, line.discount_pct,
          ]
        );
      }

      if (sourceType === 'DEVIS') {
        await connection.query(`UPDATE sales_document SET status='ACCEPTE',updated_at=NOW() WHERE id=$1`, [id]);
      } else if (sourceType === 'BON_COMMANDE' && targetType === 'FACTURE') {
        await connection.query(`UPDATE sales_document SET status='FACTURE',updated_at=NOW() WHERE id=$1`, [id]);
      }
      await this.addEvent(connection, id, userId, 'CONVERTED', { targetId: newId, targetType });
      await this.addEvent(connection, newId, userId, 'CREATED', { sourceId: id, sourceType });
      await connection.query('COMMIT');
      return this.getDocument(newId);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async duplicateDocument(id: string, userId: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(`SELECT * FROM sales_document WHERE id=$1`, [id]);
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      const source = rows[0];
      const type = String(source.document_type) as SalesDocumentType;
      const sourceContactId = await this.resolveContactId(connection, String(source.advertiser_id), nullable(source.contact_id));
      const lines = await connection.query(
        `SELECT catalogue_item_id,description,quantity,unit,unit_price,discount_pct
         FROM sales_document_line WHERE document_id=$1 ORDER BY position,id`,
        [id]
      );
      const settings = await this.getSettings();
      const today = localToday();
      const dueDate = type === 'DEVIS' ? addDays(today, settings.quoteValidityDays)
        : type === 'FACTURE' ? addDays(today, settings.invoiceDueDays) : null;
      const inserted = await connection.query(
        `INSERT INTO sales_document(
           document_type,status,advertiser_id,contact_id,parent_id,document_date,due_date,
           subject,period_start,period_end,external_reference,global_discount_pct,commission_pct,
           apply_tva,tva_rate,apply_css,css_rate,total_gross,total_discount,total_commission,
           total_ht,total_tva,total_css,total_ttc,terms,notes,created_by)
         VALUES($1,'BROUILLON',$2,$3,NULL,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,
                $16,$17,$18,$19,$20,$21,$22,$23,$24,$25)
         RETURNING id`,
        [
          type, source.advertiser_id, sourceContactId, today, dueDate, source.subject,
          source.period_start, source.period_end, source.external_reference,
          num(source.global_discount_pct), num(source.commission_pct), bool(source.apply_tva),
          num(source.tva_rate), bool(source.apply_css), num(source.css_rate),
          num(source.total_gross), num(source.total_discount), num(source.total_commission),
          num(source.total_ht), num(source.total_tva), num(source.total_css), num(source.total_ttc),
          source.terms, source.notes, userId,
        ]
      );
      const newId = String(inserted.rows[0].id);
      for (let index = 0; index < lines.rows.length; index += 1) {
        const line = lines.rows[index];
        await connection.query(
          `INSERT INTO sales_document_line(
             document_id,position,catalogue_item_id,description,quantity,unit,unit_price,discount_pct)
           VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
          [newId, index, line.catalogue_item_id, line.description, line.quantity, line.unit, line.unit_price, line.discount_pct]
        );
      }
      await this.addEvent(connection, newId, userId, 'CREATED', { duplicatedFrom: id });
      await connection.query('COMMIT');
      return this.getDocument(newId);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async deleteDocument(id: string, _userId: string): Promise<boolean> {
    if (!UUID.test(id)) return false;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(
        `SELECT status,document_type,parent_id FROM sales_document WHERE id=$1 FOR UPDATE`,
        [id]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return false;
      }
      if (String(rows[0].status) !== 'BROUILLON') {
        throw new AppError('DOCUMENT_LOCKED', 'Seul un brouillon peut être supprimé.', 409);
      }
      const child = await connection.query(`SELECT 1 FROM sales_document WHERE parent_id=$1 LIMIT 1`, [id]);
      if (child.rows[0]) {
        throw new AppError('DOCUMENT_HAS_CHILDREN', 'Ce brouillon a des documents liés : annulez-le plutôt que de le supprimer.', 409);
      }
      await connection.query(`DELETE FROM sales_document WHERE id=$1`, [id]);
      if (String(rows[0].document_type) === 'FACTURE' && rows[0].parent_id) {
        await connection.query(
          `UPDATE sales_document parent
           SET status='VALIDE', updated_at=NOW()
           WHERE parent.id=$1
             AND parent.document_type='BON_COMMANDE'
             AND parent.status='FACTURE'
             AND NOT EXISTS (
               SELECT 1 FROM sales_document child
               WHERE child.parent_id=parent.id AND child.document_type='FACTURE' AND child.status <> 'ANNULE'
             )`,
          [rows[0].parent_id]
        );
      }
      await connection.query('COMMIT');
      return true;
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async getQuoteRequestPrefill(reference: string): Promise<Record<string, unknown> | null> {
    const { rows } = await this.db.query(
      `SELECT qr.id, qr.reference, qr.objective, qr.campaign_brief, qr.plan_snapshot,
              qr.advertiser_id, qr.contact_id, a.company_name, a.code AS advertiser_code,
              c.full_name AS contact_name, c.email AS contact_email, c.phone AS contact_phone
       FROM quote_request qr
       JOIN advertiser a ON a.id = qr.advertiser_id AND a.deleted_at IS NULL
       LEFT JOIN contact c ON c.id = qr.contact_id AND c.deleted_at IS NULL
       WHERE qr.reference = $1 AND qr.deleted_at IS NULL
       LIMIT 1`,
      [reference]
    );
    const row = rows[0];
    if (!row) return null;
    if (!row.advertiser_code) {
      await this.db.query(
        `UPDATE advertiser SET code = COALESCE(code, 'CLI-' || LPAD(nextval('sales_client_code_seq')::text,6,'0'))
         WHERE id=$1 AND code IS NULL`,
        [row.advertiser_id]
      );
    }
    if (row.contact_id) {
      await this.db.query(
        `UPDATE contact SET is_primary=TRUE
         WHERE id=$1 AND is_primary=FALSE
           AND NOT EXISTS (SELECT 1 FROM contact p WHERE p.advertiser_id=$2 AND p.is_primary=TRUE AND p.deleted_at IS NULL)`,
        [row.contact_id, row.advertiser_id]
      );
    }
    const brief = (row.campaign_brief ?? {}) as Record<string, unknown>;
    const plan = Array.isArray(row.plan_snapshot) ? (row.plan_snapshot as Array<Record<string, unknown>>) : [];
    const lines = plan.map((item) => ({
      description: [item.formatLabel, item.channel, item.daypart].filter(Boolean).join(' · ') || 'Prestation média',
      quantity: Math.max(1, num(item.quantity) || 1),
      unit: 'passage',
      unitPrice: Math.max(0, num(item.grossPriceUnit)),
      discountPct: 0,
    }));
    const objective = nullable(row.objective);
    return {
      reference: String(row.reference),
      clientId: String(row.advertiser_id),
      contactId: nullable(row.contact_id),
      subject: objective ? `Campagne ${objective} — ${String(row.company_name)}` : `Demande ${String(row.reference)}`,
      periodStart: typeof brief.periodStart === 'string' ? brief.periodStart.slice(0, 10) : null,
      periodEnd: typeof brief.periodEnd === 'string' ? brief.periodEnd.slice(0, 10) : null,
      externalReference: String(row.reference),
      lines: lines.length > 0 ? lines : [{
        description: objective ? `Prestation média — ${objective}` : 'Prestation média',
        quantity: 1,
        unit: 'forfait',
        unitPrice: Math.max(0, num(brief.budgetHT)),
        discountPct: 0,
      }],
    };
  }

  // ── Encaissements ──────────────────────────────────────────────────────────

  async addPayment(id: string, input: SalesPaymentInput, userId: string): Promise<Record<string, unknown> | null> {
    if (!UUID.test(id)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(
        `SELECT document_type,status FROM sales_document WHERE id=$1 FOR UPDATE`,
        [id]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      if (String(rows[0].document_type) !== 'FACTURE' || String(rows[0].status) !== 'VALIDE') {
        throw new AppError('PAYMENT_NOT_ALLOWED', 'Seule une facture validée peut recevoir un encaissement.', 409);
      }
      await connection.query(
        `INSERT INTO sales_payment(document_id,payment_date,amount,method,reference,notes,created_by)
         VALUES($1,$2,$3,$4,$5,$6,$7)`,
        [id, input.paymentDate, input.amount, input.method, nullable(input.reference), nullable(input.notes), userId]
      );
      await this.addEvent(connection, id, userId, 'PAYMENT_ADDED', { amount: input.amount, method: input.method });
      await connection.query('COMMIT');
      return this.getDocument(id);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  async deletePayment(paymentId: string, userId: string): Promise<string | null> {
    if (!UUID.test(paymentId)) return null;
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const { rows } = await connection.query(
        `SELECT p.id,p.document_id,p.amount FROM sales_payment p WHERE p.id=$1 FOR UPDATE`,
        [paymentId]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      const documentId = String(rows[0].document_id);
      await connection.query(`DELETE FROM sales_payment WHERE id=$1`, [paymentId]);
      await this.addEvent(connection, documentId, userId, 'PAYMENT_REMOVED', { amount: num(rows[0].amount) });
      await connection.query('COMMIT');
      return documentId;
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      dbError(error);
    } finally {
      connection.release();
    }
  }

  // ── Helpers ────────────────────────────────────────────────────────────────

  private async resolveContactId(connection: PoolClient, clientId: string, requested: string | null | undefined): Promise<string | null> {
    if (requested && UUID.test(requested)) {
      const { rows } = await connection.query(
        `SELECT id FROM contact WHERE id=$1 AND advertiser_id=$2 AND deleted_at IS NULL`,
        [requested, clientId]
      );
      if (rows[0]) return String(rows[0].id);
    }
    const primary = await connection.query(
      `SELECT id FROM contact WHERE advertiser_id=$1 AND is_primary AND deleted_at IS NULL
       ORDER BY created_at LIMIT 1`,
      [clientId]
    );
    return primary.rows[0] ? String(primary.rows[0].id) : null;
  }

  private async assertClient(connection: PoolClient, clientId: string, rejectArchived: boolean): Promise<void> {
    if (!UUID.test(clientId)) throw new AppError('CLIENT_INVALID', 'Client invalide.', 400);
    const { rows } = await connection.query(
      `SELECT archived_at FROM advertiser WHERE id=$1 AND deleted_at IS NULL`,
      [clientId]
    );
    if (!rows[0]) throw new AppError('CLIENT_NOT_FOUND', 'Client introuvable.', 404);
    if (rejectArchived && rows[0].archived_at) {
      throw new AppError('CLIENT_ARCHIVED', 'Ce client est archivé : réactivez-le avant de créer un document.', 409);
    }
  }

  private async insertLines(connection: PoolClient, documentId: string, lines: SalesDocumentLineInput[]): Promise<void> {
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index];
      await connection.query(
        `INSERT INTO sales_document_line(
           document_id,position,catalogue_item_id,description,quantity,unit,unit_price,discount_pct)
         VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
        [
          documentId, index, line.catalogueItemId && UUID.test(line.catalogueItemId) ? line.catalogueItemId : null,
          line.description.trim(), line.quantity, nullable(line.unit), line.unitPrice, line.discountPct,
        ]
      );
    }
  }

  private async addEvent(
    connection: PoolClient,
    documentId: string,
    userId: string | null,
    eventType: string,
    details: Record<string, unknown>
  ): Promise<void> {
    await connection.query(
      `INSERT INTO sales_document_event(document_id,actor_id,event_type,details)
       VALUES($1,$2,$3,$4::jsonb)`,
      [documentId, userId, eventType, JSON.stringify(details)]
    );
  }
}
