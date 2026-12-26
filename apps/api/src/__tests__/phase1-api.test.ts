import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { createApp } from '../app';
import { MemoryDataStoreAdapter } from '../db/memoryStore';
import type { AppConfig } from '../config/env';

function buildTestHarness() {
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

const shopAPayload = {
  ownerFullName: 'Karthik Sundaram',
  mobile: '9840011223',
  email: 'karthik@kavithamart.in',
  password: 'StrongPassword#123',
  shopName: 'Kavitha Super Market',
  businessType: 'supermarket',
  address: '42 Anna Salai, T. Nagar',
  city: 'Chennai',
  district: 'Chennai',
  state: 'Tamil Nadu',
  pincode: '600017',
  gstRegistered: true,
  gstin: '33ABCDE1234F1Z5',
  preferredLanguage: 'ta',
};

const shopBPayload = {
  ownerFullName: 'Meena Lakshmi',
  mobile: '9840099887',
  email: 'meena@meenagrocery.in',
  password: 'AnotherPassword#456',
  shopName: 'Meena Fresh Grocery',
  businessType: 'grocery',
  address: '15 RS Puram Main Road',
  city: 'Coimbatore',
  district: 'Coimbatore',
  state: 'Tamil Nadu',
  pincode: '641002',
  gstRegistered: false,
  preferredLanguage: 'en',
};

describe('Phase 1 API — Auth, Multi-Tenant Isolation, RBAC, Devices, PIN & Audit', () => {
  it('exposes public health endpoint', async () => {
    const { app } = buildTestHarness();
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.phase).toBe(1);
  });

  it('registers shop tenant with idempotency replay protection and bootstraps roles/branch/register', async () => {
    const { app } = buildTestHarness();
    const r1 = await request(app)
      .post('/api/v1/auth/register-shop')
      .set('X-Idempotency-Key', 'reg-shop-a-0001')
      .send(shopAPayload);
    expect(r1.status).toBe(201);
    expect(r1.body.data.tenant.shopName).toBe('Kavitha Super Market');
    expect(r1.body.data.primaryBranch.branchCode).toBe('MAIN');
    expect(r1.body.data.firstRegister.registerCode).toBe('POS-1');

    // Exact replay returns cached 201
    const r2 = await request(app)
      .post('/api/v1/auth/register-shop')
      .set('X-Idempotency-Key', 'reg-shop-a-0001')
      .send(shopAPayload);
    expect(r2.status).toBe(201);
    expect(r2.headers['x-idempotent-replay']).toBe('true');
    expect(r2.body.data.tenant.tenantId).toBe(r1.body.data.tenant.tenantId);

    // Same key with tampered payload is rejected
    const r3 = await request(app)
      .post('/api/v1/auth/register-shop')
      .set('X-Idempotency-Key', 'reg-shop-a-0001')
      .send({ ...shopAPayload, shopName: 'Tampered Shop' });
    expect(r3.status).toBe(409);
    expect(r3.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');

    // Verify 10 default roles provisioned
    const token = r1.body.data.sessionToken as string;
    const rolesRes = await request(app).get('/api/v1/roles').set('Authorization', `Bearer ${token}`);
    expect(rolesRes.status).toBe(200);
    expect(rolesRes.body.data.length).toBe(10);
  });

  it('strictly isolates Tenant A and Tenant B data and ignores forged tenant_id', async () => {
    const { app } = buildTestHarness();
    const regA = await request(app).post('/api/v1/auth/register-shop').send(shopAPayload);
    const regB = await request(app).post('/api/v1/auth/register-shop').send(shopBPayload);

    const tokenA = regA.body.data.sessionToken as string;
    const tenantBId = regB.body.data.tenant.tenantId as string;
    const branchBId = regB.body.data.primaryBranch.branchId as string;

    // Tenant A tries to spoof Tenant B's tenant_id via header/query
    const meA = await request(app)
      .get(`/api/v1/tenants/current?tenant_id=${tenantBId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .set('X-Tenant-Id', tenantBId);
    expect(meA.status).toBe(200);
    expect(meA.body.data.tenant_id).toBe(regA.body.data.tenant.tenantId);
    expect(meA.body.data.tenant_id).not.toBe(tenantBId);

    // Tenant A cannot mutate Tenant B's branch
    const patchB = await request(app)
      .patch(`/api/v1/branches/${branchBId}`)
      .set('Authorization', `Bearer ${tokenA}`)
      .send({ branchName: 'Hijacked Branch' });
    expect(patchB.status).toBe(404);

    // Tenant A sees only its own branches
    const branchesA = await request(app).get('/api/v1/branches').set('Authorization', `Bearer ${tokenA}`);
    expect(branchesA.body.data).toHaveLength(1);
    expect(branchesA.body.data[0].tenant_id).toBe(regA.body.data.tenant.tenantId);
  });

  it('enforces trusted-device PIN unlock, retry lockout, RBAC permissions, and super-admin isolation', async () => {
    const { app, store } = buildTestHarness();
    const regA = await request(app).post('/api/v1/auth/register-shop').send(shopAPayload);
    const ownerToken = regA.body.data.sessionToken as string;
    const mainBranchId = regA.body.data.primaryBranch.branchId as string;

    // Shop owner CANNOT access SaaS Super-Admin routes
    const deniedSuper = await request(app)
      .get('/api/v1/super-admin/tenants')
      .set('Authorization', `Bearer ${ownerToken}`);
    expect(deniedSuper.status).toBe(403);
    expect(deniedSuper.body.error.code).toBe('SUPER_ADMIN_REQUIRED');

    // Find cashier role
    const rolesRes = await request(app).get('/api/v1/roles').set('Authorization', `Bearer ${ownerToken}`);
    const cashierRole = rolesRes.body.data.find((r: { role_code: string }) => r.role_code === 'cashier');

    // Create cashier with temporary PIN
    const empRes = await request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({
        employeeCode: 'CASH01',
        fullName: 'Senthil Kumar',
        mobile: '9840055667',
        branchId: mainBranchId,
        roleId: cashierRole.role_id,
        temporaryPin: '654321',
      });
    expect(empRes.status).toBe(201);

    // PIN unlock WITHOUT trusted device token must fail
    const noDevice = await request(app)
      .post('/api/v1/auth/pin/unlock')
      .send({ employeeCode: 'CASH01', pin: '654321' });
    expect(noDevice.status).toBe(403);
    expect(noDevice.body.error.code).toBe('DEVICE_NOT_TRUSTED');

    // Register trusted POS device
    const devRes = await request(app)
      .post('/api/v1/auth/devices/register')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ deviceName: 'Counter 1 Windows POS', deviceType: 'windows_pos', branchId: mainBranchId });
    expect(devRes.status).toBe(201);
    const deviceToken = devRes.body.data.deviceToken as string;

    // PIN unlock WITH trusted device works
    const unlockOk = await request(app)
      .post('/api/v1/auth/pin/unlock')
      .set('X-Device-Token', deviceToken)
      .send({ employeeCode: 'CASH01', pin: '654321' });
    expect(unlockOk.status).toBe(200);
    expect(unlockOk.body.data.mustChangePin).toBe(true);
    const cashierToken = unlockOk.body.data.sessionToken as string;

    // Cashier cannot manage employees or view audit logs
    const cashierAudit = await request(app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${cashierToken}`);
    expect(cashierAudit.status).toBe(403);
    const cashierEmpCreate = await request(app)
      .post('/api/v1/employees')
      .set('Authorization', `Bearer ${cashierToken}`)
      .send({ employeeCode: 'HACK', fullName: 'X', mobile: '9999999999', branchId: mainBranchId, roleId: cashierRole.role_id });
    expect(cashierEmpCreate.status).toBe(403);

    // 5 wrong PIN attempts lock the PIN
    for (let i = 0; i < 4; i++) {
      const bad = await request(app)
        .post('/api/v1/auth/pin/unlock')
        .set('X-Device-Token', deviceToken)
        .send({ employeeCode: 'CASH01', pin: '000000' });
      expect(bad.status).toBe(401);
    }
    const fifth = await request(app)
      .post('/api/v1/auth/pin/unlock')
      .set('X-Device-Token', deviceToken)
      .send({ employeeCode: 'CASH01', pin: '000000' });
    expect(fifth.status).toBe(423);
    expect(fifth.body.error.code).toBe('PIN_LOCKED');

    // Audit trail captured actions cleanly with zero leaked raw secrets
    const auditRes = await request(app).get('/api/v1/audit-logs').set('Authorization', `Bearer ${ownerToken}`);
    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify(auditRes.body.data)).not.toContain('654321');
    expect(JSON.stringify(auditRes.body.data)).not.toContain('StrongPassword#123');

    // Verify revoked device kills bound session
    await request(app)
      .post(`/api/v1/auth/devices/${devRes.body.data.deviceId}/revoke`)
      .set('Authorization', `Bearer ${ownerToken}`);
    const afterRevoke = await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${cashierToken}`);
    expect(afterRevoke.status).toBe(401);

    // Verify platform super-admin works ONLY when seeded in platform_admins
    const adminUser = await store.insertRow('platform_admins', {
      admin_id: 'pad_1',
      user_id: regA.body.data.user.userId,
      email: 'karthik@kavithamart.in',
      scope: 'super_admin',
      status: 'active',
      created_at: new Date().toISOString(),
    });
    expect(adminUser.admin_id).toBe('pad_1');
    const superList = await request(app).get('/api/v1/super-admin/tenants').set('Authorization', `Bearer ${ownerToken}`);
    expect(superList.status).toBe(200);
    expect(superList.body.data.length).toBe(1);
  });
});
