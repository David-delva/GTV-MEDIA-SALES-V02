import { Request, Response, NextFunction } from 'express';
import { authenticateClientPortal } from './authenticateClientPortal';

describe('authenticateClientPortal middleware', () => {
  const token = 'A'.repeat(43);

  function requestWithToken(): Request {
    return { headers: { authorization: `Bearer ${token}` } } as Request;
  }

  test('rejects a missing or malformed token without querying the database', async () => {
    const db = { query: jest.fn() };
    const next = jest.fn();

    await authenticateClientPortal(db as never)(
      { headers: {} } as Request,
      {} as Response,
      next as NextFunction
    );
    await authenticateClientPortal(db as never)(
      { headers: { authorization: 'Bearer short' } } as Request,
      {} as Response,
      next as NextFunction
    );

    expect(db.query).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledTimes(2);
    expect(next.mock.calls[0][0]).toMatchObject({ statusCode: 401 });
    expect(next.mock.calls[1][0]).toMatchObject({ statusCode: 401 });
  });

  test('rejects a session whose client has been deactivated', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const req = requestWithToken();
    const next = jest.fn();

    await authenticateClientPortal(db as never)(req, {} as Response, next as NextFunction);

    const [sql] = db.query.mock.calls[0];
    expect(sql).toContain('cl.is_active=TRUE');
    expect(sql).toContain('a.deleted_at IS NULL');
    expect(req).not.toHaveProperty('clientPortalEmail');
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 401 }));
  });

  test('loads the portal identity and refreshes the session usage timestamp', async () => {
    const db = {
      query: jest.fn(async (sql: string, _values?: unknown[]) => {
        if (sql.includes('SELECT s.email')) {
          return { rows: [{ email: 'client@example.invalid', auth_method: 'PASSWORD' }] };
        }
        return { rows: [] };
      }),
    };
    const req = requestWithToken();
    const next = jest.fn();

    await authenticateClientPortal(db as never)(req, {} as Response, next as NextFunction);

    expect(req.clientPortalEmail).toBe('client@example.invalid');
    expect(req.clientPortalAuthMethod).toBe('PASSWORD');
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('last_used_at=NOW()'),
      [expect.any(String)]
    );
    expect(next).toHaveBeenCalledWith();
  });
});
