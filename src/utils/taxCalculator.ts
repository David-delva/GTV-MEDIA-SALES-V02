export interface TaxAmounts {
  amountTva: number;
  amountCss: number;
  totalTTC: number;
}

const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;

export function calculateTaxes(amountHT: number, tvaRate: number, cssRate: number): TaxAmounts {
  if (!Number.isFinite(amountHT) || amountHT < 0 ||
      !Number.isFinite(tvaRate) || tvaRate < 0 ||
      !Number.isFinite(cssRate) || cssRate < 0) {
    throw new RangeError('Montant HT et taux de taxe doivent être des nombres positifs.');
  }
  const amountTva = roundMoney(amountHT * tvaRate / 100);
  const amountCss = roundMoney(amountHT * cssRate / 100);
  return {
    amountTva,
    amountCss,
    totalTTC: roundMoney(amountHT + amountTva + amountCss),
  };
}
