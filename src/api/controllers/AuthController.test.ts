import { NextFunction, Request, Response } from 'express';
import { Pool } from 'pg';
import { AuthController } from './AuthController';

jest.mock('bcrypt', () => ({
  __esModule: true,
  default: { compare: jest.fn().mockResolvedValue(false) },
}));

describe('AuthController', () => {
  test('shares login throttling across controller instances', async () => {
    const attempts = new Map<string, number>();
    const query = jest.fn(async (sql: string, values?: unknown[]) => {
      if (sql.includes('INSERT INTO auth_login_attempt')) {
        const key = String(values?.[0]);
        const attemptCount = (attempts.get(key) ?? 0) + 1;
        attempts.set(key, attemptCount);
        return { rows: [{ attempt_count: attemptCount }] };
      }
      if (sql.includes('FROM "user"')) return { rows: [] };
      throw new Error(`Unexpected query: ${sql}`);
    });
    const db = { query } as unknown as Pool;
    const controllers = [new AuthController(db), new AuthController(db)];
    const response = { json: jest.fn() } as unknown as Response;

    for (let index = 0; index < 10; index += 1) {
      const next = jest.fn();
      await controllers[index % controllers.length].login(
        { ip: '192.0.2.1', body: { email: 'user@example.invalid', password: 'wrong' } } as unknown as Request,
        response,
        next as NextFunction
      );
      expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'INVALID_CREDENTIALS' }));
    }

    const next = jest.fn();
    await controllers[1].login(
      { ip: '192.0.2.1', body: { email: 'user@example.invalid', password: 'wrong' } } as unknown as Request,
      response,
      next as NextFunction
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'LOGIN_RATE_LIMITED', statusCode: 429 }));
    expect(query).toHaveBeenCalledTimes(21);
  });
});
