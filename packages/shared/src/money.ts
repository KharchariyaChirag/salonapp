import type { RateMode } from './enums.js';

/**
 * Computes unit earning in integer paise using exact BigInt arithmetic and
 * half-away-from-zero rounding for percentage rates.
 *
 * - FIXED: `rateValue` is fixed earning in integer paise.
 * - PERCENT: `rateValue` is basis points in [0, 10000] (e.g. 4000 = 40.00%).
 */
export function calculateUnitEarningPaise(
  unitPricePaise: number,
  rateMode: RateMode,
  rateValue: number,
): number {
  if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0) {
    throw new RangeError('unitPricePaise must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(rateValue) || rateValue < 0) {
    throw new RangeError('rateValue must be a non-negative safe integer');
  }

  if (rateMode === 'FIXED') {
    return rateValue;
  }

  if (rateValue > 10_000) {
    throw new RangeError('PERCENT rateValue in basis points must be between 0 and 10000');
  }

  const numerator = BigInt(unitPricePaise) * BigInt(rateValue);
  const denominator = 10_000n;
  const quotient = numerator / denominator;
  const remainder = numerator % denominator;
  const rounded = remainder * 2n >= denominator ? quotient + 1n : quotient;

  return Number(rounded);
}

/**
 * Computes entry totals in integer paise from integer unit amounts and bounded quantity.
 */
export function calculateEntryTotalsPaise(params: {
  unitPricePaise: number;
  unitEarningPaise: number;
  quantity: number;
}): { totalRevenuePaise: number; totalEarningPaise: number } {
  const { unitPricePaise, unitEarningPaise, quantity } = params;
  if (!Number.isSafeInteger(quantity) || quantity < 1 || quantity > 1000) {
    throw new RangeError('quantity must be an integer between 1 and 1000');
  }
  if (!Number.isSafeInteger(unitPricePaise) || unitPricePaise < 0) {
    throw new RangeError('unitPricePaise must be a non-negative safe integer');
  }
  if (!Number.isSafeInteger(unitEarningPaise) || unitEarningPaise < 0) {
    throw new RangeError('unitEarningPaise must be a non-negative safe integer');
  }

  return {
    totalRevenuePaise: unitPricePaise * quantity,
    totalEarningPaise: unitEarningPaise * quantity,
  };
}

/**
 * Formats integer paise into Indian Rupee display string (e.g. 120000 -> "₹1,200", 8050 -> "₹80.50").
 */
export function formatInrFromPaise(paise: number): string {
  if (!Number.isSafeInteger(paise)) {
    throw new RangeError('paise must be a safe integer');
  }
  const sign = paise < 0 ? '-' : '';
  const absPaise = Math.abs(paise);
  const hasRemainder = absPaise % 100 !== 0;
  const rupees = absPaise / 100;

  const formatted = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: hasRemainder ? 2 : 0,
    maximumFractionDigits: hasRemainder ? 2 : 0,
  }).format(rupees);

  return `${sign}₹${formatted}`;
}
