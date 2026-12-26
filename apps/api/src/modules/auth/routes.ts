import { Router, RequestHandler } from 'express';
import { z } from 'zod';
import {
  BUSINESS_TYPES,
  CATALYST_PROJECT,
  DEFAULT_ROLE_TEMPLATES,
  DEVICE_TYPES,
  PERMISSION_CATALOG,
  SECURITY_LIMITS,
  SUPPORTED_LANGUAGES,
} from '@retail/shared';
import { validateBody } from '../../middleware/validate';
import { requireIdempotencyOptional } from '../../middleware/idempotency';
import { requirePermission } from '../../middleware/rbac';
import { AppError } from '../../lib/errors';
import { generateOpaqueToken, hashSecret, sha256Hex, verifySecret } from '../../lib/crypto';
import { addHoursIso, addMinutesIso, makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';

const gstinRegex = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

const registerShopSchema = z
  .object({
    ownerFullName: z.string().trim().min(2).max(150),
    mobile: z.string().trim().regex(/^[0-9+]{10,15}$/, 'Enter a valid 10–15 digit mobile number'),
    email: z.string().trim().email().max(190),
    password: z.string().min(8).max(128),
    shopName: z.string().trim().min(2).max(150),
    businessType: z.enum(BUSINESS_TYPES),
    address: z.string().trim().min(5).max(1000),
    city: z.string().trim().max(100).optional(),
    district: z.string().trim().min(2).max(100),
    state: z.string().trim().min(2).max(100),
    pincode: z.string().trim().regex(/^[0-9]{6}$/, 'Enter a valid 6-digit Indian PIN code'),
    gstRegistered: z.boolean().default(false),
    gstin: z.string().trim().toUpperCase().optional(),
    preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default('ta'),
    currency: z.string().trim().length(3).default(CATALYST_PROJECT.DEFAULT_CURRENCY),
    timezone: z.string().trim().min(3).max(64).default(CATALYST_PROJECT.DEFAULT_TIMEZONE),
  })
  .superRefine((data, ctx) => {
    if (data.gstRegistered && (!data.gstin || !gstinRegex.test(data.gstin))) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['gstin'],
        message: 'A valid 15-character GSTIN is required when GST registered is enabled',
      });
    }
  });

const loginSchema = z.object({
  identifier: z.string().trim().min(3).max(190),
  password: z.string().min(1).max(128),
  deviceId: z.string().trim().max(64).optional(),
});

const registerDeviceSchema = z.object({
  deviceName: z.string().trim().min(2).max(120),
  deviceType: z.enum(DEVICE_TYPES),
  branchId: z.string().trim().max(64).optional(),
  registerId: z.string().trim().max(64).optional(),
  appVersion: z.string().trim().max(32).optional(),
});

const pinUnlockSchema = z.object({
  employeeCode: z.string().trim().min(2).max(32),
  pin: z.string().trim().regex(/^[0-9]{6}$/, 'PIN must be exactly 6 digits'),
});

