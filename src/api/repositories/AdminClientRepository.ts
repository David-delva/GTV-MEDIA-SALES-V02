import { Pool, PoolClient } from 'pg';
import { AppError } from '../errors/AppError';

export interface AdminClientRow {
  id: string;
  name: string;
  sector: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
  portalPasswordConfigured: boolean;
  portalLastLoginAt: string | null;
  portalInvitationPending: boolean;
}

export interface AdminClientInput {
  name: string;
  sector: string | null;
  contactName: string;
  email: string;
  phone: string | null;
}

export class AdminClientRepository {
  constructor(private readonly db: Pool) {}

  async findAll(): Promise<AdminClientRow[]> {
    const { rows } = await this.db.query(
      `SELECT cl.id,cl.name,cl.sector,cl.is_active,cl.created_at,
              ct.full_name AS contact_name,ct.email,ct.phone,
              EXISTS(
                SELECT 1 FROM client_portal_credential p
                WHERE lower(p.email)=lower(ct.email)
              ) AS portal_password,
              (
                SELECT MAX(COALESCE(s.last_used_at,s.created_at)) FROM client_portal_session s
                WHERE lower(s.email)=lower(ct.email) AND s.revoked_at IS NULL
              ) AS portal_last_login_at,
              EXISTS(
                SELECT 1 FROM client_portal_invitation i
                WHERE lower(i.email)=lower(ct.email)
                  AND i.consumed_at IS NULL AND i.expires_at>NOW()
              ) AS portal_invitation_pending
       FROM client cl
       LEFT JOIN contact ct ON ct.id=cl.portal_contact_id
       ORDER BY cl.created_at DESC,cl.name`
    );
    return rows.map(mapClient);
  }

  async findById(id: string): Promise<AdminClientRow | null> {
    const { rows } = await this.db.query(
      `SELECT cl.id,cl.name,cl.sector,cl.is_active,cl.created_at,
              ct.full_name AS contact_name,ct.email,ct.phone,
              EXISTS(
                SELECT 1 FROM client_portal_credential p
                WHERE lower(p.email)=lower(ct.email)
              ) AS portal_password,
              (
                SELECT MAX(COALESCE(s.last_used_at,s.created_at)) FROM client_portal_session s
                WHERE lower(s.email)=lower(ct.email) AND s.revoked_at IS NULL
              ) AS portal_last_login_at,
              EXISTS(
                SELECT 1 FROM client_portal_invitation i
                WHERE lower(i.email)=lower(ct.email)
                  AND i.consumed_at IS NULL AND i.expires_at>NOW()
              ) AS portal_invitation_pending
       FROM client cl
       LEFT JOIN contact ct ON ct.id=cl.portal_contact_id
       WHERE cl.id=$1
       LIMIT 1`,
      [id]
    );
    return rows[0] ? mapClient(rows[0]) : null;
  }

  async create(data: AdminClientInput): Promise<AdminClientRow> {
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const identity = await this.resolvePortalIdentity(connection, data);
      const existing = await connection.query(
        `SELECT id FROM client WHERE advertiser_id=$1 AND portal_contact_id=$2 LIMIT 1`,
        [identity.advertiserId, identity.contactId]
      );
      let row: Record<string, unknown>;
      if (existing.rows[0]) {
        const updated = await connection.query(
          `UPDATE client SET name=$2,sector=$3,is_active=TRUE
           WHERE id=$1
           RETURNING id,name,sector,is_active,created_at`,
          [existing.rows[0].id, data.name, data.sector]
        );
        row = updated.rows[0];
      } else {
        const inserted = await connection.query(
          `INSERT INTO client (name,sector,advertiser_id,portal_contact_id)
           VALUES ($1,$2,$3,$4)
           RETURNING id,name,sector,is_active,created_at`,
          [data.name, data.sector, identity.advertiserId, identity.contactId]
        );
        row = inserted.rows[0];
      }
      await connection.query('COMMIT');
      const created = await this.findById(String(row.id));
      if (!created) {
        throw new AppError('CLIENT_CREATED_NOT_FOUND', 'Le client vient d’être créé mais reste introuvable.', 500);
      }
      return created;
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  }

