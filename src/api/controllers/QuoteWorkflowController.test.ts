import { Request, Response, NextFunction } from 'express';
import { QuoteWorkflowController } from './QuoteWorkflowController';

describe('QuoteWorkflowController', () => {
  test('lists quote documents within a commercial user’s portfolio', async () => {
    const commercialId = '30000000-0000-4000-8000-000000000001';
    const documents = [{ id: '40000000-0000-4000-8000-000000000001', number: 'DEV-2026-000001' }];
    const repository = { listQuotes: jest.fn().mockResolvedValue(documents) };
    const controller = new QuoteWorkflowController(repository as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listQuotes(
      { user: { id: commercialId, role: 'COMMERCIAL' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.listQuotes).toHaveBeenCalledWith(commercialId);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: documents });
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects an invalid commercial stage transition', async () => {
    const repository = {
      listPipeline: jest.fn().mockResolvedValue([{
        reference: 'GTV-2026-ABCD1234',
        status: 'SOUMISE',
      }]),
      updateStatus: jest.fn(),
    };
    const controller = new QuoteWorkflowController(repository as never);
    const response = { json: jest.fn(), status: jest.fn().mockReturnThis() };
    const next = jest.fn();

    await controller.updateStatus(
      {
        params: { reference: 'GTV-2026-ABCD1234' },
        body: { status: 'ACCEPTE' },
        user: { id: '30000000-0000-4000-8000-000000000001', role: 'ADMIN' },
      } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.updateStatus).not.toHaveBeenCalled();
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code: 'PIPELINE_TRANSITION_INVALID', statusCode: 409 }));
  });

  test('marks client messages read before returning a commercial conversation', async () => {
    const messages = [{ id: '50000000-0000-4000-8000-000000000001', authorType: 'PROSPECT' }];
    const repository = {
      canAccessConversation: jest.fn().mockResolvedValue(true),
      getRequestId: jest.fn().mockResolvedValue('40000000-0000-4000-8000-000000000001'),
      markMessagesRead: jest.fn().mockResolvedValue(undefined),
      listMessages: jest.fn().mockResolvedValue(messages),
    };
    const controller = new QuoteWorkflowController(repository as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listMessages(
      {
        params: { reference: 'GTV-2026-ABCD1234' },
        user: { id: '30000000-0000-4000-8000-000000000001', role: 'COMMERCIAL' },
      } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.markMessagesRead).toHaveBeenCalledWith(
      'GTV-2026-ABCD1234',
      '30000000-0000-4000-8000-000000000001'
    );
    expect(repository.markMessagesRead.mock.invocationCallOrder[0])
      .toBeLessThan(repository.listMessages.mock.invocationCallOrder[0]);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: messages });
    expect(next).not.toHaveBeenCalled();
  });

  test('lists only conversations supplied for the authenticated commercial', async () => {
    const conversations = [{ reference: 'GTV-2026-ABCD1234', unreadCount: 2 }];
    const commercialId = '30000000-0000-4000-8000-000000000001';
    const repository = { listConversations: jest.fn().mockResolvedValue(conversations) };
    const controller = new QuoteWorkflowController(repository as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listConversations(
      { user: { id: commercialId, role: 'COMMERCIAL' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.listConversations).toHaveBeenCalledWith(commercialId, false);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: conversations });
    expect(next).not.toHaveBeenCalled();
  });

  test('lets the administration read every conversation', async () => {
    const conversations = [{ reference: 'GTV-2026-ABCD1234', unreadCount: 2 }];
    const adminId = '30000000-0000-4000-8000-000000000002';
    const repository = { listConversations: jest.fn().mockResolvedValue(conversations) };
    const controller = new QuoteWorkflowController(repository as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.listConversations(
      { user: { id: adminId, role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(repository.listConversations).toHaveBeenCalledWith(adminId, true);
    expect(response.json).toHaveBeenCalledWith({ success: true, data: conversations });
  });
});
