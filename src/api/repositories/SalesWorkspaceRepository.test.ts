import { Pool, PoolClient } from 'pg';
import { computeSalesTotals, SalesWorkspaceRepository } from '../repositories/SalesWorkspaceRepository';

describe('computeSalesTotals', () => {
  const baseHeader = {
    globalDiscountPct: 0,
    commissionPct: 0,
    applyTva: true,
    tvaRate: 18,
    applyCss: true,
    cssRate: 1,
  };

  test('applies line discounts, global discount, commission then taxes', () => {
    const totals = computeSalesTotals(
      { ...baseHeader, globalDiscountPct: 5, commissionPct: 10 },
      [
        { description: 'Spot 30 s', quantity: 10, unitPrice: 150000, discountPct: 0 },
        { description: 'Parrainage', quantity: 1, unitPrice: 500000, discountPct: 5 },
      ]
    );

    expect(totals.lineTotals).toEqual([1500000, 475000]);
    expect(totals.totalGross).toBe(1975000);
    expect(totals.totalDiscount).toBe(98750);
    expect(totals.totalCommission).toBe(187625);
    expect(totals.totalHt).toBe(1688625);
    expect(totals.totalTva).toBe(303952.5);
    expect(totals.totalCss).toBe(16886.25);
    expect(totals.totalTtc).toBe(2009463.75);
  });

  test('ignores disabled taxes and rounds each line before summing', () => {
    const totals = computeSalesTotals(
      { ...baseHeader, applyTva: false, tvaRate: 18, applyCss: false, cssRate: 1 },
      [
        { description: 'Ligne A', quantity: 3, unitPrice: 33.33, discountPct: 0 },
        { description: 'Ligne B', quantity: 1, unitPrice: 0.01, discountPct: 50 },
      ]
    );

    expect(totals.lineTotals).toEqual([99.99, 0.01]);
    expect(totals.totalGross).toBe(100);
    expect(totals.totalTva).toBe(0);
    expect(totals.totalCss).toBe(0);
    expect(totals.totalTtc).toBe(100);
  });

  test('never produces negative taxes when rates are zero', () => {
    const totals = computeSalesTotals(
      { ...baseHeader, applyTva: true, tvaRate: 0, applyCss: true, cssRate: 0 },
      [{ description: 'Forfait', quantity: 1, unitPrice: 250000, discountPct: 0 }]
    );

    expect(totals.totalTtc).toBe(250000);
  });
});

describe('SalesWorkspaceRepository logic fixes', () => {
  const docId = '10000000-0000-4000-8000-000000000001';
  const parentId = '20000000-0000-4000-8000-000000000001';
  const userId = '30000000-0000-4000-8000-000000000001';

  test('zeros balance on cancelled documents and excludes ANNULE from list summary', async () => {
    const query = jest.fn()
      .mockResolvedValueOnce({
        rows: [{
          id: docId,
          document_type: 'FACTURE',
          number: 'FAC-2026-000001',
          status: 'ANNULE',
          display_status: 'ANNULE',
          document_date: '2026-03-01',
          due_date: null,
          subject: null,
          external_reference: null,
          total_ttc: '1190',
          paid_amount: '0',
          credited_amount: '0',
          balance: '0',
          advertiser_id: parentId,
          client_name: 'Gabon Telecom',
          client_code: 'CLI-000001',
          contact_name: 'Aïcha',
        }],
      })
      .mockResolvedValueOnce({
        rows: [{
          total: 1, issued: 0, amount_total: '0', paid: '0', credited: '0', due: '0', overdue: 0,
        }],
      })
      .mockResolvedValueOnce({ rows: [{ year: 2026 }] });
    const repo = new SalesWorkspaceRepository({ query } as unknown as Pool);

    const result = await repo.listDocuments('FACTURE');

    expect(String(query.mock.calls[1][0])).toContain("status NOT IN ('BROUILLON','ANNULE')");
    expect((result.summary as Record<string, number>).issued).toBe(0);
    expect((result.summary as Record<string, number>).due).toBe(0);
  });

  test('syncs tva_rate and css_rate when updating sales default tax rates', async () => {
    const connection = {
      query: jest.fn().mockResolvedValue({ rows: [] }),
      release: jest.fn(),
    } as unknown as PoolClient;
    const pool = {
      connect: jest.fn().mockResolvedValue(connection),
      query: jest.fn().mockResolvedValue({ rows: [] }),
    } as unknown as Pool;
    const repo = new SalesWorkspaceRepository(pool);

    await repo.updateSettings({ defaultTvaRate: 18, defaultCssRate: 1 }, userId);

    expect(connection.query).toHaveBeenCalledWith(
      expect.stringContaining("'tva_rate'"),
      ['18', userId]
    );
    expect(connection.query).toHaveBeenCalledWith(
      expect.stringContaining("'css_rate'"),
      ['1', userId]
    );
  });

  test('revokes portal sessions when archiving a sales client', async () => {
    const query = jest.fn().mockResolvedValue({ rows: [], rowCount: 1 });
    const repo = new SalesWorkspaceRepository({ query } as unknown as Pool);
    jest.spyOn(repo, 'getClient').mockResolvedValue({ id: parentId });

    await repo.setClientArchived(parentId, true);

    expect(query).toHaveBeenCalledWith(
      expect.stringContaining('UPDATE client_portal_session SET revoked_at=NOW()'),
      [parentId]
    );
  });

  test('restores parent BON_COMMANDE to VALIDE when deleting a converted draft FACTURE', async () => {
    const connection = {
      query: jest.fn(async (sql: string) => {
        if (sql.includes('SELECT status,document_type,parent_id')) {
          return { rows: [{ status: 'BROUILLON', document_type: 'FACTURE', parent_id: parentId }] };
        }
        return { rows: [] };
      }),
      release: jest.fn(),
    } as unknown as PoolClient;
    const repo = new SalesWorkspaceRepository({
      connect: jest.fn().mockResolvedValue(connection),
    } as unknown as Pool);

    const deleted = await repo.deleteDocument(docId, userId);

    expect(deleted).toBe(true);
    expect(connection.query).toHaveBeenCalledWith(
      expect.stringContaining("SET status='VALIDE'"),
      [parentId]
    );
  });
});
