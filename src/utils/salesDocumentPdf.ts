export interface SalesDocumentLine {
  label: string;
  quantity: number;
  unit: string;
  unitPriceHT: number;
  totalHT: number;
}

export interface SalesDocumentPdfData {
  kind: 'INVOICE' | 'ORDER';
  number: string;
  clientReference: string | null;
  quoteNumber: string;
  status: string;
  createdAt: string;
  dueDate: string | null;
  companyName: string;
  clientTaxId: string | null;
  city: string | null;
  country: string | null;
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
  issuerName: string;
  issuerTaxId: string | null;
  issuerAddress: string | null;
  lines: SalesDocumentLine[];
}

const colors = {
  blue: '0.00 0.33 0.72',
  dark: '0.08 0.13 0.21',
  gray: '0.38 0.43 0.50',
  light: '0.91 0.93 0.96',
  rule: '0.82 0.86 0.90',
  white: '1 1 1',
};

function pdfText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .slice(0, 180);
}

function wrap(value: string, width: number): string[] {
  const words = value.split(/\s+/);
  const lines: string[] = [];
  let current = '';
  for (const word of words) {
    if (!word) continue;
    if (current && current.length + word.length + 1 > width) {
      lines.push(current);
      current = word;
    } else {
      current = current ? `${current} ${word}` : word;
    }
  }
  if (current) lines.push(current);
  return lines.length ? lines : [''];
}

