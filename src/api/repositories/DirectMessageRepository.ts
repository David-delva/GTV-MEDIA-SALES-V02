import { Pool } from 'pg';

export type DirectMessageAuthorType = 'CLIENT' | 'SALES' | 'SYSTEM';

export interface DirectMessageRow {
  id: string;
  advertiserId: string;
  authorType: DirectMessageAuthorType;
  body: string;
  createdAt: string;
  readAt: string | null;
}

export interface DirectConversationRow {
  advertiserId: string;
  companyName: string;
  contactName: string | null;
  contactEmail: string | null;
  lastMessage: string | null;
  lastMessageAt: string | null;
  unreadCount: number;
}

const mapMessage = (row: Record<string, unknown>): DirectMessageRow => ({
  id: String(row.id),
  advertiserId: String(row.advertiser_id),
  authorType: String(row.author_type) as DirectMessageAuthorType,
  body: String(row.body),
  createdAt: new Date(row.created_at as string).toISOString(),
  readAt: row.read_at ? new Date(row.read_at as string).toISOString() : null,
});

/**
 * Messagerie directe annonceur ↔ équipe commerciale.
 *
 * Elle est volontairement séparée des messages rattachés aux demandes de devis
 * (`message`) : le client peut ouvrir une conversation sans sélectionner une
 * demande, et les fils historiques restent inchangés.
 */
export class DirectMessageRepository {
  constructor(private readonly db: Pool) {}

  async findAdvertiserByEmail(email: string) {
    const { rows } = await this.db.query(
      `SELECT a.id AS advertiser_id,a.company_name,c.full_name AS contact_name,c.email AS contact_email
       FROM contact c
       JOIN advertiser a ON a.id=c.advertiser_id
       WHERE lower(c.email)=lower($1) AND c.deleted_at IS NULL
         AND a.deleted_at IS NULL AND a.archived_at IS NULL
       ORDER BY c.is_primary DESC,c.created_at ASC
       LIMIT 1`,
      [email]
    );
    if (!rows[0]) return null;
    return {
      advertiserId: String(rows[0].advertiser_id),
      companyName: String(rows[0].company_name),
      contactName: rows[0].contact_name as string | null,
      contactEmail: rows[0].contact_email as string | null,
    };
  }

  async findAdvertiser(advertiserId: string) {
    const { rows } = await this.db.query(
      `SELECT a.id AS advertiser_id,a.company_name,ct.full_name AS contact_name,ct.email AS contact_email
       FROM advertiser a
       LEFT JOIN LATERAL (
         SELECT c.full_name,c.email
         FROM contact c
         WHERE c.advertiser_id=a.id AND c.deleted_at IS NULL
         ORDER BY c.is_primary DESC,c.created_at ASC
         LIMIT 1
       ) ct ON TRUE
       WHERE a.id=$1 AND a.deleted_at IS NULL AND a.archived_at IS NULL
       LIMIT 1`,
      [advertiserId]
    );
    if (!rows[0]) return null;
    return {
      advertiserId: String(rows[0].advertiser_id),
      companyName: String(rows[0].company_name),
      contactName: rows[0].contact_name as string | null,
      contactEmail: rows[0].contact_email as string | null,
    };
  }

  async listMessages(advertiserId: string): Promise<DirectMessageRow[]> {
    // On borne aux 500 derniers messages puis on rétablit l’ordre
    // chronologique pour l’affichage de la conversation.
    const { rows } = await this.db.query(
      `SELECT id,advertiser_id,author_type,body,created_at,read_at
       FROM (
         SELECT id,advertiser_id,author_type,body,created_at,read_at
         FROM client_direct_message
         WHERE advertiser_id=$1
         ORDER BY created_at DESC
         LIMIT 500
       ) recent
       ORDER BY created_at ASC`,
      [advertiserId]
    );
    return rows.map(mapMessage);
  }

