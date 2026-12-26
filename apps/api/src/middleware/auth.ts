import type { NextFunction, Request, Response } from 'express';
import { AppError } from '../lib/errors';
import { sha256Hex } from '../lib/crypto';
import type { AppConfig } from '../config/env';
import type { DataScope } from '@retail/shared';

interface SessionRow {
  session_id: string;
  tenant_id: string;
  user_id: string;
  membership_id: string;
  token_hash: string;
  expires_at: string;
  revoked_at?: string | null;
}

interface MembershipRow {
  membership_id: string;
  tenant_id: string;
  user_id: string;
  employee_id?: string | null;
  role_id: string;
  branch_id?: string | null;
  email?: string | null;
  status: string;
}

interface RoleRow {
  role_id: string;
  tenant_id: string;
  role_code: string;
  data_scope: DataScope;
  status: string;
}

interface RolePermissionRow {
  permission_key: string;
  allowed: boolean;
}

interface TenantRow {
  tenant_id: string;
  status: string;
}

interface PlatformAdminRow {
  admin_id: string;
  user_id: string;
  email: string;
  status: string;
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;
  const [scheme, token] = header.split(' ');
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token) return null;
  return token.trim();
}

export function createAuthMiddleware(config: AppConfig) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const bearer = extractBearerToken(req);

      let userId: string | null = null;
      let tenantId: string | null = null;
      let membershipId: string | null = null;
      let sessionId: string | undefined;
      let email: string | undefined;

      if (bearer) {
        const tokenHash = sha256Hex(bearer);
        const session = await req.store.findOne<SessionRow>('user_sessions', [
          { column: 'token_hash', value: tokenHash },
        ]);
        if (!session) {
          throw new AppError('UNAUTHORIZED', 'Invalid or expired session token');
        }
        if (session.revoked_at) {
          throw new AppError('UNAUTHORIZED', 'Session has been revoked');
        }
        if (new Date(session.expires_at).getTime() <= Date.now()) {
          throw new AppError('UNAUTHORIZED', 'Session has expired');
        }
        userId = session.user_id;
        tenantId = session.tenant_id;
        membershipId = session.membership_id;
        sessionId = session.session_id;
      } else if (req.catalystApp && typeof (req.catalystApp as { userManagement?: () => { getCurrentUser: () => Promise<{ user_id: string; email_id?: string }> } }).userManagement === 'function') {
        try {
          const current = await (req.catalystApp as { userManagement: () => { getCurrentUser: () => Promise<{ user_id: string; email_id?: string }> } })
            .userManagement()
            .getCurrentUser();
          if (current?.user_id) {
            userId = String(current.user_id);
            email = current.email_id;
          }
        } catch {
          // No active Catalyst user session
        }
      }

      if (!userId) {
        throw new AppError('UNAUTHORIZED', 'Authentication required');
      }

      // Check platform super-admin status strictly from server-side table or env allowlist
      const adminRow = await req.store.findOne<PlatformAdminRow>('platform_admins', [
        { column: 'user_id', value: userId },
      ]);
      const isSuperAdmin =
        (adminRow !== null && adminRow.status === 'active') ||
        (email !== undefined && config.platformAdminEmails.has(email.toLowerCase()));

      // Resolve membership strictly from server records — NEVER from client tenant_id
      const membership = membershipId
        ? await req.store.findOne<MembershipRow>('tenant_memberships', [
            { column: 'membership_id', value: membershipId },
            { column: 'user_id', value: userId },
          ])
        : await req.store.findOne<MembershipRow>('tenant_memberships', [
            { column: 'user_id', value: userId },
            { column: 'status', value: 'active' },
          ]);

      if (!membership) {
        if (isSuperAdmin) {
          req.auth = {
            userId,
            tenantId: 'PLATFORM',
            membershipId: 'PLATFORM',
            roleId: 'PLATFORM_ADMIN',
            roleCode: 'platform_admin',
            dataScope: 'tenant',
            permissions: new Set<string>(),
            sessionId,
            email: email ?? adminRow?.email,
            isSuperAdmin: true,
          };
          next();
          return;
        }
        throw new AppError('FORBIDDEN', 'No active shop membership found for this user');
      }

      if (membership.status !== 'active') {
        throw new AppError('FORBIDDEN', 'Your shop membership is not active');
      }
      if (tenantId && membership.tenant_id !== tenantId) {
        throw new AppError('FORBIDDEN', 'Session tenant mismatch detected');
      }

      const tenant = await req.store.findOne<TenantRow>('tenants', [
        { column: 'tenant_id', value: membership.tenant_id },
      ]);
      if (!tenant) {
        throw new AppError('NOT_FOUND', 'Shop tenant not found');
      }
      if (tenant.status === 'suspended' && !isSuperAdmin) {
        throw new AppError('TENANT_SUSPENDED', 'This shop account is currently suspended. Please contact support.');
      }

      const role = await req.store.findOne<RoleRow>('roles', [
        { column: 'role_id', value: membership.role_id },
        { column: 'tenant_id', value: membership.tenant_id },
      ]);
      if (!role || role.status !== 'active') {
        throw new AppError('FORBIDDEN', 'Assigned role is missing or inactive');
      }

      const rpRows = await req.store.findMany<RolePermissionRow>('role_permissions', {
        where: [
          { column: 'tenant_id', value: membership.tenant_id },
          { column: 'role_id', value: role.role_id },
        ],
        limit: 200,
      });

      const permissions = new Set<string>();
      for (const rp of rpRows) {
        if (rp.allowed === true || String(rp.allowed) === 'true') {
          permissions.add(rp.permission_key);
        }
      }

      req.auth = {
        userId,
        tenantId: membership.tenant_id,
        membershipId: membership.membership_id,
        employeeId: membership.employee_id ?? undefined,
        roleId: role.role_id,
        roleCode: role.role_code,
        dataScope: role.data_scope,
        branchId: membership.branch_id ?? undefined,
        permissions,
        sessionId,
        email: email ?? membership.email ?? undefined,
        isSuperAdmin,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}
