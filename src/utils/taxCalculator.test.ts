import { calculateTaxes } from './taxCalculator';

describe('calculateTaxes', () => {
  test('calculates and rounds TVA and CSS separately from the HT base', () => {
    expect(calculateTaxes(1000, 18, 1)).toEqual({
      amountTva: 180,
      amountCss: 10,
      totalTTC: 1190,
    });
  });

  test('preserves cent-level rounding for partial credit amounts', () => {
    expect(calculateTaxes(33.33, 18, 1)).toEqual({
      amountTva: 6,
      amountCss: 0.33,
      totalTTC: 39.66,
    });
  });
});
