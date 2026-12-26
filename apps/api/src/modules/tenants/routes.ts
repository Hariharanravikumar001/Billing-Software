import { Router } from 'express';
import { z } from 'zod';
import { SUPPORTED_LANGUAGES } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';

const updateTenantSchema = z.object({
  shopName: z.string().trim().min(2).max(150).optional(),
  address: z.string().trim().min(5).max(1000).optional(),
  city: z.string().trim().max(100).optional(),
  district: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  pincode: z.string().trim().regex(/^[0-9]{6}$/).optional(),
  defaultLanguage: z.enum(SUPPORTED_LANGUAGES).optional(),
});

const upsertSettingsSchema = z.object({
  settings: z
    .array(
      z.object({
        key: z.string().trim().min(2).max(120).regex(/^[a-z0-9._-]+$/),
        value: z.unknown(),
        category: z.enum(['shop', 'locale', 'receipt', 'tax', 'pos', 'security', 'notifications']).default('shop'),
      }),
    )
    .min(1)
    .max(50),
});

const onboardingSchema = z.object({
  step: z.number().int().min(1).max(5),
  complete: z.boolean().optional(),
});

export function createTenantsRouter(): Router {
  const router = Router();

  router.get('/current', requirePermission('tenant.view'), async (req, res, next) => {
    try {
      const tenant = await req.store.findOne('tenants', [{ column: 'tenant_id', value: req.auth!.tenantId }]);
      if (!tenant) throw new AppError('NOT_FOUND', 'Tenant not found');
      res.status(200).json({ success: true, data: tenant, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/summary', requirePermission('tenant.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const [tenant, branches, registers, employees, roles, recentAudit] = await Promise.all([
        req.store.findOne('tenants', [{ column: 'tenant_id', value: tenantId }]),
        req.store.count('branches', [{ column: 'tenant_id', value: tenantId }]),
        req.store.count('registers', [{ column: 'tenant_id', value: tenantId }]),
        req.store.count('employees', [{ column: 'tenant_id', value: tenantId }]),
        req.store.count('roles', [{ column: 'tenant_id', value: tenantId }]),
        req.auth!.permissions.has('audit.view')
          ? req.store.findMany('audit_logs', {
              where: [{ column: 'tenant_id', value: tenantId }],
              orderBy: { column: 'created_at', direction: 'DESC' },
              limit: 8,
            })
          : Promise.resolve([]),
      ]);

      res.status(200).json({
        success: true,
        data: {
          tenant,
          counts: { branches, registers, employees, roles },
          recentAudit,
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/current', requirePermission('settings.manage'), validateBody(updateTenantSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof updateTenantSchema>;
      const existing = await req.store.findOne<{ ROWID: string; version: number; shop_name: string }>('tenants', [
        { column: 'tenant_id', value: req.auth!.tenantId },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Tenant not found');

      const patch: Record<string, string | number> = {
        updated_at: nowIso(),
        version: Number(existing.version ?? 1) + 1,
      };
      if (input.shopName !== undefined) patch.shop_name = input.shopName;
      if (input.address !== undefined) patch.address = input.address;
      if (input.city !== undefined) patch.city = input.city;
      if (input.district !== undefined) patch.district = input.district;
      if (input.state !== undefined) patch.state = input.state;
      if (input.pincode !== undefined) patch.pincode = input.pincode;
      if (input.defaultLanguage !== undefined) patch.default_language = input.defaultLanguage;

      const updated = await req.store.updateByRowId('tenants', existing.ROWID, patch);
      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'tenant.updated',
        entityType: 'tenant',
        entityId: req.auth!.tenantId,
        beforeState: { shopName: existing.shop_name },
        afterState: input,
      });

      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/settings', requirePermission('settings.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany<{
        setting_key: string;
        setting_value: string;
        category: string;
        updated_at: string;
      }>('tenant_settings', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 200,
      });
      const data = rows.map((r) => ({
        key: r.setting_key,
        value: JSON.parse(r.setting_value),
        category: r.category,
        updatedAt: r.updated_at,
      }));
      res.status(200).json({ success: true, data, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.put('/settings', requirePermission('settings.manage'), validateBody(upsertSettingsSchema), async (req, res, next) => {
    try {
      const { settings } = req.body as z.infer<typeof upsertSettingsSchema>;
      const now = nowIso();
      for (const s of settings) {
        const tenantKey = `${req.auth!.tenantId}::${s.key}`;
        const existing = await req.store.findOne<{ ROWID: string }>('tenant_settings', [
          { column: 'tenant_key', value: tenantKey },
        ]);
        if (existing) {
          await req.store.updateByRowId('tenant_settings', existing.ROWID, {
            setting_value: JSON.stringify(s.value),
            category: s.category,
            updated_by: req.auth!.userId,
            updated_at: now,
          });
        } else {
          await req.store.insertRow('tenant_settings', {
            setting_id: makeId('set'),
            tenant_id: req.auth!.tenantId,
            tenant_key: tenantKey,
            setting_key: s.key,
            setting_value: JSON.stringify(s.value),
            category: s.category,
            updated_by: req.auth!.userId,
            updated_at: now,
          });
        }
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'tenant.settings_updated',
        entityType: 'tenant_settings',
        entityId: req.auth!.tenantId,
        afterState: { keys: settings.map((s) => s.key) },
      });

      res.status(200).json({ success: true, data: { updated: settings.length }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/onboarding', requirePermission('settings.manage'), validateBody(onboardingSchema), async (req, res, next) => {
    try {
      const { step, complete } = req.body as z.infer<typeof onboardingSchema>;
      const existing = await req.store.findOne<{ ROWID: string; status: string }>('tenants', [
        { column: 'tenant_id', value: req.auth!.tenantId },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Tenant not found');
      const updated = await req.store.updateByRowId('tenants', existing.ROWID, {
        onboarding_step: step,
        ...(complete && existing.status === 'onboarding' ? { status: 'active' } : {}),
        updated_at: nowIso(),
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