  async update(id: string, data: AdminClientInput): Promise<AdminClientRow | null> {
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const identity = await this.resolvePortalIdentity(connection, data);
      const { rows } = await connection.query(
        `UPDATE client
         SET name=$2,sector=$3,advertiser_id=$4,portal_contact_id=$5
         WHERE id=$1
         RETURNING id,name,sector,is_active,created_at`,
        [id,data.name,data.sector,identity.advertiserId,identity.contactId]
      );
      if (!rows[0]) {
        await connection.query('ROLLBACK');
        return null;
      }
      await connection.query(
        `UPDATE advertiser
         SET company_name=$2,sector_code=$3,
             code=COALESCE(code,'CLI-' || LPAD(nextval('sales_client_code_seq')::text,6,'0'))
         WHERE id=$1 AND deleted_at IS NULL`,
        [identity.advertiserId, data.name, data.sector]
      );
      await connection.query(
        `UPDATE contact SET is_primary = (id = $2)
         WHERE advertiser_id=$1 AND deleted_at IS NULL AND (is_primary = TRUE OR id = $2)`,
        [identity.advertiserId, identity.contactId]
      );
      await connection.query('COMMIT');
      return this.findById(id);
    } catch (error) {
      await connection.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      connection.release();
    }
  }

  async setActive(id: string, isActive: boolean): Promise<boolean> {
    const { rowCount } = await this.db.query(
      `UPDATE client SET is_active = $2 WHERE id = $1`,
      [id, isActive]
    );
    if (rowCount === 1 && !isActive) {
      await this.db.query(
        `UPDATE client_portal_session SET revoked_at=NOW()
         WHERE revoked_at IS NULL
           AND lower(email) IN (
             SELECT lower(c.email)
             FROM client cl
             JOIN contact c ON c.id=cl.portal_contact_id
             WHERE cl.id=$1 AND c.email IS NOT NULL
           )`,
        [id]
      );
    }
    if (rowCount === 1) {
      await this.db.query(
        `UPDATE advertiser a
         SET archived_at = CASE WHEN $2 THEN NULL ELSE COALESCE(a.archived_at, NOW()) END
         FROM client cl
         WHERE cl.id = $1 AND a.id = cl.advertiser_id AND a.deleted_at IS NULL`,
        [id, isActive]
      );
    }
    return rowCount === 1;
  }

  private async resolvePortalIdentity(connection: PoolClient, data: AdminClientInput) {
    await connection.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`client-portal:${data.email.toLocaleLowerCase('fr')}`]
    );

    // Une même adresse e-mail peut déjà exister via une demande publique.
    // On réutilise alors son annonceur et son contact afin que les devis
    // déposés depuis la page publique apparaissent immédiatement dans
    // l’espace client et dans le pipeline commercial.
    const existingContact = await connection.query(
      `SELECT c.id,c.advertiser_id,c.full_name,c.email,c.phone,a.company_name
       FROM contact c
       JOIN advertiser a ON a.id=c.advertiser_id
       WHERE lower(c.email)=lower($1)
         AND c.deleted_at IS NULL AND a.deleted_at IS NULL
       ORDER BY c.is_visitor_profile ASC, c.created_at ASC
       LIMIT 1
       FOR UPDATE OF c,a`,
      [data.email]
    );
    if (existingContact.rows[0]) {
      const contact = existingContact.rows[0];
      const updated = await connection.query(
        `UPDATE contact
         SET full_name=$2,phone=COALESCE($3,phone),is_visitor_profile=FALSE
         WHERE id=$1
         RETURNING id,full_name,email,phone`,
        [contact.id, data.contactName, data.phone]
      );
      if (!contact.company_name || /^(particulier|)$/i.test(String(contact.company_name).trim())) {
        await connection.query(
          `UPDATE advertiser SET company_name=$2,sector_code=COALESCE($3,sector_code) WHERE id=$1`,
          [contact.advertiser_id, data.name, data.sector]
        );
      }
      await connection.query(
        `UPDATE contact SET is_primary=TRUE
         WHERE id=$1 AND is_primary=FALSE
           AND NOT EXISTS(SELECT 1 FROM contact p WHERE p.advertiser_id=$2 AND p.is_primary=TRUE AND p.deleted_at IS NULL)`,
        [contact.id, contact.advertiser_id]
      );
      return {
        advertiserId: String(contact.advertiser_id),
        contactId: String(contact.id),
        contactName: String(updated.rows[0]?.full_name ?? contact.full_name),
        email: String(updated.rows[0]?.email ?? contact.email),
        phone: (updated.rows[0]?.phone ?? contact.phone) as string | null,
      };
    }

    const advertiserResult = await connection.query(
      `SELECT id FROM advertiser
       WHERE lower(company_name)=lower($1) AND deleted_at IS NULL
       ORDER BY created_at LIMIT 1 FOR UPDATE`,
      [data.name]
    );
    let advertiserId: string;
    if (advertiserResult.rows[0]) {
      advertiserId = String(advertiserResult.rows[0].id);
    } else {
      const createdAdvertiser = await connection.query(
        `INSERT INTO advertiser(company_name,sector_code,code)
         VALUES($1,$2,'CLI-' || LPAD(nextval('sales_client_code_seq')::text,6,'0')) RETURNING id`,
        [data.name,data.sector]
      );
      advertiserId = String(createdAdvertiser.rows[0].id);
    }

    const contactResult = await connection.query(
      `SELECT id,full_name,email,phone FROM contact
       WHERE advertiser_id=$1 AND lower(email)=lower($2) AND deleted_at IS NULL
       ORDER BY created_at LIMIT 1 FOR UPDATE`,
      [advertiserId,data.email]
    );
    if (contactResult.rows[0]) {
      const contact = contactResult.rows[0];
      await connection.query(
        `UPDATE contact SET is_primary=TRUE
         WHERE id=$1 AND is_primary=FALSE
           AND NOT EXISTS(SELECT 1 FROM contact p WHERE p.advertiser_id=$2 AND p.is_primary=TRUE AND p.deleted_at IS NULL)`,
        [contact.id, advertiserId]
      );
      return {
        advertiserId,
        contactId: String(contact.id),
        contactName: String(contact.full_name),
        email: String(contact.email),
        phone: contact.phone as string | null,
      };
    }

    const createdContact = await connection.query(
      `INSERT INTO contact(advertiser_id,full_name,email,phone,is_visitor_profile,is_primary)
       VALUES($1,$2,$3,$4,FALSE,NOT EXISTS(SELECT 1 FROM contact WHERE advertiser_id=$1 AND is_primary=TRUE AND deleted_at IS NULL))
       RETURNING id,full_name,email,phone`,
      [advertiserId,data.contactName,data.email,data.phone]
    );
    const contact = createdContact.rows[0];
    return {
      advertiserId,
      contactId: String(contact.id),
      contactName: String(contact.full_name),
      email: String(contact.email),
      phone: contact.phone as string | null,
    };
  }
}

function mapClient(row: Record<string, unknown>): AdminClientRow {
  return {
    id: row.id as string,
    name: row.name as string,
    sector: row.sector as string | null,
    contactName: row.contact_name as string | null,
    email: row.email as string | null,
    phone: row.phone as string | null,
    isActive: row.is_active as boolean,
    createdAt: String(row.created_at),
    portalPasswordConfigured: Boolean(row.portal_password),
    portalLastLoginAt: row.portal_last_login_at ? String(row.portal_last_login_at) : null,
    portalInvitationPending: Boolean(row.portal_invitation_pending),
  };
}
