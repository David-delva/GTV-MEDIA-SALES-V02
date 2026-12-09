import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { customAlphabet } from 'nanoid';
import { Pool, PoolClient } from 'pg';
import { AppError } from '../errors/AppError';

export interface VisitorBrief {
  objective: string;
  targetSegment: string | null;
  budgetHT: number | null;
  periodStart: string | null;
  periodEnd: string | null;
  sectorCode: string | null;
}

export interface VisitorContact {
  companyName: string;
  fullName: string;
  firstName: string | null;
  lastName: string | null;
  email: string;
  phone: string | null;
  city: string | null;
  consentMarketing: boolean;
  saveProfile: boolean;
}

export interface VisitorSelection {
  rateCardId: string;
  formatId: string;
  daypart: string;
  channel: string;
  quantity: number;
}

export interface VisitorSubmission {
  rateCardId: string | null;
  emailVerification?: { challengeId: string; token: string };
  brief: VisitorBrief;
  contact: VisitorContact;
  selections: VisitorSelection[];
  message: string | null;
}

export class PublicVisitorRepository {
  constructor(private readonly db: Pool) {}

  async getCatalog() {
    const activeCards = await this.db.query(
      `SELECT id, name, to_char(valid_from, 'YYYY-MM-DD') AS valid_from
       FROM rate_card
       WHERE status = 'ACTIVE'
         AND valid_from <= CURRENT_DATE
         AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)
       ORDER BY is_default DESC, valid_from DESC, created_at DESC`
    );

    if (activeCards.rows.length === 0) {
      return { rateCards: [], lines: [], segments: [] };
    }

    const [lineResult, segmentResult] = await Promise.all([
      this.db.query(
        `SELECT rcl.rate_card_id, card.name AS rate_card_name,
                rcl.format_id, f.label AS format_label, f.category,
                f.image_mime_type IS NOT NULL AS has_image,
                f.duration_sec, rcl.daypart, rcl.channel, rcl.gross_price,
                rcl.discount_max_pct, rcl.currency
         FROM rate_card_line rcl
         JOIN format f ON f.id = rcl.format_id
         JOIN rate_card card ON card.id = rcl.rate_card_id
         WHERE card.status = 'ACTIVE'
           AND card.valid_from <= CURRENT_DATE
           AND (card.valid_to IS NULL OR card.valid_to >= CURRENT_DATE)
           AND f.is_active = TRUE
         ORDER BY f.category, f.label, rcl.channel, rcl.daypart, card.name`
      ),
      this.db.query(
        `SELECT DISTINCT a.target_segment
         FROM audience_dataset a
         JOIN rate_card_line rcl
           ON rcl.format_id = a.format_id
          AND rcl.daypart = a.daypart
          AND rcl.channel = a.channel
         JOIN rate_card card ON card.id = rcl.rate_card_id
         WHERE card.status = 'ACTIVE'
           AND card.valid_from <= CURRENT_DATE
           AND (card.valid_to IS NULL OR card.valid_to >= CURRENT_DATE)
         ORDER BY a.target_segment`
      ),
    ]);

    return {
      rateCards: activeCards.rows.map((rateCard) => ({
        id: rateCard.id as string,
        name: rateCard.name as string,
        validFrom: rateCard.valid_from as string,
      })),
      lines: lineResult.rows.map((row) => ({
        rateCardId: row.rate_card_id as string,
        rateCardName: row.rate_card_name as string,
        formatId: row.format_id as string,
        formatLabel: row.format_label as string,
        category: row.category as string,
        hasImage: row.has_image as boolean,
        durationSec: row.duration_sec === null ? null : Number(row.duration_sec),
        daypart: row.daypart as string,
        channel: row.channel as string,
        grossPrice: Number(row.gross_price),
        discountMaxPct: Number(row.discount_max_pct),
        currency: row.currency as string,
      })),
      segments: segmentResult.rows.map((row) => row.target_segment as string),
    };
  }

