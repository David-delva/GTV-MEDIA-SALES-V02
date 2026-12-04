import { buildSalesDocumentPdf } from './salesDocumentPdf';

describe('buildSalesDocumentPdf', () => {
  const sample = {
    kind: 'INVOICE' as const,
    number: 'GTV-FAC-2026-000001',
    clientReference: null,
    quoteNumber: 'DEV-2026-000001',
    status: 'DRAFT',
    createdAt: '28/11/2026',
    dueDate: null,
    companyName: 'Annonceur Gabon',
    clientTaxId: 'NIF-123',
    city: 'Libreville',
    country: 'Gabon',
    contactName: 'Jean Dupont',
    contactEmail: 'jean@example.invalid',
    contactPhone: '+241 06000000',
    objective: 'Campagne publicitaire',
    periodStart: '2026-12-01',
    periodEnd: '2026-12-31',
    currency: 'XAF',
    totalHT: 1000,
    tvaRate: 18,
    amountTva: 180,
    cssRate: 1,
    amountCss: 10,
    totalTTC: 1190,
    conditions: 'Paiement selon les conditions convenues.',
    issuerName: 'Gabon Televisions',
    issuerTaxId: 'GTV-NIF',
    issuerAddress: 'Libreville, Gabon',
    lines: [{ label: 'Spot TV · PRIME', quantity: 10, unit: 'passage', unitPriceHT: 100, totalHT: 1000 }],
  };

  test('generates a draft invoice PDF with both tax lines and the supplied client data', () => {
    const pdf = buildSalesDocumentPdf(sample).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('(BROUILLON)');
    expect(pdf).toContain('(TVA 18.00 %)');
    expect(pdf).toContain('(CSS 1.00 %)');
    expect(pdf).toContain('GTV-FAC-2026-000001');
    expect(pdf).toContain('(NIF client : NIF-123)');
  });

  test('splits large line lists into multiple PDF pages', () => {
    const pdf = buildSalesDocumentPdf({
      ...sample,
      lines: Array.from({ length: 60 }, (_, index) => ({
        label: `Format publicitaire ${index + 1}`,
        quantity: index + 1,
        unit: 'passage',
        unitPriceHT: 100,
        totalHT: (index + 1) * 100,
      })),
    }).toString('latin1');
    expect(pdf).toMatch(/\/Count [2-9]/);
  });
});
