import type { Request } from 'express';
import { makeId, nowIso } from '../../lib/id';
import { redactSensitive } from '../../lib/logger';

export interface AuditInput {
  tenantId: string;
  branchId?: string;
  actorUserId: string;
  actorRole?: string;
  action: string;
  entityType: string;
  entityId: string;
  beforeState?: unknown;
  afterState?: unknown;
  reason?: string;
  requestId?: string;
  ipAddress?: string;
}

export async function recordAudit(req: Request, input: AuditInput): Promise<void> {
  await req.store.insertRow('audit_logs', {
    audit_id: makeId('aud'),
    tenant_id: input.tenantId,
    branch_id: input.branchId ?? '',
    actor_user_id: input.actorUserId,
    actor_role: input.actorRole ?? '',
    action: input.action,
    entity_type: input.entityType,
    entity_id: input.entityId,
    before_state: input.beforeState !== undefined ? JSON.stringify(redactSensitive(input.beforeState)) : '',
    after_state: input.afterState !== undefined ? JSON.stringify(redactSensitive(input.afterState)) : '',
    reason: input.reason ?? '',
    request_id: input.requestId ?? req.requestId,
    ip_address: input.ipAddress ?? req.ip ?? '',
    created_at: nowIso(),
  });
}
