import { createHash } from 'node:crypto';
import { Pool } from 'pg';
import { AppError } from '../errors/AppError';
import { NotificationService } from '../services/NotificationService';
import { calculateTaxes } from '../../utils/taxCalculator';

export type PipelineStatus =
  | 'SOUMISE' | 'ACCUSE_RECU' | 'EN_QUALIFICATION' | 'EN_ATTENTE_CLIENT'
  | 'DEVIS_EN_PREPARATION' | 'DEVIS_ENVOYE' | 'AJUSTEMENT_DEMANDE'
  | 'NEGOCIATION' | 'ACCEPTE' | 'REFUSE' | 'EXPIRE' | 'CLOS';

export const PIPELINE_TRANSITIONS: Record<PipelineStatus, PipelineStatus[]> = {
  SOUMISE: ['ACCUSE_RECU', 'EN_QUALIFICATION', 'CLOS'],
  ACCUSE_RECU: ['EN_QUALIFICATION', 'CLOS'],
  EN_QUALIFICATION: ['EN_ATTENTE_CLIENT', 'DEVIS_EN_PREPARATION', 'CLOS'],
  EN_ATTENTE_CLIENT: ['EN_QUALIFICATION', 'DEVIS_EN_PREPARATION', 'CLOS'],
  DEVIS_EN_PREPARATION: ['DEVIS_ENVOYE', 'CLOS'],
  DEVIS_ENVOYE: ['AJUSTEMENT_DEMANDE', 'NEGOCIATION', 'ACCEPTE', 'REFUSE', 'EXPIRE'],
  AJUSTEMENT_DEMANDE: ['DEVIS_EN_PREPARATION', 'NEGOCIATION', 'CLOS'],
  NEGOCIATION: ['DEVIS_EN_PREPARATION', 'ACCEPTE', 'REFUSE', 'EXPIRE'],
  ACCEPTE: ['CLOS'], REFUSE: ['CLOS'], EXPIRE: ['CLOS'], CLOS: [],
};

export class QuoteWorkflowRepository {
  private readonly notifications: NotificationService;

  constructor(private readonly db: Pool) {
    this.notifications = new NotificationService(db);
  }

  private async bestEffortNotification(scope: string, task: () => Promise<void>): Promise<void> {
    try { await task(); }
    catch (error) { console.error(`[${scope}]`, error); }
  }

  async listPipeline(filters: { ownerId?: string; status?: PipelineStatus; search?: string }) {
    await this.createAutomaticReminders();
    const { rows } = await this.db.query(
      `SELECT qr.id, qr.reference, qr.status, qr.submitted_at, qr.first_reply_at,
              qr.sla_due_at, qr.next_follow_up_at, qr.objective, qr.campaign_brief,
              qr.plan_snapshot, qr.assigned_to, a.company_name, a.city, c.full_name,
              c.email, c.phone, u.name AS assignee_name,
              q.id AS quote_id, q.quote_number, q.version AS quote_version, q.status AS quote_status,
              q.total_ht, q.total_ttc, q.currency, q.valid_until,
              (qr.first_reply_at IS NULL AND qr.sla_due_at < NOW()) AS response_overdue,
              (qr.next_follow_up_at < NOW()) AS follow_up_overdue
       FROM quote_request qr
       JOIN advertiser a ON a.id = qr.advertiser_id
       JOIN contact c ON c.id = qr.contact_id
       LEFT JOIN "user" u ON u.id = qr.assigned_to
       LEFT JOIN LATERAL (
         SELECT id, quote_number, version, status, total_ht, total_ttc, currency, valid_until
         FROM quote WHERE quote_request_id = qr.id ORDER BY version DESC LIMIT 1
       ) q ON TRUE
       WHERE qr.deleted_at IS NULL AND qr.campaign_brief IS NOT NULL
         AND ($1::uuid IS NULL OR qr.assigned_to = $1 OR qr.assigned_to IS NULL)
         AND ($2::text IS NULL OR qr.status = $2)
         AND ($3::text IS NULL OR concat_ws(' ', qr.reference, a.company_name, c.full_name, c.email) ILIKE '%' || $3 || '%')
       ORDER BY CASE WHEN qr.first_reply_at IS NULL AND qr.sla_due_at < NOW() THEN 0 ELSE 1 END,
                qr.submitted_at DESC NULLS LAST
       LIMIT 250`,
      [filters.ownerId ?? null, filters.status ?? null, filters.search?.trim() || null]
    );
    return rows.map((r) => ({
      id: String(r.id), reference: String(r.reference), status: r.status as PipelineStatus,
      submittedAt: r.submitted_at ? new Date(r.submitted_at).toISOString() : null,
      firstReplyAt: r.first_reply_at ? new Date(r.first_reply_at).toISOString() : null,
      slaDueAt: r.sla_due_at ? new Date(r.sla_due_at).toISOString() : null,
      nextFollowUpAt: r.next_follow_up_at ? new Date(r.next_follow_up_at).toISOString() : null,
      objective: r.objective as string | null, brief: r.campaign_brief ?? {},
      plan: Array.isArray(r.plan_snapshot) ? r.plan_snapshot : [],
      assignedTo: r.assigned_to ? String(r.assigned_to) : null,
      assigneeName: r.assignee_name as string | null,
      companyName: String(r.company_name), city: r.city as string | null,
      fullName: String(r.full_name), email: String(r.email), phone: r.phone as string | null,
      responseOverdue: Boolean(r.response_overdue), followUpOverdue: Boolean(r.follow_up_overdue),
      latestQuote: r.quote_id ? {
        id: String(r.quote_id), number: r.quote_number as string | null,
        version: Number(r.quote_version), status: String(r.quote_status),
        totalHT: Number(r.total_ht), totalTTC: Number(r.total_ttc),
        currency: String(r.currency ?? 'XAF'),
        validUntil: r.valid_until ? String(r.valid_until).slice(0, 10) : null,
      } : null,
    }));
  }

