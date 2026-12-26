import { Router } from 'express';
import { z } from 'zod';
import { assertBranchScope, requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';

const createBranchSchema = z.object({
  branchName: z.string().trim().min(2).max(150),
  branchCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,24}$/),
  address: z.string().trim().max(1000).optional(),
  contact: z.string().trim().max(30).optional(),
  gstin: z.string().trim().toUpperCase().max(20).optional(),
});

const updateBranchSchema = z.object({
  branchName: z.string().trim().min(2).max(150).optional(),
  address: z.string().trim().max(1000).optional(),
  contact: z.string().trim().max(30).optional(),
  status: z.enum(['active', 'inactive']).optional(),
});

const createRegisterSchema = z.object({
  registerName: z.string().trim().min(2).max(100),
  registerCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,24}$/),
});

export function createBranchesRouter(): Router {
  const router = Router();

  router.get('/', requirePermission('branches.view'), async (req, res, next) => {
    try {
      const where = [{ column: 'tenant_id', value: req.auth!.tenantId }];
      if (req.auth!.dataScope === 'branch' && req.auth!.branchId) {
        where.push({ column: 'branch_id', value: req.auth!.branchId });
      }
      const rows = await req.store.findMany('branches', {
        where,
        orderBy: { column: 'created_at', direction: 'ASC' },
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('branches.manage'), validateBody(createBranchSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof createBranchSchema>;
      const now = nowIso();
      const branchId = makeId('br');
      const created = await req.store.insertRow('branches', {
        branch_id: branchId,
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.branchCode}`,
        branch_name: input.branchName,
        branch_code: input.branchCode,
        address: input.address ?? '',
        contact: input.contact ?? '',
        gstin: input.gstin ?? '',
        is_primary: false,
        status: 'active',
        created_at: now,
        updated_at: now,
      });
      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'branch.created',
        entityType: 'branch',
        entityId: branchId,
        afterState: input,
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:branchId', requirePermission('branches.manage'), validateBody(updateBranchSchema), async (req, res, next) => {
    try {
      const branchId = String(req.params.branchId);
      assertBranchScope(req, branchId);
      const existing = await req.store.findOne<{ ROWID: string; branch_name: string; status: string }>('branches', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'branch_id', value: branchId },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Branch not found');

      const input = req.body as z.infer<typeof updateBranchSchema>;
      const updated = await req.store.updateByRowId('branches', existing.ROWID, {
        ...(input.branchName !== undefined ? { branch_name: input.branchName } : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        ...(input.contact !== undefined ? { contact: input.contact } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        updated_at: nowIso(),
      });

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'branch.updated',
        entityType: 'branch',
        entityId: branchId,
        beforeState: { branchName: existing.branch_name, status: existing.status },
        afterState: input,
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:branchId/registers', requirePermission('branches.view'), async (req, res, next) => {
    try {
      const branchId = String(req.params.branchId);
      assertBranchScope(req, branchId);
      const rows = await req.store.findMany('registers', {
        where: [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'branch_id', value: branchId },
        ],
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:branchId/registers', requirePermission('branches.manage'), validateBody(createRegisterSchema), async (req, res, next) => {
    try {
      const branchId = String(req.params.branchId);
      assertBranchScope(req, branchId);
      const branch = await req.store.findOne('branches', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'branch_id', value: branchId },
      ]);
      if (!branch) throw new AppError('NOT_FOUND', 'Branch not found');

      const input = req.body as z.infer<typeof createRegisterSchema>;
      const now = nowIso();
      const registerId = makeId('reg');
      const created = await req.store.insertRow('registers', {
        register_id: registerId,
        tenant_id: req.auth!.tenantId,
        branch_id: branchId,
        tenant_key: `${req.auth!.tenantId}::${branchId}::${input.registerCode}`,
        register_name: input.registerName,
        register_code: input.registerCode,
        device_id: '',
        status: 'active',
        created_at: now,
        updated_at: now,
      });

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'register.created',
        entityType: 'register',
        entityId: registerId,
        afterState: input,
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
