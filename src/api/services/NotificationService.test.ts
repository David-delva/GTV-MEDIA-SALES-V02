import { NotificationService } from './NotificationService';

describe('NotificationService', () => {
  test('casts the recipient parameter for both varchar and uuid columns', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const service = new NotificationService({ query } as never);

    await service.enqueueInternal(
      '10000000-0000-4000-8000-000000000001',
      'CLIENT_MESSAGE',
      'Nouveau message client',
      'Un client a envoyé un message.',
      'client-message:test:internal',
      { reference: 'GTV-2026-ABCD1234' }
    );

    const [sql, values] = query.mock.calls[0];
    expect(sql).toContain('$1::text');
    expect(sql).toContain('$1::uuid');
    expect(values).toEqual([
      '10000000-0000-4000-8000-000000000001',
      'CLIENT_MESSAGE',
      JSON.stringify({ eventCode: 'CLIENT_MESSAGE', reference: 'GTV-2026-ABCD1234' }),
      'Nouveau message client',
      'Un client a envoyé un message.',
      'client-message:test:internal',
    ]);
  });

  test('notifies every active commercial with an internal and an e-mail entry', async () => {
    const query = jest.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes('FROM "user"')) {
        return { rows: [
          { id: '10000000-0000-4000-8000-000000000002', email: 'commercial@example.invalid' },
        ] };
      }
      return { rows: [] };
    });
    const service = new NotificationService({ query } as never);

    await service.notifyActiveCommercials(
      'CLIENT_MESSAGE',
      'Nouveau message client',
      'Un client a envoyé un message.',
      'client-message:test',
      'GTV-2026-ABCD1234'
    );

    const inserts = query.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO notification'));
    expect(inserts).toHaveLength(2);
    expect(String(inserts[0][0])).toContain("'internal'");
    expect(String(inserts[0][0])).toContain('$1::uuid');
    expect(String(inserts[1][0])).toContain("'email'");
    expect(inserts[0][1]?.[5]).toBe('client-message:test:10000000-0000-4000-8000-000000000002:internal');
    expect(inserts[1][1]?.[5]).toBe('client-message:test:10000000-0000-4000-8000-000000000002:email');
  });
});
