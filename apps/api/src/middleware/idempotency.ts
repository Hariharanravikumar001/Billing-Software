import type { NextFunction, Request, Response } from 'express';
import { SECURITY_LIMITS } from '@retail/shared';
import { canonicalJsonHash } from '../lib/crypto';
import { AppError } from '../lib/errors';
import { addHoursIso, makeId, nowIso } from '../lib/id';

export function requireIdempotencyOptional() {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const key = req.header('x-idempotency-key')?.trim();
    if (!key) {
      next();
      return;
    }
    if (key.length < 8 || key.length > 160) {
      next(new AppError('VALIDATION_ERROR', 'X-Idempotency-Key must be between 8 and 160 characters'));
      return;
    }

    const tenantScope = req.auth?.tenantId ?? 'PUBLIC';
    const tenantKey = `${tenantScope}::${req.method}::${req.baseUrl}${req.path}::${key}`;
    const requestHash = canonicalJsonHash(req.body ?? {});

    try {
      const existing = await req.store.findOne<{
        tenant_key: string;
        request_hash: string;
        status_code: number;
        response_body: string;
      }>('idempotency_records', [{ column: 'tenant_key', value: tenantKey }]);

      if (existing) {
        if (existing.request_hash !== requestHash) {
          next(new AppError('IDEMPOTENCY_KEY_REUSED', 'Idempotency key was already used with a different payload'));
          return;
        }
        res.setHeader('X-Idempotent-Replay', 'true');
        res.status(Number(existing.status_code)).json(JSON.parse(existing.response_body));
        return;
      }

      const originalJson = res.json.bind(res);
      res.json = ((body: unknown) => {
        if (res.statusCode >= 200 && res.statusCode < 500) {
          void req.store.insertRow('idempotency_records', {
            idempotency_id: makeId('idp'),
            tenant_id: tenantScope,
            tenant_key: tenantKey,
            idempotency_key: key,
            request_hash: requestHash,
            status_code: res.statusCode,
            response_body: JSON.stringify(body),
            expires_at: addHoursIso(SECURITY_LIMITS.IDEMPOTENCY_TTL_HOURS),
            created_at: nowIso(),
          }).catch(() => undefined);
        }
        return originalJson(body);
      }) as typeof res.json;

      next();
    } catch (err) {
      next(err);
    }
  };
}
