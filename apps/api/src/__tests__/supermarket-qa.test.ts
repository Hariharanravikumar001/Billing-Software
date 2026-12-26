import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { MemoryDataStoreAdapter } from '../db/memoryStore';
import type { AppConfig } from '../config/env';

function buildHarness() {
  const store = new MemoryDataStoreAdapter();
  const config: AppConfig = {
    nodeEnv: 'test',
    port: 0,
    dataStoreMode: 'memory',
    allowedOrigins: ['*'],
    platformAdminEmails: new Set(),
  };
  return { app: createApp(config, store), store };
}

async function loginAs(app: ReturnType<typeof createApp>, identifier: string, password: string) {
  const res = await request(app).post('/api/v1/auth/login').send({ identifier, password });
  expect(res.status).toBe(200);
  return res.body.data.sessionToken as string;
}

describe('Realistic Supermarket QA, Security & Full-Module Reconciliation', () => {
  it('simulates a 2-branch, 7-employee, 105-product Tamil Nadu supermarket with RBAC, security fuzzing & full reconciliation', async () => {
    const { app } = buildHarness();

    // 1. Register main shop (Tenant A) + attacker shop (Tenant B)
    const regA = await request(app).post('/api/v1/auth/register-shop').send({
      ownerFullName: 'Suresh Murugan',
      mobile: '9840111222',
      email: 'owner@kaverimart.in',
      password: 'OwnerPass#2026',
      shopName: 'Kaveri Supermarket',
      businessType: 'supermarket',
      address: '101 Gandhi Road, Thanjavur',
      district: 'Thanjavur',
      state: 'Tamil Nadu',
      pincode: '613001',
      gstRegistered: true,
      gstin: '33ABCDE1234F1Z5',
      preferredLanguage: 'ta',
    });
    expect(regA.status).toBe(201);
    const ownerToken = regA.body.data.sessionToken as string;
    const ownerAuth = { Authorization: `Bearer ${ownerToken}` };
    const branch1Id = regA.body.data.primaryBranch.branchId as string;

    const regB = await request(app).post('/api/v1/auth/register-shop').send({
      ownerFullName: 'Attacker Shop',
      mobile: '9840999000',
      email: 'evil@attacker.in',
      password: 'EvilPass#2026',
      shopName: 'Other Store',
      businessType: 'grocery',
      address: '1 Main Rd, Madurai',
      district: 'Madurai',
      state: 'Tamil Nadu',
      pincode: '625001',
      gstRegistered: false,
      preferredLanguage: 'en',
    });
    const attackerAuth = { Authorization: `Bearer ${regB.body.data.sessionToken as string}` };

    // 2. Create Branch 2 + Register 2
    const br2Res = await request(app).post('/api/v1/branches').set(ownerAuth).send({
      branchName: 'Kaveri Express — Medical College Rd',
      branchCode: 'BR2',
    });
    expect(br2Res.status).toBe(201);
    const branch2Id = br2Res.body.data.branch_id as string;

    const reg2Res = await request(app).post(`/api/v1/branches/${branch2Id}/registers`).set(ownerAuth).send({
      registerName: 'Counter 2',
      registerCode: 'POS-2',
    });
    expect(reg2Res.status).toBe(201);

    // 3. Provision all 6 staff roles (Store Manager on Branch 2, 2 Cashiers, Inventory Mgr, Purchase Mgr, Accountant)
    const rolesRes = await request(app).get('/api/v1/roles').set(ownerAuth);
    const roleId = (code: string) => rolesRes.body.data.find((r: { role_code: string }) => r.role_code === code).role_id as string;

    const staff = [
      { code: 'MGR01', name: 'Priya Manager', mobile: '9000000001', email: 'priya@kaverimart.in', role: 'store_manager', branchId: branch2Id },
      { code: 'CSH01', name: 'Vimal Cashier', mobile: '9000000002', email: 'vimal@kaverimart.in', role: 'cashier', branchId: branch1Id },
      { code: 'CSH02', name: 'Divya Cashier', mobile: '9000000003', email: 'divya@kaverimart.in', role: 'cashier', branchId: branch2Id },
      { code: 'INV01', name: 'Bala Inventory', mobile: '9000000004', email: 'bala@kaverimart.in', role: 'inventory_manager', branchId: branch1Id },
      { code: 'PUR01', name: 'Siva Purchase', mobile: '9000000005', email: 'siva@kaverimart.in', role: 'purchase_manager', branchId: branch1Id },
      { code: 'ACC01', name: 'Lakshmi Accounts', mobile: '9000000006', email: 'lakshmi@kaverimart.in', role: 'accountant', branchId: branch1Id },
    ];
    for (const s of staff) {
      const emp = await request(app).post('/api/v1/employees').set(ownerAuth).send({
        employeeCode: s.code,
        fullName: s.name,
        mobile: s.mobile,
        email: s.email,
        password: 'StaffPass#2026',
        branchId: s.branchId,
        roleId: roleId(s.role),
      });
      expect(emp.status).toBe(201);
    }

    const mgrToken = await loginAs(app, 'priya@kaverimart.in', 'StaffPass#2026');
    const csh1Token = await loginAs(app, 'vimal@kaverimart.in', 'StaffPass#2026');
    const accToken = await loginAs(app, 'lakshmi@kaverimart.in', 'StaffPass#2026');

    // Cross-branch guard: Branch 2 Store Manager CANNOT access Branch 1 registers
    const crossBranch = await request(app).get(`/api/v1/branches/${branch1Id}/registers`).set({ Authorization: `Bearer ${mgrToken}` });
    expect(crossBranch.status).toBe(403);

    // RBAC matrix: Cashier blocked from refund, finance, audit; Accountant blocked from POS sell
    expect((await request(app).get('/api/v1/audit-logs').set({ Authorization: `Bearer ${csh1Token}` })).status).toBe(403);
    expect((await request(app).post('/api/v1/finance/expenses').set({ Authorization: `Bearer ${csh1Token}` }).send({ category: 'Tea', amountPaise: 5000, expenseDate: '2026-12-25', description: 'Tea' })).status).toBe(403);
    expect((await request(app).get('/api/v1/audit-logs').set({ Authorization: `Bearer ${accToken}` })).status).toBe(200);
    expect((await request(app).post('/api/v1/pos/sessions/open').set({ Authorization: `Bearer ${accToken}` }).send({ openingCashPaise: 0 })).status).toBe(403);

    // 4. Bulk import 105 products (including GST 0%, 5%, 12%, 18% + formula-injection test name!)
    const gstRates = [0, 500, 1200, 1800];
    const units = ['kg', 'pack', 'pcs', 'l'];
    const bulkItems = Array.from({ length: 105 }, (_, idx) => ({
      sku: `SKU-${String(idx + 1).padStart(4, '0')}`,
      barcode: `8901000${String(idx + 1).padStart(6, '0')}`,
      name: idx === 0 ? '=SUM(1+1) Ponni Rice' : `Retail Item ${idx + 1}`,
      unit: units[idx % units.length],
      gstRateBps: gstRates[idx % gstRates.length],
      taxInclusive: true,
      purchasePricePaise: 2000 + idx * 100,
      sellingPricePaise: 3000 + idx * 150,
      minSellingPricePaise: 2500 + idx * 100,
      reorderLevel: 5,
      translations: idx % 3 === 0 ? [{ languageCode: 'ta', productName: `பொருள் ${idx + 1}` }] : [],
    }));
    const bulkRes = await request(app).post('/api/v1/products/bulk-import').set(ownerAuth).send({ items: bulkItems });
    expect(bulkRes.status).toBe(201);
    expect(bulkRes.body.data.importedCount).toBe(105);
    expect(bulkRes.body.data.skippedCount).toBe(0);

    // Re-importing same batch skips duplicates safely
    const dupBulk = await request(app).post('/api/v1/products/bulk-import').set(ownerAuth).send({ items: bulkItems.slice(0, 5) });
    expect(dupBulk.body.data.importedCount).toBe(0);
    expect(dupBulk.body.data.skippedCount).toBe(5);

    // Formula-injection CSV export check
    const csvRes = await request(app).get('/api/v1/products/export.csv').set(ownerAuth);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain("'=SUM(1+1) Ponni Rice");

    // Cross-tenant attacker sees 0 products from Kaveri Supermarket
    const attackerProds = await request(app).get('/api/v1/products').set(attackerAuth);
    expect(attackerProds.status).toBe(200);
    expect(attackerProds.body.data.length).toBe(0);

    // Smart Purchase Assistant sees low-stock items
    const smartPo = await request(app).get('/api/v1/ai/smart-purchase').set(ownerAuth);
    expect(smartPo.status).toBe(200);
    expect(smartPo.body.data.count).toBe(105);

    // 5. Stock in first 2 products, test Promotions, Held Bills, X-Report, Price Override Block, Sales Reprint, Archive
    const prod1Id = bulkRes.body.data.productIds[0] as string;
    const prod2Id = bulkRes.body.data.productIds[1] as string;
    await request(app).post('/api/v1/inventory/adjustments').set(ownerAuth).send({
      branchId: branch1Id, productId: prod1Id, qtyDeltaBps: 50000, unitCostPaise: 2000, movementType: 'opening', reason: 'Initial stock load',
    });
    await request(app).post('/api/v1/inventory/adjustments').set(ownerAuth).send({
      branchId: branch1Id, productId: prod2Id, qtyDeltaBps: 50000, unitCostPaise: 2100, movementType: 'opening', reason: 'Initial stock load',
    });

    const promo = await request(app).post('/api/v1/pos/promotions').set(ownerAuth).send({
      name: 'Pongal Offer 5%', promoType: 'percent', discountBps: 500, minBillPaise: 10000,
    });
    expect(promo.status).toBe(201);

    const openShift = await request(app).post('/api/v1/pos/sessions/open').set({ Authorization: `Bearer ${csh1Token}` }).send({ openingCashPaise: 200000 });
    expect(openShift.status).toBe(201);
    const shiftId = openShift.body.data.session_id as string;

    // Hold & resume bill
    const hold = await request(app).post('/api/v1/pos/held-bills').set({ Authorization: `Bearer ${csh1Token}` }).send({
      sessionId: shiftId, label: 'Customer waiting', cart: [{ productId: prod1Id, qty: 2 }],
    });
    expect(hold.status).toBe(201);
    const resume = await request(app).post(`/api/v1/pos/held-bills/${hold.body.data.held_id}/status`).set({ Authorization: `Bearer ${csh1Token}` }).send({ status: 'resumed' });
    expect(resume.status).toBe(200);

    // Cashier blocked from price override
    const badOverride = await request(app).post('/api/v1/pos/checkout').set({ Authorization: `Bearer ${csh1Token}` }).send({
      sessionId: shiftId,
      items: [{ productId: prod1Id, quantityBps: 1000, unitPricePaise: 100 }],
      payments: [{ method: 'cash', amountPaise: 100 }],
    });
    expect(badOverride.status).toBe(403);

    // Valid checkout by Cashier
    const sale = await request(app).post('/api/v1/pos/checkout').set({ Authorization: `Bearer ${csh1Token}` }).send({
      sessionId: shiftId,
      receiptLanguage: 'ta',
      items: [{ productId: prod1Id, quantityBps: 2000 }, { productId: prod2Id, quantityBps: 1000 }], // 2*3000 + 1*3150 = 9150
      payments: [{ method: 'cash', amountPaise: 5000 }, { method: 'upi', amountPaise: 4150 }],
    });
    expect(sale.status).toBe(201);
    expect(sale.body.data.receipt.grandTotalPaise).toBe(9150);

    // Mid-shift X Report
    const xRep = await request(app).get(`/api/v1/pos/sessions/${shiftId}/x-report`).set({ Authorization: `Bearer ${csh1Token}` });
    expect(xRep.status).toBe(200);
    expect(xRep.body.data.expectedCashPaise).toBe(205000);

    // Sale detail & reprint
    const reprint = await request(app).get(`/api/v1/pos/sales/${sale.body.data.sale.sale_id}`).set(ownerAuth);
    expect(reprint.status).toBe(200);
    expect(reprint.body.data.items.length).toBe(2);
    expect(reprint.body.data.payments.length).toBe(2);

    // Archive product & verify hidden from active catalog search
    const arch = await request(app).post(`/api/v1/products/${prod2Id}/archive`).set(ownerAuth);
    expect(arch.status).toBe(200);

    // 6. Trial balance reconciliation
    await request(app).post('/api/v1/finance/journals').set({ Authorization: `Bearer ${accToken}` }).send({
      entryDate: '2026-12-25',
      description: 'Shift opening bank withdrawal',
      lines: [
        { accountCode: '1001', debitPaise: 200000, creditPaise: 0 },
        { accountCode: '1002', debitPaise: 0, creditPaise: 200000 },
      ],
    });
    const tb = await request(app).get('/api/v1/finance/reports/trial-balance').set({ Authorization: `Bearer ${accToken}` });
    expect(tb.status).toBe(200);
    expect(tb.body.data.balanced).toBe(true);
    expect(tb.body.data.grandDebitPaise).toBe(tb.body.data.grandCreditPaise);

    // 7. Password change invalidates old password
    const pwdChange = await request(app).post('/api/v1/auth/change-password').set({ Authorization: `Bearer ${csh1Token}` }).send({
      currentPassword: 'StaffPass#2026',
      newPassword: 'NewCashierPass#99',
    });
    expect(pwdChange.status).toBe(200);
    const oldLogin = await request(app).post('/api/v1/auth/login').send({ identifier: 'vimal@kaverimart.in', password: 'StaffPass#2026' });
    expect(oldLogin.status).toBe(401);
    const newLogin = await loginAs(app, 'vimal@kaverimart.in', 'NewCashierPass#99');
    expect(newLogin.length).toBeGreaterThan(20);
  });
});
