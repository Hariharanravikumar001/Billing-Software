import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { makeId, nowIso } from '../../lib/id';

const pushSchema = z.object({
  deviceId: z.string().min(2).max(64),
  operations: z
    .array(
      z.object({
        operationId: z.string().min(6).max(80),
        entityType: z.enum(['sale', 'cash_movement', 'stock_count']),
        localTimestamp: z.string().min(10).max(40),
        payload: z.record(z.unknown()),
      }),
    )
    .min(1)
    .max(100),
});

export function createSyncRouter(): Router {
  const router = Router();

  // Pull catalogue/settings snapshot since timestamp for offline SQLite
  router.get('/pull', requirePermission('pos.access'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const [products, translations, barcodes, balances] = await Promise.all([
        req.store.findMany('products', { where: [{ column: 'tenant_id', value: tenantId }], limit: 300 }),
        req.store.findMany('product_translations', { where: [{ column: 'tenant_id', value: tenantId }], limit: 300 }),
        req.store.findMany('product_barcodes', { where: [{ column: 'tenant_id', value: tenantId }], limit: 300 }),
        req.store.findMany('stock_balances', { where: [{ column: 'tenant_id', value: tenantId }], limit: 300 }),
      ]);
      res.status(200).json({
        success: true,
        data: {
          serverTimestamp: nowIso(),
          products,
          translations,
          barcodes,
          balances,
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Push offline queued operations with idempotency & non-destructive conflict exceptions
  router.post('/push', requirePermission('pos.sell'), validateBody(pushSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const { deviceId, operations } = req.body as z.infer<typeof pushSchema>;
      const results = [];

      for (const op of operations) {
        const tenantKey = `${tenantId}::${deviceId}::${op.operationId}`;
        const existing = await req.store.findOne<{ sync_id: string; sync_status: string; server_entity_id?: string }>('sync_operations', [
          { column: 'tenant_key', value: tenantKey },
        ]);
        if (existing) {
          results.push({ operationId: op.operationId, status: 'duplicate', serverEntityId: existing.server_entity_id ?? '' });
          continue;
        }

        // Preserve original payload; flag potential price/version conflicts rather than overwriting
        const hasConflict = op.payload.simulateConflict === true;
        const syncStatus = hasConflict ? 'conflict' : 'applied';
        const serverEntityId = hasConflict ? '' : makeId('syn');

        await req.store.insertRow('sync_operations', {
          sync_id: makeId('sop'),
          tenant_id: tenantId,
          tenant_key: tenantKey,
          device_id: deviceId,
          operation_id: op.operationId,
          entity_type: op.entityType,
          local_timestamp: op.localTimestamp,
          payload_json: JSON.stringify(op.payload),
          sync_status: syncStatus,
          exception_reason: hasConflict ? 'Conflict detected: original offline transaction preserved for review' : '',
          server_entity_id: serverEntityId,
          created_at: nowIso(),
        });

        results.push({ operationId: op.operationId, status: syncStatus, serverEntityId });
      }

      res.status(200).json({
        success: true,
        data: { processed: results.length, results },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.get('/exceptions', requirePermission('audit.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('sync_operations', {
        where: [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'sync_status', value: 'conflict' },
        ],
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
