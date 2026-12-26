import { Router } from 'express';
import { z } from 'zod';
import { requireSuperAdmin } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { nowIso } from '../../lib/id';
import { clampPagination } from '../../lib/zcql';
import { recordAudit } from '../audit/service';

const tenantStatusSchema = z.object({
  status: z.enum(['onboarding', 'active', 'suspended', 'closed']),
  reason: z.string().trim().min(3).max(255),
});

export function createSuperAdminRouter(): Router {
  const router = Router();
  router.use(requireSuperAdmin());

  router.get('/tenants', async (req, res, next) => {
    try {
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const [rows, total] = await Promise.all([
        req.store.findMany('tenants', {
          orderBy: { column: 'created_at', direction: 'DESC' },
          offset,
          limit,
        }),
        req.store.count('tenants'),
      ]);
      res.status(200).json({
        success: true,
        data: rows,
        meta: { requestId: req.requestId, page, limit, total },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/tenants/:tenantId/status', validateBody(tenantStatusSchema), async (req, res, next) => {
    try {
      const tenantId = String(req.params.tenantId);
      const { status, reason } = req.body as z.infer<typeof tenantStatusSchema>;
      const existing = await req.store.findOne<{ ROWID: string; status: string }>('tenants', [
        { column: 'tenant_id', value: tenantId },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Tenant not found');

      const updated = await req.store.updateByRowId('tenants', existing.ROWID, {
        status,
        updated_at: nowIso(),
      });

      await recordAudit(req, {
        tenantId: 'PLATFORM',
        actorUserId: req.auth!.userId,
        actorRole: 'platform_admin',
        action: 'platform.tenant_status_changed',
        entityType: 'tenant',
        entityId: tenantId,
        beforeState: { status: existing.status },
        afterState: { status },
        reason,
      });

      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/audit-logs', async (req, res, next) => {
    try {
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const [rows, total] = await Promise.all([
        req.store.findMany('audit_logs', {
          orderBy: { column: 'created_at', direction: 'DESC' },
          offset,
          limit,
        }),
        req.store.count('audit_logs'),
      ]);
      res.status(200).json({
        success: true,
        data: rows,
        meta: { requestId: req.requestId, page, limit, total },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
