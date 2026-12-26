/**
 * Weighted EAN-13 barcode parser for supermarket weighing scales.
 * Format: 20 [5-digit PLU/SKU code] [5-digit weight in grams] [1 check digit]
 */
export interface ParsedBarcode {
  raw: string;
  isWeighted: boolean;
  skuCode: string;
  weightGrams?: number;
}

export function parseRetailBarcode(rawInput: string): ParsedBarcode {
  const raw = rawInput.trim();
  if (/^20\d{11}$/.test(raw)) {
    const skuCode = raw.slice(2, 7);
    const weightGrams = Number(raw.slice(7, 12));
    return { raw, isWeighted: true, skuCode, weightGrams };
  }
  return { raw, isWeighted: false, skuCode: raw };
}

/**
 * Local SQLite schema for offline-first desktop POS storage.
 * Sync queue preserves completed counter sales and prevents silent overwrites.
 */
export const DESKTOP_SQLITE_SCHEMA = `
CREATE TABLE IF NOT EXISTS products_cache (
  product_id TEXT PRIMARY KEY,
  sku TEXT NOT NULL,
  barcode TEXT,
  name TEXT NOT NULL,
  unit TEXT NOT NULL,
  selling_price_paise INTEGER NOT NULL,
  mrp_paise INTEGER NOT NULL,
  gst_rate_bps INTEGER NOT NULL,
  tax_inclusive INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS translations_cache (
  product_id TEXT NOT NULL,
  language_code TEXT NOT NULL,
  product_name TEXT NOT NULL,
  PRIMARY KEY (product_id, language_code)
);

CREATE TABLE IF NOT EXISTS sync_queue (
  operation_id TEXT PRIMARY KEY,
  device_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  register_id TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  local_timestamp TEXT NOT NULL,
  retry_count INTEGER NOT NULL DEFAULT 0,
  sync_status TEXT NOT NULL DEFAULT 'pending',
  last_error TEXT
);

CREATE TABLE IF NOT EXISTS local_receipts (
  local_sale_id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL,
  receipt_json TEXT NOT NULL,
  printed INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
`;

export interface ReceiptPayload {
  shopName: string;
  gstin?: string;
  invoiceNumber: string;
  issuedAt: string;
  items: Array<{ name: string; qty: number; unit: string; totalPaise: number }>;
  grandTotalPaise: number;
  widthChars?: 32 | 48;
}

/**
 * Formats thermal receipt text (58mm = 32 chars, 80mm = 48 chars).
 * Note: For Tamil/Hindi/Telugu/Malayalam/Kannada glyphs on legacy ESC/POS printers,
 * render via raster bitmap mode (Noto Sans Tamil font) rather than raw ASCII codepage.
 */
export function buildThermalReceiptText(receipt: ReceiptPayload): string {
  const w = receipt.widthChars ?? 32;
  const line = '-'.repeat(w);
  const center = (s: string) => s.length >= w ? s : ' '.repeat(Math.floor((w - s.length) / 2)) + s;
  const rows: string[] = [
    center(receipt.shopName),
    ...(receipt.gstin ? [center(`GSTIN: ${receipt.gstin}`)] : []),
    line,
    `INV: ${receipt.invoiceNumber}`,
    `DATE: ${receipt.issuedAt.slice(0, 19).replace('T', ' ')}`,
    line,
  ];
  for (const item of receipt.items) {
    const amt = (item.totalPaise / 100).toFixed(2);
    const label = `${item.name} (${item.qty}${item.unit})`;
    const pad = Math.max(1, w - label.length - amt.length);
    rows.push(`${label.slice(0, w - amt.length - 1)}${' '.repeat(pad)}${amt}`);
  }
  const grand = `TOTAL: INR ${(receipt.grandTotalPaise / 100).toFixed(2)}`;
  rows.push(line, center(grand), line, center('Thank you! Visit again'));
  return rows.join('\n');
}
