import {
  addMinor,
  compareMinor,
  currencyExponent,
  formatMajorGrouped,
  formatMinor,
  formatMinorGrouped,
  fromMinor,
  subMinor,
  toMinor,
} from '../src/utils/money';

describe('money — integer minor units', () => {
  describe('toMinor', () => {
    it('converts a whole amount with the currency exponent', () => {
      expect(toMinor(3200, 'BDT')).toBe(320_000);
      expect(toMinor(64, 'USD')).toBe(6_400);
    });

    it('converts an amount with decimals without binary rounding drift', () => {
      expect(toMinor(19.99, 'USD')).toBe(1_999);
      expect(toMinor(6400.5, 'BDT')).toBe(640_050);
      expect(toMinor(1234.567, 'BDT')).toBe(123_457);
    });

    it('rounds half away from zero on the decimal representation', () => {
      // `1.005 * 100` is 100.49999999999999 in floating point, so a naive
      // multiply-and-round would give 100 instead of 101.
      expect(toMinor(1.005, 'USD')).toBe(101);
      expect(toMinor(0.615, 'USD')).toBe(62);
      expect(toMinor(0.005, 'USD')).toBe(1);
      expect(toMinor(0.004, 'USD')).toBe(0);
    });

    it('honours zero-decimal and three-decimal currencies', () => {
      expect(toMinor(100.4, 'JPY')).toBe(100);
      expect(toMinor(100.5, 'JPY')).toBe(101);
      expect(toMinor(1.005, 'BHD')).toBe(1_005);
    });

    it('keeps the sign for negative amounts', () => {
      expect(toMinor(-5.555, 'USD')).toBe(-556);
      expect(toMinor(-19.99, 'USD')).toBe(-1_999);
    });

    it('treats an unknown currency as two decimals', () => {
      expect(currencyExponent('ZZZ')).toBe(2);
      expect(toMinor(1, '')).toBe(100);
    });

    it('refuses a non-finite amount', () => {
      expect(() => toMinor(Number.NaN, 'USD')).toThrow(TypeError);
      expect(() => toMinor(Number.POSITIVE_INFINITY, 'BDT')).toThrow(TypeError);
    });
  });

  describe('fromMinor / formatMinor', () => {
    it('round-trips through minor units', () => {
      expect(fromMinor(toMinor(19.99, 'USD'), 'USD')).toBeCloseTo(19.99, 10);
      expect(fromMinor(640_050, 'BDT')).toBe(6400.5);
    });

    it('formats to the currency exponent', () => {
      expect(formatMinor(640_000, 'BDT')).toBe('6400.00');
      expect(formatMinor(1_999, 'USD')).toBe('19.99');
      expect(formatMinor(100, 'JPY')).toBe('100');
    });

    it('groups thousands only for display', () => {
      // Gateways reject grouped digits, so the raw form stays ungrouped.
      expect(formatMinor(1_240_000, 'BDT')).toBe('12400.00');
      expect(formatMinorGrouped(1_240_000, 'BDT')).toBe('12,400.00');
      expect(formatMinorGrouped(100, 'JPY')).toBe('100');
      expect(formatMajorGrouped(1_240_000, 'BDT')).toBe('1,240,000.00');
      expect(formatMajorGrouped(12_400, 'BDT')).toBe('12,400.00');
    });
  });

  describe('integer arithmetic', () => {
    it('adds without the 0.1 + 0.2 float error', () => {
      // The whole point of minor units: the float sum is 0.30000000000000004.
      expect(addMinor(toMinor(0.1, 'USD'), toMinor(0.2, 'USD'))).toBe(30);
      expect(addMinor()).toBe(0);
    });

    it('subtracts left to right', () => {
      expect(subMinor(10_000, 2_500, 1_500)).toBe(6_000);
    });

    it('compares amounts', () => {
      expect(compareMinor(100, 100)).toBe(0);
      expect(compareMinor(99, 100)).toBe(-1);
      expect(compareMinor(101, 100)).toBe(1);
    });
  });
});