export function createAuthRouter(authMiddleware: RequestHandler, authRateLimiter: RequestHandler): Router {
  const router = Router();

  // Public: Register a new shop tenant with owner, primary branch, first register, 10 roles, and default settings
  router.post(
    '/register-shop',
    authRateLimiter,
    requireIdempotencyOptional(),
    validateBody(registerShopSchema),
    async (req, res, next) => {
      try {
        const input = req.body as z.infer<typeof registerShopSchema>;
        const normalizedEmail = input.email.toLowerCase();
        const now = nowIso();

        // Check existing membership by email/mobile
        const existingEmail = await req.store.findOne('tenant_memberships', [
          { column: 'email', value: normalizedEmail },
        ]);
        if (existingEmail) {
          throw new AppError('CONFLICT', 'An account with this email is already registered');
        }
        const existingMobile = await req.store.findOne('tenant_memberships', [
          { column: 'mobile', value: input.mobile },
        ]);
        if (existingMobile) {
          throw new AppError('CONFLICT', 'An account with this mobile number is already registered');
        }

        const tenantId = makeId('ten');
        const ownerUserId = makeId('usr');
        const branchId = makeId('br');
        const registerId = makeId('reg');
        const employeeId = makeId('emp');
        const membershipId = makeId('mem');

        // Ensure global permission catalog is seeded in ONE query instead of 33+ sequential round-trips
        const existingPerms = await req.store.findMany<{ permission_key: string }>('permissions', {
          columns: ['permission_key'],
          limit: 300,
        });
        const existingPermKeys = new Set(existingPerms.map((p) => p.permission_key));
        const missingPerms = PERMISSION_CATALOG.filter((p) => !existingPermKeys.has(p.key));
        if (missingPerms.length > 0) {
          await req.store.insertRows(
            'permissions',
            missingPerms.map((perm) => ({
              permission_id: makeId('prm'),
              permission_key: perm.key,
              module: perm.module,
              action: perm.action,
              description: perm.description,
            })),
          );
        }

        const tenant = await req.store.insertRow('tenants', {
          tenant_id: tenantId,
          shop_name: input.shopName,
          business_type: input.businessType,
          owner_user_id: ownerUserId,
          mobile: input.mobile,
          email: normalizedEmail,
          address: input.address,
          city: input.city ?? '',
          district: input.district,
          state: input.state,
          pincode: input.pincode,
          gst_registered: input.gstRegistered,
          gstin: input.gstRegistered ? (input.gstin ?? '') : '',
          currency: input.currency.toUpperCase(),
          timezone: input.timezone,
          default_language: input.preferredLanguage,
          status: 'onboarding',
          onboarding_step: 1,
          created_at: now,
          updated_at: now,
          version: 1,
        });

        const branch = await req.store.insertRow('branches', {
          branch_id: branchId,
          tenant_id: tenantId,
          tenant_key: `${tenantId}::MAIN`,
          branch_name: `${input.shopName} — Main Branch`,
          branch_code: 'MAIN',
          address: input.address,
          contact: input.mobile,
          gstin: input.gstRegistered ? (input.gstin ?? '') : '',
          is_primary: true,
          status: 'active',
          created_at: now,
          updated_at: now,
        });

        const register = await req.store.insertRow('registers', {
          register_id: registerId,
          tenant_id: tenantId,
          branch_id: branchId,
          tenant_key: `${tenantId}::${branchId}::POS-1`,
          register_name: 'Counter 1',
          register_code: 'POS-1',
          device_id: '',
          status: 'active',
          created_at: now,
          updated_at: now,
        });

        // Provision all 10 system roles and their permissions
        let ownerRoleId = '';
        for (const tpl of DEFAULT_ROLE_TEMPLATES) {
          const roleId = makeId('rol');
          if (tpl.roleCode === 'owner') ownerRoleId = roleId;
          await req.store.insertRow('roles', {
            role_id: roleId,
            tenant_id: tenantId,
            tenant_key: `${tenantId}::${tpl.roleCode}`,
            role_code: tpl.roleCode,
            role_name: tpl.roleName,
            description: tpl.description,
            is_system_role: true,
            data_scope: tpl.dataScope,
            status: 'active',
            created_at: now,
            updated_at: now,
          });
          await req.store.insertRows(
            'role_permissions',
            tpl.permissions.map((permKey) => ({
              rp_id: makeId('rp'),
              tenant_id: tenantId,
              tenant_key: `${tenantId}::${roleId}::${permKey}`,
              role_id: roleId,
              permission_key: permKey,
              allowed: true,
              updated_at: now,
            })),
          );
        }

        // Create owner employee profile + membership
        await req.store.insertRow('employees', {
          employee_id: employeeId,
          tenant_id: tenantId,
          tenant_key: `${tenantId}::EMP001`,
          employee_code: 'EMP001',
          full_name: input.ownerFullName,
          mobile: input.mobile,
          email: normalizedEmail,
          department: 'management',
          designation: 'Owner',
          branch_id: branchId,
          register_id: registerId,
          joining_date: now.slice(0, 10),
          preferred_language: input.preferredLanguage,
          voice_language: input.preferredLanguage,
          status: 'active',
          created_at: now,
          updated_at: now,
        });

        await req.store.insertRow('tenant_memberships', {
          membership_id: membershipId,
          tenant_id: tenantId,
          tenant_key: `${tenantId}::${ownerUserId}`,
          user_id: ownerUserId,
          employee_id: employeeId,
          role_id: ownerRoleId,
          branch_id: branchId,
          email: normalizedEmail,
          mobile: input.mobile,
          password_hash: hashSecret(input.password),
          status: 'active',
          joined_at: now,
          updated_at: now,
        });

        // Default shop settings
        const defaultSettings = [
          { key: 'locale.ui_language', value: input.preferredLanguage, category: 'locale' },
          { key: 'locale.receipt_language', value: input.preferredLanguage, category: 'receipt' },
          { key: 'locale.voice_language', value: input.preferredLanguage, category: 'locale' },
          { key: 'tax.gst_inclusive_pricing', value: true, category: 'tax' },
          { key: 'pos.allow_negative_stock', value: false, category: 'pos' },
          { key: 'pos.invoice_prefix', value: 'INV', category: 'pos' },
          { key: 'security.pin_max_attempts', value: SECURITY_LIMITS.MAX_PIN_FAILED_ATTEMPTS, category: 'security' },
        ];
        await req.store.insertRows(
          'tenant_settings',
          defaultSettings.map((s) => ({
            setting_id: makeId('set'),
            tenant_id: tenantId,
            tenant_key: `${tenantId}::${s.key}`,
            setting_key: s.key,
            setting_value: JSON.stringify(s.value),
            category: s.category,
            updated_by: ownerUserId,
            updated_at: now,
          })),
        );

        // Issue initial session token
        const sessionToken = generateOpaqueToken(32);
        const sessionId = makeId('ses');
        const expiresAt = addHoursIso(SECURITY_LIMITS.SESSION_TTL_HOURS);
        await req.store.insertRow('user_sessions', {
          session_id: sessionId,
          tenant_id: tenantId,
          user_id: ownerUserId,
          membership_id: membershipId,
          device_id: '',
          token_hash: sha256Hex(sessionToken),
          ip_address: req.ip ?? '',
          user_agent: (req.header('user-agent') ?? '').slice(0, 250),
          expires_at: expiresAt,
          revoked_at: '',
          created_at: now,
        });

        await recordAudit(req, {
          tenantId,
          branchId,
          actorUserId: ownerUserId,
          actorRole: 'owner',
          action: 'tenant.registered',
          entityType: 'tenant',
          entityId: tenantId,
          afterState: { shopName: input.shopName, businessType: input.businessType, gstRegistered: input.gstRegistered },
        });

        res.status(201).json({
          success: true,
          data: {
            sessionToken,
            expiresAt,
            tenant: {
              tenantId: tenant.tenant_id,
              shopName: tenant.shop_name,
              businessType: tenant.business_type,
              defaultLanguage: tenant.default_language,
              status: tenant.status,
              onboardingStep: tenant.onboarding_step,
            },
            primaryBranch: { branchId: branch.branch_id, branchName: branch.branch_name, branchCode: branch.branch_code },
            firstRegister: { registerId: register.register_id, registerName: register.register_name, registerCode: register.register_code },
            user: {
              userId: ownerUserId,
              employeeId,
              fullName: input.ownerFullName,
              email: normalizedEmail,
              roleCode: 'owner',
            },
          },
          meta: { requestId: req.requestId },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  // Public: Email/mobile + password login
  router.post('/login', authRateLimiter, validateBody(loginSchema), async (req, res, next) => {
    try {
      const { identifier, password, deviceId } = req.body as z.infer<typeof loginSchema>;
      const normalized = identifier.toLowerCase();
      const isEmail = normalized.includes('@');

      const membership = await req.store.findOne<{
        membership_id: string;
        tenant_id: string;
        user_id: string;
        employee_id?: string | null;
        role_id: string;
        branch_id?: string | null;
        email?: string | null;
        password_hash?: string | null;
        status: string;
      }>('tenant_memberships', [{ column: isEmail ? 'email' : 'mobile', value: isEmail ? normalized : identifier }]);

      const validPassword =
        membership !== null &&
        typeof membership.password_hash === 'string' &&
        membership.password_hash.length > 0 &&
        verifySecret(password, membership.password_hash);

      await req.store.insertRow('login_attempts', {
        attempt_id: makeId('lga'),
        tenant_id: membership?.tenant_id ?? '',
        identifier: normalized,
        method: 'password',
        succeeded: validPassword && membership?.status === 'active',
        failure_reason: validPassword ? (membership?.status === 'active' ? '' : 'MEMBERSHIP_INACTIVE') : 'INVALID_CREDENTIALS',
        device_id: deviceId ?? '',
        ip_address: req.ip ?? '',
        created_at: nowIso(),
      });

      if (!membership || !validPassword) {
        throw new AppError('INVALID_CREDENTIALS', 'Invalid email/mobile or password');
      }
      if (membership.status !== 'active') {
        throw new AppError('FORBIDDEN', 'Your account is not active');
      }

      const tenant = await req.store.findOne<{ tenant_id: string; status: string; shop_name: string }>('tenants', [
        { column: 'tenant_id', value: membership.tenant_id },
      ]);
      if (!tenant || tenant.status === 'suspended') {
        throw new AppError('TENANT_SUSPENDED', 'This shop account is suspended');
      }

      const sessionToken = generateOpaqueToken(32);
      const sessionId = makeId('ses');
      const expiresAt = addHoursIso(SECURITY_LIMITS.SESSION_TTL_HOURS);
      await req.store.insertRow('user_sessions', {
        session_id: sessionId,
        tenant_id: membership.tenant_id,
        user_id: membership.user_id,
        membership_id: membership.membership_id,
        device_id: deviceId ?? '',
        token_hash: sha256Hex(sessionToken),
        ip_address: req.ip ?? '',
        user_agent: (req.header('user-agent') ?? '').slice(0, 250),
        expires_at: expiresAt,
        revoked_at: '',
        created_at: nowIso(),
      });

      await recordAudit(req, {
        tenantId: membership.tenant_id,
        branchId: membership.branch_id ?? undefined,
        actorUserId: membership.user_id,
        action: 'auth.login',
        entityType: 'user_session',
        entityId: sessionId,
      });

      res.status(200).json({
        success: true,
        data: { sessionToken, sessionId, expiresAt, shopName: tenant.shop_name },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Trusted-device 6-digit PIN quick unlock (NEVER usable without X-Device-Token)
  router.post('/pin/unlock', authRateLimiter, validateBody(pinUnlockSchema), async (req, res, next) => {
    try {
      const deviceToken = req.header('x-device-token')?.trim();
      if (!deviceToken) {
        throw new AppError('DEVICE_NOT_TRUSTED', 'A registered trusted device token is required for PIN unlock');
      }

      const device = await req.store.findOne<{
        ROWID: string;
        device_id: string;
        tenant_id: string;
        branch_id?: string | null;
        status: string;
      }>('registered_devices', [{ column: 'device_secret_hash', value: sha256Hex(deviceToken) }]);

      if (!device || device.status !== 'trusted') {
        throw new AppError('DEVICE_NOT_TRUSTED', 'Device is not registered or has been revoked');
      }

      const { employeeCode, pin } = req.body as z.infer<typeof pinUnlockSchema>;
      const employee = await req.store.findOne<{
        employee_id: string;
        tenant_id: string;
        branch_id: string;
        full_name: string;
        status: string;
      }>('employees', [{ column: 'tenant_key', value: `${device.tenant_id}::${employeeCode.toUpperCase()}` }]);

      if (!employee || employee.status !== 'active') {
        await req.store.insertRow('login_attempts', {
          attempt_id: makeId('lga'),
          tenant_id: device.tenant_id,
          identifier: employeeCode.toUpperCase(),
          method: 'pin_unlock',
          succeeded: false,
          failure_reason: 'EMPLOYEE_NOT_FOUND',
          device_id: device.device_id,
          ip_address: req.ip ?? '',
          created_at: nowIso(),
        });
        throw new AppError('INVALID_CREDENTIALS', 'Invalid employee code or PIN');
      }

      const pinRecord = await req.store.findOne<{
        ROWID: string;
        pin_hash: string;
        is_temporary: boolean;
        expires_at?: string | null;
        failed_attempts: number;
        locked_until?: string | null;
      }>('pin_credentials', [{ column: 'tenant_key', value: `${device.tenant_id}::${employee.employee_id}` }]);

      if (!pinRecord) {
        throw new AppError('INVALID_CREDENTIALS', 'No PIN is configured for this employee');
      }

      if (pinRecord.locked_until && new Date(pinRecord.locked_until).getTime() > Date.now()) {
        throw new AppError('PIN_LOCKED', 'PIN is temporarily locked due to repeated failed attempts');
      }

      if (pinRecord.is_temporary && pinRecord.expires_at && new Date(pinRecord.expires_at).getTime() <= Date.now()) {
        throw new AppError('PIN_EXPIRED', 'Temporary PIN has expired. Ask your manager to issue a new PIN.');
      }

      const validPin = verifySecret(pin, pinRecord.pin_hash);
      if (!validPin) {
        const failed = Number(pinRecord.failed_attempts ?? 0) + 1;
        const shouldLock = failed >= SECURITY_LIMITS.MAX_PIN_FAILED_ATTEMPTS;
        await req.store.updateByRowId('pin_credentials', pinRecord.ROWID, {
          failed_attempts: failed,
          locked_until: shouldLock ? addMinutesIso(SECURITY_LIMITS.PIN_LOCKOUT_MINUTES) : '',
          updated_at: nowIso(),
        });
        await req.store.insertRow('login_attempts', {
          attempt_id: makeId('lga'),
          tenant_id: device.tenant_id,
          identifier: employeeCode.toUpperCase(),
          method: 'pin_unlock',
          succeeded: false,
          failure_reason: shouldLock ? 'PIN_LOCKED' : 'INVALID_PIN',
          device_id: device.device_id,
          ip_address: req.ip ?? '',
          created_at: nowIso(),
        });
        throw new AppError(
          shouldLock ? 'PIN_LOCKED' : 'INVALID_CREDENTIALS',
          shouldLock ? 'PIN locked for 15 minutes after too many failed attempts' : 'Invalid employee code or PIN',
        );
      }

      // Reset failed attempts
      await req.store.updateByRowId('pin_credentials', pinRecord.ROWID, {
        failed_attempts: 0,
        locked_until: '',
        updated_at: nowIso(),
      });
      await req.store.updateByRowId('registered_devices', device.ROWID, { last_seen_at: nowIso() });

      const membership = await req.store.findOne<{
        membership_id: string;
        user_id: string;
        tenant_id: string;
        status: string;
      }>('tenant_memberships', [
        { column: 'tenant_id', value: device.tenant_id },
        { column: 'employee_id', value: employee.employee_id },
      ]);
      if (!membership || membership.status !== 'active') {
        throw new AppError('FORBIDDEN', 'Employee does not have an active login membership');
      }

      const sessionToken = generateOpaqueToken(32);
      const sessionId = makeId('ses');
      const expiresAt = addHoursIso(12);
      await req.store.insertRow('user_sessions', {
        session_id: sessionId,
        tenant_id: device.tenant_id,
        user_id: membership.user_id,
        membership_id: membership.membership_id,
        device_id: device.device_id,
        token_hash: sha256Hex(sessionToken),
        ip_address: req.ip ?? '',
        user_agent: (req.header('user-agent') ?? '').slice(0, 250),
        expires_at: expiresAt,
        revoked_at: '',
        created_at: nowIso(),
      });

      await req.store.insertRow('login_attempts', {
        attempt_id: makeId('lga'),
        tenant_id: device.tenant_id,
        identifier: employeeCode.toUpperCase(),
        method: 'pin_unlock',
        succeeded: true,
        failure_reason: '',
        device_id: device.device_id,
        ip_address: req.ip ?? '',
        created_at: nowIso(),
      });

      await recordAudit(req, {
        tenantId: device.tenant_id,
        branchId: employee.branch_id,
        actorUserId: membership.user_id,
        action: 'auth.pin_unlock',
        entityType: 'user_session',
        entityId: sessionId,
      });

      res.status(200).json({
        success: true,
        data: {
          sessionToken,
          sessionId,
          expiresAt,
          employeeName: employee.full_name,
          mustChangePin: Boolean(pinRecord.is_temporary),
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Protected auth endpoints
  router.get('/me', authMiddleware, async (req, res, next) => {
    try {
      const auth = req.auth!;
      const [tenant, employee] = await Promise.all([
        auth.tenantId !== 'PLATFORM'
          ? req.store.findOne('tenants', [{ column: 'tenant_id', value: auth.tenantId }])
          : Promise.resolve(null),
        auth.employeeId
          ? req.store.findOne('employees', [
              { column: 'tenant_id', value: auth.tenantId },
              { column: 'employee_id', value: auth.employeeId },
            ])
          : Promise.resolve(null),
      ]);

      res.status(200).json({
        success: true,
        data: {
          userId: auth.userId,
          email: auth.email,
          roleId: auth.roleId,
          roleCode: auth.roleCode,
          dataScope: auth.dataScope,
          branchId: auth.branchId,
          isSuperAdmin: auth.isSuperAdmin,
          permissions: Array.from(auth.permissions).sort(),
          employee,
          tenant,
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/logout', authMiddleware, async (req, res, next) => {
    try {
      if (req.auth?.sessionId) {
        const session = await req.store.findOne<{ ROWID: string }>('user_sessions', [
          { column: 'session_id', value: req.auth.sessionId },
          { column: 'tenant_id', value: req.auth.tenantId },
        ]);
        if (session) {
          await req.store.updateByRowId('user_sessions', session.ROWID, { revoked_at: nowIso() });
        }
        await recordAudit(req, {
          tenantId: req.auth.tenantId,
          actorUserId: req.auth.userId,
          actorRole: req.auth.roleCode,
          action: 'auth.logout',
          entityType: 'user_session',
          entityId: req.auth.sessionId,
        });
      }
      res.status(200).json({ success: true, data: { loggedOut: true }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/sessions', authMiddleware, async (req, res, next) => {
    try {
      const sessions = await req.store.findMany('user_sessions', {
        where: [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'user_id', value: req.auth!.userId },
        ],
        columns: ['session_id', 'device_id', 'ip_address', 'user_agent', 'expires_at', 'revoked_at', 'created_at'],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 50,
      });
      res.status(200).json({ success: true, data: sessions, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:sessionId/revoke', authMiddleware, async (req, res, next) => {
    try {
      const sessionId = String(req.params.sessionId);
      const session = await req.store.findOne<{ ROWID: string; user_id: string }>('user_sessions', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'session_id', value: sessionId },
      ]);
      if (!session) throw new AppError('NOT_FOUND', 'Session not found');
      if (session.user_id !== req.auth!.userId && !req.auth!.permissions.has('employees.manage')) {
        throw new AppError('FORBIDDEN', 'You cannot revoke another user session');
      }
      await req.store.updateByRowId('user_sessions', session.ROWID, { revoked_at: nowIso() });
      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'auth.session_revoked',
        entityType: 'user_session',
        entityId: sessionId,
      });
      res.status(200).json({ success: true, data: { sessionId, revoked: true }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/change-password',
    authMiddleware,
    validateBody(z.object({ currentPassword: z.string().min(1), newPassword: z.string().min(8).max(128) })),
    async (req, res, next) => {
      try {
        const { currentPassword, newPassword } = req.body as { currentPassword: string; newPassword: string };
        const mem = await req.store.findOne<{ ROWID: string; password_hash?: string }>('tenant_memberships', [
          { column: 'membership_id', value: req.auth!.membershipId },
          { column: 'tenant_id', value: req.auth!.tenantId },
        ]);
        if (!mem || !mem.password_hash || !verifySecret(currentPassword, mem.password_hash)) {
          throw new AppError('INVALID_CREDENTIALS', 'Current password is incorrect');
        }
        await req.store.updateByRowId('tenant_memberships', mem.ROWID, {
          password_hash: hashSecret(newPassword),
          updated_at: nowIso(),
        });
        await recordAudit(req, {
          tenantId: req.auth!.tenantId,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.roleCode,
          action: 'auth.password_changed',
          entityType: 'tenant_membership',
          entityId: req.auth!.membershipId,
        });
        res.status(200).json({ success: true, data: { changed: true }, meta: { requestId: req.requestId } });
      } catch (err) {
        next(err);
      }
    },
  );

  router.post('/devices/register', authMiddleware, requirePermission('settings.manage'), validateBody(registerDeviceSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof registerDeviceSchema>;
      const deviceId = makeId('dev');
      const deviceToken = generateOpaqueToken(32);
      const now = nowIso();
      await req.store.insertRow('registered_devices', {
        device_id: deviceId,
        tenant_id: req.auth!.tenantId,
        branch_id: input.branchId ?? req.auth!.branchId ?? '',
        register_id: input.registerId ?? '',
        device_name: input.deviceName,
        device_type: input.deviceType,
        device_secret_hash: sha256Hex(deviceToken),
        app_version: input.appVersion ?? '',
        status: 'trusted',
        last_seen_at: now,
        created_at: now,
      });

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId: input.branchId ?? req.auth!.branchId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'device.registered',
        entityType: 'registered_device',
        entityId: deviceId,
        afterState: { deviceName: input.deviceName, deviceType: input.deviceType },
      });

      // deviceToken is returned ONCE; only its SHA-256 hash is persisted
      res.status(201).json({
        success: true,
        data: { deviceId, deviceName: input.deviceName, deviceType: input.deviceType, deviceToken },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/devices', authMiddleware, requirePermission('settings.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('registered_devices', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        columns: ['device_id', 'branch_id', 'register_id', 'device_name', 'device_type', 'app_version', 'status', 'last_seen_at', 'created_at'],
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/devices/:deviceId/revoke', authMiddleware, requirePermission('settings.manage'), async (req, res, next) => {
    try {
      const device = await req.store.findOne<{ ROWID: string; device_id: string }>('registered_devices', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'device_id', value: String(req.params.deviceId) },
      ]);
      if (!device) throw new AppError('NOT_FOUND', 'Registered device not found');
      await req.store.updateByRowId('registered_devices', device.ROWID, { status: 'revoked' });

      // Terminate sessions bound to this device
      const activeSessions = await req.store.findMany<{ ROWID: string; revoked_at?: string | null }>('user_sessions', {
        where: [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'device_id', value: device.device_id },
        ],
        limit: 100,
      });
      for (const s of activeSessions) {
        if (!s.revoked_at) {
          await req.store.updateByRowId('user_sessions', s.ROWID, { revoked_at: nowIso() });
        }
      }

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'device.revoked',
        entityType: 'registered_device',
        entityId: device.device_id,
      });

      res.status(200).json({ success: true, data: { deviceId: device.device_id, status: 'revoked' }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Self-service 6-digit Quick-Unlock PIN setup (auto-registers current device if not already trusted)
  router.post(
    '/pin/setup-self',
    authMiddleware,
    validateBody(
      z.object({
        pin: z.string().trim().regex(/^[0-9]{6}$/, 'PIN must be exactly 6 digits'),
        deviceName: z.string().trim().min(2).max(120).default('Primary Counter / App'),
        deviceType: z.enum(DEVICE_TYPES).default('web_browser'),
      }),
    ),
    async (req, res, next) => {
      try {
        const auth = req.auth!;
        if (!auth.employeeId || auth.tenantId === 'PLATFORM') {
          throw new AppError('FORBIDDEN', 'A shop employee profile is required to configure quick-unlock PIN');
        }
        const { pin, deviceName, deviceType } = req.body as { pin: string; deviceName: string; deviceType: (typeof DEVICE_TYPES)[number] };
        const employee = await req.store.findOne<{ employee_id: string; employee_code: string; full_name: string; branch_id: string }>('employees', [
          { column: 'tenant_id', value: auth.tenantId },
          { column: 'employee_id', value: auth.employeeId },
        ]);
        if (!employee) throw new AppError('NOT_FOUND', 'Employee profile not found');

        const now = nowIso();
        const tenantKey = `${auth.tenantId}::${employee.employee_id}`;
        const existingPin = await req.store.findOne<{ ROWID: string }>('pin_credentials', [{ column: 'tenant_key', value: tenantKey }]);
        if (existingPin) {
          await req.store.updateByRowId('pin_credentials', existingPin.ROWID, {
            pin_hash: hashSecret(pin),
            is_temporary: false,
            expires_at: '',
            failed_attempts: 0,
            locked_until: '',
            updated_at: now,
          });
        } else {
          await req.store.insertRow('pin_credentials', {
            pin_id: makeId('pin'),
            tenant_id: auth.tenantId,
            tenant_key: tenantKey,
            employee_id: employee.employee_id,
            pin_hash: hashSecret(pin),
            is_temporary: false,
            expires_at: '',
            failed_attempts: 0,
            locked_until: '',
            updated_at: now,
          });
        }

        // Reuse existing valid X-Device-Token if sent, otherwise register a new trusted device
        let deviceId = '';
        let deviceToken: string | undefined;
        const providedToken = req.header('x-device-token')?.trim();
        if (providedToken) {
          const existingDev = await req.store.findOne<{ device_id: string; tenant_id: string; status: string }>('registered_devices', [
            { column: 'device_secret_hash', value: sha256Hex(providedToken) },
          ]);
          if (existingDev && existingDev.tenant_id === auth.tenantId && existingDev.status === 'trusted') {
            deviceId = existingDev.device_id;
          }
        }
        if (!deviceId) {
          deviceId = makeId('dev');
          deviceToken = generateOpaqueToken(32);
          await req.store.insertRow('registered_devices', {
            device_id: deviceId,
            tenant_id: auth.tenantId,
            branch_id: employee.branch_id ?? auth.branchId ?? '',
            register_id: '',
            device_name: deviceName,
            device_type: deviceType,
            device_secret_hash: sha256Hex(deviceToken),
            app_version: 'web-pos-1.0',
            status: 'trusted',
            last_seen_at: now,
            created_at: now,
          });
        }

        await recordAudit(req, {
          tenantId: auth.tenantId,
          branchId: employee.branch_id,
          actorUserId: auth.userId,
          actorRole: auth.roleCode,
          action: 'auth.pin_configured',
          entityType: 'employee',
          entityId: employee.employee_id,
          afterState: { deviceId, isTemporary: false },
        });

        res.status(200).json({
          success: true,
          data: {
            employeeCode: employee.employee_code,
            employeeName: employee.full_name,
            deviceId,
            ...(deviceToken ? { deviceToken } : {}),
            pinConfigured: true,
          },
          meta: { requestId: req.requestId },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  return router;
}
