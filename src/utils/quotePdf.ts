import { createHash } from 'node:crypto';

export interface QuotePdfLine {
  label: string;
  quantity: number;
  unit?: string;
  unitPriceHT: number;
  discountPct: number;
  totalHT: number;
}

export interface QuotePdfData {
  issuerName?: string;
  issuerTaxId?: string | null;
  issuerAddress?: string | null;
  quoteNumber: string;
  version: number;
  createdAt: string;
  validUntil: string | null;
  companyName: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string | null;
  objective: string;
  periodStart: string | null;
  periodEnd: string | null;
  currency: string;
  totalHT: number;
  tvaRate: number;
  amountTva: number;
  cssRate: number;
  amountCss: number;
  totalTTC: number;
  conditions: string | null;
  lines: QuotePdfLine[];
}

const money = (value: number, currency: string) =>
  `${new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 0, maximumFractionDigits: 0 }).format(value)} ${currency}`;

function safeText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .slice(0, 120);
}

function wrap(value: string, width: number): string[] {
  const words = value.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!word) continue;
    if (current && (current.length + word.length + 1) > width) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export function buildQuotePdf(data: QuotePdfData): { buffer: Buffer; sha256: string } {
  const issuerName = data.issuerName || 'GABON TELEVISION - GTV MEDIA SALES';
  const rows: string[] = [
    safeText(issuerName),
    ...(data.issuerAddress ? [safeText(data.issuerAddress)] : []),
    ...(data.issuerTaxId ? [`Identifiant fiscal : ${safeText(data.issuerTaxId)}`] : []),
    'PROPOSITION COMMERCIALE',
    '',
    `DEVIS : ${safeText(data.quoteNumber)}    VERSION : ${data.version}`,
    `Date d emission : ${safeText(data.createdAt)}`,
    `Valable jusqu au : ${safeText(data.validUntil ?? 'Non precise')}`,
    '',
    `ANNONCEUR : ${safeText(data.companyName)}`,
    `Contact : ${safeText(data.contactName)}`,
    `Email : ${safeText(data.contactEmail)}`,
    `Telephone : ${safeText(data.contactPhone ?? 'Non renseigne')}`,
    `Objectif : ${safeText(data.objective)}`,
    `Periode : ${safeText(data.periodStart ?? 'A definir')} au ${safeText(data.periodEnd ?? 'A definir')}`,
    '',
    'DETAIL DES PRESTATIONS',
    'Prestation                         Qte    PU HT       Remise       Total HT',
    '----------------------------------------------------------------------------',
  ];

  for (const line of data.lines) {
    const description = wrap(line.label, 30);
    const first = description.shift() ?? 'Prestation';
    rows.push(
      `${first.padEnd(32).slice(0, 32)} ${String(line.quantity).padStart(4)} ${String(Math.round(line.unitPriceHT)).padStart(10)} ${String(line.discountPct).padStart(6)}% ${String(Math.round(line.totalHT)).padStart(12)}`
    );
    for (const continuation of description) rows.push(`  ${continuation}`);
  }

  rows.push(
    '',
    '----------------------------------------------------------------------------',
    `TOTAL HT : ${money(data.totalHT, data.currency)}`,
    `TVA (${data.tvaRate.toFixed(2)} %) : ${money(data.amountTva, data.currency)}`,
    `CSS (${data.cssRate.toFixed(2)} %) : ${money(data.amountCss, data.currency)}`,
    `TOTAL TTC : ${money(data.totalTTC, data.currency)}`,
    '',
    'CONDITIONS COMMERCIALES',
    ...wrap(data.conditions ?? 'Conditions generales de vente GTV applicables.', 88),
    '',
    'Ce document est une proposition commerciale. La diffusion est soumise a validation',
    'du devis et a la disponibilite effective des espaces publicitaires.',
    safeText(issuerName),
  );

  const pages: string[][] = [];
  for (let index = 0; index < rows.length; index += 42) pages.push(rows.slice(index, index + 42));
  const objects: string[] = [];
  const pageIds: number[] = [];
  const fontId = 3;
  const pagesId = 2;
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[fontId] = '<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>';

  pages.forEach((pageRows, pageIndex) => {
    const pageId = 4 + pageIndex * 2;
    const streamId = pageId + 1;
    pageIds.push(pageId);
    const commands = [
      '0.0 0.33 0.72 rg',
      '48 812 500 5 re f',
      '0 0 0 rg',
      'BT',
      '/F1 9 Tf',
      '48 790 Td',
      '13 TL',
      ...pageRows.map((line, lineIndex) => `(${safeText(line)}) Tj${lineIndex < pageRows.length - 1 ? ' T*' : ''}`),
      'ET',
    ].join('\n');
    const streamLength = Buffer.byteLength(commands, 'latin1');
    objects[pageId] = `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${fontId} 0 R >> >> /Contents ${streamId} 0 R >>`;
    objects[streamId] = `<< /Length ${streamLength} >>\nstream\n${commands}\nendstream`;
  });

  objects[pagesId] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;
  const maxId = objects.length - 1;
  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id <= maxId; id++) {
    offsets[id] = Buffer.byteLength(document, 'latin1');
    document += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(document, 'latin1');
  document += `xref\n0 ${maxId + 1}\n0000000000 65535 f \n`;
  for (let id = 1; id <= maxId; id++) document += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  document += `trailer\n<< /Size ${maxId + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  const buffer = Buffer.from(document, 'latin1');
  return { buffer, sha256: createHash('sha256').update(buffer).digest('hex') };
}