  async scoreOptions(
    defaultRateCardId: string | null,
    targetSegment: string | null,
    selections: Array<Pick<VisitorSelection, 'rateCardId' | 'formatId' | 'daypart' | 'channel'>>
  ) {
    const { RateCardRepository } = await import('./RateCardRepository');
    const { AudienceRepository } = await import('./AudienceRepository');
    const { scoreCampaignOption } = await import('../../engine/scoringEngine');

    const rateCards = new RateCardRepository(this.db);
    const audiences = new AudienceRepository(this.db);
    const resolvedSelections = selections.flatMap((option) => {
      const rateCardId = option.rateCardId || defaultRateCardId;
      return rateCardId ? [{ ...option, rateCardId }] : [];
    });
    if (resolvedSelections.length !== selections.length) return null;
    const rateCardIds = [...new Set(resolvedSelections.map((option) => option.rateCardId))];
    const activeCards = await this.db.query(
      `SELECT id FROM rate_card
       WHERE id = ANY($1::uuid[])
         AND status = 'ACTIVE'
         AND valid_from <= CURRENT_DATE
         AND (valid_to IS NULL OR valid_to >= CURRENT_DATE)`,
      [rateCardIds]
    );
    if (activeCards.rows.length !== rateCardIds.length) return null;

    const results = await Promise.all(resolvedSelections.map(async (option) => {
      const [rateLine, audience] = await Promise.all([
        rateCards.findLine(option.rateCardId, option.formatId, option.daypart, option.channel),
        targetSegment
          ? audiences.findLatest(option.formatId, option.daypart, option.channel, targetSegment)
          : Promise.resolve(null),
      ]);
      const scoring = scoreCampaignOption({
        ...option,
        daypart: option.daypart as import('../../types').Daypart,
        targetSegment: targetSegment ?? '',
      }, rateLine, audience);
      return { option, scoring };
    }));

    results.sort((a, b) => (b.scoring.score ?? -1) - (a.scoring.score ?? -1));
    return results;
  }

  async createEmailChallenge(id: string, email: string, codeHash: string, ipHash: string): Promise<void> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const lockKeys = [`email:${email}`, `ip:${ipHash}`].sort();
      for (const key of lockKeys) {
        await client.query('SELECT pg_advisory_xact_lock(hashtext($1))', [key]);
      }
      await client.query(`DELETE FROM visitor_email_challenge WHERE created_at < NOW() - INTERVAL '7 days'`);
      const limits = await client.query(
        `SELECT
           COUNT(*) FILTER (WHERE email = $1) AS email_count,
           COUNT(*) FILTER (WHERE ip_hash = $2) AS ip_count
         FROM visitor_email_challenge
         WHERE created_at > NOW() - INTERVAL '15 minutes'`,
        [email, ipHash]
      );
      if (Number(limits.rows[0]?.email_count ?? 0) >= 5 || Number(limits.rows[0]?.ip_count ?? 0) >= 20) {
        throw new AppError('RATE_LIMITED', 'Trop de demandes de vérification. Réessayez dans quelques minutes.', 429);
      }
      await client.query(
        `INSERT INTO visitor_email_challenge (id, email, code_hash, ip_hash, expires_at)
         VALUES ($1, $2, $3, $4, NOW() + INTERVAL '10 minutes')`,
        [id, email, codeHash, ipHash]
      );
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async invalidateEmailChallenge(id: string): Promise<void> {
    await this.db.query(
      `UPDATE visitor_email_challenge
       SET consumed_at = NOW()
       WHERE id = $1 AND consumed_at IS NULL`,
      [id]
    );
  }