  async listConversations(limit = 250): Promise<DirectConversationRow[]> {
    const { rows } = await this.db.query(
      `SELECT a.id AS advertiser_id,a.company_name,
              ct.full_name AS contact_name,ct.email AS contact_email,
              latest.body AS last_message,latest.created_at AS last_message_at,
              COALESCE(unread.message_count,0)::int AS unread_count
       FROM advertiser a
       LEFT JOIN LATERAL (
         SELECT c.full_name,c.email
         FROM contact c
         WHERE c.advertiser_id=a.id AND c.deleted_at IS NULL
         ORDER BY c.is_primary DESC,c.created_at ASC
         LIMIT 1
       ) ct ON TRUE
       LEFT JOIN LATERAL (
         SELECT m.body,m.created_at
         FROM client_direct_message m
         WHERE m.advertiser_id=a.id
         ORDER BY m.created_at DESC
         LIMIT 1
       ) latest ON TRUE
       LEFT JOIN LATERAL (
         SELECT COUNT(*) AS message_count
         FROM client_direct_message m
         WHERE m.advertiser_id=a.id AND m.author_type='CLIENT' AND m.read_at IS NULL
       ) unread ON TRUE
       WHERE a.deleted_at IS NULL AND a.archived_at IS NULL
       ORDER BY COALESCE(latest.created_at,a.created_at) DESC
       LIMIT $1`,
      [limit]
    );
    return rows.map((row) => ({
      advertiserId: String(row.advertiser_id),
      companyName: String(row.company_name),
      contactName: row.contact_name as string | null,
      contactEmail: row.contact_email as string | null,
      lastMessage: row.last_message as string | null,
      lastMessageAt: row.last_message_at ? new Date(row.last_message_at as string).toISOString() : null,
      unreadCount: Number(row.unread_count),
    }));
  }

  async addMessage(
    advertiserId: string,
    authorType: DirectMessageAuthorType,
    authorId: string | null,
    body: string
  ): Promise<DirectMessageRow | null> {
    const { rows } = await this.db.query(
      `INSERT INTO client_direct_message(advertiser_id,author_type,author_id,body)
       SELECT a.id,$2,$3,$4
       FROM advertiser a
       WHERE a.id=$1 AND a.deleted_at IS NULL AND a.archived_at IS NULL
       RETURNING id,advertiser_id,author_type,body,created_at,read_at`,
      [advertiserId, authorType, authorId, body]
    );
    return rows[0] ? mapMessage(rows[0]) : null;
  }

  async markClientMessagesRead(advertiserId: string): Promise<number> {
    const { rowCount } = await this.db.query(
      `UPDATE client_direct_message SET read_at=COALESCE(read_at,NOW())
       WHERE advertiser_id=$1 AND author_type='CLIENT' AND read_at IS NULL`,
      [advertiserId]
    );
    return rowCount ?? 0;
  }

  async markSalesMessagesRead(advertiserId: string): Promise<number> {
    const { rowCount } = await this.db.query(
      `UPDATE client_direct_message SET read_at=COALESCE(read_at,NOW())
       WHERE advertiser_id=$1 AND author_type='SALES' AND read_at IS NULL`,
      [advertiserId]
    );
    return rowCount ?? 0;
  }

  async markClientMessageNotificationsRead(userId: string, advertiserId: string): Promise<void> {
    await this.db.query(
      `UPDATE notification SET read_at=COALESCE(read_at,NOW())
       WHERE channel='internal' AND recipient_user_id=$1
         AND event_code='DIRECT_CLIENT_MESSAGE' AND payload->>'reference'=$2`,
      [userId, advertiserId]
    );
  }

  async findAssignedCommercial(advertiserId: string): Promise<{
    userId: string;
    email: string;
    reference: string;
  } | null> {
    const { rows } = await this.db.query(
      `SELECT qr.assigned_to,u.email,qr.reference
       FROM quote_request qr
       JOIN "user" u ON u.id=qr.assigned_to
       WHERE qr.advertiser_id=$1 AND qr.deleted_at IS NULL
         AND qr.assigned_to IS NOT NULL AND u.is_active=TRUE AND u.role='COMMERCIAL'
       ORDER BY qr.submitted_at DESC NULLS LAST,qr.created_at DESC
       LIMIT 1`,
      [advertiserId]
    );
    if (!rows[0]) return null;
    return {
      userId: String(rows[0].assigned_to),
      email: String(rows[0].email),
      reference: String(rows[0].reference),
    };
  }
}
