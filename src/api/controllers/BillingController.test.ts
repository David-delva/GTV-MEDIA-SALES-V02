import { NextFunction, Request, Response } from 'express';
import { BillingController } from './BillingController';

describe('BillingController credit-note balances', () => {
  test('creates an invoice using the accepted quote tax snapshot', async () => {
    const quoteId = '30000000-0000-4000-8000-000000000001';
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{
          id: quoteId, status: 'ACCEPTED', total_ht: '1000', tva_rate: '18',
          amount_tva: '180', css_rate: '1', amount_css: '10', total_ttc: '1190',
          request_id: '40000000-0000-4000-8000-000000000001',
          advertiser_id: '50000000-0000-4000-8000-000000000001', assigned_to: null,
        }] })
        .mockResolvedValueOnce({ rows: [{ n: 1 }] })
        .mockResolvedValueOnce({ rows: [{ id: '60000000-0000-4000-8000-000000000001', invoice_number: 'GTV-FAC-2026-000001', status: 'DRAFT' }] }),
    };
    const controller = new BillingController(db as never);
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await controller.create(
      { body: { quoteId, dueDate: null }, user: { id: '20000000-0000-4000-8000-000000000001', role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query.mock.calls[2][1]).toEqual([
      'GTV-FAC-2026-000001', quoteId, '40000000-0000-4000-8000-000000000001',
      '50000000-0000-4000-8000-000000000001', '1000', '18', '180', '1', '10', '1190',
      '20000000-0000-4000-8000-000000000001', null,
    ]);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });

  test('deducts issued credit notes when calculating an invoice balance', async () => {
    const db = {
      query: jest.fn().mockResolvedValue({ rows: [{
        id: '10000000-0000-4000-8000-000000000001',
        amount_ht: '1000', amount_ttc: '1100', paid_amount: '500', credited_amount: '110',
      }] }),
    };
    const controller = new BillingController(db as never);
    const response = { json: jest.fn() };
    const next = jest.fn();

    await controller.list(
      { user: { id: '20000000-0000-4000-8000-000000000001', role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({
      data: [expect.objectContaining({ paid_amount: 500, credited_amount: 110, balance: 490 })],
    }));
    expect(next).not.toHaveBeenCalled();
  });

  test('prevents a payment from exceeding the balance after issued credits', async () => {
    const transaction = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{
          id: '10000000-0000-4000-8000-000000000001', invoice_number: 'GTV-FAC-2026-000001',
          amount_ttc: '1100', status: 'ISSUED', assigned_to: null, credited_amount: '110',
        }] })
        .mockResolvedValueOnce({ rows: [{ total: '500' }] })
        .mockResolvedValueOnce({ rows: [] }),
      release: jest.fn(),
    };
    const controller = new BillingController({ connect: jest.fn().mockResolvedValue(transaction) } as never);
    const response = { status: jest.fn().mockReturnThis(), json: jest.fn() };
    const next = jest.fn();

    await controller.addPayment(
      { params: { id: '10000000-0000-4000-8000-000000000001' },
        body: { amount: 500, method: 'CASH' },
        user: { id: '20000000-0000-4000-8000-000000000001', role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(transaction.query).toHaveBeenCalledWith('ROLLBACK');
    expect(response.json).not.toHaveBeenCalled();
    expect(transaction.release).toHaveBeenCalled();
  });
});
