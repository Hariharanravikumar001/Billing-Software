import { describe, expect, it } from 'vitest';
import { addPaise, calculateGstPaise, formatINR, multiplyPaise, paiseToRupeesString, rupeesToPaise } from '@retail/shared';

describe('integer paise money helpers', () => {
  it('converts INR strings to exact integer paise without floating-point errors', () => {
    expect(rupeesToPaise('0.10') + rupeesToPaise('0.20')).toBe(30);
    expect(rupeesToPaise('199.99')).toBe(19999);
    expect(rupeesToPaise('1000')).toBe(100000);
    expect(rupeesToPaise('-12.50')).toBe(-1250);
    expect(paiseToRupeesString(19999)).toBe('199.99');
    expect(formatINR(125050)).toContain('1,250.50');
  });

  it('multiplies quantity in basis points accurately (grams/kg)', () => {
    // ₹85.00/kg * 1.250 kg (1250 bps) = ₹106.25 (10625 paise)
    expect(multiplyPaise(8500, 1250)).toBe(10625);
    // ₹33.33/kg * 0.500 kg = ₹16.67 (rounded half-up from 1666.5)
    expect(multiplyPaise(3333, 500)).toBe(1667);
    expect(addPaise(10625, 1667)).toBe(12292);
  });

  it('computes intra-state exclusive and inclusive GST with exact sum invariants', () => {
    const exclusive = calculateGstPaise({ amountPaise: 10000, rateBps: 1800, inclusive: false, interState: false });
    expect(exclusive).toEqual({
      taxablePaise: 10000,
      cgstPaise: 900,
      sgstPaise: 900,
      igstPaise: 0,
      totalTaxPaise: 1800,
      grossPaise: 11800,
    });

    const inclusive = calculateGstPaise({ amountPaise: 11800, rateBps: 1800, inclusive: true, interState: false });
    expect(inclusive.taxablePaise + inclusive.cgstPaise + inclusive.sgstPaise).toBe(inclusive.grossPaise);
    expect(inclusive.taxablePaise).toBe(10000);
    expect(inclusive.totalTaxPaise).toBe(1800);

    const oddSplit = calculateGstPaise({ amountPaise: 101, rateBps: 500, inclusive: false, interState: false });
    expect(oddSplit.cgstPaise + oddSplit.sgstPaise).toBe(oddSplit.totalTaxPaise);
    expect(oddSplit.taxablePaise + oddSplit.totalTaxPaise).toBe(oddSplit.grossPaise);
  });

  it('computes inter-state IGST accurately', () => {
    const igst = calculateGstPaise({ amountPaise: 50000, rateBps: 1200, inclusive: false, interState: true });
    expect(igst.cgstPaise).toBe(0);
    expect(igst.sgstPaise).toBe(0);
    expect(igst.igstPaise).toBe(6000);
    expect(igst.grossPaise).toBe(56000);
  });
});