  async listUsers() {
    const { rows } = await this.db.query(
      `SELECT id, name, email, role FROM "user"
       WHERE is_active = TRUE AND role IN ('ADMIN','COMMERCIAL') ORDER BY role, name`
    );
    return rows.map((r) => ({ id: String(r.id), name: String(r.name), email: String(r.email), role: String(r.role) }));
  }

  async getRequestId(reference: string) {
    const { rows } = await this.db.query(
      'SELECT id FROM quote_request WHERE reference = $1 AND deleted_at IS NULL', [reference]
    );
    return rows[0] ? String(rows[0].id) : null;
  }

  async updateStatus(reference: string, status: PipelineStatus, actorId: string, note?: string) {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'SELECT id, status FROM quote_request WHERE reference = $1 AND deleted_at IS NULL FOR UPDATE', [reference]
      );
      if (!rows[0]) throw new AppError('QUOTE_REQUEST_NOT_FOUND', 'Demande introuvable.', 404);
      const previous = String(rows[0].status);
      await client.query(
        `UPDATE quote_request SET status = $2,
         first_reply_at = CASE WHEN $2 <> 'SOUMISE' THEN COALESCE(first_reply_at, NOW()) ELSE first_reply_at END,
         last_activity_at = NOW() WHERE id = $1`,
        [rows[0].id, status]
      );
      await client.query(
        `INSERT INTO quote_request_activity (quote_request_id, actor_id, activity_type, from_status, to_status, note)
         VALUES ($1,$2,'STATUS_CHANGED',$3,$4,$5)`,
        [rows[0].id, actorId, previous, status, note ?? null]
      );
      await client.query('COMMIT');
      return { reference, previousStatus: previous, status };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }

  async assign(reference: string, assignedTo: string, actorId: string, canReassign: boolean) {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'SELECT id, assigned_to FROM quote_request WHERE reference = $1 AND deleted_at IS NULL FOR UPDATE', [reference]
      );
      if (!rows[0]) throw new AppError('QUOTE_REQUEST_NOT_FOUND', 'Demande introuvable.', 404);
      if (!canReassign && rows[0].assigned_to && String(rows[0].assigned_to) !== actorId) {
        throw new AppError('LEAD_ALREADY_ASSIGNED', 'Cette demande est déjà prise en charge par un autre commercial.', 409);
      }
      const user = await client.query(
        `SELECT id FROM "user" WHERE id = $1 AND is_active = TRUE AND role IN ('ADMIN','COMMERCIAL')`, [assignedTo]
      );
      if (!user.rows[0]) throw new AppError('ASSIGNEE_NOT_FOUND', 'Commercial introuvable ou inactif.', 404);
      await client.query('UPDATE quote_request SET assigned_to = $2, last_activity_at = NOW() WHERE id = $1', [rows[0].id, assignedTo]);
      await client.query('UPDATE quote_request_follow_up SET assigned_to = $2 WHERE quote_request_id = $1 AND completed_at IS NULL', [rows[0].id, assignedTo]);
      await client.query(
        `INSERT INTO quote_request_activity (quote_request_id, actor_id, activity_type, note, metadata)
         VALUES ($1,$2,'ASSIGNED',$3,$4::jsonb)`,
        [rows[0].id, actorId, 'Responsable commercial modifié.', JSON.stringify({ assignedTo })]
      );
      await client.query('COMMIT');
      await this.bestEffortNotification('LEAD_ASSIGNMENT_NOTIFICATION_FAILED', async () => {
        const assignment = await this.db.query(
          `SELECT u.email,a.company_name FROM quote_request qr
           JOIN advertiser a ON a.id=qr.advertiser_id
           JOIN "user" u ON u.id=$2 WHERE qr.id=$1`,
          [rows[0].id, assignedTo]
        );
        if (assignment.rows[0]) {
          await this.notifications.notifyUser(
            assignedTo, 'LEAD_ASSIGNED', 'Une demande vous a été attribuée',
            `La demande ${reference} de ${assignment.rows[0].company_name} vous est attribuée.`,
            String(assignment.rows[0].email), `lead-assigned:${reference}:${assignedTo}`
          );
        }
      });
      return { reference, assignedTo };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }

  async addActivity(reference: string, actorId: string, note: string) {
    const { rows } = await this.db.query(
      `INSERT INTO quote_request_activity (quote_request_id, actor_id, activity_type, note)
       SELECT id, $2, 'NOTE', $3 FROM quote_request
       WHERE reference = $1 AND deleted_at IS NULL
       RETURNING id, activity_type, note, created_at`,
      [reference, actorId, note]
    );
    if (!rows[0]) throw new AppError('QUOTE_REQUEST_NOT_FOUND', 'Demande introuvable.', 404);
    await this.db.query('UPDATE quote_request SET last_activity_at = NOW() WHERE reference = $1', [reference]);
    return { id: String(rows[0].id), type: 'NOTE', note: String(rows[0].note), createdAt: new Date(rows[0].created_at).toISOString(), actorName: null };
  }

  async listActivities(reference: string) {
    const { rows } = await this.db.query(
      `SELECT act.id, act.activity_type, act.from_status, act.to_status, act.note, act.metadata,
              act.created_at, u.name AS actor_name
       FROM quote_request_activity act JOIN quote_request qr ON qr.id = act.quote_request_id
       LEFT JOIN "user" u ON u.id = act.actor_id
       WHERE qr.reference = $1 ORDER BY act.created_at DESC LIMIT 100`, [reference]
    );
    return rows.map((r) => ({
      id: String(r.id), type: String(r.activity_type), fromStatus: r.from_status as string | null,
      toStatus: r.to_status as string | null, note: r.note as string | null,
      metadata: r.metadata ?? null, actorName: r.actor_name as string | null,
      createdAt: new Date(r.created_at).toISOString(),
    }));
  }

  async listFollowUps(ownerId?: string) {
    await this.createAutomaticReminders();
    const { rows } = await this.db.query(
      `SELECT f.id, f.note, f.due_at, f.is_automatic, qr.reference, a.company_name, u.name AS assignee_name
       FROM quote_request_follow_up f JOIN quote_request qr ON qr.id = f.quote_request_id
       JOIN advertiser a ON a.id = qr.advertiser_id LEFT JOIN "user" u ON u.id = f.assigned_to
       WHERE f.completed_at IS NULL AND ($1::uuid IS NULL OR f.assigned_to = $1 OR f.assigned_to IS NULL)
       ORDER BY f.due_at ASC LIMIT 150`, [ownerId ?? null]
    );
    return rows.map((r) => ({
      id: String(r.id), reference: String(r.reference), companyName: String(r.company_name),
      note: String(r.note), dueAt: new Date(r.due_at).toISOString(),
      automatic: Boolean(r.is_automatic), assigneeName: r.assignee_name as string | null,
    }));
  }

  async createFollowUp(reference: string, actorId: string, dueAt: string, note: string) {
    const { rows } = await this.db.query(
      `WITH req AS (SELECT id, assigned_to FROM quote_request WHERE reference = $1 AND deleted_at IS NULL),
       task AS (
         INSERT INTO quote_request_follow_up (quote_request_id, assigned_to, created_by, note, due_at)
         SELECT id, assigned_to, $2, $4, $3::timestamptz FROM req
         RETURNING id, quote_request_id, note, due_at, is_automatic
       )
       SELECT task.*, req.id AS request_id FROM task JOIN req ON req.id = task.quote_request_id`,
      [reference, actorId, dueAt, note]
    );
    if (!rows[0]) throw new AppError('QUOTE_REQUEST_NOT_FOUND', 'Demande introuvable.', 404);
    await this.db.query('UPDATE quote_request SET next_follow_up_at = $2, last_activity_at = NOW() WHERE id = $1', [rows[0].request_id, dueAt]);
    await this.db.query(
      `INSERT INTO quote_request_activity (quote_request_id, actor_id, activity_type, note)
       VALUES ($1,$2,'FOLLOW_UP_CREATED',$3)`, [rows[0].request_id, actorId, note]
    );
    return { id: String(rows[0].id), reference, note, dueAt: new Date(rows[0].due_at).toISOString(), automatic: false };
  }

  async completeFollowUp(id: string, actorId: string, canManage: boolean) {
    const { rows } = await this.db.query(
      `UPDATE quote_request_follow_up f SET completed_at = NOW()
       FROM quote_request qr WHERE f.id = $1 AND f.quote_request_id = qr.id
       AND f.completed_at IS NULL AND ($3::boolean OR f.assigned_to IS NULL OR f.assigned_to = $2)
       RETURNING f.id, f.quote_request_id, qr.reference`, [id, actorId, canManage]
    );
    if (!rows[0]) throw new AppError('FOLLOW_UP_NOT_FOUND', 'Relance introuvable ou déjà traitée.', 404);
    await this.db.query(
      `UPDATE quote_request SET next_follow_up_at = (
        SELECT MIN(due_at) FROM quote_request_follow_up WHERE quote_request_id = $1 AND completed_at IS NULL
       ) WHERE id = $1`, [rows[0].quote_request_id]
    );
    return { id, reference: String(rows[0].reference), completed: true };
  }

  async createQuote(reference: string, actorId: string, discounts: number[], validityDays: number, conditions: string | null) {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows: requestRows } = await client.query(
        'SELECT id, plan_snapshot FROM quote_request WHERE reference = $1 AND deleted_at IS NULL FOR UPDATE', [reference]
      );
      const request = requestRows[0];
      if (!request) throw new AppError('QUOTE_REQUEST_NOT_FOUND', 'Demande introuvable.', 404);
      const plan = Array.isArray(request.plan_snapshot) ? request.plan_snapshot : [];
      if (!plan.length || plan.length > 100) throw new AppError('QUOTE_PLAN_EMPTY', 'Le plan média est vide ou invalide.', 400);
      type QuoteLineData = { label: string; formatId: string | null; quantity: number; unitPrice: number; discount: number; total: number; currency: string };
      const lines: QuoteLineData[] = plan.map((raw: Record<string, unknown>, index: number): QuoteLineData => {
        const quantity = Number(raw.quantity);
        const unitPrice = Number(raw.grossPriceUnit);
        const discountMax = Number(raw.discountMaxPct ?? 0);
        const discount = discounts[index] ?? 0;
        if (!Number.isInteger(quantity) || quantity < 1 || !Number.isFinite(unitPrice) || unitPrice < 0 ||
            !Number.isFinite(discount) || discount < 0 || discount > discountMax || discount > 100) {
          throw new AppError('QUOTE_LINE_INVALID', `Ligne de devis invalide (ligne ${index + 1}).`, 400);
        }
        return {
          label: [raw.formatLabel, raw.channel, raw.daypart].filter(Boolean).join(' · ').slice(0, 200),
          formatId: typeof raw.formatId === 'string' ? raw.formatId : null,
          quantity, unitPrice, discount,
          total: Math.round(quantity * unitPrice * (1 - discount / 100) * 100) / 100,
          currency: typeof raw.currency === 'string' ? raw.currency : 'XAF',
        };
      });
      const currencies = [...new Set(lines.map((line) => line.currency))];
      if (currencies.length !== 1) throw new AppError('QUOTE_CURRENCY_MISMATCH', 'Un devis ne peut pas mélanger plusieurs devises.', 400);
      const { rows: settings } = await client.query(
        "SELECT key, value #>> '{}' AS value FROM setting WHERE key = ANY($1::text[])",
        [['tva_rate', 'css_rate']]
      );
      const taxSettings = Object.fromEntries(settings.map((row) => [String(row.key), Number(row.value)]));
      const tvaRate = taxSettings.tva_rate ?? 0;
      const cssRate = taxSettings.css_rate ?? 1;
      if (!Number.isFinite(tvaRate) || tvaRate < 0 || tvaRate > 100) throw new AppError('QUOTE_TVA_INVALID', 'Taux de TVA invalide.', 500);
      if (!Number.isFinite(cssRate) || cssRate < 0 || cssRate > 100) throw new AppError('QUOTE_CSS_INVALID', 'Taux de CSS invalide.', 500);
      const totalHT = Math.round(lines.reduce((sum, line) => sum + line.total, 0) * 100) / 100;
      const taxes = calculateTaxes(totalHT, tvaRate, cssRate);
      const { rows: versions } = await client.query(
        'SELECT COALESCE(MAX(version),0)+1 AS version FROM quote WHERE quote_request_id = $1', [request.id]
      );
      const version = Number(versions[0].version);
      const { rows: numbers } = await client.query(
        "SELECT 'DEV-' || to_char(NOW(),'YYYY') || '-' || lpad(nextval('quote_number_seq')::text,6,'0') AS number"
      );
      const number = String(numbers[0].number);
      const validUntil = new Date(Date.now() + validityDays * 86400000).toISOString().slice(0, 10);
      const { rows: quotes } = await client.query(
        `INSERT INTO quote (quote_request_id, version, quote_number, total_ht, tva_rate, amount_tva,
          css_rate, amount_css, total_ttc,
          currency, valid_until, conditions, validity_days, status, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,'DRAFT',$14)
         RETURNING id, quote_number, version, total_ht, total_ttc, tva_rate, amount_tva,
           css_rate, amount_css, currency, valid_until, status`,
        [request.id, version, number, totalHT, tvaRate, taxes.amountTva, cssRate, taxes.amountCss,
          taxes.totalTTC, currencies[0], validUntil, conditions, validityDays, actorId]
      );
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        await client.query(
          `INSERT INTO quote_line (quote_id,label,format_id,quantity,unit_price_ht,discount_pct,total_ht,sort_order)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
          [quotes[0].id, line.label, line.formatId, line.quantity, line.unitPrice, line.discount, line.total, i]
        );
      }
      await client.query(
        "UPDATE quote_request SET status = 'DEVIS_EN_PREPARATION', first_reply_at = COALESCE(first_reply_at, NOW()), last_activity_at = NOW() WHERE id = $1", [request.id]
      );
      await client.query(
        `INSERT INTO quote_request_activity (quote_request_id, actor_id, activity_type, to_status, note, metadata)
         VALUES ($1,$2,'QUOTE_CREATED','DEVIS_EN_PREPARATION',$3,$4::jsonb)`,
        [request.id, actorId, `Devis ${number} créé (version ${version}).`, JSON.stringify({ quoteId: quotes[0].id })]
      );
      await client.query('COMMIT');
      return {
        id: String(quotes[0].id), number, version, totalHT: Number(quotes[0].total_ht),
        totalTTC: Number(quotes[0].total_ttc), tvaRate: Number(quotes[0].tva_rate),
        cssRate: Number(quotes[0].css_rate),
        currency: String(quotes[0].currency), validUntil: String(quotes[0].valid_until).slice(0,10),
        status: String(quotes[0].status),
      };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }

  async listQuoteVersions(reference: string) {
    const { rows } = await this.db.query(
      `SELECT q.id, q.quote_number, q.version, q.status, q.total_ht, q.total_ttc,
              q.tva_rate, q.css_rate, q.currency, q.valid_until, q.created_at, q.approved_at, q.sent_at
       FROM quote q JOIN quote_request qr ON qr.id = q.quote_request_id
       WHERE qr.reference = $1 ORDER BY q.version DESC`,
      [reference]
    );
    return rows.map((row) => ({
      id: String(row.id), number: row.quote_number as string | null,
      version: Number(row.version), status: String(row.status),
      totalHT: Number(row.total_ht), totalTTC: Number(row.total_ttc),
      tvaRate: Number(row.tva_rate), cssRate: Number(row.css_rate), currency: String(row.currency ?? 'XAF'),
      validUntil: row.valid_until ? String(row.valid_until).slice(0, 10) : null,
      createdAt: new Date(row.created_at).toISOString(),
      approvedAt: row.approved_at ? new Date(row.approved_at).toISOString() : null,
      sentAt: row.sent_at ? new Date(row.sent_at).toISOString() : null,
    }));
  }

  async listQuotes(ownerId?: string) {
    const { rows } = await this.db.query(
      `SELECT q.id,q.quote_number,q.version,q.status,q.total_ht,q.total_ttc,q.currency,q.valid_until,q.created_at,
              qr.reference,a.company_name
       FROM quote q JOIN quote_request qr ON qr.id=q.quote_request_id
       JOIN advertiser a ON a.id=qr.advertiser_id
       WHERE qr.deleted_at IS NULL
         AND ($1::uuid IS NULL OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
       ORDER BY q.created_at DESC,q.version DESC LIMIT 500`,
      [ownerId ?? null]
    );
    return rows.map((row) => ({
      id: String(row.id), number: row.quote_number == null ? null : String(row.quote_number), version: Number(row.version),
      status: String(row.status), totalHT: Number(row.total_ht), totalTTC: Number(row.total_ttc),
      currency: String(row.currency ?? 'XAF'),
      validUntil: row.valid_until ? new Date(row.valid_until).toISOString().slice(0, 10) : null,
      createdAt: new Date(row.created_at).toISOString(),
      reference: String(row.reference), companyName: String(row.company_name),
    }));
  }

  async getQuotePdfData(quoteId: string, token?: string) {
    const tokenHash = token ? createHash('sha256').update(token).digest('hex') : null;
    const { rows } = await this.db.query(
      `SELECT q.id, q.quote_number, q.version, q.total_ht, q.tva_rate, q.amount_tva,
              q.css_rate, q.amount_css, q.total_ttc, q.currency,
              q.valid_until, q.conditions, q.created_at, qr.reference, qr.objective,
              qr.campaign_brief, a.company_name, c.full_name, c.email, c.phone
       FROM quote q JOIN quote_request qr ON qr.id = q.quote_request_id
       JOIN advertiser a ON a.id = qr.advertiser_id JOIN contact c ON c.id = qr.contact_id
       WHERE q.id = $1 AND ($2::text IS NULL OR EXISTS (
         SELECT 1 FROM tracking_token t WHERE t.token_hash = $2 AND t.subject_id = qr.id
           AND t.subject_type = 'quote_request' AND t.revoked_at IS NULL AND t.expires_at > NOW()
       ))`, [quoteId, tokenHash]
    );
    if (!rows[0]) throw new AppError('QUOTE_NOT_FOUND', 'Devis introuvable ou lien invalide.', 404);
    const q = rows[0];
    const { rows: lines } = await this.db.query(
      'SELECT label,quantity,unit_price_ht,discount_pct,total_ht FROM quote_line WHERE quote_id = $1 ORDER BY sort_order,id', [quoteId]
    );
    const { rows: settings } = await this.db.query(
      `SELECT key,value FROM setting WHERE key=ANY($1::text[])`,
      [['business_name', 'business_tax_id', 'business_address']]
    );
    const documentSettings = Object.fromEntries(settings.map((row) => [String(row.key), row.value]));
    const brief = q.campaign_brief ?? {};
    return {
      issuerName: String(documentSettings.business_name ?? 'Gabon Télévisions'),
      issuerTaxId: String(documentSettings.business_tax_id ?? '') || null,
      issuerAddress: String(documentSettings.business_address ?? '') || null,
      requestReference: String(q.reference), quoteNumber: String(q.quote_number ?? q.reference), version: Number(q.version),
      createdAt: new Date(q.created_at).toLocaleDateString('fr-FR'),
      validUntil: q.valid_until ? String(q.valid_until).slice(0,10) : null,
      companyName: String(q.company_name), contactName: String(q.full_name),
      contactEmail: String(q.email), contactPhone: q.phone as string | null,
      objective: String(q.objective ?? ''), periodStart: typeof brief.periodStart === 'string' ? brief.periodStart : null,
      periodEnd: typeof brief.periodEnd === 'string' ? brief.periodEnd : null,
      currency: String(q.currency ?? 'XAF'), totalHT: Number(q.total_ht), tvaRate: Number(q.tva_rate),
      amountTva: Number(q.amount_tva), cssRate: Number(q.css_rate), amountCss: Number(q.amount_css),
      totalTTC: Number(q.total_ttc), conditions: q.conditions as string | null,
      lines: lines.map((line) => ({
        label: String(line.label), quantity: Number(line.quantity), unitPriceHT: Number(line.unit_price_ht),
        unit: 'passage', discountPct: Number(line.discount_pct), totalHT: Number(line.total_ht),
      })),
    };
  }

  async storePdfHash(id: string, hash: string) {
    await this.db.query('UPDATE quote SET pdf_sha256 = $2 WHERE id = $1', [id, hash]);
  }

  async approveQuote(id: string, actorId: string) {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        "UPDATE quote SET status='APPROVED', approved_by=$2, approved_at=NOW() WHERE id=$1 AND status='DRAFT' RETURNING quote_request_id,quote_number",
        [id, actorId]
      );
      if (!rows[0]) throw new AppError('QUOTE_NOT_APPROVABLE', 'Seul un devis brouillon peut être approuvé.', 409);
      await client.query(
        "INSERT INTO quote_request_activity (quote_request_id,actor_id,activity_type,note) VALUES ($1,$2,'QUOTE_APPROVED',$3)",
        [rows[0].quote_request_id, actorId, `Devis ${rows[0].quote_number} approuvé par la direction.`]
      );
      await client.query('COMMIT');
      await this.bestEffortNotification('QUOTE_APPROVAL_NOTIFICATION_FAILED', async () => {
        const details = await this.db.query(
          `SELECT qr.reference,qr.assigned_to,c.email AS client_email,u.email AS owner_email
           FROM quote_request qr JOIN contact c ON c.id=qr.contact_id
           LEFT JOIN "user" u ON u.id=qr.assigned_to WHERE qr.id=$1`,
          [rows[0].quote_request_id]
        );
        const detail = details.rows[0];
        if (detail?.assigned_to) {
          await this.notifications.notifyUser(
            String(detail.assigned_to), 'QUOTE_APPROVED', 'Devis approuvé par la direction',
            `Le devis ${rows[0].quote_number} de la demande ${detail.reference} est approuvé.`,
            detail.owner_email, `quote-approved:${id}`
          );
        }
        if (detail?.client_email) {
          await this.notifications.enqueueEmail(
            String(detail.client_email), 'QUOTE_APPROVED', 'Votre proposition commerciale est prête',
            `Le devis ${rows[0].quote_number} a été approuvé par Gabon Télévision. Vous pouvez consulter votre espace annonceur pour le retrouver.`,
            `quote-approved-client:${id}`
          );
        }
      });
      return { id, status: 'APPROVED' };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }

  async sendQuote(id: string, actorId: string) {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        "UPDATE quote SET status='SENT', sent_at=NOW(), sent_by=$2 WHERE id=$1 AND status='APPROVED' RETURNING quote_request_id,quote_number",
        [id, actorId]
      );
      if (!rows[0]) throw new AppError('QUOTE_NOT_APPROVED', 'Le devis doit être approuvé par un administrateur avant transmission.', 409);
      await client.query(
        "UPDATE quote_request SET status='DEVIS_ENVOYE', first_reply_at=COALESCE(first_reply_at,NOW()), last_activity_at=NOW() WHERE id=$1",
        [rows[0].quote_request_id]
      );
      await client.query(
        "INSERT INTO quote_request_activity (quote_request_id,actor_id,activity_type,to_status,note) VALUES ($1,$2,'QUOTE_SENT','DEVIS_ENVOYE',$3)",
        [rows[0].quote_request_id, actorId, `Devis ${rows[0].quote_number} marqué comme transmis au client.`]
      );
      await client.query('COMMIT');
      await this.bestEffortNotification('QUOTE_SENT_NOTIFICATION_FAILED', async () => {
        const details = await this.db.query(
          `SELECT qr.reference,qr.assigned_to,c.email AS client_email,u.email AS owner_email
           FROM quote_request qr JOIN contact c ON c.id=qr.contact_id
           LEFT JOIN "user" u ON u.id=qr.assigned_to WHERE qr.id=$1`,
          [rows[0].quote_request_id]
        );
        const detail = details.rows[0];
        if (detail?.client_email) {
          await this.notifications.enqueueEmail(
            String(detail.client_email), 'QUOTE_SENT', 'Votre devis GTV Media Sales est disponible',
            `Le devis ${rows[0].quote_number} relatif à votre demande ${detail.reference} vous a été transmis. Connectez-vous à votre espace annonceur pour le consulter.`,
            `quote-sent-client:${id}`
          );
        }
        if (detail?.assigned_to) {
          await this.notifications.notifyUser(
            String(detail.assigned_to), 'QUOTE_SENT', 'Devis transmis au client',
            `Le devis ${rows[0].quote_number} a été marqué comme transmis.`,
            detail.owner_email, `quote-sent-commercial:${id}`
          );
        }
      });
      return { id, status: 'SENT' };
    } catch (e) { await client.query('ROLLBACK'); throw e; }
    finally { client.release(); }
  }

  async decideQuote(token: string, quoteId: string, decision: 'ACCEPTED' | 'REFUSED', reason: string | null) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const client = await this.db.connect();
    let committed = false;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        `SELECT q.quote_request_id, q.status, q.quote_number, qr.reference
         FROM tracking_token t JOIN quote_request qr ON qr.id=t.subject_id
         JOIN quote q ON q.quote_request_id=qr.id
         WHERE t.token_hash=$1 AND t.subject_type='quote_request' AND t.revoked_at IS NULL
           AND t.expires_at>NOW() AND qr.deleted_at IS NULL AND q.id=$2 FOR UPDATE OF q`,
        [tokenHash, quoteId]
      );
      if (!rows[0]) throw new AppError('QUOTE_LINK_INVALID', 'Lien de décision invalide ou expiré.', 404);
      if (rows[0].status !== 'SENT') throw new AppError('QUOTE_NOT_DECIDABLE', 'Ce devis ne peut plus recevoir de décision.', 409);
      await client.query(
        'UPDATE quote SET status=$2, client_decision_at=NOW(), decision_reason=$3 WHERE id=$1',
        [quoteId, decision, reason]
      );
      const status = decision === 'ACCEPTED' ? 'ACCEPTE' : 'REFUSE';
      await client.query('UPDATE quote_request SET status=$2,last_activity_at=NOW() WHERE id=$1', [rows[0].quote_request_id, status]);
      await client.query(
        "INSERT INTO quote_request_activity (quote_request_id,activity_type,to_status,note,metadata) VALUES ($1,'CLIENT_DECISION',$2,$3,$4::jsonb)",
        [rows[0].quote_request_id, status, reason ?? `Le client a ${decision === 'ACCEPTED' ? 'accepté' : 'refusé'} le devis.`, JSON.stringify({ quoteId, decision })]
      );
      await client.query('COMMIT');
      committed = true;
      try {
        const details = await this.db.query(
          `SELECT qr.assigned_to,u.email AS owner_email
           FROM quote_request qr LEFT JOIN "user" u ON u.id=qr.assigned_to
           WHERE qr.id=$1`,
          [rows[0].quote_request_id]
        );
        const title = decision === 'ACCEPTED' ? 'Devis accepté par le client' : 'Devis refusé par le client';
        const body = `Le client a ${decision === 'ACCEPTED' ? 'accepté' : 'refusé'} le devis ${rows[0].quote_number} (demande ${rows[0].reference}).`;
        if (details.rows[0]?.assigned_to) {
          await this.notifications.notifyUser(
            String(details.rows[0].assigned_to), 'CLIENT_QUOTE_DECISION', title, body,
            details.rows[0].owner_email, `quote-decision:${quoteId}`
          );
        } else {
          await this.notifications.notifyActiveCommercialTeam('CLIENT_QUOTE_DECISION', title, body, `quote-decision:${quoteId}`);
        }
      } catch (notificationError) {
        console.error('[QUOTE_DECISION_NOTIFICATION_FAILED]', notificationError);
      }
      return { reference: String(rows[0].reference), quoteId, status: decision };
    } catch (e) { if (!committed) await client.query('ROLLBACK').catch(() => undefined); throw e; }
    finally { client.release(); }
  }

  async listTargets(monthStart: string, ownerId?: string) {
    const { rows } = await this.db.query(
      `WITH wins AS (
         SELECT assigned_to AS user_id, COUNT(*)::integer AS won_count,
                COALESCE(SUM(total_ht),0)::numeric AS won_amount_ht
         FROM (
           SELECT DISTINCT ON (qr.id) qr.id, qr.assigned_to, q.total_ht
           FROM quote_request qr JOIN quote q ON q.quote_request_id = qr.id
           WHERE q.status = 'ACCEPTED'
             AND q.client_decision_at >= $1::date
             AND q.client_decision_at < ($1::date + INTERVAL '1 month')
           ORDER BY qr.id, q.version DESC
         ) accepted
         WHERE assigned_to IS NOT NULL
         GROUP BY assigned_to
       )
       SELECT u.id, u.name, t.target_won_count, t.target_amount_ht,
              COALESCE(w.won_count,0) AS won_count,
              COALESCE(w.won_amount_ht,0) AS won_amount_ht
       FROM "user" u
       LEFT JOIN commercial_monthly_target t ON t.user_id = u.id AND t.month_start = $1::date
       LEFT JOIN wins w ON w.user_id = u.id
       WHERE u.is_active = TRUE AND u.role = 'COMMERCIAL'
         AND ($2::uuid IS NULL OR u.id = $2)
       ORDER BY u.name`,
      [monthStart, ownerId ?? null]
    );
    return rows.map((row) => ({
      userId: String(row.id), name: String(row.name),
      targetWonCount: Number(row.target_won_count ?? 0),
      targetAmountHT: Number(row.target_amount_ht ?? 0),
      wonCount: Number(row.won_count ?? 0),
      wonAmountHT: Number(row.won_amount_ht ?? 0),
      monthStart,
    }));
  }

  async setTarget(userId: string, monthStart: string, targetWonCount: number, targetAmountHT: number, actorId: string) {
    const { rows } = await this.db.query(
      `INSERT INTO commercial_monthly_target
         (user_id, month_start, target_won_count, target_amount_ht, updated_by)
       SELECT id, $2::date, $3, $4, $5 FROM "user"
       WHERE id = $1 AND is_active = TRUE AND role = 'COMMERCIAL'
       ON CONFLICT (user_id, month_start) DO UPDATE
       SET target_won_count = EXCLUDED.target_won_count,
           target_amount_ht = EXCLUDED.target_amount_ht,
           updated_by = EXCLUDED.updated_by,
           updated_at = NOW()
       RETURNING user_id, month_start, target_won_count, target_amount_ht`,
      [userId, monthStart, targetWonCount, targetAmountHT, actorId]
    );
    if (!rows[0]) throw new AppError('COMMERCIAL_NOT_FOUND', 'Commercial actif introuvable.', 404);
    return {
      userId: String(rows[0].user_id), monthStart: String(rows[0].month_start).slice(0,10),
      targetWonCount: Number(rows[0].target_won_count), targetAmountHT: Number(rows[0].target_amount_ht),
    };
  }

  private async createAutomaticReminders() {
    await this.db.query(
      `WITH created AS (
         INSERT INTO quote_request_follow_up (quote_request_id,assigned_to,note,due_at,is_automatic)
         SELECT qr.id, qr.assigned_to, 'Relance automatique : aucune première réponse dans les 24 heures.',
                COALESCE(qr.sla_due_at,qr.submitted_at+INTERVAL '24 hours'),TRUE
         FROM quote_request qr WHERE qr.deleted_at IS NULL
           AND qr.submitted_at <= NOW()-INTERVAL '24 hours' AND qr.first_reply_at IS NULL
           AND qr.status NOT IN ('ACCEPTE','REFUSE','EXPIRE','CLOS')
         ON CONFLICT (quote_request_id) WHERE is_automatic=TRUE DO NOTHING
         RETURNING quote_request_id, due_at
       )
       UPDATE quote_request qr SET next_follow_up_at = created.due_at
       FROM created WHERE qr.id = created.quote_request_id`
    );
  }

  async listMessages(reference: string) {
    const { rows } = await this.db.query(
      `SELECT m.id,m.quote_request_id,m.author_type,m.body,m.created_at,m.read_at,qr.reference
       FROM message m
       JOIN quote_request qr ON qr.id=m.quote_request_id
       WHERE qr.reference=$1 AND qr.deleted_at IS NULL AND m.is_internal=FALSE
       ORDER BY m.created_at ASC LIMIT 500`,
      [reference]
    );
    return rows.map((row) => ({
      id: String(row.id),
      quoteRequestId: String(row.quote_request_id),
      authorType: String(row.author_type),
      body: String(row.body),
      createdAt: new Date(row.created_at).toISOString(),
      readAt: row.read_at ? new Date(row.read_at).toISOString() : null,
      reference: String(row.reference),
    }));
  }

  async listConversations(ownerId: string, includeAll = false) {
    const { rows } = await this.db.query(
      `SELECT qr.reference,qr.objective,qr.status,a.company_name,
              latest.body AS last_message,latest.created_at AS last_message_at,
              COALESCE(unread.message_count,0)::int AS unread_count
       FROM quote_request qr
       JOIN advertiser a ON a.id=qr.advertiser_id
       LEFT JOIN LATERAL (
         SELECT m.body,m.created_at FROM message m
         WHERE m.quote_request_id=qr.id AND m.is_internal=FALSE
         ORDER BY m.created_at DESC LIMIT 1
       ) latest ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS message_count FROM message m
         WHERE m.quote_request_id=qr.id AND m.is_internal=FALSE
           AND m.author_type='PROSPECT' AND m.read_at IS NULL
       ) unread ON TRUE
       WHERE qr.deleted_at IS NULL
         AND ($2::boolean = TRUE OR qr.assigned_to=$1 OR qr.assigned_to IS NULL)
       ORDER BY COALESCE(latest.created_at,qr.submitted_at) DESC NULLS LAST
       LIMIT 250`,
      [ownerId, includeAll]
    );
    return rows.map((row) => ({
      reference: String(row.reference),
      objective: row.objective as string | null,
      status: String(row.status),
      companyName: String(row.company_name),
      lastMessage: row.last_message as string | null,
      lastMessageAt: row.last_message_at ? new Date(row.last_message_at).toISOString() : null,
      unreadCount: Number(row.unread_count),
    }));
  }

  async canAccessConversation(reference: string, ownerId: string): Promise<boolean> {
    const { rows } = await this.db.query(
      `SELECT 1 FROM quote_request
       WHERE reference=$1 AND deleted_at IS NULL
         AND (assigned_to=$2 OR assigned_to IS NULL)
       LIMIT 1`,
      [reference,ownerId]
    );
    return rows.length > 0;
  }

  async markMessagesRead(reference: string, readerId: string) {
    const { rows } = await this.db.query(
      `UPDATE message m SET read_at=COALESCE(m.read_at,NOW())
       FROM quote_request qr
       WHERE qr.id=m.quote_request_id AND qr.reference=$1 AND qr.deleted_at IS NULL
         AND m.author_type='PROSPECT' AND m.is_internal=FALSE
       RETURNING m.id`,
      [reference]
    );
    if (rows.length) {
      await this.db.query(
        `UPDATE notification SET read_at=COALESCE(read_at,NOW())
         WHERE channel='internal' AND recipient_user_id=$1 AND event_code='CLIENT_MESSAGE'
           AND payload->>'reference'=$2`,
        [readerId,reference]
      );
    }
  }

  async addCommercialMessage(reference: string, actorId: string, body: string) {
    const { rows } = await this.db.query(
      `INSERT INTO message(quote_request_id,author_type,body,is_internal)
       SELECT qr.id,'SALES',$2,FALSE
       FROM quote_request qr
       WHERE qr.reference=$1 AND qr.deleted_at IS NULL
       RETURNING id,quote_request_id,author_type,body,created_at`,
      [reference, body]
    );
    if (!rows[0]) throw new AppError('QUOTE_REQUEST_NOT_FOUND', 'Demande introuvable.', 404);
    const details = await this.db.query(
      `SELECT c.email,a.company_name FROM quote_request qr
       JOIN contact c ON c.id=qr.contact_id
       JOIN advertiser a ON a.id=qr.advertiser_id
       WHERE qr.reference=$1 AND qr.deleted_at IS NULL`,
      [reference]
    );
    await this.db.query('UPDATE quote_request SET last_activity_at=NOW() WHERE id=$1', [rows[0].quote_request_id]);
    await this.db.query(
      `INSERT INTO quote_request_activity(quote_request_id,actor_id,activity_type,note,metadata)
       VALUES($1,$2,'NOTE','Réponse commerciale envoyée à l’annonceur',$3::jsonb)`,
      [rows[0].quote_request_id,actorId,JSON.stringify({messageId:String(rows[0].id)})]
    );
    if (details.rows[0]) {
      await this.notifications.enqueueEmail(
        String(details.rows[0].email), 'COMMERCIAL_MESSAGE',
        'Votre interlocuteur GTV Media Sales vous a répondu',
        `Gabon Télévision vous a envoyé une réponse au sujet de la demande ${reference}. Connectez-vous à votre espace annonceur pour la consulter.`,
        `commercial-message:${rows[0].id}`
      );
    }
    return {
      id: String(rows[0].id),
      quoteRequestId: String(rows[0].quote_request_id),
      authorType: String(rows[0].author_type),
      body: String(rows[0].body),
      createdAt: new Date(rows[0].created_at).toISOString(),
      readAt: null,
      reference,
    };
  }

}
