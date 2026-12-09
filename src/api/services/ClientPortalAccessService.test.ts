import { ClientPortalAccessService } from './ClientPortalAccessService';

function poolWith(query: jest.Mock, connect?: jest.Mock) {
  return { query, connect } as never;
}

describe('ClientPortalAccessService', () => {
  afterEach(() => {
    delete process.env.APP_URL;
  });

  test('maps the client portal identity and marks an inactive client as blocked', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{
      contact_id: '20000000-0000-4000-8000-000000000001',
      advertiser_id: '10000000-0000-4000-8000-000000000001',
      email: 'client@example.invalid',
      company_name: 'Client Company',
      client_id: '30000000-0000-4000-8000-000000000001',
      client_active: false,
      has_password: true,
    }] });
    const service = new ClientPortalAccessService(poolWith(query));

    const identity = await service.findPortalIdentity('client@example.invalid');
    expect(identity).toEqual(expect.objectContaining({
      email: 'client@example.invalid',
      companyName: 'Client Company',
      clientActive: false,
      hasPassword: true,
    }));
    expect(await service.hasPortalAccess('client@example.invalid')).toBe(false);
  });

  test('does not create an invitation for an inactive client', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [{
      contact_id: '20000000-0000-4000-8000-000000000001',
      advertiser_id: '10000000-0000-4000-8000-000000000001',
      email: 'client@example.invalid',
      company_name: 'Client Company',
      client_id: '30000000-0000-4000-8000-000000000001',
      client_active: false,
      has_password: false,
    }] });
    const service = new ClientPortalAccessService(poolWith(query));

    expect(await service.createInvitation('client@example.invalid', 'ACTIVATION')).toBeNull();
    expect(query).toHaveBeenCalledTimes(1);
  });

  test('builds activation and reset links from APP_URL', () => {
    process.env.APP_URL = 'https://gtv.example/';
    const service = new ClientPortalAccessService(poolWith(jest.fn()));

    expect(service.invitationUrl({
      token: 'abc', email: 'client@example.invalid', companyName: 'Client',
      purpose: 'ACTIVATION', expiresAt: '2026-01-01T00:00:00.000Z',
    })).toBe('https://gtv.example/espace-client?activation=abc');
    expect(service.invitationUrl({
      token: 'xyz', email: 'client@example.invalid', companyName: 'Client',
      purpose: 'RESET', expiresAt: '2026-01-01T00:00:00.000Z',
    })).toBe('https://gtv.example/espace-client?reset=xyz');
  });

  test('rejects a malformed invitation token before opening a transaction', async () => {
    const query = jest.fn();
    const connect = jest.fn();
    const service = new ClientPortalAccessService(poolWith(query, connect));

    await expect(service.consumeInvitation('short', 'ACTIVATION', 'Client-Password-2026!'))
      .rejects.toMatchObject({ code: 'CLIENT_PORTAL_INVITATION_INVALID', statusCode: 400 });
    expect(connect).not.toHaveBeenCalled();
  });

  test('issues a 30-day session with its authentication method', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const service = new ClientPortalAccessService(poolWith(query));

    const session = await service.issueSession('Client@Example.INVALID', 'PASSWORD');

    expect(session.email).toBe('client@example.invalid');
    expect(session.expiresInDays).toBe(30);
    expect(session.token).toMatch(/^[A-Za-z0-9_-]{40,60}$/);
    const insert = query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO client_portal_session'));
    expect(insert?.[1][1]).toBe('client@example.invalid');
    expect(insert?.[1][2]).toBe('PASSWORD');
  });

  test('updates an existing password row even when its e-mail casing differs', async () => {
    const query = jest.fn(async (sql: string, _values?: unknown[]) => {
      if (sql.includes('SELECT email FROM client_portal_credential')) {
        return { rows: [{ email: 'Client@Example.INVALID' }] };
      }
      return { rows: [] };
    });
    const service = new ClientPortalAccessService(poolWith(query));

    await service.savePassword('client@example.invalid', 'hash');

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE client_portal_credential'),
      ['Client@Example.INVALID', 'hash']
    );
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO client_portal_credential'), expect.anything());
  });

  test('stores a new password with a lowercase e-mail', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [] });
    const service = new ClientPortalAccessService(poolWith(query));

    await service.savePassword('New.Client@Example.INVALID', 'hash');

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('INSERT INTO client_portal_credential'),
      ['new.client@example.invalid', 'hash']
    );
  });
});
