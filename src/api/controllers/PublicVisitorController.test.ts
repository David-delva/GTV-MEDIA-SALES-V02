import { NextFunction, Request, Response } from 'express';
import { PublicVisitorController } from './PublicVisitorController';

function createHarness(repositoryOverrides: Record<string, unknown> = {}) {
  const repository = {
    getCatalog: jest.fn(),
    scoreOptions: jest.fn(),
    submit: jest.fn().mockResolvedValue({ reference: 'GTV-DEMO-1', token: 'opaque-token' }),
    createEmailChallenge: jest.fn().mockResolvedValue(undefined),
    invalidateEmailChallenge: jest.fn().mockResolvedValue(undefined),
    verifyEmailChallenge: jest.fn(),
    track: jest.fn(),
    findRequests: jest.fn(),
    updateRequestStatus: jest.fn(),
    ...repositoryOverrides,
  };
  const controller = new PublicVisitorController(repository as never);
  const response = {
    status: jest.fn().mockReturnThis(),
    json: jest.fn(),
  };
  const next = jest.fn();
  return { controller, repository, response, next };
}

const validPayload = {
  rateCardId: null,
  emailVerification: {
    challengeId: '40000000-0000-4000-8000-000000000001',
    token: 'A'.repeat(43),
  },
  brief: {
    objective: 'NOTORIETE',
    targetSegment: null,
    budgetHT: null,
    periodStart: null,
    periodEnd: null,
    sectorCode: null,
  },
  contact: {
    companyName: 'DEMO_FICTIF',
    fullName: 'DEMO FICTIF',
    firstName: 'DEMO',
    lastName: 'FICTIF',
    email: 'visitor@example.invalid',
    phone: '+241 77000000',
    city: null,
    consentMarketing: false,
    saveProfile: false,
  },
  selections: [],
  message: null,
};

describe('PublicVisitorController', () => {
  test('scores options that belong to multiple active rate cards', async () => {
    const { controller, repository, response, next } = createHarness({
      scoreOptions: jest.fn().mockResolvedValue([]),
    });
    const firstCardId = '30000000-0000-4000-8000-000000000001';
    const secondCardId = '32000000-0000-4000-8000-000000000001';

    await controller.score(
      {
        body: {
          rateCardId: null,
          targetSegment: null,
          options: [
            { rateCardId: firstCardId, formatId: '20000000-0000-4000-8000-000000000001', daypart: 'DAY', channel: 'DEMO_TV_1' },
            { rateCardId: secondCardId, formatId: '22000000-0000-4000-8000-000000000001', daypart: 'DAY', channel: 'DEMO_WEB' },
          ],
        },
      } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.scoreOptions).toHaveBeenCalledWith(
      null,
      null,
      expect.arrayContaining([
        expect.objectContaining({ rateCardId: firstCardId }),
        expect.objectContaining({ rateCardId: secondCardId }),
      ])
    );
    expect(response.json).toHaveBeenCalledWith({ success: true, data: [] });
    expect(next).not.toHaveBeenCalled();
  });

  test('accepts a quote selection with its own rate card when there is no single card id', async () => {
    const { controller, repository, response, next } = createHarness();
    const rateCardId = '32000000-0000-4000-8000-000000000001';
    const payload = {
      ...validPayload,
      selections: [{
        rateCardId,
        formatId: '22000000-0000-4000-8000-000000000001',
        daypart: 'DAY',
        channel: 'DEMO_WEB',
        quantity: 2,
      }],
    };

    await controller.submitRequest(
      { body: payload } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.submit).toHaveBeenCalledWith(expect.objectContaining({
      rateCardId: null,
      selections: [expect.objectContaining({ rateCardId })],
    }));
    expect(response.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });

  test('accepts a no-account request without budget, audience, or selected rates', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.submitRequest(
      { body: validPayload } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.submit).toHaveBeenCalledWith(expect.objectContaining({
      rateCardId: null,
      brief: expect.objectContaining({ budgetHT: null, targetSegment: null }),
      selections: [],
    }));
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(next).not.toHaveBeenCalled();
  });

  test('submits an authenticated client request without email verification', async () => {
    const { controller, repository, response, next } = createHarness();
    const portalEmail = 'client@example.com';
    const payload = {
      ...validPayload,
      emailVerification: undefined,
      contact: { ...validPayload.contact, email: 'untrusted@example.invalid' },
    };

    await controller.submitRequest(
      { body: payload, clientPortalEmail: portalEmail } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.submit).toHaveBeenCalledWith(
      expect.objectContaining({
        contact: expect.objectContaining({ email: portalEmail }),
      }),
      portalEmail
    );
    expect(repository.submit.mock.calls[0][0]).not.toHaveProperty('emailVerification');
    expect(response.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });

  test('still requires email verification for unauthenticated requests', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.submitRequest(
      { body: { ...validPayload, emailVerification: undefined } } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.submit).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(response.json).not.toHaveBeenCalled();
  });

  test('rejects an invalid objective without persisting personal data', async () => {
    const { controller, repository, response, next } = createHarness();
    const payload = { ...validPayload, brief: { ...validPayload.brief, objective: 'UNKNOWN' } };

    await controller.submitRequest(
      { body: payload } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.submit).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('rejects an invalid email before persisting contact details', async () => {
    const { controller, repository, response, next } = createHarness();
    const payload = {
      ...validPayload,
      contact: { ...validPayload.contact, email: 'not-an-email' },
    };

    await controller.submitRequest(
      { body: payload } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.submit).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('rejects malformed verification codes before querying the repository', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.verifyEmailCode(
      { body: { challengeId: '40000000-0000-4000-8000-000000000001', code: '12AB56' } } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.verifyEmailChallenge).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('rejects invalid email addresses before creating a verification challenge', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.startEmailVerification(
      { body: { email: 'not-an-email' }, ip: '127.0.0.1' } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.createEmailChallenge).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
  });

  test('rejects malformed tracking tokens before looking them up', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.trackRequest(
      { params: { token: 'short' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.track).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 404 }));
  });
});
