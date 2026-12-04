import { strFromU8, unzipSync } from 'fflate';
import { createXlsxBytes } from './exports';

describe('createXlsxBytes', () => {
  test('builds a valid workbook with typed cells and escaped text', () => {
    const workbook = unzipSync(createXlsxBytes('Commandes', ['Référence', 'Montant', 'Note'], [
      ['BC-001', 1250.5, '<contrôle & validation>'],
      ['=HYPERLINK("https://example.invalid")', 0, null],
    ]));
    const worksheet = strFromU8(workbook['xl/worksheets/sheet1.xml']);
    const workbookXml = strFromU8(workbook['xl/workbook.xml']);

    expect(workbookXml).toContain('name="Commandes"');
    expect(worksheet).toContain('r="B2"><v>1250.5</v>');
    expect(worksheet).toContain('&lt;contrôle &amp; validation&gt;');
    expect(worksheet).toContain('t="inlineStr"');
    expect(worksheet).not.toContain('<f>');
  });
});
