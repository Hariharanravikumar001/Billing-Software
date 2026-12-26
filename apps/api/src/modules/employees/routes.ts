import { Router } from 'express';
import { z } from 'zod';
import { SECURITY_LIMITS, SUPPORTED_LANGUAGES } from '@retail/shared';
import { assertBranchScope, requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { hashSecret } from '../../lib/crypto';
import { addHoursIso, makeId, nowIso } from '../../lib/id';
import { clampPagination } from '../../lib/zcql';
import type { QueryFilter } from '../../db/types';
import { recordAudit } from '../audit/service';

const createEmployeeSchema = z.object({
  employeeCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,24}$/),
  fullName: z.string().trim().min(2).max(150),
  mobile: z.string().trim().regex(/^[0-9+]{10,15}$/),
  email: z.string().trim().email().max(190).optional(),
  password: z.string().min(8).max(128).optional(),
  department: z.string().trim().max(64).optional(),
  designation: z.string().trim().max(80).optional(),
  branchId: z.string().trim().min(2).max(64),
  registerId: z.string().trim().max(64).optional(),
  roleId: z.string().trim().min(2).max(64),
  joiningDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default('ta'),
  temporaryPin: z.string().regex(/^[0-9]{6}$/).optional(),
});

const statusSchema = z.object({
  status: z.enum(['active', 'inactive', 'suspended', 'terminated']),
  reason: z.string().trim().max(255).optional(),
});

const pinSchema = z.object({
  pin: z.string().regex(/^[0-9]{6}$/, 'PIN must be exactly 6 digits'),
  isTemporary: z.boolean().default(true),
  expiresInHours: z.number().int().min(1).max(720).default(SECURITY_LIMITS.TEMP_PIN_DEFAULT_HOURS),
});

