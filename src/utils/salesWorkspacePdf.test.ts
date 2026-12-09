import { buildSalesWorkspacePdf, SalesWorkspacePdfData } from './salesWorkspacePdf';

const sample: SalesWorkspacePdfData = {
  documentType: 'FACTURE',
  number: null,
  status: 'BROUILLON',
  displayStatus: 'BROUILLON',
  documentDate: '2026-12-07',
  dueDate: '2026-12-21',
  subject: 'Campagne de fin d’année',
  externalReference: 'REF-2026-001',
  periodStart: '2026-12-01',
  periodEnd: '2026-12-31',
  clientCode: 'CLI-000010',
  clientName: 'Banana Shop',
  clientTaxId: 'NIF-123',
  clientRccm: 'RCCM-456',
  clientAddress: 'Boulevard de la Liberté',
  clientCity: 'Libreville',
  clientCountry: 'Gabon',
  contactName: 'Didier Azerty',
  contactEmail: 'azerty@example.invalid',
  contactPhone: '+241 06000000',
  lines: [
    {
      description: 'Spot publicitaire 30 s',
      quantity: 10,
      unit: 'passage',
      unitPrice: 150000,
      discountPct: 0,
      lineTotal: 1500000,
    },
  ],
  totalGross: 1500000,
  totalDiscount: 0,
  totalCommission: 0,
  totalHT: 1500000,
  tvaRate: 18,
  totalTva: 270000,
  cssRate: 1,
  totalCss: 15000,
  totalTtc: 1785000,
  paidAmount: 0,
  creditedAmount: 0,
  balance: 1785000,
  terms: 'Paiement à 30 jours.',
  notes: null,
  currency: 'XAF',
  issuerName: 'Gabon Télévisions',
  issuerTaxId: 'GTV-NIF',
  issuerAddress: 'Libreville, Gabon',
  issuerPhone: '+241 01100000',
  issuerRccm: 'GTV-RCCM',
  issuerBank: 'BGFI Bank',
  issuerRib: '40001 00001 00000000000 00',
  issuerFooter: 'Gabon Télévisions — Direction commerciale',
  signatory: 'Le Directeur Commercial',
};

describe('buildSalesWorkspacePdf', () => {
  test('renders a draft sales document with taxes and the amount in words', () => {
    const pdf = buildSalesWorkspacePdf(sample).toString('latin1');
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('(BROUILLON)');
    expect(pdf).toContain('(Banana Shop)');
    expect(pdf).toContain('(TVA 18.00 %)');
    expect(pdf).toContain('(CSS 1.00 %)');
    expect(pdf).toContain('1 785 000');
    expect(pdf).toContain('Un million sept cent quatre-vingt-cinq mille francs CFA');
  });

  test('uses the final number and no draft watermark once validated', () => {
    const pdf = buildSalesWorkspacePdf({
      ...sample,
      number: 'FAC-2026-000001',
      status: 'VALIDE',
      displayStatus: 'A_ENCAISSER',
      paidAmount: 500000,
      balance: 1285000,
    }).toString('latin1');
    expect(pdf).toContain('FAC-2026-000001');
    expect(pdf).not.toContain('(BROUILLON)');
  });

  test('splits long line lists into several pages', () => {
    const pdf = buildSalesWorkspacePdf({
      ...sample,
      lines: Array.from({ length: 45 }, (_, index) => ({
        description: `Prestation publicitaire ${index + 1}`,
        quantity: 1,
        unit: 'forfait',
        unitPrice: 10000,
        discountPct: 0,
        lineTotal: 10000,
      })),
    }).toString('latin1');
    expect(pdf).toMatch(/\/Count [2-9]/);
  });
});
