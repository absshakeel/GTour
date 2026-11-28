/**
 * Money arithmetic in integer minor units.
 *
 * Binary floating point cannot represent most decimal money values exactly
 * (`0.1 + 0.2 !== 0.3`), so summing, comparing, or partially refunding amounts
 * as `number` drifts. Everything that *calculates* money in the payment module
 * therefore goes through these helpers and stores integers — the smallest unit
 * of the currency (paisa for BDT, cents for USD).
 *
 * Existing booking pricing keeps its decimal `number` fields; conversion happens
 * at the payment boundary via `toMinor()`.
 */

/** Currencies whose minor unit is not 1/100. Anything unlisted is 1/100. */
const EXPONENTS: Record<string, number> = {
  BIF: 0,
  CLP: 0,
  DJF: 0,
  GNF: 0,
  ISK: 0,
  JPY: 0,
  KMF: 0,
  KRW: 0,
  PYG: 0,
  RWF: 0,
  UGX: 0,
  UYI: 0,
  VND: 0,
  VUV: 0,
  XAF: 0,
  XOF: 0,
  XPF: 0,
  BHD: 3,
  IQD: 3,
  JOD: 3,
  KWD: 3,
  LYD: 3,
  OMR: 3,
  TND: 3,
};

/** Number of decimal places the currency's minor unit has. */
export function currencyExponent(currency: string): number {
  return EXPONENTS[currency?.toUpperCase()] ?? 2;
}

/**
 * Converts a decimal amount to integer minor units.
 *
 * Rounds half-away-from-zero on the *decimal string* rather than the binary
 * float, so `toMinor(1.005, 'USD')` is `101` rather than `100`.
 */
export function toMinor(amount: number, currency: string): number {
  assertFinite(amount);
  const exponent = currencyExponent(currency);

  // Read the decimal digits rather than multiplying the float: `1.005 * 100` is
  // `100.49999999999999` in binary floating point, which would round to 100.
  const decimal = Math.abs(amount).toFixed(exponent + 1);
  const [whole, fraction = ''] = decimal.split('.');
  const kept = fraction.slice(0, exponent);
  const roundUp = Number(fraction.charAt(exponent) || '0') >= 5;

  const minor = Number(whole) * 10 ** exponent + Number(kept || '0') + (roundUp ? 1 : 0);
  return amount < 0 ? -minor : minor;
}

/** Converts integer minor units back to a decimal amount. */
export function fromMinor(minor: number, currency: string): number {
  const exponent = currencyExponent(currency);
  return minor / 10 ** exponent;
}

/** Sums minor-unit amounts. */
export function addMinor(...amounts: number[]): number {
  return amounts.reduce((total, amount) => total + amount, 0);
}

/** Subtracts minor-unit amounts, left to right. */
export function subMinor(minor: number, ...deductions: number[]): number {
  return deductions.reduce((total, amount) => total - amount, minor);
}

/** Compares two minor-unit amounts. Returns -1, 0, or 1. */
export function compareMinor(a: number, b: number): number {
  return a === b ? 0 : a < b ? -1 : 1;
}

/**
 * Formats minor units for display, e.g. `6400` BDT → `"64.00"`.
 *
 * Deliberately ungrouped: this is the raw decimal a gateway expects in
 * `total_amount` / `refund_amount`. Use `formatMinorGrouped` for anything a
 * person reads.
 */
export function formatMinor(minor: number, currency: string): string {
  return fromMinor(minor, currency).toFixed(currencyExponent(currency));
}

/**
 * Formats minor units the way a human expects to read money, e.g.
 * `1_240_000` BDT → `"12,400.00"`. Never send this to a gateway.
 */
export function formatMinorGrouped(minor: number, currency: string): string {
  const [whole, fraction] = formatMinor(minor, currency).split('.');
  const sign = whole.startsWith('-') ? '-' : '';
  const grouped = `${sign}${whole.replace('-', '').replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
  return fraction ? `${grouped}.${fraction}` : grouped;
}

/**
 * The same grouping for an amount already in major units, as bookings store it.
 */
export function formatMajorGrouped(amount: number, currency: string): string {
  return formatMinorGrouped(toMinor(amount, currency), currency);
}

function assertFinite(amount: number): void {
  if (!Number.isFinite(amount)) {
    throw new TypeError(`Cannot convert a non-finite amount to minor units: ${amount}`);
  }
}
