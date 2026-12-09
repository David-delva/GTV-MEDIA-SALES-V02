// =============================================================================
// GTV Media Sales — Montants en lettres (français)
// Utilisé sur les documents de vente (PDF) pour la mention légale en toutes
// lettres du montant TTC, comme sur les factures et devis de GTV Gestion.
// =============================================================================

const UNITS = [
  'zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf',
  'dix', 'onze', 'douze', 'treize', 'quatorze', 'quinze', 'seize', 'dix-sept',
  'dix-huit', 'dix-neuf',
];

const TENS = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt', 'quatre-vingt'];

function below100(n: number): string {
  if (n < 20) return UNITS[n];
  const tens = Math.floor(n / 10);
  const unit = n % 10;
  if (tens === 7 || tens === 9) {
    return `${TENS[tens]}${tens === 7 && unit === 1 ? ' et ' : '-'}${UNITS[10 + unit]}`;
  }
  if (unit === 0) return tens === 8 ? 'quatre-vingts' : TENS[tens];
  if (unit === 1 && tens !== 8) return `${TENS[tens]} et un`;
  return `${TENS[tens]}-${UNITS[unit]}`;
}

function below1000(n: number): string {
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  let result = '';
  if (hundreds > 0) {
    result = hundreds === 1 ? 'cent' : `${UNITS[hundreds]} cent${rest === 0 ? 's' : ''}`;
  }
  if (rest > 0) result += `${result ? ' ' : ''}${below100(rest)}`;
  return result;
}

export function numberToFrenchWords(value: number): string {
  let n = Math.round(Math.abs(Number(value) || 0));
  if (n === 0) return 'zéro';

  const parts: string[] = [];
  const groups: Array<[number, string]> = [
    [1_000_000_000, 'milliard'],
    [1_000_000, 'million'],
    [1_000, 'mille'],
  ];

  for (const [size, name] of groups) {
    const quantity = Math.floor(n / size);
    n %= size;
    if (!quantity) continue;
    if (name === 'mille') {
      parts.push(quantity === 1 ? 'mille' : `${below1000(quantity).replace(/(cent|vingt)s$/, '$1')} mille`);
    } else {
      parts.push(`${below1000(quantity)} ${name}${quantity > 1 ? 's' : ''}`);
    }
  }
  if (n) parts.push(below1000(n));
  return parts.join(' ');
}

/** « Un million deux cent mille francs CFA » */
export function amountInWords(value: number, currency = 'XAF'): string {
  const words = numberToFrenchWords(value);
  const isSingular = Math.round(Math.abs(Number(value) || 0)) <= 1;
  const label = currency === 'XAF' || currency === 'FCFA'
    ? (isSingular ? 'franc CFA' : 'francs CFA')
    : currency;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} ${label}`;
}
