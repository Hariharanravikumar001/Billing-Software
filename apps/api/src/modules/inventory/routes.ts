import { Router } from 'express';
import { z } from 'zod';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { clampPagination } from '../../lib/zcql';
import { recordAudit } from '../audit/service';
import { applyStockMovement, ensureDefaultWarehouse } from './service';

const warehouseSchema = z.object({
  branchId: z.string().min(2).max(64),
  name: z.string().trim().min(2).max(120),
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,24}$/),
});

const adjustmentSchema = z.object({
  warehouseId: z.string().max(64).optional(),
  branchId: z.string().min(2).max(64).optional(),
  productId: z.string().min(2).max(64),
  qtyDeltaBps: z.number().int().refine((n) => n !== 0, 'qtyDeltaBps cannot be zero'),
  movementType: z.enum(['opening', 'adjustment', 'wastage']).default('adjustment'),
  unitCostPaise: z.number().int().min(0).default(0),
  reason: z.string().trim().min(3).max(255),
  batchNumber: z.string().trim().max(64).optional(),
  expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

const transferSchema = z.object({
  fromWarehouseId: z.string().min(2).max(64),
  toWarehouseId: z.string().min(2).max(64),
  items: z.array(z.object({ productId: z.string().min(2), qtyBps: z.number().int().positive() })).min(1),
});

export function createInventoryRouter(): Router {
  const router = Router();

  router.get('/warehouses', requirePermission('inventory.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('warehouses', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/warehouses', requirePermission('inventory.adjust'), validateBody(warehouseSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof warehouseSchema>;
      const created = await req.store.insertRow('warehouses', {
        warehouse_id: makeId('wh'),
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.code}`,
        branch_id: input.branchId,
        name: input.name,
        code: input.code,
        is_default: false,
        status: 'active',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/balances', requirePermission('inventory.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('stock_balances', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 300,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/ledger', requirePermission('inventory.view'), async (req, res, next) => {
    try {
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const where = [{ column: 'tenant_id', value: req.auth!.tenantId }];
      if (typeof req.query.productId === 'string' && req.query.productId) {
        where.push({ column: 'product_id', value: req.query.productId });
      }
      const [rows, total] = await Promise.all([
        req.store.findMany('stock_ledger', { where, orderBy: { column: 'created_at', direction: 'DESC' }, offset, limit }),
        req.store.count('stock_ledger', where),
      ]);
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId, page, limit, total } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/batches', requirePermission('inventory.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('product_batches', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'expiry_date', direction: 'ASC' },
        limit: 300,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/adjustments', requirePermission('inventory.adjust'), validateBody(adjustmentSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof adjustmentSchema>;
      const tenantId = req.auth!.tenantId;
      const branchId = input.branchId ?? req.auth!.branchId ?? '';
      const wh = input.warehouseId
        ? await req.store.findOne<{ warehouse_id: string; branch_id: string }>('warehouses', [
            { column: 'tenant_id', value: tenantId },
            { column: 'warehouse_id', value: input.warehouseId },
          ])
        : await ensureDefaultWarehouse(req.store, tenantId, branchId);
      if (!wh) throw new AppError('NOT_FOUND', 'Warehouse not found');

      let batchId = '';
      if (input.qtyDeltaBps > 0 && input.batchNumber) {
        batchId = makeId('bat');
        await req.store.insertRow('product_batches', {
          batch_id: batchId,
          tenant_id: tenantId,
          warehouse_id: wh.warehouse_id,
          product_id: input.productId,
          batch_number: input.batchNumber,
          supplier_id: '',
          mfg_date: '',
          expiry_date: input.expiryDate ?? '',
          received_bps: input.qtyDeltaBps,
          remaining_bps: input.qtyDeltaBps,
          purchase_cost_paise: input.unitCostPaise,
          status: 'active',
          created_at: nowIso(),
        });
      }

      const result = await applyStockMovement(req.store, {
        tenantId,
        warehouseId: wh.warehouse_id,
        branchId: wh.branch_id,
        productId: input.productId,
        batchId,
        movementType: input.movementType,
        qtyDeltaBps: input.qtyDeltaBps,
        unitCostPaise: input.unitCostPaise,
        referenceType: input.movementType,
        referenceId: makeId('adj'),
        reason: input.reason,
        actorUserId: req.auth!.userId,
        allowNegative: false,
      });

      await recordAudit(req, {
        tenantId,
        branchId: wh.branch_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: `inventory.${input.movementType}`,
        entityType: 'product',
        entityId: input.productId,
        afterState: { qtyDeltaBps: input.qtyDeltaBps, balanceAfterBps: result.balanceAfterBps },
        reason: input.reason,
      });

      res.status(201).json({ success: true, data: { ...result, batchId }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/transfers', requirePermission('inventory.adjust'), validateBody(transferSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof transferSchema>;
      const tenantId = req.auth!.tenantId;
      if (input.fromWarehouseId === input.toWarehouseId) {
        throw new AppError('VALIDATION_ERROR', 'Source and destination warehouses must differ');
      }
      const [fromWh, toWh] = await Promise.all([
        req.store.findOne<{ warehouse_id: string; branch_id: string }>('warehouses', [
          { column: 'tenant_id', value: tenantId },
          { column: 'warehouse_id', value: input.fromWarehouseId },
        ]),
        req.store.findOne<{ warehouse_id: string; branch_id: string }>('warehouses', [
          { column: 'tenant_id', value: tenantId },
          { column: 'warehouse_id', value: input.toWarehouseId },
        ]),
      ]);
      if (!fromWh || !toWh) throw new AppError('NOT_FOUND', 'Warehouse not found');

      const transferId = makeId('trf');
      for (const item of input.items) {
        await applyStockMovement(req.store, {
          tenantId,
          warehouseId: fromWh.warehouse_id,
          branchId: fromWh.branch_id,
          productId: item.productId,
          movementType: 'transfer_out',
          qtyDeltaBps: -item.qtyBps,
          unitCostPaise: 0,
          referenceType: 'transfer',
          referenceId: transferId,
          reason: `Transfer to ${toWh.warehouse_id}`,
          actorUserId: req.auth!.userId,
        });
        await applyStockMovement(req.store, {
          tenantId,
          warehouseId: toWh.warehouse_id,
          branchId: toWh.branch_id,
          productId: item.productId,
          movementType: 'transfer_in',
          qtyDeltaBps: item.qtyBps,
          unitCostPaise: 0,
          referenceType: 'transfer',
          referenceId: transferId,
          reason: `Transfer from ${fromWh.warehouse_id}`,
          actorUserId: req.auth!.userId,
          allowNegative: true,
        });
      }

      const now = nowIso();
      const created = await req.store.insertRow('stock_transfers', {
        transfer_id: transferId,
        tenant_id: tenantId,
        from_warehouse_id: fromWh.warehouse_id,
        to_warehouse_id: toWh.warehouse_id,
        items_json: JSON.stringify(input.items),
        status: 'received',
        actor_user_id: req.auth!.userId,
        created_at: now,
        updated_at: now,
      });

      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
