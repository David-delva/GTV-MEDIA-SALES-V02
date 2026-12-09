import { NextFunction, Request, Response } from 'express';
import { BusinessModulesController } from './BusinessModulesController';

const invoiceId = '10000000-0000-4000-8000-000000000001';
const adminId = '20000000-0000-4000-8000-000000000001';

function responseHarness() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn() };
}

describe('BusinessModulesController', () => {
  test('allows a commercial to create an order from an accepted quote in their portfolio', async () => {
    const quoteId = '40000000-0000-4000-8000-000000000001';
    const commercialId = '20000000-0000-4000-8000-000000000002';
    const db = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [{
          id: quoteId, total_ht: '1000', tva_rate: '10', amount_tva: '100',
          css_rate: '1', amount_css: '10', total_ttc: '1110', currency: 'XAF',
          request_id: '50000000-0000-4000-8000-000000000001',
          advertiser_id: '60000000-0000-4000-8000-000000000001',
        }] })
        .mockResolvedValueOnce({ rows: [{ n: 1 }] })
        .mockResolvedValueOnce({ rows: [{
          id: '70000000-0000-4000-8000-000000000001', order_number: 'GTV-BC-2026-000001',
          client_order_number: 'PO-55', status: 'RECEIVED', amount_ht: '1000',
          tva_rate: '10', amount_tva: '100', css_rate: '1', amount_css: '10',
          amount_ttc: '1110', currency: 'XAF', created_at: new Date(),
        }] }),
    };
    const controller = new BusinessModulesController(db as never);
    const response = responseHarness();
    const next = jest.fn();

    await controller.createOrder(
      { body: { quoteId, clientOrderNumber: ' PO-55 ' },
        user: { id: commercialId, email: 'seller@example.invalid', role: 'COMMERCIAL' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(db.query.mock.calls[0][1]).toEqual([quoteId, commercialId]);
    expect(db.query.mock.calls[2][1]).toEqual([
      'GTV-BC-2026-000001', 'PO-55', quoteId,
      '50000000-0000-4000-8000-000000000001', '60000000-0000-4000-8000-000000000001',
      'seller@example.invalid', '1000', '10', '100', '1', '10', '1110', 'XAF',
    ]);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(next).not.toHaveBeenCalled();
  });

  test('creates an invoice-linked credit note using the invoice tax snapshot', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{
          id: invoiceId, invoice_number: 'GTV-FAC-2026-000001', status: 'ISSUED',
          amount_ht: '1000', tva_rate: '10', css_rate: '1', amount_ttc: '1110', currency: 'XAF',
          assigned_to: null,
        }] })
        .mockResolvedValueOnce({ rows: [{ total: '0' }] })
        .mockResolvedValueOnce({ rows: [{ n: 1 }] })
        .mockResolvedValueOnce({ rows: [{
          id: '30000000-0000-4000-8000-000000000001', credit_note_number: 'GTV-AV-2026-000001',
          invoice_id: invoiceId, status: 'DRAFT', amount_ht: '100', tva_rate: '10',
          amount_tva: '10', css_rate: '1', amount_css: '1',
          amount_ttc: '111', currency: 'XAF', reason: 'Correction',
          created_at: new Date('2026-01-01T00:00:00.000Z'),
        }] })
        .mockResolvedValueOnce({ rows: [] }),
      release: jest.fn(),
    };
    const db = { connect: jest.fn().mockResolvedValue(client) };
    const controller = new BusinessModulesController(db as never);
    const response = responseHarness();
    const next = jest.fn();

    await controller.createCreditNote(
      { params: {}, body: { invoiceId, amountHT: 100, reason: 'Correction' }, user: { id: adminId, role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    const insert = client.query.mock.calls.find(([sql]) => String(sql).includes('INSERT INTO sales_credit_note'));
    expect(insert?.[1]).toEqual(['GTV-AV-2026-000001', invoiceId, 100, 10, 10, 1, 1, 111, 'XAF', 'Correction', adminId]);
    expect(response.status).toHaveBeenCalledWith(201);
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ data: expect.objectContaining({ amount_ttc: 111 }) }));
    expect(client.release).toHaveBeenCalled();
    expect(next).not.toHaveBeenCalled();
  });

  test('rejects a credit note larger than the uncredited invoice balance', async () => {
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{
          id: invoiceId, invoice_number: 'GTV-FAC-2026-000001', status: 'ISSUED',
          amount_ht: '100', tva_rate: '10', css_rate: '1', amount_ttc: '111', currency: 'XAF', assigned_to: null,
        }] })
        .mockResolvedValueOnce({ rows: [{ total: '55' }] })
        .mockResolvedValueOnce({ rows: [] }),
      release: jest.fn(),
    };
    const controller = new BusinessModulesController({ connect: jest.fn().mockResolvedValue(client) } as never);
    const response = responseHarness();
    const next = jest.fn();

    await controller.createCreditNote(
      { params: {}, body: { invoiceId, amountHT: 60, reason: 'Correction' }, user: { id: adminId, role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(next).toHaveBeenCalledWith(expect.objectContaining({ statusCode: 400 }));
    expect(client.query).toHaveBeenCalledWith('ROLLBACK');
    expect(response.json).not.toHaveBeenCalled();
  });

  test('cancels an unpaid invoice when an issued credit note covers its full amount', async () => {
    const creditNoteId = '30000000-0000-4000-8000-000000000001';
    const client = {
      query: jest.fn()
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [{ id: creditNoteId, credit_note_number: 'GTV-AV-2026-000001', status: 'DRAFT', invoice_id: invoiceId, assigned_to: null }] })
        .mockResolvedValueOnce({ rows: [{
          id: creditNoteId, credit_note_number: 'GTV-AV-2026-000001', status: 'ISSUED',
          amount_ht: '100', tva_rate: '10', amount_tva: '10', css_rate: '1', amount_css: '1',
          amount_ttc: '111', currency: 'XAF', issued_at: new Date('2026-01-01T00:00:00.000Z'),
        }] })
        .mockResolvedValueOnce({ rows: [{ amount_ttc: '111', paid_amount: '0', credited_amount: '111' }] })
        .mockResolvedValueOnce({ rows: [] })
        .mockResolvedValueOnce({ rows: [] }),
      release: jest.fn(),
    };
    const controller = new BusinessModulesController({ connect: jest.fn().mockResolvedValue(client) } as never);
    const response = responseHarness();
    const next = jest.fn();

    await controller.issueCreditNote(
      { params: { id: creditNoteId }, user: { id: adminId, role: 'ADMIN' } } as unknown as Request,
      response as unknown as Response,
      next as NextFunction
    );

    expect(client.query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE sales_invoice SET status=$2'),
      [invoiceId, 'CANCELLED']
    );
    expect(response.json).toHaveBeenCalledWith(expect.objectContaining({ success: true }));
    expect(next).not.toHaveBeenCalled();
  });
});
