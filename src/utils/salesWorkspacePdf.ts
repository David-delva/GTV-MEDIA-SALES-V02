// =============================================================================
// GTV Media Sales — PDF des documents de vente
// Générateur PDF minimaliste (sans dépendance externe), aligné sur la charte
// des documents commerciaux GTV : devis, bon de commande, facture, avoir.
// =============================================================================

import { amountInWords } from './amountInWords';

export interface SalesWorkspacePdfLine {
  description: string;
  quantity: number;
  unit: string | null;
  unitPrice: number;
  discountPct: number;
  lineTotal: number;
}

export interface SalesWorkspacePdfData {
  documentType: 'DEVIS' | 'BON_COMMANDE' | 'FACTURE' | 'AVOIR';
  number: string | null;
  status: string;
  displayStatus: string;
  documentDate: string;
  dueDate: string | null;
  subject: string | null;
  externalReference: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  clientCode: string | null;
  clientName: string;
  clientTaxId: string | null;
  clientRccm: string | null;
  clientAddress: string | null;
  clientCity: string | null;
  clientCountry: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
  lines: SalesWorkspacePdfLine[];
  totalGross: number;
  totalDiscount: number;
  totalCommission: number;
  totalHT: number;
  tvaRate: number;
  totalTva: number;
  cssRate: number;
  totalCss: number;
  totalTtc: number;
  paidAmount: number;
  creditedAmount: number;
  balance: number;
  terms: string | null;
  notes: string | null;
  currency: string;
  issuerName: string;
  issuerTaxId: string | null;
  issuerAddress: string | null;
  issuerPhone: string | null;
  issuerRccm: string | null;
  issuerBank: string | null;
  issuerRib: string | null;
  issuerFooter: string | null;
  signatory: string | null;
}

const colors = {
  blue: '0.00 0.33 0.72',
  green: '0.00 0.60 0.27',
  dark: '0.08 0.13 0.21',
  gray: '0.38 0.43 0.50',
  light: '0.91 0.93 0.96',
  pale: '0.96 0.97 0.99',
  rule: '0.82 0.86 0.90',
  white: '1 1 1',
};

const TITLES: Record<SalesWorkspacePdfData['documentType'], string> = {
  DEVIS: 'DEVIS',
  BON_COMMANDE: 'BON DE COMMANDE',
  FACTURE: 'FACTURE',
  AVOIR: 'AVOIR',
};

function pdfText(value: unknown): string {
  return String(value ?? '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)')
    .slice(0, 220);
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
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(Number(value) || 0)} ${currency}`;
}

function dateLabel(value: string | null): string {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T12:00:00`);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString('fr-FR');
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

