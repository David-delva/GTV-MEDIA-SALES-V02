import { amountInWords, numberToFrenchWords } from './amountInWords';

describe('numberToFrenchWords', () => {
  test('handles the classic French spelling traps', () => {
    expect(numberToFrenchWords(21)).toBe('vingt et un');
    expect(numberToFrenchWords(71)).toBe('soixante et onze');
    expect(numberToFrenchWords(80)).toBe('quatre-vingts');
    expect(numberToFrenchWords(81)).toBe('quatre-vingt-un');
    expect(numberToFrenchWords(91)).toBe('quatre-vingt-onze');
    expect(numberToFrenchWords(200)).toBe('deux cents');
    expect(numberToFrenchWords(201)).toBe('deux cent un');
  });

  test('handles thousands and millions without plural on mille', () => {
    expect(numberToFrenchWords(1000)).toBe('mille');
    expect(numberToFrenchWords(80000)).toBe('quatre-vingt mille');
    expect(numberToFrenchWords(200000)).toBe('deux cent mille');
    expect(numberToFrenchWords(1234567)).toBe(
      'un million deux cent trente-quatre mille cinq cent soixante-sept'
    );
  });
});

describe('amountInWords', () => {
  test('spells the amount and uses the CFA label', () => {
    expect(amountInWords(0)).toBe('Zéro franc CFA');
    expect(amountInWords(1)).toBe('Un franc CFA');
    expect(amountInWords(2009463.75)).toBe(
      'Deux millions neuf mille quatre cent soixante-quatre francs CFA'
    );
  });
});
