import { Router } from 'express';
import { z } from 'zod';
import { ALL_PERMISSION_KEYS, DATA_SCOPES, PERMISSION_CATALOG } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';

const validPermSet = new Set(ALL_PERMISSION_KEYS);

const createRoleSchema = z.object({
  roleCode: z.string().trim().toLowerCase().regex(/^[a-z0-9_]{3,48}$/),
  roleName: z.string().trim().min(2).max(100),
  description: z.string().trim().max(255).optional(),
  dataScope: z.enum(DATA_SCOPES).default('branch'),
  permissions: z.array(z.string()).default([]),
});

const updatePermissionsSchema = z.object({
  permissions: z.array(z.string()).min(0),
});

export function createRolesRouter(): Router {
  const router = Router();

  router.get('/permissions', requirePermission('roles.view'), (_req, res) => {
    res.status(200).json({
      success: true,
      data: PERMISSION_CATALOG,
      meta: { requestId: _req.requestId },
    });
  });

  router.get('/', requirePermission('roles.view'), async (req, res, next) => {
    try {
      const roles = await req.store.findMany<{ role_id: string }>('roles', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'ASC' },
        limit: 100,
      });

      const rpRows = await req.store.findMany<{ role_id: string; permission_key: string; allowed: boolean }>('role_permissions', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 300,
      });

      const map = new Map<string, string[]>();
      for (const rp of rpRows) {
        if (rp.allowed === true || String(rp.allowed) === 'true') {
          const list = map.get(rp.role_id) ?? [];
          list.push(rp.permission_key);
          map.set(rp.role_id, list);
        }
      }

      const data = roles.map((r) => ({
        ...r,
        permissions: (map.get(r.role_id) ?? []).sort(),
      }));

      res.status(200).json({ success: true, data, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('roles.manage'), validateBody(createRoleSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof createRoleSchema>;
      const invalid = input.permissions.filter((k) => !validPermSet.has(k));
      if (invalid.length > 0) {
        throw new AppError('VALIDATION_ERROR', `Unknown permission keys: ${invalid.join(', ')}`);
      }
      const uniquePerms = Array.from(new Set(input.permissions));
      const now = nowIso();
      const roleId = makeId('rol');

      const created = await req.store.insertRow('roles', {
        role_id: roleId,
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.roleCode}`,
        role_code: input.roleCode,
        role_name: input.roleName,
        description: input.description ?? '',
        is_system_role: false,
        data_scope: input.dataScope,
        status: 'active',
        created_at: now,
        updated_at: now,
      });

      if (uniquePerms.length > 0) {
        await req.store.insertRows(
          'role_permissions',
          uniquePerms.map((permKey) => ({
            rp_id: makeId('rp'),
            tenant_id: req.auth!.tenantId,
            tenant_key: `${req.auth!.tenantId}::${roleId}::${permKey}`,
            role_id: roleId,
            permission_key: permKey,
            allowed: true,
            updated_at: now,
          })),
        );
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'role.created',
        entityType: 'role',
        entityId: roleId,
        afterState: { roleCode: input.roleCode, dataScope: input.dataScope, permissions: uniquePerms },
      });

      res.status(201).json({
        success: true,
        data: { ...created, permissions: uniquePerms },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.put('/:roleId/permissions', requirePermission('roles.manage'), validateBody(updatePermissionsSchema), async (req, res, next) => {
    try {
      const roleId = String(req.params.roleId);
      const role = await req.store.findOne<{ role_id: string; role_code: string }>('roles', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'role_id', value: roleId },
      ]);
      if (!role) throw new AppError('NOT_FOUND', 'Role not found');
      if (role.role_code === 'owner') {
        throw new AppError('FORBIDDEN', 'Owner role permissions cannot be restricted');
      }

      const { permissions } = req.body as z.infer<typeof updatePermissionsSchema>;
      const invalid = permissions.filter((k) => !validPermSet.has(k));
      if (invalid.length > 0) {
        throw new AppError('VALIDATION_ERROR', `Unknown permission keys: ${invalid.join(', ')}`);
      }
      const nextSet = new Set(permissions);
      const existing = await req.store.findMany<{ ROWID: string; permission_key: string; allowed: boolean }>('role_permissions', {
        where: [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'role_id', value: roleId },
        ],
        limit: 200,
      });

      const existingMap = new Map(existing.map((r) => [r.permission_key, r]));
      const now = nowIso();

      for (const permKey of nextSet) {
        const cur = existingMap.get(permKey);
        if (cur) {
          if (!cur.allowed) {
            await req.store.updateByRowId('role_permissions', cur.ROWID, { allowed: true, updated_at: now });
          }
        } else {
          await req.store.insertRow('role_permissions', {
            rp_id: makeId('rp'),
            tenant_id: req.auth!.tenantId,
            tenant_key: `${req.auth!.tenantId}::${roleId}::${permKey}`,
            role_id: roleId,
            permission_key: permKey,
            allowed: true,
            updated_at: now,
          });
        }
      }
      for (const cur of existing) {
        if (!nextSet.has(cur.permission_key) && cur.allowed) {
          await req.store.updateByRowId('role_permissions', cur.ROWID, { allowed: false, updated_at: now });
        }
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'role.permissions_updated',
        entityType: 'role',
        entityId: roleId,
        afterState: { permissions: Array.from(nextSet).sort() },
      });

      res.status(200).json({
        success: true,
        data: { roleId, permissions: Array.from(nextSet).sort() },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
