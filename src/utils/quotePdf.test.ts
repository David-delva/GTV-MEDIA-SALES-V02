import { buildQuotePdf } from './quotePdf';

describe('buildQuotePdf', () => {
  const sample = {
    quoteNumber: 'DEV-2026-000001',
    version: 1,
    createdAt: '28/11/2026',
    validUntil: '28/12/2026',
    companyName: 'Annonceur Gabon',
    contactName: 'Jean Dupont',
    contactEmail: 'jean@example.ga',
    contactPhone: '+241 06000000',
    objective: 'Notoriété',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    currency: 'XAF',
    totalHT: 100000,
    tvaRate: 0,
    amountTva: 0,
    cssRate: 1,
    amountCss: 1000,
    totalTTC: 101000,
    conditions: 'Offre valable 30 jours.',
    lines: [{ label: 'Spot TV · PRIME', quantity: 10, unitPriceHT: 10000, discountPct: 0, totalHT: 100000 }],
  };

  test('creates a valid PDF buffer and a SHA-256 digest', () => {
    const result = buildQuotePdf(sample);
    expect(result.buffer.subarray(0, 8).toString('latin1')).toBe('%PDF-1.4');
    expect(result.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.buffer.toString('latin1')).toContain('DEV-2026-000001');
    expect(result.buffer.toString('latin1')).toContain('TOTAL TTC');
    expect(result.buffer.toString('latin1')).toContain('CSS \\(1.00 %\\)');
  });

  test('splits long quote content across pages', () => {
    const result = buildQuotePdf({
      ...sample,
      lines: Array.from({ length: 90 }, (_, index) => ({
        label: `Format publicitaire ${index + 1}`,
        quantity: index + 1,
        unitPriceHT: 1000,
        discountPct: 0,
        totalHT: (index + 1) * 1000,
      })),
    });
    expect(result.buffer.toString('latin1')).toContain('/Count 3');
  });
});
