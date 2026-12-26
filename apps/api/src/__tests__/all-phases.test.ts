import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { MemoryDataStoreAdapter } from '../db/memoryStore';
import type { AppConfig } from '../config/env';
import { buildThermalReceiptText, parseRetailBarcode } from '../../../desktop/src/posHardware';

function setup() {
  const store = new MemoryDataStoreAdapter();
  const config: AppConfig = {
    nodeEnv: 'test',
    port: 0,
    dataStoreMode: 'memory',
    allowedOrigins: ['*'],
    platformAdminEmails: new Set(),
  };
  const app = createApp(config, store);
  return { app, store };
}

async function registerOwner(app: ReturnType<typeof createApp>) {
  const res = await request(app).post('/api/v1/auth/register-shop').send({
    ownerFullName: 'Aravind Natarajan',
    mobile: '9840123456',
    email: 'aravind@nellaimart.in',
    password: 'StrongPassword#2026',
    shopName: 'Nellai Super Mart',
    businessType: 'supermarket',
    address: '10 West Car Street',
    district: 'Tirunelveli',
    state: 'Tamil Nadu',
    pincode: '627006',
    gstRegistered: true,
    gstin: '33ABCDE1234F1Z5',
    preferredLanguage: 'ta',
  });
  return {
    token: res.body.data.sessionToken as string,
    tenantId: res.body.data.tenant.tenantId as string,
    branchId: res.body.data.primaryBranch.branchId as string,
  };
}