function money(value: number, currency: string): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value)} ${currency}`;
}

function text(commands: string[], x: number, y: number, value: string, size = 9, bold = false, color = colors.dark) {
  commands.push(`${color} rg BT /${bold ? 'F2' : 'F1'} ${size} Tf 1 0 0 1 ${x} ${y} Tm (${pdfText(value)}) Tj ET`);
}

function rect(commands: string[], x: number, y: number, width: number, height: number, color: string) {
  commands.push(`${color} rg ${x} ${y} ${width} ${height} re f`);
}

function line(commands: string[], x1: number, y1: number, x2: number, y2: number, color = colors.rule) {
  commands.push(`${color} RG 0.6 w ${x1} ${y1} m ${x2} ${y2} l S`);
}

export function buildSalesDocumentPdf(data: SalesDocumentPdfData): Buffer {
  const pages: string[][] = [];
  const draft = data.status === 'DRAFT' || (data.kind === 'ORDER' && data.status !== 'ACCEPTED');
  const documentTitle = data.kind === 'INVOICE' ? 'FACTURE' : 'BON DE COMMANDE';

  const startPage = (first: boolean): { commands: string[]; y: number } => {
    const commands: string[] = [];
    pages.push(commands);
    if (draft) {
      commands.push(`q 0.707 0.707 -0.707 0.707 190 300 cm ${colors.light} rg BT /F2 48 Tf 1 0 0 1 0 0 Tm (BROUILLON) Tj ET Q`);
    }
    if (first) {
      rect(commands, 48, 786, 499, 5, colors.blue);
      rect(commands, 48, 742, 42, 34, colors.blue);
      text(commands, 53, 755, 'GTV', 18, true, colors.white);
      text(commands, 101, 765, data.issuerName || 'GABON TELEVISION', 13, true, colors.blue);
      text(commands, 101, 749, 'MEDIA SALES', 8, true, colors.gray);
      if (data.issuerAddress) text(commands, 101, 735, data.issuerAddress, 8, false, colors.gray);
      if (data.issuerTaxId) text(commands, 101, 722, `NIF : ${data.issuerTaxId}`, 8, false, colors.gray);

      text(commands, 365, 765, documentTitle, 16, true, colors.blue);
      text(commands, 365, 747, `N° ${data.number}`, 9, true);
      text(commands, 365, 731, `Date : ${data.createdAt}`, 8, false, colors.gray);
      if (data.dueDate) text(commands, 365, 717, `Echeance : ${data.dueDate}`, 8, false, colors.gray);

      rect(commands, 48, 624, 499, 75, '0.96 0.97 0.99');
      text(commands, 60, 683, 'CLIENT', 8, true, colors.blue);
      text(commands, 60, 665, data.companyName, 11, true);
      text(commands, 60, 650, `A l'attention de ${data.contactName}`, 8);
      text(commands, 60, 636, [data.city, data.country].filter(Boolean).join(', ') || data.contactEmail, 8, false, colors.gray);
      text(commands, 315, 665, `Email : ${data.contactEmail}`, 8);
      text(commands, 315, 650, `Telephone : ${data.contactPhone || 'Non renseigne'}`, 8);
      if (data.clientTaxId) text(commands, 315, 636, `NIF client : ${data.clientTaxId}`, 8);
      if (data.clientReference) text(commands, 315, 623, `Reference client : ${data.clientReference}`, 8, false, colors.gray);

      text(commands, 48, 599, `Objet : ${data.objective || 'Prestation publicitaire'}`, 9, true);
      text(commands, 48, 582, `Periode : ${data.periodStart || 'A definir'} au ${data.periodEnd || 'A definir'}`, 8, false, colors.gray);
      text(commands, 48, 565, `Devis d'origine : ${data.quoteNumber}`, 8, false, colors.gray);
      return { commands, y: 536 };
    }

    text(commands, 48, 780, `${documentTitle} ${data.number} - suite`, 10, true, colors.blue);
    return { commands, y: 746 };
  };

  const drawTableHeader = (commands: string[], y: number) => {
    rect(commands, 48, y - 10, 499, 22, colors.blue);
    text(commands, 56, y - 3, 'DESIGNATION', 7, true, colors.white);
    text(commands, 324, y - 3, 'QTE', 7, true, colors.white);
    text(commands, 362, y - 3, 'UNITE', 7, true, colors.white);
    text(commands, 418, y - 3, 'PU HT', 7, true, colors.white);
    text(commands, 491, y - 3, 'MONTANT HT', 7, true, colors.white);
  };

  let page = startPage(true);
  drawTableHeader(page.commands, page.y);
  let y = page.y - 22;
  for (const item of data.lines) {
    const descriptionLines = wrap(item.label, 42);
    const rowHeight = Math.max(19, descriptionLines.length * 11 + 5);
    if (y - rowHeight < 115) {
      page = startPage(false);
      drawTableHeader(page.commands, page.y);
      y = page.y - 22;
    }
    descriptionLines.forEach((value, index) => text(page.commands, 56, y - 8 - index * 11, value, 8));
    text(page.commands, 324, y - 8, String(item.quantity), 8);
    text(page.commands, 362, y - 8, item.unit, 8);
    text(page.commands, 418, y - 8, money(item.unitPriceHT, data.currency), 8);
    text(page.commands, 491, y - 8, money(item.totalHT, data.currency), 8);
    y -= rowHeight;
    line(page.commands, 48, y, 547, y);
  }

  if (y < 248) {
    page = startPage(false);
    y = page.y - 12;
  } else {
    y -= 18;
  }

  const totalsTop = y;
  rect(page.commands, 343, totalsTop - 91, 204, 100, '0.96 0.97 0.99');
  text(page.commands, 355, totalsTop - 10, 'TOTAL HT', 8, true);
  text(page.commands, 450, totalsTop - 10, money(data.totalHT, data.currency), 8, true);
  text(page.commands, 355, totalsTop - 29, `TVA ${data.tvaRate.toFixed(2)} %`, 8);
  text(page.commands, 450, totalsTop - 29, money(data.amountTva, data.currency), 8);
  text(page.commands, 355, totalsTop - 48, `CSS ${data.cssRate.toFixed(2)} %`, 8);
  text(page.commands, 450, totalsTop - 48, money(data.amountCss, data.currency), 8);
  line(page.commands, 355, totalsTop - 57, 535, totalsTop - 57);
  text(page.commands, 355, totalsTop - 77, 'TOTAL TTC', 10, true, colors.blue);
  text(page.commands, 450, totalsTop - 77, money(data.totalTTC, data.currency), 10, true, colors.blue);

  const conditions = wrap(data.conditions || 'Conditions generales de vente GTV applicables.', 70);
  const conditionsY = totalsTop - 114;
  text(page.commands, 48, conditionsY, 'CONDITIONS', 8, true, colors.blue);
  conditions.slice(0, 3).forEach((value, index) => text(page.commands, 48, conditionsY - 14 - index * 11, value, 8));
  text(page.commands, 360, conditionsY - 36, 'Pour Gabon Televisions', 8, true);
  line(page.commands, 360, conditionsY - 77, 535, conditionsY - 77, colors.gray);
  text(page.commands, 396, conditionsY - 90, 'Signature et cachet', 7, false, colors.gray);
  text(page.commands, 48, 42, 'Document commercial genere par GTV Media Sales.', 7, false, colors.gray);

  const objects: string[] = [];
  objects[1] = '<< /Type /Catalog /Pages 2 0 R >>';
  objects[3] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>';
  objects[4] = '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>';
  const pageIds: number[] = [];
  pages.forEach((commands, index) => {
    const pageId = 5 + index * 2;
    const streamId = pageId + 1;
    pageIds.push(pageId);
    const stream = commands.join('\n');
    const length = Buffer.byteLength(stream, 'latin1');
    objects[pageId] = `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${streamId} 0 R >>`;
    objects[streamId] = `<< /Length ${length} >>\nstream\n${stream}\nendstream`;
  });
  objects[2] = `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`;

  let document = '%PDF-1.4\n';
  const offsets = [0];
  for (let id = 1; id < objects.length; id++) {
    offsets[id] = Buffer.byteLength(document, 'latin1');
    document += `${id} 0 obj\n${objects[id]}\nendobj\n`;
  }
  const xrefOffset = Buffer.byteLength(document, 'latin1');
  document += `xref\n0 ${objects.length}\n0000000000 65535 f \n`;
  for (let id = 1; id < objects.length; id++) document += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  document += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(document, 'latin1');
}
