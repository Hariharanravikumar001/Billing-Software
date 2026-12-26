/**
 * Integer-paise monetary helpers.
 * All financial values in Smart Retail OS are stored and calculated in integer paise
 * (₹1.00 = 100 paise) to avoid binary floating-point rounding bugs.
 */

export type Paise = number;

export function assertPaise(value: number, field = 'amountPaise'): Paise {
  if (!Number.isSafeInteger(value)) {
    throw new Error(`${field} must be a safe integer in paise, received: ${String(value)}`);
  }
  return value;
}

export function rupeesToPaise(rupeesInput: string | number): Paise {
  const raw = typeof rupeesInput === 'number' ? rupeesInput.toFixed(2) : rupeesInput.trim();
  if (!/^-?\d+(\.\d{1,2})?$/.test(raw)) {
    throw new Error(`Invalid INR amount format: "${raw}"`);
  }
  const negative = raw.startsWith('-');
  const unsigned = negative ? raw.slice(1) : raw;
  const [intPart, decPart = ''] = unsigned.split('.');
  const padded = (decPart + '00').slice(0, 2);
  const total = Number(intPart) * 100 + Number(padded);
  const result = negative ? -total : total;
  return assertPaise(result, 'rupeesToPaise');
}

export function paiseToRupeesString(paise: Paise): string {
  assertPaise(paise, 'paise');
  const negative = paise < 0;
  const abs = Math.abs(paise);
  const rupees = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, '0');
  return `${negative ? '-' : ''}${rupees}.${remainder}`;
}

export function formatINR(paise: Paise, locale = 'en-IN'): string {
  assertPaise(paise, 'paise');
  const value = Number(paiseToRupeesString(paise));
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
}

export function addPaise(...values: Paise[]): Paise {
  let sum = 0;
  for (const v of values) {
    sum += assertPaise(v);
  }
  return assertPaise(sum, 'sum');
}

export function multiplyPaise(unitPaise: Paise, quantityBasisPoints: number): Paise {
  assertPaise(unitPaise, 'unitPaise');
  if (!Number.isSafeInteger(quantityBasisPoints)) {
    throw new Error('quantityBasisPoints must be a safe integer (1 unit = 1000 basis points)');
  }
  // 1000 basis points = 1.000 unit (supports grams/kg up to 3 decimals without floats)
  const product = BigInt(unitPaise) * BigInt(quantityBasisPoints);
  const rounded = (product + (product >= 0n ? 500n : -500n)) / 1000n;
  return assertPaise(Number(rounded), 'multiplyPaise');
}

export interface GstBreakdown {
  taxablePaise: Paise;
  cgstPaise: Paise;
  sgstPaise: Paise;
  igstPaise: Paise;
  totalTaxPaise: Paise;
  grossPaise: Paise;
}

/**
 * Calculates GST split using basis points (e.g. 18% = 1800 bps, 5% = 500 bps, 0% = 0).
 * Keeps CGST + SGST + taxablePaise === grossPaise exactly (remainder paise assigned deterministically).
 */
export function calculateGstPaise(params: {
  amountPaise: Paise;
  rateBps: number;
  inclusive: boolean;
  interState: boolean;
}): GstBreakdown {
  const { amountPaise, rateBps, inclusive, interState } = params;
  assertPaise(amountPaise, 'amountPaise');
  if (!Number.isSafeInteger(rateBps) || rateBps < 0 || rateBps > 10000) {
    throw new Error(`Invalid GST rateBps: ${rateBps}`);
  }

  let taxablePaise: number;
  let totalTaxPaise: number;
  let grossPaise: number;

  if (rateBps === 0) {
    taxablePaise = amountPaise;
    totalTaxPaise = 0;
    grossPaise = amountPaise;
  } else if (inclusive) {
    grossPaise = amountPaise;
    const denom = BigInt(10000 + rateBps);
    const num = BigInt(grossPaise) * 10000n;
    taxablePaise = Number((num + (num >= 0n ? denom / 2n : -denom / 2n)) / denom);
    totalTaxPaise = grossPaise - taxablePaise;
  } else {
    taxablePaise = amountPaise;
    const num = BigInt(taxablePaise) * BigInt(rateBps);
    totalTaxPaise = Number((num + (num >= 0n ? 5000n : -5000n)) / 10000n);
    grossPaise = taxablePaise + totalTaxPaise;
  }

  if (interState) {
    return {
      taxablePaise,
      cgstPaise: 0,
      sgstPaise: 0,
      igstPaise: totalTaxPaise,
      totalTaxPaise,
      grossPaise,
    };
  }

  const cgstPaise = Math.trunc(totalTaxPaise / 2);
  const sgstPaise = totalTaxPaise - cgstPaise;
  return {
    taxablePaise,
    cgstPaise,
    sgstPaise,
    igstPaise: 0,
    totalTaxPaise,
    grossPaise,
  };
}
