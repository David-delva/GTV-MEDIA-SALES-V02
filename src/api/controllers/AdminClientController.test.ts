import { NextFunction, Request, Response } from 'express';
import { AdminClientController } from './AdminClientController';

function createHarness(
  repositoryOverrides: Record<string, unknown> = {},
  portalAccessOverrides: Record<string, unknown> = {}
) {
  const repository = {
    findAll: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
    setActive: jest.fn(),
    ...repositoryOverrides,
  };
  const portalAccess = {
    createInvitation: jest.fn(),
    sendInvitation: jest.fn(),
    invitationUrl: jest.fn().mockReturnValue('https://gtv.example/espace-client?activation=token'),
    ...portalAccessOverrides,
  };
  const controller = new AdminClientController(repository as never, portalAccess as never);
  const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
  const next = jest.fn();
  return { controller, repository, portalAccess, response, next };
}

describe('AdminClientController', () => {
  test('trims client data and creates a client', async () => {
    const client = {
      id: '10000000-0000-4000-8000-000000000001',
      name: 'Gabon Telecom',
      sector: 'Télécommunications',
      contactName: 'Aïcha Nguema',
      email: 'aicha@gabon-telecom.ga',
      phone: '+241 06000000',
      isActive: true,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const { controller, repository, response, next } = createHarness({
      create: jest.fn().mockResolvedValue(client),
    });

    await controller.create(
      {
        body: {
          name: ' Gabon Telecom ',
          sector: ' Télécommunications ',
          contactName: ' Aïcha Nguema ',
          email: ' AICHA@GABON-TELECOM.GA ',
          phone: ' +241 06000000 ',
        },
      } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.create).toHaveBeenCalledWith({
      name: 'Gabon Telecom',
      sector: 'Télécommunications',
      contactName: 'Aïcha Nguema',
      email: 'aicha@gabon-telecom.ga',
      phone: '+241 06000000',
    });
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: client });
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects invalid client identifiers before changing active state', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.setActive(
      { params: { id: 'invalid' }, body: { isActive: false } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.setActive).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(response.json).not.toHaveBeenCalled();
  });

  test('requires a valid portal contact email before creating a client', async () => {
    const { controller, repository, response, next } = createHarness();

    await controller.create(
      {
        body: {
          name: 'Gabon Telecom',
          sector: null,
          contactName: 'Aïcha Nguema',
          email: 'not-an-email',
          phone: null,
        },
      } as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.create).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(response.json).not.toHaveBeenCalled();
  });

  test('creates and sends a portal invitation for an active client', async () => {
    const clientId = '10000000-0000-4000-8000-000000000001';
    const invitation = {
      token: 'A'.repeat(43),
      email: 'aicha@gabon-telecom.ga',
      companyName: 'Gabon Telecom',
      purpose: 'ACTIVATION',
      expiresAt: '2026-01-08T00:00:00.000Z',
    };
    const { controller, repository, portalAccess, response, next } = createHarness({
      findById: jest.fn().mockResolvedValue({
        id: clientId, name: 'Gabon Telecom', email: 'aicha@gabon-telecom.ga', isActive: true,
      }),
    }, {
      createInvitation: jest.fn().mockResolvedValue(invitation),
      sendInvitation: jest.fn().mockResolvedValue(true),
    });

    await controller.invite(
      { params: { id: clientId }, user: { id: '20000000-0000-4000-8000-000000000001' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(portalAccess.createInvitation).toHaveBeenCalledWith(
      'aicha@gabon-telecom.ga', 'ACTIVATION', '20000000-0000-4000-8000-000000000001'
    );
    expect(portalAccess.sendInvitation).toHaveBeenCalledWith(invitation);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: {
        email: 'aicha@gabon-telecom.ga',
        expiresAt: '2026-01-08T00:00:00.000Z',
        invitationUrl: 'https://gtv.example/espace-client?activation=token',
        emailSent: true,
      },
    });
    expect(next).not.toHaveBeenCalled();
  });

  test('refuses a portal invitation for an inactive client', async () => {
    const clientId = '10000000-0000-4000-8000-000000000001';
    const { controller, portalAccess, response, next } = createHarness({
      findById: jest.fn().mockResolvedValue({
        id: clientId, name: 'Gabon Telecom', email: 'aicha@gabon-telecom.ga', isActive: false,
      }),
    });

    await controller.invite(
      { params: { id: clientId } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(portalAccess.createInvitation).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 409 }));
    expect(response.status).not.toHaveBeenCalled();
  });
});
