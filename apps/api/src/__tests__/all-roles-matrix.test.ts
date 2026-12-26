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
  return createApp(config, store);
}

describe('Complete 10-Role RBAC Matrix Test', () => {
  it('verifies exact ALLOW/DENY enforcement for all 10 system roles across all modules', async () => {
    const app = buildHarness();

    const reg = await request(app).post('/api/v1/auth/register-shop').send({
      ownerFullName: 'Matrix Owner',
      mobile: '9840000100',
      email: 'owner@matrix.in',
      password: 'OwnerPassword#1',
      shopName: 'Matrix Super Market',
      businessType: 'supermarket',
      address: '10 Test Street',
      district: 'Chennai',
      state: 'Tamil Nadu',
      pincode: '600001',
      gstRegistered: true,
      gstin: '33ABCDE1234F1Z5',
      preferredLanguage: 'ta',
    });
    expect(reg.status).toBe(201);
    const ownerAuth = { Authorization: `Bearer ${reg.body.data.sessionToken as string}` };
    const branchId = reg.body.data.primaryBranch.branchId as string;

    const rolesRes = await request(app).get('/api/v1/roles').set(ownerAuth);
    const rolesByCode = new Map<string, string>(
      rolesRes.body.data.map((r: { role_code: string; role_id: string }) => [r.role_code, r.role_id]),
    );

    const roleExpectations: Array<{
      role: string;
      canManageRoles: boolean;
      canCreateProducts: boolean;
      canAccessPos: boolean;
      canViewInventory: boolean;
      canViewPurchases: boolean;
      canViewFinance: boolean;
      canViewAudit: boolean;
      canUseAi: boolean;
    }> = [
      { role: 'owner', canManageRoles: true, canCreateProducts: true, canAccessPos: true, canViewInventory: true, canViewPurchases: true, canViewFinance: true, canViewAudit: true, canUseAi: true },
      { role: 'general_manager', canManageRoles: false, canCreateProducts: true, canAccessPos: true, canViewInventory: true, canViewPurchases: true, canViewFinance: true, canViewAudit: true, canUseAi: true },
      { role: 'store_manager', canManageRoles: false, canCreateProducts: true, canAccessPos: true, canViewInventory: true, canViewPurchases: true, canViewFinance: false, canViewAudit: false, canUseAi: true },
      { role: 'cashier', canManageRoles: false, canCreateProducts: false, canAccessPos: true, canViewInventory: false, canViewPurchases: false, canViewFinance: false, canViewAudit: false, canUseAi: true },
      { role: 'inventory_manager', canManageRoles: false, canCreateProducts: true, canAccessPos: false, canViewInventory: true, canViewPurchases: true, canViewFinance: false, canViewAudit: false, canUseAi: false },
      { role: 'purchase_manager', canManageRoles: false, canCreateProducts: false, canAccessPos: false, canViewInventory: true, canViewPurchases: true, canViewFinance: false, canViewAudit: false, canUseAi: false },
      { role: 'accountant', canManageRoles: false, canCreateProducts: false, canAccessPos: false, canViewInventory: false, canViewPurchases: true, canViewFinance: true, canViewAudit: true, canUseAi: false },
      { role: 'sales_executive', canManageRoles: false, canCreateProducts: false, canAccessPos: true, canViewInventory: false, canViewPurchases: false, canViewFinance: false, canViewAudit: false, canUseAi: false },
      { role: 'delivery_staff', canManageRoles: false, canCreateProducts: false, canAccessPos: false, canViewInventory: false, canViewPurchases: false, canViewFinance: false, canViewAudit: false, canUseAi: false },
      { role: 'auditor', canManageRoles: false, canCreateProducts: false, canAccessPos: false, canViewInventory: true, canViewPurchases: true, canViewFinance: true, canViewAudit: true, canUseAi: false },
    ];

    for (let idx = 0; idx < roleExpectations.length; idx++) {
      const exp = roleExpectations[idx];
      let token = reg.body.data.sessionToken as string;

      if (exp.role !== 'owner') {
        const email = `${exp.role}@matrix.in`;
        const emp = await request(app).post('/api/v1/employees').set(ownerAuth).send({
          employeeCode: `EMP${idx + 10}`,
          fullName: `Test ${exp.role}`,
          mobile: `98000001${String(idx).padStart(2, '0')}`,
          email,
          password: 'RolePassword#1',
          branchId,
          roleId: rolesByCode.get(exp.role),
        });
        expect(emp.status).toBe(201);
        const login = await request(app).post('/api/v1/auth/login').send({ identifier: email, password: 'RolePassword#1' });
        expect(login.status).toBe(200);
        token = login.body.data.sessionToken as string;
      }

      const auth = { Authorization: `Bearer ${token}` };

      // Nobody in a shop tenant may ever access SaaS Super-Admin
      expect((await request(app).get('/api/v1/super-admin/tenants').set(auth)).status, `${exp.role} super-admin`).toBe(403);

      // Module checks
      const invRes = await request(app).get('/api/v1/inventory/balances').set(auth);
      expect(invRes.status === 200, `${exp.role} inventory`).toBe(exp.canViewInventory);

      const purRes = await request(app).get('/api/v1/purchases/suppliers').set(auth);
      expect(purRes.status === 200, `${exp.role} purchases`).toBe(exp.canViewPurchases);

      const finRes = await request(app).get('/api/v1/finance/accounts').set(auth);
      expect(finRes.status === 200, `${exp.role} finance`).toBe(exp.canViewFinance);

      const audRes = await request(app).get('/api/v1/audit-logs').set(auth);
      expect(audRes.status === 200, `${exp.role} audit`).toBe(exp.canViewAudit);

      const posRes = await request(app).get('/api/v1/pos/sessions').set(auth);
      expect(posRes.status === 200, `${exp.role} pos`).toBe(exp.canAccessPos);

      const aiRes = await request(app).post('/api/v1/ai/shopgpt/command').set(auth).send({ transcript: 'hello', languageCode: 'en' });
      expect(aiRes.status === 200, `${exp.role} ai`).toBe(exp.canUseAi);

      const roleCreate = await request(app).post('/api/v1/roles').set(auth).send({ roleCode: `custom_${idx}`, roleName: `Custom ${idx}` });
      expect(roleCreate.status === 201, `${exp.role} roles.manage`).toBe(exp.canManageRoles);

      const prodCreate = await request(app).post('/api/v1/products').set(auth).send({
        sku: `MAT-SKU-${idx}`, name: `Prod ${idx}`, unit: 'pcs', purchasePricePaise: 1000, sellingPricePaise: 1500,
      });
      expect(prodCreate.status === 201, `${exp.role} products.create`).toBe(exp.canCreateProducts);
    }

    // Verify Zoho Books & WhatsApp real preview-sync payload endpoint
    const zb = await request(app).post('/api/v1/integrations/zoho_books/preview-sync').set(ownerAuth);
    expect(zb.status).toBe(200);
    expect(zb.body.data.mode).toBe('preview_only_oauth_required');
    const wa = await request(app).post('/api/v1/integrations/whatsapp/preview-sync').set(ownerAuth);
    expect(wa.status).toBe(200);
    expect(wa.body.data.payload.template.messaging_product).toBe('whatsapp');
  });
});