export function createEmployeesRouter(): Router {
  const router = Router();

  router.get('/', requirePermission('employees.view'), async (req, res, next) => {
    try {
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const where: QueryFilter[] = [{ column: 'tenant_id', value: req.auth!.tenantId }];
      if (req.auth!.dataScope === 'branch' && req.auth!.branchId) {
        where.push({ column: 'branch_id', value: req.auth!.branchId });
      }
      const [rows, total] = await Promise.all([
        req.store.findMany('employees', {
          where,
          orderBy: { column: 'created_at', direction: 'DESC' },
          offset,
          limit,
        }),
        req.store.count('employees', where),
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

  router.post('/', requirePermission('employees.manage'), validateBody(createEmployeeSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof createEmployeeSchema>;
      assertBranchScope(req, input.branchId);

      // Verify branch and role belong to THIS tenant
      const [branch, role] = await Promise.all([
        req.store.findOne('branches', [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'branch_id', value: input.branchId },
        ]),
        req.store.findOne<{ role_id: string; role_code: string }>('roles', [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'role_id', value: input.roleId },
        ]),
      ]);
      if (!branch) throw new AppError('NOT_FOUND', 'Assigned branch not found in your shop');
      if (!role) throw new AppError('NOT_FOUND', 'Assigned role not found in your shop');

      const now = nowIso();
      const employeeId = makeId('emp');
      const userId = makeId('usr');
      const membershipId = makeId('mem');

      const employee = await req.store.insertRow('employees', {
        employee_id: employeeId,
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.employeeCode}`,
        employee_code: input.employeeCode,
        full_name: input.fullName,
        mobile: input.mobile,
        email: input.email ? input.email.toLowerCase() : '',
        department: input.department ?? '',
        designation: input.designation ?? role.role_code,
        branch_id: input.branchId,
        register_id: input.registerId ?? '',
        joining_date: input.joiningDate ?? now.slice(0, 10),
        preferred_language: input.preferredLanguage,
        voice_language: input.preferredLanguage,
        status: 'active',
        created_at: now,
        updated_at: now,
      });

      await req.store.insertRow('tenant_memberships', {
        membership_id: membershipId,
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${userId}`,
        user_id: userId,
        employee_id: employeeId,
        role_id: role.role_id,
        branch_id: input.branchId,
        email: input.email ? input.email.toLowerCase() : '',
        mobile: input.mobile,
        password_hash: input.password ? hashSecret(input.password) : '',
        status: 'active',
        joined_at: now,
        updated_at: now,
      });

      if (input.temporaryPin) {
        await req.store.insertRow('pin_credentials', {
          pin_id: makeId('pin'),
          tenant_id: req.auth!.tenantId,
          tenant_key: `${req.auth!.tenantId}::${employeeId}`,
          employee_id: employeeId,
          pin_hash: hashSecret(input.temporaryPin),
          is_temporary: true,
          expires_at: addHoursIso(SECURITY_LIMITS.TEMP_PIN_DEFAULT_HOURS),
          failed_attempts: 0,
          locked_until: '',
          updated_at: now,
        });
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId: input.branchId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'employee.created',
        entityType: 'employee',
        entityId: employeeId,
        afterState: {
          employeeCode: input.employeeCode,
          fullName: input.fullName,
          roleId: role.role_id,
          pinIssued: Boolean(input.temporaryPin),
        },
      });

      res.status(201).json({
        success: true,
        data: { employee, membershipId, userId },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:employeeId/status', requirePermission('employees.manage'), validateBody(statusSchema), async (req, res, next) => {
    try {
      const employeeId = String(req.params.employeeId);
      const { status, reason } = req.body as z.infer<typeof statusSchema>;
      const existing = await req.store.findOne<{ ROWID: string; branch_id: string; status: string }>('employees', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'employee_id', value: employeeId },
      ]);
      if (!existing) throw new AppError('NOT_FOUND', 'Employee not found');
      assertBranchScope(req, existing.branch_id);

      const now = nowIso();
      await req.store.updateByRowId('employees', existing.ROWID, { status, updated_at: now });

      const membership = await req.store.findOne<{ ROWID: string; user_id: string }>('tenant_memberships', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'employee_id', value: employeeId },
      ]);
      if (membership) {
        const memStatus = status === 'active' ? 'active' : 'suspended';
        await req.store.updateByRowId('tenant_memberships', membership.ROWID, { status: memStatus, updated_at: now });
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId: existing.branch_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'employee.status_changed',
        entityType: 'employee',
        entityId: employeeId,
        beforeState: { status: existing.status },
        afterState: { status },
        reason,
      });

      res.status(200).json({ success: true, data: { employeeId, status }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:employeeId/pin', requirePermission('employees.manage'), validateBody(pinSchema), async (req, res, next) => {
    try {
      const employeeId = String(req.params.employeeId);
      const { pin, isTemporary, expiresInHours } = req.body as z.infer<typeof pinSchema>;
      const employee = await req.store.findOne<{ branch_id: string }>('employees', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'employee_id', value: employeeId },
      ]);
      if (!employee) throw new AppError('NOT_FOUND', 'Employee not found');
      assertBranchScope(req, employee.branch_id);

      const now = nowIso();
      const expiresAt = isTemporary ? addHoursIso(expiresInHours) : '';
      const tenantKey = `${req.auth!.tenantId}::${employeeId}`;
      const existing = await req.store.findOne<{ ROWID: string }>('pin_credentials', [
        { column: 'tenant_key', value: tenantKey },
      ]);
      if (existing) {
        await req.store.updateByRowId('pin_credentials', existing.ROWID, {
          pin_hash: hashSecret(pin),
          is_temporary: isTemporary,
          expires_at: expiresAt,
          failed_attempts: 0,
          locked_until: '',
          updated_at: now,
        });
      } else {
        await req.store.insertRow('pin_credentials', {
          pin_id: makeId('pin'),
          tenant_id: req.auth!.tenantId,
          tenant_key: tenantKey,
          employee_id: employeeId,
          pin_hash: hashSecret(pin),
          is_temporary: isTemporary,
          expires_at: expiresAt,
          failed_attempts: 0,
          locked_until: '',
          updated_at: now,
        });
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId: employee.branch_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'employee.pin_issued',
        entityType: 'pin_credential',
        entityId: employeeId,
        afterState: { isTemporary, expiresAt },
      });

      res.status(200).json({
        success: true,
        data: { employeeId, isTemporary, expiresAt },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
