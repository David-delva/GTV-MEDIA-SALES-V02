import { Request, Response, NextFunction } from 'express';
import { DirectMessageController } from './DirectMessageController';

const ADVERTISER_ID = '10000000-0000-4000-8000-000000000001';
const USER_ID = '30000000-0000-4000-8000-000000000001';

describe('DirectMessageController', () => {
  test('lists client conversations for the commercial messaging page', async () => {
    const conversations = [{ advertiserId: ADVERTISER_ID, companyName: 'Annonceur Test', unreadCount: 2 }];
    const repository = { listConversations: jest.fn().mockResolvedValue(conversations) };
    const controller = new DirectMessageController(repository as never, { enqueueEmail: jest.fn() } as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listConversations({} as Request, response as unknown as Response, next as NextFunction);

    expect(response.json).toHaveBeenCalledWith({ success: true, data: conversations });
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects an invalid advertiser identifier', async () => {
    const repository = { findAdvertiser: jest.fn() };
    const controller = new DirectMessageController(repository as never, { enqueueEmail: jest.fn() } as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listMessages(
      { params: { advertiserId: 'not-a-uuid' }, user: { id: USER_ID } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.findAdvertiser).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'VALIDATION_ERROR' }));
  });

  test('marks client direct messages read before returning the conversation', async () => {
    const messages = [{ id: '60000000-0000-4000-8000-000000000001', authorType: 'CLIENT' }];
    const repository = {
      findAdvertiser: jest.fn().mockResolvedValue({ advertiserId: ADVERTISER_ID, companyName: 'Annonceur Test' }),
      markClientMessagesRead: jest.fn().mockResolvedValue(1),
      markClientMessageNotificationsRead: jest.fn().mockResolvedValue(undefined),
      listMessages: jest.fn().mockResolvedValue(messages),
    };
    const controller = new DirectMessageController(repository as never, { enqueueEmail: jest.fn() } as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listMessages(
      { params: { advertiserId: ADVERTISER_ID }, user: { id: USER_ID } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.markClientMessagesRead).toHaveBeenCalledWith(ADVERTISER_ID);
    expect(repository.markClientMessagesRead.mock.invocationCallOrder[0])
      .toBeLessThan(repository.listMessages.mock.invocationCallOrder[0]);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: messages });
    expect(next).not.toHaveBeenCalled();
  });

  test('sends a commercial reply and notifies the client by e-mail', async () => {
    const message = { id: '60000000-0000-4000-8000-000000000002', authorType: 'SALES', body: 'Bonjour' };
    const repository = {
      findAdvertiser: jest.fn().mockResolvedValue({
        advertiserId: ADVERTISER_ID,
        companyName: 'Annonceur Test',
        contactEmail: 'client@example.invalid',
      }),
      addMessage: jest.fn().mockResolvedValue(message),
    };
    const notifications = { enqueueEmail: jest.fn().mockResolvedValue(undefined) };
    const controller = new DirectMessageController(repository as never, notifications as never);
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await controller.sendMessage(
      {
        params: { advertiserId: ADVERTISER_ID },
        body: { body: '  Bonjour  ' },
        user: { id: USER_ID },
      } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.addMessage).toHaveBeenCalledWith(ADVERTISER_ID, 'SALES', USER_ID, 'Bonjour');
    expect(notifications.enqueueEmail).toHaveBeenCalledWith(
      'client@example.invalid',
      'COMMERCIAL_DIRECT_MESSAGE',
      expect.any(String),
      expect.stringContaining('Annonceur Test'),
      `commercial-direct-message:${message.id}`
    );
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: message });
  });
});
