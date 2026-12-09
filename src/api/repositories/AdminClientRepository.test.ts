import { Pool, PoolClient } from 'pg';
import { AdminClientRepository } from './AdminClientRepository';

function poolRow(overrides: Record<string, unknown> = {}) {
  return {
    id: '10000000-0000-4000-8000-000000000003',
    name: 'Gabon Telecom',
    sector: 'Télécommunications',
    is_active: true,
    created_at: '2026-01-01T00:00:00.000Z',
    contact_name: 'Aïcha Nguema',
    email: 'aicha@gabon-telecom.ga',
    phone: '+241 06000000',
    portal_password: false,
    portal_last_login_at: null,
    portal_invitation_pending: false,
    ...overrides,
  };
}

describe('AdminClientRepository', () => {
  test('creates an advertiser contact and links the client for portal access in one transaction', async () => {
    const advertiserId = '10000000-0000-4000-8000-000000000001';
    const contactId = '10000000-0000-4000-8000-000000000002';
    const query = jest.fn(async (sql: string, values: unknown[] = []) => {
      if (sql.includes('FROM contact c') && sql.includes('lower(c.email)')) return { rows: [] };
      if (sql.includes('SELECT id FROM advertiser')) return { rows: [] };
      if (sql.includes('INSERT INTO advertiser')) return { rows: [{ id: advertiserId }] };
      if (sql.includes('SELECT id,full_name,email,phone FROM contact')) return { rows: [] };
      if (sql.includes('INSERT INTO contact')) {
        return { rows: [{ id: contactId, full_name: values[1], email: values[2], phone: values[3] }] };
      }
      if (sql.includes('SELECT id FROM client')) return { rows: [] };
      if (sql.includes('INSERT INTO client')) {
        return { rows: [{
          id: '10000000-0000-4000-8000-000000000003',
          name: values[0],
          sector: values[1],
          is_active: true,
          created_at: '2026-01-01T00:00:00.000Z',
        }] };
      }
      return { rows: [], rowCount: 1 };
    });
    const connection = { query, release: jest.fn() } as unknown as PoolClient;
    const poolQuery = jest.fn().mockResolvedValue({ rows: [poolRow()] });
    const repository = new AdminClientRepository({
      connect: jest.fn().mockResolvedValue(connection),
      query: poolQuery,
    } as unknown as Pool);

    const created = await repository.create({
      name: 'Gabon Telecom',
      sector: 'Télécommunications',
      contactName: 'Aïcha Nguema',
      email: 'aicha@gabon-telecom.ga',
      phone: '+241 06000000',
    });

    expect(created.email).toBe('aicha@gabon-telecom.ga');
    expect(created.contactName).toBe('Aïcha Nguema');
    expect(created.portalPasswordConfigured).toBe(false);
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO client'),
      ['Gabon Telecom', 'Télécommunications', advertiserId, contactId]
    );
    expect(query).toHaveBeenCalledWith('COMMIT');
    expect(connection.release).toHaveBeenCalledTimes(1);
  });

  test('reuses an existing visitor contact instead of creating a duplicate advertiser', async () => {
    const advertiserId = '10000000-0000-4000-8000-000000000010';
    const contactId = '10000000-0000-4000-8000-000000000011';
    const clientId = '10000000-0000-4000-8000-000000000012';
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('FROM contact c') && sql.includes('lower(c.email)')) {
        return { rows: [{
          id: contactId,
          advertiser_id: advertiserId,
          full_name: 'Ancien Visiteur',
          email: 'visiteur@example.invalid',
          phone: '+241 06000000',
          company_name: 'Particulier',
        }] };
      }
      if (sql.includes('UPDATE contact')) {
        return { rows: [{ id: contactId, full_name: 'Aïcha Nguema', email: 'visiteur@example.invalid', phone: '+241 06000000' }] };
      }
      if (sql.includes('UPDATE advertiser')) return { rows: [], rowCount: 1 };
      if (sql.includes('SELECT id FROM client')) return { rows: [] };
      if (sql.includes('INSERT INTO client')) {
        return { rows: [{
          id: clientId, name: 'Gabon Telecom', sector: 'Télécommunications',
          is_active: true, created_at: '2026-01-01T00:00:00.000Z',
        }] };
      }
      return { rows: [], rowCount: 1 };
    });
    const connection = { query, release: jest.fn() } as unknown as PoolClient;
    const poolQuery = jest.fn().mockResolvedValue({ rows: [poolRow({
      id: clientId,
      contact_name: 'Aïcha Nguema',
      email: 'visiteur@example.invalid',
    })] });
    const repository = new AdminClientRepository({
      connect: jest.fn().mockResolvedValue(connection),
      query: poolQuery,
    } as unknown as Pool);

    const created = await repository.create({
      name: 'Gabon Telecom',
      sector: 'Télécommunications',
      contactName: 'Aïcha Nguema',
      email: 'visiteur@example.invalid',
      phone: '+241 06000000',
    });

    expect(created.id).toBe(clientId);
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO advertiser'), expect.anything());
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO contact'), expect.anything());
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('is_visitor_profile=FALSE'),
      [contactId, 'Aïcha Nguema', '+241 06000000']
    );
  });

  test('revokes portal sessions when the client is deactivated', async () => {
    const query = jest.fn(async (sql: string) => {
      if (sql.includes('UPDATE client SET is_active')) return { rows: [], rowCount: 1 };
      return { rows: [] };
    });
    const repository = new AdminClientRepository({ query } as unknown as Pool);

    await repository.setActive('10000000-0000-4000-8000-000000000003', false);

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE client_portal_session SET revoked_at=NOW()'),
      ['10000000-0000-4000-8000-000000000003']
    );
    expect(String(query.mock.calls[1][0])).toContain('lower(email) IN');
  });
});