export function buildSalesWorkspacePdf(data: SalesWorkspacePdfData): Buffer {
  const pages: string[][] = [];
  const title = TITLES[data.documentType];
  const draft = data.status === 'BROUILLON';
  const currency = data.currency || 'XAF';

  const startPage = (first: boolean): { commands: string[]; y: number } => {
    const commands: string[] = [];
    pages.push(commands);

    if (draft) {
      commands.push(`q 0.707 0.707 -0.707 0.707 185 300 cm ${colors.light} rg BT /F2 48 Tf 1 0 0 1 0 0 Tm (BROUILLON) Tj ET Q`);
    }

    if (first) {
      rect(commands, 48, 786, 499, 5, colors.blue);
      rect(commands, 48, 742, 42, 34, colors.blue);
      text(commands, 53, 755, 'GTV', 18, true, colors.white);
      text(commands, 101, 766, data.issuerName, 12, true, colors.blue);
      text(commands, 101, 750, 'MEDIA SALES', 8, true, colors.gray);
      if (data.issuerAddress) text(commands, 101, 736, data.issuerAddress, 7.5, false, colors.gray);
      if (data.issuerTaxId) text(commands, 101, 724, `NIF : ${data.issuerTaxId}`, 7.5, false, colors.gray);
      if (data.issuerRccm) text(commands, 101, 712, `RCCM : ${data.issuerRccm}`, 7.5, false, colors.gray);

      text(commands, 360, 766, title, 16, true, colors.blue);
      text(commands, 360, 748, `N° ${data.number ?? 'brouillon'}`, 9, true);
      text(commands, 360, 733, `Date : ${dateLabel(data.documentDate)}`, 8, false, colors.gray);
      if (data.dueDate) {
        text(commands, 360, 719, `${data.documentType === 'DEVIS' ? 'Validité' : 'Échéance'} : ${dateLabel(data.dueDate)}`, 8, false, colors.gray);
      }

      rect(commands, 48, 630, 499, 66, colors.pale);
      text(commands, 60, 679, 'CLIENT', 8, true, colors.blue);
      text(commands, 60, 662, data.clientName, 11, true);
      if (data.clientCode) text(commands, 60, 650, `Code client : ${data.clientCode}`, 7.5, false, colors.gray);
      text(commands, 60, 638, data.clientAddress || [data.clientCity, data.clientCountry].filter(Boolean).join(', ') || 'Adresse non renseignée', 7.5, false, colors.gray);

      const contactLine = [data.contactName, data.contactEmail, data.contactPhone].filter(Boolean).join(' · ');
      text(commands, 315, 662, contactLine || 'Contact non renseigné', 7.5);
      if (data.clientTaxId) text(commands, 315, 650, `NIF : ${data.clientTaxId}`, 7.5, false, colors.gray);
      if (data.clientRccm) text(commands, 315, 638, `RCCM : ${data.clientRccm}`, 7.5, false, colors.gray);

      text(commands, 48, 610, `Objet : ${data.subject || 'Prestation de communication'}` , 9, true);
      if (data.periodStart || data.periodEnd) {
        text(commands, 48, 595, `Période : ${data.periodStart ? dateLabel(data.periodStart) : 'à définir'} au ${data.periodEnd ? dateLabel(data.periodEnd) : 'à définir'}`, 7.5, false, colors.gray);
      }
      if (data.externalReference) text(commands, 48, 582, `Référence client : ${data.externalReference}`, 7.5, false, colors.gray);

      return { commands, y: 560 };
    }

    text(commands, 48, 780, `${title} ${data.number ?? ''} — suite`, 10, true, colors.blue);
    line(commands, 48, 770, 547, 770);
    return { commands, y: 750 };
  };

  const drawTableHeader = (commands: string[], y: number) => {
    rect(commands, 48, y - 10, 499, 22, colors.blue);
    text(commands, 56, y - 3, 'DÉSIGNATION', 7, true, colors.white);
    text(commands, 330, y - 3, 'QTÉ', 7, true, colors.white);
    text(commands, 362, y - 3, 'UNITÉ', 7, true, colors.white);
    text(commands, 405, y - 3, 'P.U. HT', 7, true, colors.white);
    text(commands, 455, y - 3, 'REM.', 7, true, colors.white);
    text(commands, 500, y - 3, 'TOTAL HT', 7, true, colors.white);
  };

  let page = startPage(true);
  drawTableHeader(page.commands, page.y);
  let y = page.y - 22;

  for (const item of data.lines) {
    const descriptionLines = wrap(item.description, 46);
    const rowHeight = Math.max(20, descriptionLines.length * 10 + 6);
    if (y - rowHeight < 200) {
      page = startPage(false);
      drawTableHeader(page.commands, page.y);
      y = page.y - 22;
    }
    descriptionLines.forEach((value, index) => text(page.commands, 56, y - 9 - index * 10, value, 7.5));
    text(page.commands, 330, y - 9, String(item.quantity), 7.5);
    text(page.commands, 362, y - 9, item.unit || '—', 7.5);
    text(page.commands, 405, y - 9, money(item.unitPrice, currency), 7.5);
    text(page.commands, 455, y - 9, item.discountPct ? `${item.discountPct.toFixed(1)} %` : '—', 7.5);
    text(page.commands, 500, y - 9, money(item.lineTotal, currency), 7.5);
    y -= rowHeight;
    line(page.commands, 48, y, 547, y);
  }

  if (y < 300) {
    page = startPage(false);
    y = page.y - 8;
  } else {
    y -= 20;
  }

  const totalsTop = y;
  const boxHeight = data.totalDiscount || data.totalCommission ? 122 : 100;
  rect(page.commands, 330, totalsTop - boxHeight, 217, boxHeight, colors.pale);
  let ty = totalsTop - 12;
  if (data.totalDiscount) {
    text(page.commands, 342, ty, 'Total brut', 8);
    text(page.commands, 460, ty, money(data.totalGross, currency), 8);
    ty -= 15;
    text(page.commands, 342, ty, 'Remise globale', 8);
    text(page.commands, 460, ty, `- ${money(data.totalDiscount, currency)}`, 8);
    ty -= 15;
  }
  if (data.totalCommission) {
    text(page.commands, 342, ty, 'Commission d’agence', 8);
    text(page.commands, 460, ty, `- ${money(data.totalCommission, currency)}`, 8);
    ty -= 15;
  }
  text(page.commands, 342, ty, 'TOTAL HT', 8, true);
  text(page.commands, 460, ty, money(data.totalHT, currency), 8, true);
  ty -= 15;
  text(page.commands, 342, ty, `TVA ${data.tvaRate.toFixed(2)} %`, 8);
  text(page.commands, 460, ty, money(data.totalTva, currency), 8);
  ty -= 15;
  text(page.commands, 342, ty, `CSS ${data.cssRate.toFixed(2)} %`, 8);
  text(page.commands, 460, ty, money(data.totalCss, currency), 8);
  ty -= 6;
  line(page.commands, 342, ty, 535, ty);
  ty -= 16;
  text(page.commands, 342, ty, 'TOTAL TTC', 10, true, colors.blue);
  text(page.commands, 452, ty, money(data.totalTtc, currency), 10, true, colors.blue);

  const words = wrap(amountInWords(data.totalTtc, currency), 95);
  text(page.commands, 48, totalsTop - 16, 'Montant en toutes lettres', 8, true, colors.blue);
  words.slice(0, 3).forEach((value, index) => text(page.commands, 48, totalsTop - 30 - index * 11, value, 8));

  let infoY = totalsTop - 30 - Math.min(words.length, 3) * 11 - 22;

  if (data.documentType === 'FACTURE' && data.status !== 'BROUILLON') {
    text(page.commands, 48, infoY, 'Règlement', 8, true, colors.blue);
    infoY -= 14;
    text(page.commands, 48, infoY, `Encaissé : ${money(data.paidAmount, currency)} · Avoirs : ${money(data.creditedAmount, currency)} · Reste dû : ${money(data.balance, currency)}`, 7.5);
    infoY -= 16;
  }

  const terms = wrap(data.terms || 'Conditions générales de vente GTV applicables.', 78);
  if (infoY < 180) {
    page = startPage(false);
    infoY = page.y - 10;
  }
  text(page.commands, 48, infoY, 'CONDITIONS DE RÈGLEMENT', 8, true, colors.blue);
  terms.slice(0, 4).forEach((value, index) => text(page.commands, 48, infoY - 14 - index * 10, value, 7.5, false, colors.gray));

  const signatureY = Math.min(infoY - 82, 150);
  text(page.commands, 360, signatureY, data.signatory || 'Le Directeur Commercial', 8, true);
  line(page.commands, 360, signatureY - 46, 535, signatureY - 46, colors.gray);
  text(page.commands, 396, signatureY - 58, 'Signature et cachet', 7, false, colors.gray);

  if (data.notes) {
    const notes = wrap(data.notes, 100);
    text(page.commands, 48, signatureY, 'NOTE', 7, true, colors.gray);
    notes.slice(0, 2).forEach((value, index) => text(page.commands, 48, signatureY - 12 - index * 9, value, 7, false, colors.gray));
  }

  text(page.commands, 48, 42, 'Document commercial généré par GTV Media Sales.', 7, false, colors.gray);
  text(page.commands, 420, 42, `${title} · ${data.number ?? 'Brouillon'} · Page ${pages.length}`, 7, false, colors.gray);
  if (data.issuerFooter) text(page.commands, 48, 30, data.issuerFooter, 6.5, false, colors.gray);
  if (data.issuerBank || data.issuerRib) {
    text(page.commands, 300, 30, [data.issuerBank, data.issuerRib].filter(Boolean).join(' · '), 6.5, false, colors.gray);
  }

  return serialize(pages);
}

function serialize(pages: string[][]): Buffer {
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
  for (let id = 1; id < objects.length; id++) {
    document += `${String(offsets[id]).padStart(10, '0')} 00000 n \n`;
  }
  document += `trailer\n<< /Size ${objects.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(document, 'latin1');
}
