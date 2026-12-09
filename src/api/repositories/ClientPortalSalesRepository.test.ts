import { Pool, PoolClient } from 'pg';
import { ClientPortalSalesRepository } from './ClientPortalSalesRepository';

describe('ClientPortalSalesRepository', () => {
  const quoteId = '10000000-0000-4000-8000-000000000001';
  const requestId = '20000000-0000-4000-8000-000000000001';

  test('allows an authenticated portal client to accept a SENT legacy quote', async () => {
    const connection = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('FROM sales_document d')) return { rows: [] };
        if (sql.includes('FROM quote q')) {
          return {
            rows: [{
              id: quoteId,
              quote_number: 'DEV-2026-000001',
              status: 'SENT',
              quote_request_id: requestId,
              reference: 'GTV-2026-ABCD1234',
            }],
          };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    } as unknown as PoolClient;
    const repo = new ClientPortalSalesRepository({
      connect: jest.fn().mockResolvedValue(connection),
    } as unknown as Pool);

    const result = await repo.decideQuote('client@example.invalid', quoteId, 'ACCEPTE', null);

    expect(result).toEqual({ id: quoteId, number: 'DEV-2026-000001', status: 'ACCEPTE' });
    expect(connection.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE quote SET status = $2'),
      [quoteId, 'ACCEPTED', null]
    );
    expect(connection.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE quote_request SET status = $2'),
      [requestId, 'ACCEPTE']
    );
    expect(connection.query).toHaveBeenCalledWith('COMMIT');
    expect(connection.release).toHaveBeenCalled();
  });
});
