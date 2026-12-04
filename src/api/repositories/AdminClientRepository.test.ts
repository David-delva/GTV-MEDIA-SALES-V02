import { Pool, PoolClient } from 'pg';
import { AdminClientRepository } from './AdminClientRepository';

describe('AdminClientRepository', () => {
  test('creates an advertiser contact and links the client for portal access in one transaction', async () => {
    const advertiserId = '10000000-0000-4000-8000-000000000001';
    const contactId = '10000000-0000-4000-8000-000000000002';
    const query = jest.fn(async (sql: string, values: unknown[] = []) => {
      if (sql.includes('SELECT id FROM advertiser')) return { rows: [] };
      if (sql.includes('INSERT INTO advertiser')) return { rows: [{ id: advertiserId }] };
      if (sql.includes('SELECT id,full_name,email,phone FROM contact')) return { rows: [] };
      if (sql.includes('INSERT INTO contact')) {
        return { rows: [{ id: contactId, full_name: values[1], email: values[2], phone: values[3] }] };
      }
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
    const repository = new AdminClientRepository({
      connect: jest.fn().mockResolvedValue(connection),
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
    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO client'),
      ['Gabon Telecom', 'Télécommunications', advertiserId, contactId]
    );
    expect(query).toHaveBeenCalledWith('COMMIT');
    expect(connection.release).toHaveBeenCalledTimes(1);
  });
});
