import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { MemoryDataStoreAdapter } from '../db/memoryStore';
import type { AppConfig } from '../config/env';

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

describe('Offline-Only Credit, Customer Advances, Walk-in POS & One-Time PIN Unlock', () => {
  it('blocks online credit, supports guest storefront, offline walk-in billing, customer advance deposits & 6-digit PIN unlock', async () => {
    const { app } = setup();

    // 1. Register shop owner (one-time email/password signup)
    const reg = await request(app).post('/api/v1/auth/register-shop').send({
      ownerFullName: 'Karthik Owner',
      mobile: '9840999111',
      email: 'karthik_pin@example.in',
      password: 'StrongPassword#1',
      shopName: 'Kaveri Mega Mart',
      businessType: 'supermarket',
      address: '45 Anna Salai, Chennai',
      city: 'Chennai',
      district: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600002',
      gstRegistered: true,
      gstin: '33ABCDE1234F1Z5',
      preferredLanguage: 'ta',
    });
    expect(reg.status).toBe(201);
    const token = reg.body.data.sessionToken as string;
    const tenantId = reg.body.data.tenant.tenantId as string;
    const auth = { Authorization: `Bearer ${token}` };

    // 2. Self-service 6-digit Quick Unlock PIN setup (trusted device registered once)
    const pinSetup = await request(app).post('/api/v1/auth/pin/setup-self').set(auth).send({
      pin: '482910',
      deviceName: 'Owner Counter PC',
      deviceType: 'web_browser',
    });
    expect(pinSetup.status).toBe(200);
    const { employeeCode, deviceToken } = pinSetup.body.data as { employeeCode: string; deviceToken: string };
    expect(deviceToken).toBeTruthy();

    // 3. Re-opening app without deviceToken MUST fail PIN unlock (security check)
    const untrustedPin = await request(app).post('/api/v1/auth/pin/unlock').send({ employeeCode, pin: '482910' });
    expect(untrustedPin.status).toBe(403);

    // 4. Re-opening app WITH trusted deviceToken unlocks immediately with 6-digit PIN!
    const trustedPin = await request(app)
      .post('/api/v1/auth/pin/unlock')
      .set({ 'X-Device-Token': deviceToken })
      .send({ employeeCode, pin: '482910' });
    expect(trustedPin.status).toBe(200);
    expect(trustedPin.body.data.sessionToken).toBeTruthy();

    // 5. Create product WITH image & opening stock
    const prod = await request(app).post('/api/v1/products').set(auth).send({
      sku: 'RICE-ADV-01',
      name: 'Ponni Boiled Rice 5kg',
      description: 'Premium aged delta rice',
      imageUrl: 'https://example.com/images/ponni-rice.jpg',
      unit: 'bag',
      purchasePricePaise: 24000,
      sellingPricePaise: 30000,
      mrpPaise: 35000,
      gstRateBps: 500,
    });
    expect(prod.status).toBe(201);
    const productId = prod.body.data.product_id as string;

    await request(app).post('/api/v1/inventory/adjustments').set(auth).send({
      productId,
      movementType: 'opening',
      qtyDeltaBps: 10000,
      unitCostPaise: 24000,
      reason: 'Opening stock',
    });

    // 6. Storefront allows guest Cash/UPI/Card/Bank Transfer — and REJECTS online Credit!
    const onlineGuest = await request(app).post(`/api/v1/storefront/${tenantId}/orders`).send({
      customerName: '',
      customerMobile: '',
      paymentMethod: 'upi',
      items: [{ productId, qtyBps: 1000 }],
    });
    expect(onlineGuest.status).toBe(201);
    expect(onlineGuest.body.data.customer_name).toBe('Walk-in Guest');

    const onlineCreditRejected = await request(app).post(`/api/v1/storefront/${tenantId}/orders`).send({
      customerMobile: '9840111222',
      paymentMethod: 'credit',
      items: [{ productId, qtyBps: 1000 }],
    });
    expect(onlineCreditRejected.status).toBe(400);

    // 7. Cancel online guest order releases reserved stock
    const cancelRes = await request(app)
      .patch(`/api/v1/integrations/online-orders/${onlineGuest.body.data.order_id}/status`)
      .set(auth)
      .send({ status: 'cancelled' });
    expect(cancelRes.status).toBe(200);

    // 8. Offline POS Walk-in Billing with optional name/mobile + cash received & change return
    const shift = await request(app).post('/api/v1/pos/sessions/open').set(auth).send({ openingCashPaise: 100000 });
    expect(shift.status).toBe(201);
    const sessionId = shift.body.data.session_id as string;

    const walkInSale = await request(app).post('/api/v1/pos/checkout').set(auth).send({
      sessionId,
      walkInName: 'Senthil Walk-in',
      walkInMobile: '9840555666',
      cashReceivedPaise: 50000,
      items: [{ productId, quantityBps: 1000 }],
      payments: [{ method: 'cash', amountPaise: 30000 }],
    });
    expect(walkInSale.status).toBe(201);
    expect(walkInSale.body.data.receipt.walkInName).toBe('Senthil Walk-in');
    expect(walkInSale.body.data.receipt.changeDuePaise).toBe(20000);

    // 9. Create Credit Customer (offline counter only) & buy ₹300 on credit
    const cust = await request(app).post('/api/v1/customers').set(auth).send({
      name: 'Meena Khata',
      mobile: '9840111222',
      creditLimitPaise: 100000,
    });
    expect(cust.status).toBe(201);
    const customerId = cust.body.data.customer_id as string;

    const creditSale = await request(app).post('/api/v1/pos/checkout').set(auth).send({
      sessionId,
      customerId,
      items: [{ productId, quantityBps: 1000 }],
      payments: [{ method: 'credit', amountPaise: 30000 }],
    });
    expect(creditSale.status).toBe(201);
    expect(creditSale.body.data.receipt.dueAfterPaise).toBe(30000);

    // 10. Customer pays ₹1,000 Advance Amount (clears ₹300 due -> ₹700 Advance Balance!)
    const advRes = await request(app).post(`/api/v1/customers/${customerId}/advance`).set(auth).send({
      amountPaise: 100000,
      paymentMethod: 'upi',
      reference: 'ADV-UTR-01',
      reason: 'Monthly grocery advance',
    });
    expect(advRes.status).toBe(201);
    expect(advRes.body.data.due_paise).toBe(0);
    expect(advRes.body.data.advance_paise).toBe(70000);

    // 11. Next offline bill of ₹300 uses Customer Advance Balance (`store_credit`) -> ₹400 Advance left!
    const useAdv = await request(app).post('/api/v1/pos/checkout').set(auth).send({
      sessionId,
      customerId,
      items: [{ productId, quantityBps: 1000 }],
      payments: [{ method: 'store_credit', amountPaise: 30000 }],
    });
    expect(useAdv.status).toBe(201);
    expect(useAdv.body.data.receipt.advanceAfterPaise).toBe(40000);

    // 12. Finance Overview separates Receivables (₹0) from Customer Advances Held (₹400)!
    const fin = await request(app).get('/api/v1/finance/reports/overview').set(auth);
    expect(fin.status).toBe(200);
    expect(fin.body.data.receivablesPaise).toBe(0);
    expect(fin.body.data.customerAdvancesPaise).toBe(40000);
  });
});
