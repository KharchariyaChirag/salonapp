import { describe, expect, it } from 'vitest';
import {
  calculateEntryTotalsPaise,
  calculateUnitEarningPaise,
  formatInrFromPaise,
  getBusinessLocalDate,
} from '../src/index.js';

describe('money & rounding helpers', () => {
  it('computes fixed unit earnings accurately', () => {
    expect(calculateUnitEarningPaise(20_000, 'FIXED', 8_000)).toBe(8_000);
    expect(calculateUnitEarningPaise(10_000, 'FIXED', 0)).toBe(0);
  });

  it('rounds percentage earnings half-away-from-zero to whole paise', () => {
    // ₹200 at 40.00% -> ₹80
    expect(calculateUnitEarningPaise(20_000, 'PERCENT', 4_000)).toBe(8_000);
    // 1 paisa at 50.00% -> 0.5 -> rounds up to 1 paisa
    expect(calculateUnitEarningPaise(1, 'PERCENT', 5_000)).toBe(1);
    // 3 paise at 50.00% -> 1.5 -> rounds up to 2 paise
    expect(calculateUnitEarningPaise(3, 'PERCENT', 5_000)).toBe(2);
    // 100 paise at 33.33% -> 33.33 -> 33 paise
    expect(calculateUnitEarningPaise(100, 'PERCENT', 3_333)).toBe(33);
  });

  it('passes the Section 6 salon example totals', () => {
    const haircutA = calculateEntryTotalsPaise({
      unitPricePaise: 20_000,
      unitEarningPaise: calculateUnitEarningPaise(20_000, 'FIXED', 8_000),
      quantity: 5,
    });
    const beardA = calculateEntryTotalsPaise({
      unitPricePaise: 10_000,
      unitEarningPaise: calculateUnitEarningPaise(10_000, 'FIXED', 4_000),
      quantity: 2,
    });
    const haircutB = calculateEntryTotalsPaise({
      unitPricePaise: 20_000,
      unitEarningPaise: calculateUnitEarningPaise(20_000, 'FIXED', 6_000),
      quantity: 3,
    });

    const totalRevenue =
      haircutA.totalRevenuePaise + beardA.totalRevenuePaise + haircutB.totalRevenuePaise;
    const totalEarnings =
      haircutA.totalEarningPaise + beardA.totalEarningPaise + haircutB.totalEarningPaise;

    expect(totalRevenue).toBe(180_000); // ₹1,800
    expect(totalEarnings).toBe(66_000); // ₹660
    expect(formatInrFromPaise(totalRevenue)).toBe('₹1,800');
    expect(formatInrFromPaise(totalEarnings)).toBe('₹660');
  });

  it('formats paise into Indian Rupee strings cleanly', () => {
    expect(formatInrFromPaise(0)).toBe('₹0');
    expect(formatInrFromPaise(8_050)).toBe('₹80.50');
    expect(formatInrFromPaise(12_500_000)).toBe('₹1,25,000');
  });
});

describe('business local date helper', () => {
  it('converts UTC midnight boundary into Asia/Kolkata local business date', () => {
    // 2026-12-12 18:45:00 UTC is 2026-12-13 00:15:00 IST (+05:30)
    const utcDate = new Date('2026-12-12T18:45:00.000Z');
    expect(getBusinessLocalDate(utcDate, 'Asia/Kolkata')).toBe('2026-12-13');
  });
});
