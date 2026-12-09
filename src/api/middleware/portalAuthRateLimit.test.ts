import { NextFunction, Request, Response } from 'express';
import { portalAuthRateLimit } from './portalAuthRateLimit';

describe('portalAuthRateLimit', () => {
  const previousNodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    process.env.NODE_ENV = 'production';
  });

  afterAll(() => {
    process.env.NODE_ENV = previousNodeEnv;
  });

  function request(ip: string): Request {
    return { ip, socket: { remoteAddress: ip } } as unknown as Request;
  }

  test('allows requests under the threshold and rejects the next one', () => {
    const middleware = portalAuthRateLimit({ max: 2, windowMs: 60_000 });
    const res = { setHeader: jest.fn() } as unknown as Response;
    const first = jest.fn();
    const second = jest.fn();
    const third = jest.fn();
    const fourth = jest.fn();

    middleware(request('10.0.0.1'), res, first as NextFunction);
    middleware(request('10.0.0.1'), res, second as NextFunction);
    middleware(request('10.0.0.1'), res, third as NextFunction);
    middleware(request('10.0.0.2'), res, fourth as NextFunction);

    expect(first).toHaveBeenCalledWith();
    expect(second).toHaveBeenCalledWith();
    expect(third).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 429 }));
    expect(res.setHeader).toHaveBeenCalledWith('Retry-After', expect.any(String));
    expect(fourth).toHaveBeenCalledWith();
  });

  test('does not throttle the automated test environment', () => {
    process.env.NODE_ENV = 'test';
    const middleware = portalAuthRateLimit({ max: 1 });
    const res = {} as Response;
    const next = jest.fn();

    middleware(request('10.0.0.3'), res, next as NextFunction);
    middleware(request('10.0.0.3'), res, next as NextFunction);

    expect(next).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenNthCalledWith(2);
  });
});