  async verifyEmailChallenge(
    id: string,
    codeHash: string,
    verificationTokenHash: string
  ): Promise<{
    email: string;
    isExisting: boolean;
    profile: { fullName: string; companyName: string; phone: string | null; city: string | null } | null;
  } | null> {
    const client = await this.db.connect();
    try {
      await client.query('BEGIN');
      const challenge = await client.query(
        `SELECT email, code_hash, attempts, verified_at, consumed_at
         FROM visitor_email_challenge
         WHERE id = $1 AND expires_at > NOW()
         FOR UPDATE`,
        [id]
      );
      const row = challenge.rows[0];
      if (!row || row.consumed_at || row.verified_at || Number(row.attempts) >= 5) {
        await client.query('COMMIT');
        return null;
      }

      const storedHash = Buffer.from(String(row.code_hash), 'hex');
      const suppliedHash = Buffer.from(codeHash, 'hex');
      const valid = storedHash.length === suppliedHash.length && timingSafeEqual(storedHash, suppliedHash);
      if (!valid) {
        await client.query(
          'UPDATE visitor_email_challenge SET attempts = attempts + 1 WHERE id = $1',
          [id]
        );
        await client.query('COMMIT');
        return null;
      }

      await client.query(
        `UPDATE visitor_email_challenge
         SET verified_at = NOW(), verified_token_hash = $2,
             expires_at = NOW() + INTERVAL '1 hour'
         WHERE id = $1`,
        [id, verificationTokenHash]
      );

      const existing = await client.query(
        `SELECT c.full_name, c.phone, a.company_name, a.city
         FROM contact c
         JOIN advertiser a ON a.id = c.advertiser_id
         WHERE lower(c.email) = $1
           AND c.is_visitor_profile = TRUE
           AND c.deleted_at IS NULL
           AND a.deleted_at IS NULL
         ORDER BY c.created_at DESC
         LIMIT 1`,
        [row.email]
      );
      await client.query('COMMIT');
      const profile = existing.rows[0]
        ? {
            fullName: existing.rows[0].full_name as string,
            companyName: existing.rows[0].company_name as string,
            phone: existing.rows[0].phone as string | null,
            city: existing.rows[0].city as string | null,
          }
        : null;
      return {
        email: row.email as string,
        isExisting: Boolean(profile),
        profile,
      };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async submit(submission: VisitorSubmission, authenticatedClientEmail?: string): Promise<{ reference: string; token: string }> {
    const client = await this.db.connect();
    const rawToken = randomBytes(32).toString('base64url');
    const tokenHash = createHash('sha256').update(rawToken).digest('hex');
    const reference = `GTV-${new Date().getFullYear()}-${customAlphabet('ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789', 8)()}`;

    try {
      await client.query('BEGIN');

      const snapshotLines = [];
      for (const selection of submission.selections) {
        const rateCardId = selection.rateCardId || submission.rateCardId;
        if (!rateCardId) {
          throw new Error('La grille tarifaire active a changé. Rechargez les offres.');
        }
        const { rows } = await client.query(
          `SELECT rcl.gross_price, rcl.discount_max_pct, rcl.currency, f.label AS format_label,
                  card.name AS rate_card_name
           FROM rate_card_line rcl
           JOIN format f ON f.id = rcl.format_id
           JOIN rate_card card ON card.id = rcl.rate_card_id
           WHERE rcl.rate_card_id = $1
             AND rcl.format_id = $2
             AND rcl.daypart = $3
             AND rcl.channel = $4
             AND card.status = 'ACTIVE'
             AND card.valid_from <= CURRENT_DATE
             AND (card.valid_to IS NULL OR card.valid_to >= CURRENT_DATE)
             AND f.is_active = TRUE
           FOR SHARE OF rcl, card`,
          [rateCardId, selection.formatId, selection.daypart, selection.channel]
        );
        if (!rows[0]) {
          throw new Error('Une offre sélectionnée n’est plus disponible. Rechargez les offres.');
        }

        const unitPrice = Number(rows[0].gross_price);
        const grossTotal = Math.round(unitPrice * 100) * selection.quantity / 100;
        snapshotLines.push({
          ...selection,
          rateCardId,
          rateCardName: rows[0].rate_card_name as string,
          formatLabel: rows[0].format_label as string,
          grossPriceUnit: unitPrice,
          discountMaxPct: Number(rows[0].discount_max_pct),
          currency: rows[0].currency as string,
          grossTotal,
        });
      }

      const selectedRateCardIds = [...new Set(snapshotLines.map((line) => line.rateCardId as string))];
      const activeRateCardId = selectedRateCardIds.length === 1 ? selectedRateCardIds[0] : null;
      const portalEmail = authenticatedClientEmail?.trim().toLowerCase() || null;
      if (!portalEmail) {
        if (!submission.emailVerification) {
          throw new AppError('EMAIL_VERIFICATION_REQUIRED', 'Vérifiez votre adresse e-mail avant de transmettre le devis.', 400);
        }
        const tokenHashForVerification = createHash('sha256')
          .update(submission.emailVerification.token)
          .digest('hex');
        const verifiedChallenge = await client.query(
          `SELECT id
           FROM visitor_email_challenge
           WHERE id = $1
             AND email = $2
             AND verified_token_hash = $3
             AND verified_at IS NOT NULL
             AND consumed_at IS NULL
             AND expires_at > NOW()
           FOR UPDATE`,
          [submission.emailVerification.challengeId, submission.contact.email.toLowerCase(), tokenHashForVerification]
        );
        if (!verifiedChallenge.rows[0]) {
          throw new AppError('EMAIL_VERIFICATION_REQUIRED', 'Vérifiez votre adresse e-mail avant de transmettre le devis.', 400);
        }
      }

      await client.query(
        'SELECT pg_advisory_xact_lock(hashtext($1))',
        [`visitor-profile:${portalEmail ?? submission.contact.email.toLowerCase()}`]
      );
      const existingContact = portalEmail
        ? await client.query(
          `SELECT c.id AS contact_id, c.advertiser_id, a.company_name, c.full_name,
                  c.email, c.phone, a.city
           FROM contact c
           JOIN advertiser a ON a.id = c.advertiser_id
           WHERE lower(c.email) = $1
             AND c.deleted_at IS NULL
             AND a.deleted_at IS NULL
           ORDER BY c.is_visitor_profile ASC, c.created_at ASC
           LIMIT 1
           FOR SHARE OF c, a`,
          [portalEmail]
        )
        : await client.query(
          `SELECT c.id AS contact_id, c.advertiser_id, a.company_name, c.full_name,
                  c.email, c.phone, a.city
           FROM contact c
           JOIN advertiser a ON a.id = c.advertiser_id
           WHERE lower(c.email) = $1
             AND c.deleted_at IS NULL
             AND a.deleted_at IS NULL
           ORDER BY c.is_visitor_profile ASC, c.created_at DESC
           LIMIT 1
           FOR SHARE OF c, a`,
          [submission.contact.email.toLowerCase()]
        );

      if (portalEmail && !existingContact.rows[0]) {
        throw new AppError('CLIENT_PORTAL_CONTACT_NOT_FOUND', 'Le contact de votre espace client est introuvable.', 404);
      }

      let advertiserId: string;
      let contactId: string;
      if (existingContact.rows[0]) {
        advertiserId = existingContact.rows[0].advertiser_id as string;
        contactId = existingContact.rows[0].contact_id as string;
      } else {
        const firstName = submission.contact.firstName?.trim() ?? '';
        const lastName = submission.contact.lastName?.trim() ?? '';
        const phone = submission.contact.phone?.trim() ?? '';
        const phoneDigits = phone.replace(/\D/g, '');
        if (!firstName || !lastName || !phone ||
            !/^[+0-9().\s-]{7,30}$/.test(phone) ||
            phoneDigits.length < 7 || phoneDigits.length > 15) {
          throw new AppError('VISITOR_PROFILE_VALIDATION', 'Le nom, le prénom et un numéro de téléphone valide sont obligatoires pour un nouveau profil.', 400);
        }
        const advertiser = await client.query(
          `INSERT INTO advertiser (company_name, sector_code, city)
           VALUES ($1, $2, $3) RETURNING id`,
          [submission.contact.companyName || 'Particulier', submission.brief.sectorCode, submission.contact.city]
        );
        advertiserId = advertiser.rows[0].id as string;
        const contact = await client.query(
          `INSERT INTO contact
             (advertiser_id, full_name, email, phone, consent_marketing, is_visitor_profile)
           VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
          [
            advertiserId,
            `${firstName} ${lastName}`,
            submission.contact.email,
            submission.contact.phone,
            submission.contact.consentMarketing,
            submission.contact.saveProfile,
          ]
        );
        contactId = contact.rows[0].id as string;
      }

      if (!portalEmail && submission.emailVerification) {
        await client.query(
          `UPDATE visitor_email_challenge SET consumed_at = NOW() WHERE id = $1`,
          [submission.emailVerification.challengeId]
        );
      }

      const briefJson = JSON.stringify(submission.brief);
      const planJson = JSON.stringify(snapshotLines);
      const request = await client.query(
        `INSERT INTO quote_request
           (reference, project_id, advertiser_id, contact_id, objective, message,
            campaign_brief, plan_snapshot, rate_card_id, status, submitted_at, sla_due_at, last_activity_at)
         VALUES ($1, NULL, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8, 'SOUMISE', NOW(), NOW() + INTERVAL '24 hours', NOW())
         RETURNING id`,
        [
          reference,
          advertiserId,
          contactId,
          submission.brief.objective,
          submission.message,
          briefJson,
          planJson,
          activeRateCardId,
        ]
      );

      await client.query(
        `INSERT INTO tracking_token (token_hash, subject_type, subject_id, expires_at)
         VALUES ($1, 'quote_request', $2, NOW() + INTERVAL '30 days')`,
        [tokenHash, request.rows[0].id]
      );

      await client.query('COMMIT');
      return { reference, token: rawToken };
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async track(token: string) {
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const { rows } = await this.db.query(
      `UPDATE tracking_token t
       SET last_used_at = NOW(), use_count = use_count + 1
       FROM quote_request qr
       WHERE t.token_hash = $1
         AND t.subject_type = 'quote_request'
         AND t.subject_id = qr.id
         AND t.revoked_at IS NULL
         AND t.expires_at > NOW()
         AND qr.deleted_at IS NULL
       RETURNING qr.reference, qr.status, qr.submitted_at,
                 qr.campaign_brief, qr.plan_snapshot,
                 (SELECT jsonb_build_object('id', q.id, 'number', q.quote_number, 'version', q.version,
                    'status', q.status, 'totalHT', q.total_ht, 'totalTTC', q.total_ttc,
                    'currency', q.currency, 'validUntil', q.valid_until)
                  FROM quote q WHERE q.quote_request_id = qr.id ORDER BY q.version DESC LIMIT 1) AS latest_quote`,
      [tokenHash]
    );
    if (!rows[0]) return null;
    return {
      reference: rows[0].reference as string,
      status: rows[0].status as string,
      submittedAt: rows[0].submitted_at,
      brief: rows[0].campaign_brief,
      plan: rows[0].plan_snapshot,
      latestQuote: rows[0].latest_quote ?? null,
    };
  }

  async findRequests() {
    const { rows } = await this.db.query(
      `SELECT qr.reference, qr.status, qr.submitted_at, qr.objective,
              qr.campaign_brief, qr.plan_snapshot,
              a.company_name, c.full_name, c.email, c.phone
       FROM quote_request qr
       JOIN advertiser a ON a.id = qr.advertiser_id
       JOIN contact c ON c.id = qr.contact_id
       WHERE qr.deleted_at IS NULL
         AND qr.campaign_brief IS NOT NULL
       ORDER BY qr.submitted_at DESC NULLS LAST
       LIMIT 100`
    );
    return rows.map((row) => ({
      reference: row.reference as string,
      status: row.status as string,
      submittedAt: row.submitted_at,
      objective: row.objective as string | null,
      brief: row.campaign_brief,
      plan: row.plan_snapshot,
      companyName: row.company_name as string,
      fullName: row.full_name as string,
      email: row.email as string,
      phone: row.phone as string | null,
    }));
  }

  async updateRequestStatus(reference: string, status: string): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE quote_request
       SET status = $2
       WHERE reference = $1 AND deleted_at IS NULL`,
      [reference, status]
    );
    return rowCount === 1;
  }
}