describe('Phases 2–9 End-to-End Retail Ecosystem Tests', () => {
  it('runs multilingual products, FEFO procurement, POS split payment, GST, returns, CRM, finance, sync, AI, webhooks & storefront', async () => {
    const { app } = setup();
    const { token, tenantId, branchId } = await registerOwner(app);
    const auth = { Authorization: `Bearer ${token}` };

    // === PHASE 2: Multilingual Product ===
    const prdRes = await request(app).post('/api/v1/products').set(auth).send({
      sku: 'AACHI-CHILLI-100',
      barcode: '8901234500011',
      name: 'Aachi Chilli Powder 100g',
      unit: 'pack',
      gstRateBps: 500,
      taxInclusive: true,
      purchasePricePaise: 3000,
      sellingPricePaise: 5000,
      mrpPaise: 5500,
      reorderLevel: 5,
      batchTracking: true,
      expiryTracking: true,
      translations: [
        { languageCode: 'ta', productName: 'ஆச்சி மிளகாய் தூள் 100கி', searchAliases: 'milagai thool' },
        { languageCode: 'hi', productName: 'आची मिर्च पाउडर 100g' },
      ],
    });
    expect(prdRes.status).toBe(201);
    const productId = prdRes.body.data.product_id as string;

    // Tamil script search finds canonical product
    const tamilSearch = await request(app).get(`/api/v1/products?q=${encodeURIComponent('மிளகாய்')}&lang=ta`).set(auth);
    expect(tamilSearch.status).toBe(200);
    expect(tamilSearch.body.data[0].product_id).toBe(productId);
    expect(tamilSearch.body.data[0].display_name).toBe('ஆச்சி மிளகாய் தூள் 100கி');

    // Barcode lookup
    const barRes = await request(app).get('/api/v1/products/by-barcode/8901234500011').set(auth);
    expect(barRes.status).toBe(200);
    expect(barRes.body.data.sku).toBe('AACHI-CHILLI-100');

    // === PHASE 3: Supplier -> PO -> Approve -> GRN (FEFO Batch) -> 3-Way Matched Bill ===
    const supRes = await request(app).post('/api/v1/purchases/suppliers').set(auth).send({
      supplierCode: 'AACHI-DIST',
      name: 'Aachi Wholesale Distributors',
      mobile: '9840777888',
      gstin: '33AACCA1234B1Z2',
    });
    expect(supRes.status).toBe(201);
    const supplierId = supRes.body.data.supplier_id as string;

    const poRes = await request(app).post('/api/v1/purchases/orders').set(auth).send({
      supplierId,
      branchId,
      items: [{ productId, qtyBps: 20000, unitCostPaise: 3000 }], // 20 packs
    });
    expect(poRes.status).toBe(201);
    const poId = poRes.body.data.po_id as string;

    const apprRes = await request(app).post(`/api/v1/purchases/orders/${poId}/approve`).set(auth);
    expect(apprRes.status).toBe(200);

    const soonExpiry = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
    const grnRes = await request(app).post('/api/v1/purchases/goods-receipts').set(auth).send({
      poId,
      items: [{ productId, receivedBps: 20000, unitCostPaise: 3000, batchNumber: 'LOT-FEFO-1', expiryDate: soonExpiry }],
    });
    expect(grnRes.status).toBe(201);

    const billRes = await request(app).post('/api/v1/purchases/bills').set(auth).send({
      supplierId,
      poId,
      grnId: grnRes.body.data.grn_id,
      supplierInvoiceNumber: 'INV-SUP-99',
      invoiceDate: new Date().toISOString().slice(0, 10),
      taxablePaise: 57143,
      taxPaise: 2857,
    });
    expect(billRes.status).toBe(201);
    expect(billRes.body.data.match_status).toBe('three_way_matched');

    // === PHASE 4: Customer + Credit Limit + Loyalty ===
    const cusRes = await request(app).post('/api/v1/customers').set(auth).send({
      name: 'Ramesh',
      mobile: '9840333444',
      creditLimitPaise: 50000,
    });
    expect(cusRes.status).toBe(201);
    const customerId = cusRes.body.data.customer_id as string;

    // === PHASE 2: POS Shift, Split Payment Checkout (Cash + Credit), Idempotency & Tamil Receipt ===
    const openRes = await request(app).post('/api/v1/pos/sessions/open').set(auth).send({ openingCashPaise: 100000 });
    expect(openRes.status).toBe(201);
    const sessionId = openRes.body.data.session_id as string;

    const checkoutRes = await request(app)
      .post('/api/v1/pos/checkout')
      .set(auth)
      .set('X-Idempotency-Key', 'sale-idem-00001')
      .send({
        sessionId,
        customerId,
        receiptLanguage: 'ta',
        items: [{ productId, quantityBps: 5000 }], // 5 packs * ₹50 = ₹250 (25000 paise)
        payments: [
          { method: 'cash', amountPaise: 15000 },
          { method: 'credit', amountPaise: 10000 },
        ],
      });
    expect(checkoutRes.status).toBe(201);
    expect(checkoutRes.body.data.receipt.grandTotalPaise).toBe(25000);
    expect(checkoutRes.body.data.receipt.items[0].name).toBe('ஆச்சி மிளகாய் தூள் 100கி');
    const saleId = checkoutRes.body.data.sale.sale_id as string;

    // Duplicate replay prevented
    const replay = await request(app)
      .post('/api/v1/pos/checkout')
      .set(auth)
      .set('X-Idempotency-Key', 'sale-idem-00001')
      .send({
        sessionId,
        customerId,
        receiptLanguage: 'ta',
        items: [{ productId, quantityBps: 5000 }],
        payments: [
          { method: 'cash', amountPaise: 15000 },
          { method: 'credit', amountPaise: 10000 },
        ],
      });
    expect(replay.headers['x-idempotent-replay']).toBe('true');

    // Collect customer credit
    const collect = await request(app).post(`/api/v1/customers/${customerId}/collect-credit`).set(auth).send({
      amountPaise: 4000,
      reason: 'UPI partial settlement',
    });
    expect(collect.status).toBe(201);
    expect(collect.body.data.balance_after_paise).toBe(6000);

    // Stock oversell blocked (only 15 left, trying to buy 16)
    const oversell = await request(app).post('/api/v1/pos/checkout').set(auth).send({
      sessionId,
      items: [{ productId, quantityBps: 16000 }],
      payments: [{ method: 'cash', amountPaise: 80000 }],
    });
    expect(oversell.status).toBe(409);

    // === PHASE 4: Balanced Double-Entry Journal + Real P&L/GST Overview ===
    const badJournal = await request(app).post('/api/v1/finance/journals').set(auth).send({
      entryDate: '2026-12-25',
      description: 'Unbalanced test',
      lines: [
        { accountCode: '1001', debitPaise: 1000, creditPaise: 0 },
        { accountCode: '4001', debitPaise: 0, creditPaise: 900 },
      ],
    });
    expect(badJournal.status).toBe(400);

    const goodJournal = await request(app).post('/api/v1/finance/journals').set(auth).send({
      entryDate: '2026-12-25',
      description: 'Cash deposit',
      lines: [
        { accountCode: '1002', debitPaise: 50000, creditPaise: 0 },
        { accountCode: '1001', debitPaise: 0, creditPaise: 50000 },
      ],
    });
    expect(goodJournal.status).toBe(201);

    const overview = await request(app).get('/api/v1/finance/reports/overview').set(auth);
    expect(overview.status).toBe(200);
    expect(overview.body.data.grossSalesPaise).toBe(25000);
    expect(overview.body.data.receivablesPaise).toBe(6000);

    // Close POS shift -> Z report
    const closeRes = await request(app).post(`/api/v1/pos/sessions/${sessionId}/close`).set(auth).send({
      closingCashPaise: 114000, // expected 100000 + 15000 = 115000 -> -1000 diff
    });
    expect(closeRes.status).toBe(200);
    expect(closeRes.body.data.zReport.cashDiffPaise).toBe(-1000);

    // Sales return reversal
    const retRes = await request(app).post('/api/v1/pos/returns').set(auth).send({
      saleId,
      refundMethod: 'upi',
      reason: 'Customer damaged pack exchange',
      items: [{ productId, quantityBps: 1000 }],
    });
    expect(retRes.status).toBe(201);

    // === PHASE 5: Offline Sync Deduplication & Conflict Preservation ===
    const syncPush = await request(app).post('/api/v1/sync/push').set(auth).send({
      deviceId: 'dev_winpos1',
      operations: [
        { operationId: 'op-offline-0001', entityType: 'sale', localTimestamp: new Date().toISOString(), payload: { totalPaise: 5000 } },
        { operationId: 'op-offline-0002', entityType: 'sale', localTimestamp: new Date().toISOString(), payload: { simulateConflict: true } },
      ],
    });
    expect(syncPush.status).toBe(200);
    expect(syncPush.body.data.results[0].status).toBe('applied');
    expect(syncPush.body.data.results[1].status).toBe('conflict');

    const syncDup = await request(app).post('/api/v1/sync/push').set(auth).send({
      deviceId: 'dev_winpos1',
      operations: [{ operationId: 'op-offline-0001', entityType: 'sale', localTimestamp: new Date().toISOString(), payload: {} }],
    });
    expect(syncDup.body.data.results[0].status).toBe('duplicate');

    // === PHASE 7: ShopGPT Tamil Command + Confirmation Gate + FreshGuard ===
    const aiRead = await request(app).post('/api/v1/ai/shopgpt/command').set(auth).send({
      transcript: 'இன்னைக்கு எவ்வளவு விற்பனை ஆச்சு?',
      languageCode: 'ta',
    });
    expect(aiRead.status).toBe(200);
    expect(aiRead.body.data.intent).toBe('report.today_sales');
    expect(aiRead.body.data.requiresConfirmation).toBe(false);

    const aiMut = await request(app).post('/api/v1/ai/shopgpt/command').set(auth).send({
      transcript: 'அரிசி 10 கிலோ ஸ்டாக் சேர்க்கவும்',
      languageCode: 'ta',
    });
    expect(aiMut.status).toBe(200);
    expect(aiMut.body.data.requiresConfirmation).toBe(true);
    const aiConfirm = await request(app).post(`/api/v1/ai/shopgpt/actions/${aiMut.body.data.actionId}/confirm`).set(auth);
    expect(aiConfirm.status).toBe(200);
    expect(aiConfirm.body.data.status).toBe('executed');

    const fgRes = await request(app).get('/api/v1/ai/freshguard?days=30').set(auth);
    expect(fgRes.status).toBe(200);
    expect(fgRes.body.data.length).toBe(1);
    expect(fgRes.body.data[0].batchNumber).toBe('LOT-FEFO-1');

    // === PHASE 8: Free Launch Subscription & Signed Webhook Verification ===
    const subRes = await request(app).get('/api/v1/subscriptions/current').set(auth);
    expect(subRes.status).toBe(200);
    expect(subRes.body.data.subscription.plan_code).toBe('free_launch');
    expect(subRes.body.data.paidCheckoutEnabled).toBe(false);

    process.env.SUBSCRIPTION_WEBHOOK_SECRET = 'test_webhook_secret_key';
    const whPayload = { eventId: 'evt_test_001', plan: 'growth' };
    const badWh = await request(app).post('/api/v1/subscriptions/webhook/razorpay').set('X-Webhook-Signature', 'forged').send(whPayload);
    expect(badWh.status).toBe(403);

    const goodSig = crypto.createHmac('sha256', 'test_webhook_secret_key').update(JSON.stringify(whPayload)).digest('hex');
    const goodWh = await request(app).post('/api/v1/subscriptions/webhook/razorpay').set('X-Webhook-Signature', goodSig).send({ eventId: 'evt_test_002', plan: 'growth' });
    expect(goodWh.status).toBe(403); // signature computed over evt_test_001 differs from evt_test_002

    const exactSig = crypto.createHmac('sha256', 'test_webhook_secret_key').update(JSON.stringify(whPayload)).digest('hex');
    const okWh = await request(app).post('/api/v1/subscriptions/webhook/razorpay').set('X-Webhook-Signature', exactSig).send(whPayload);
    expect(okWh.status).toBe(200);

    // === PHASE 9: Online Storefront Stock Reservation & Optional Zoho Integration ===
    const catRes = await request(app).get(`/api/v1/storefront/${tenantId}/catalog`);
    expect(catRes.status).toBe(200);
    expect(catRes.body.data.products).toHaveLength(1);

    const ordRes = await request(app).post(`/api/v1/storefront/${tenantId}/orders`).send({
      customerName: 'Priya',
      customerMobile: '9840555111',
      fulfilmentType: 'pickup',
      items: [{ productId, qtyBps: 2000 }],
    });
    expect(ordRes.status).toBe(201);

    const intRes = await request(app).put('/api/v1/integrations').set(auth).send({
      provider: 'zoho_books',
      externalOrgId: '60099999999',
    });
    expect(intRes.status).toBe(201);
    const discRes = await request(app).post('/api/v1/integrations/zoho_books/disconnect').set(auth);
    expect(discRes.status).toBe(200);
    expect(discRes.body.data.status).toBe('disconnected');
  });

  it('parses weighted EAN-13 supermarket barcodes and formats thermal receipts', () => {
    expect(parseRetailBarcode('2012345007508')).toEqual({
      raw: '2012345007508',
      isWeighted: true,
      skuCode: '12345',
      weightGrams: 750,
    });
    expect(parseRetailBarcode('8901234567890').isWeighted).toBe(false);

    const text = buildThermalReceiptText({
      shopName: 'Nellai Super Mart',
      gstin: '33ABCDE1234F1Z5',
      invoiceNumber: 'INV-000001',
      issuedAt: '2026-12-25T10:30:00Z',
      items: [{ name: 'Rice', qty: 2, unit: 'kg', totalPaise: 12000 }],
      grandTotalPaise: 12000,
    });
    expect(text).toContain('Nellai Super Mart');
    expect(text).toContain('INV-000001');
    expect(text).toContain('120.00');
  });
});
