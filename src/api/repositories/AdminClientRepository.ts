import { Pool, PoolClient } from 'pg';

export interface AdminClientRow {
  id: string;
  name: string;
  sector: string | null;
  contactName: string | null;
  email: string | null;
  phone: string | null;
  isActive: boolean;
  createdAt: string;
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
              ct.full_name AS contact_name,ct.email,ct.phone
       FROM client cl
       LEFT JOIN contact ct ON ct.id=cl.portal_contact_id
       ORDER BY cl.created_at DESC,cl.name`
    );
    return rows.map(mapClient);
  }

  async create(data: AdminClientInput): Promise<AdminClientRow> {
    const connection = await this.db.connect();
    try {
      await connection.query('BEGIN');
      const identity = await this.resolvePortalIdentity(connection, data);
      const { rows } = await connection.query(
        `INSERT INTO client (name,sector,advertiser_id,portal_contact_id)
         VALUES ($1,$2,$3,$4)
         RETURNING id,name,sector,is_active,created_at`,
        [data.name,data.sector,identity.advertiserId,identity.contactId]
      );
      await connection.query('COMMIT');
      return mapClient({ ...rows[0], contact_name: identity.contactName, email: identity.email, phone: identity.phone });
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
      await connection.query('COMMIT');
      return mapClient({ ...rows[0], contact_name: identity.contactName, email: identity.email, phone: identity.phone });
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
    return rowCount === 1;
  }

  private async resolvePortalIdentity(connection: PoolClient, data: AdminClientInput) {
    await connection.query(
      'SELECT pg_advisory_xact_lock(hashtext($1))',
      [`client-portal:${data.name.toLocaleLowerCase('fr')}`]
    );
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
        `INSERT INTO advertiser(company_name,sector_code)
         VALUES($1,$2) RETURNING id`,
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
      return {
        advertiserId,
        contactId: String(contact.id),
        contactName: String(contact.full_name),
        email: String(contact.email),
        phone: contact.phone as string | null,
      };
    }

    const createdContact = await connection.query(
      `INSERT INTO contact(advertiser_id,full_name,email,phone,is_visitor_profile)
       VALUES($1,$2,$3,$4,TRUE)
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
  };
}
