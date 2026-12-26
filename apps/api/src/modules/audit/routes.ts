import { Router } from 'express';
import { requirePermission } from '../../middleware/rbac';
import { clampPagination } from '../../lib/zcql';
import type { QueryFilter } from '../../db/types';

export function createAuditRouter(): Router {
  const router = Router();

  router.get('/', requirePermission('audit.view'), async (req, res, next) => {
    try {
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const where: QueryFilter[] = [{ column: 'tenant_id', value: req.auth!.tenantId }];
      if (typeof req.query.action === 'string' && req.query.action.trim()) {
        where.push({ column: 'action', value: req.query.action.trim() });
      }
      if (typeof req.query.entityType === 'string' && req.query.entityType.trim()) {
        where.push({ column: 'entity_type', value: req.query.entityType.trim() });
      }
      if (req.auth!.dataScope === 'branch' && req.auth!.branchId) {
        where.push({ column: 'branch_id', value: req.auth!.branchId });
      }

      const [rows, total] = await Promise.all([
        req.store.findMany('audit_logs', {
          where,
          orderBy: { column: 'created_at', direction: 'DESC' },
          offset,
          limit,
        }),
        req.store.count('audit_logs', where),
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
