import { NextFunction, Request, Response } from 'express';
import bcrypt from 'bcrypt';
import { ClientPortalController } from './ClientPortalController';

describe('ClientPortalController client passwords', () => {
  test('loads the authenticated client contact profile', async () => {
    const contact = {
      full_name: 'Client Contact',
      email: 'client@example.invalid',
      phone: '+241 77000000',
      company_name: 'Client Company',
      city: 'Libreville',
      country: 'GA',
    };
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [contact] })
        .mockResolvedValueOnce({ rows: [{ configured: 1 }] }),
    };
    const controller = new ClientPortalController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.me(
      { clientPortalEmail: 'client@example.invalid', clientPortalAuthMethod: 'PASSWORD' } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query.mock.calls[0][0]).not.toContain('qr.');
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: {
        email: 'client@example.invalid',
        contacts: [contact],
        passwordConfigured: true,
        authMethod: 'PASSWORD',
      },
    });
    expect(next).not.toHaveBeenCalled();
  });

  test('hides draft quotes and invoices from the client portal', async () => {
    const db = { query: jest.fn().mockResolvedValue({ rows: [] }) };
    const controller = new ClientPortalController(db as never);
    const response = { json: jest.fn(), setHeader: jest.fn(), send: jest.fn() };
    const next = jest.fn();
    const request = { clientPortalEmail: 'client@example.invalid' } as unknown as Request;

    await controller.quotesList(request, response as unknown as Response, next as NextFunction);
    await controller.invoicesList(request, response as unknown as Response, next as NextFunction);
    await controller.quotePdf(
      { ...request, params: { id: '40000000-0000-4000-8000-000000000001' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query.mock.calls[0][0]).toContain("q.status <> 'DRAFT'");
    expect(db.query.mock.calls[1][0]).toContain("i.status <> 'DRAFT'");
    expect(db.query.mock.calls[2][0]).toContain("q.status <> 'DRAFT'");
    expect(next).toHaveBeenCalledTimes(1);
    expect(response.send).not.toHaveBeenCalled();
  });

  test('allows an OTP-authenticated client to configure a password and revokes other sessions', async () => {
    const transaction = { query: jest.fn().mockResolvedValue({ rows: [] }), release: jest.fn() };
    const db = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      connect: jest.fn().mockResolvedValue(transaction),
    };
    const controller = new ClientPortalController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();
    const password = 'Client-Password-2026!';

    await controller.changePassword(
      { body: { newPassword: password }, headers: { authorization: 'Bearer client-session-token' }, clientPortalEmail: 'client@example.invalid' } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    const credentialWrite = transaction.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO client_portal_credential'));
    expect(await bcrypt.compare(password, String(credentialWrite?.[1]?.[1]))).toBe(true);
    expect(transaction.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE client_portal_session'),
      ['client@example.invalid', expect.any(String)]
    );
    expect(response.json).toHaveBeenCalledWith({ success: true, data: { updated: true } });
    expect(transaction.release).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  test('requires the current password once a client credential exists', async () => {
    const existingHash = await bcrypt.hash('Existing-Client-Password!', 4);
    const db = { query: jest.fn().mockResolvedValue({ rows: [{ password_hash: existingHash }] }) };
    const controller = new ClientPortalController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.changePassword(
      { body: { currentPassword: 'wrong-password', newPassword: 'New-Client-Password-2026!' },
        clientPortalEmail: 'client@example.invalid', clientPortalAuthMethod: 'PASSWORD' } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'CLIENT_PORTAL_CURRENT_PASSWORD_INVALID' }));
    expect(db.query).toHaveBeenCalledTimes(1);
    expect(response.json).not.toHaveBeenCalled();
  });

  test('returns only unread commercial messages as client notifications', async () => {
    const createdAt = new Date('2026-03-03T10:00:00.000Z');
    const db = { query: jest.fn().mockResolvedValue({ rows: [{
      id: '50000000-0000-4000-8000-000000000001',
      body: 'Votre devis est prêt.',
      created_at: createdAt,
      reference: 'GTV-2026-ABCD1234',
    }] }) };
    const controller = new ClientPortalController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.notificationsList(
      { clientPortalEmail: 'client@example.invalid' } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query.mock.calls[0][0]).toContain("m.author_type='SALES' AND m.read_at IS NULL");
    expect(db.query.mock.calls[0][0]).toContain('c.advertiser_id=qr.advertiser_id');
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: [{
        id: '50000000-0000-4000-8000-000000000001',
        title: 'Nouveau message de GTV Media Sales',
        body: 'Votre devis est prêt.',
        created_at: createdAt.toISOString(),
        read_at: null,
        reference: 'GTV-2026-ABCD1234',
      }],
    });
    expect(next).not.toHaveBeenCalled();
  });

  test('marks only sales messages read for an owned request', async () => {
    const requestId = '40000000-0000-4000-8000-000000000001';
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{ id: requestId }] })
        .mockResolvedValueOnce({ rows: [], rowCount: 1 }),
    };
    const controller = new ClientPortalController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.markMessagesRead(
      { params: { reference: 'GTV-2026-ABCD1234' }, clientPortalEmail: 'client@example.invalid' } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query.mock.calls[1][0]).toContain("author_type='SALES' AND is_internal=FALSE");
    expect(db.query.mock.calls[1][1]).toEqual([requestId]);
    expect(response.json).toHaveBeenCalledWith({
      success: true,
      data: { reference: 'GTV-2026-ABCD1234', read: true },
    });
    expect(next).not.toHaveBeenCalled();
  });

  test('does not allow a client to message an admin-owned request', async () => {
    const db = {
      query: jest.fn().mockResolvedValue({ rows: [{
        assigned_to: '30000000-0000-4000-8000-000000000001',
        reference: 'GTV-2026-ABCD1234',
        role: 'ADMIN',
        is_active: true,
      }] }),
    };
    const controller = new ClientPortalController(db as never);
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await controller.sendMessage(
      {
        body: { quoteRequestId: '40000000-0000-4000-8000-000000000001', body: 'Bonjour' },
        clientPortalEmail: 'client@example.invalid',
      } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({
      code: 'CLIENT_MESSAGE_COMMERCIAL_REQUIRED',
      statusCode: 409,
    }));
    expect(response.json).not.toHaveBeenCalled();
  });
});
