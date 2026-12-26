import { Router } from 'express';
import { z } from 'zod';
import { addPaise, multiplyPaise } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';
import { applyStockMovement, ensureDefaultWarehouse } from '../inventory/service';

const supplierSchema = z.object({
  supplierCode: z.string().trim().toUpperCase().regex(/^[A-Z0-9_-]{2,24}$/),
  name: z.string().trim().min(2).max(150),
  mobile: z.string().trim().regex(/^[0-9+]{10,15}$/),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().toUpperCase().max(20).optional(),
  address: z.string().trim().max(255).optional(),
  paymentTermsDays: z.number().int().min(0).max(180).default(30),
  creditLimitPaise: z.number().int().min(0).default(0),
});

const poSchema = z.object({
  supplierId: z.string().min(2).max(64),
  branchId: z.string().max(64).optional(),
  expectedDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  items: z.array(z.object({ productId: z.string().min(2), qtyBps: z.number().int().positive(), unitCostPaise: z.number().int().min(0) })).min(1),
});

const grnSchema = z.object({
  poId: z.string().min(2).max(64),
  items: z
    .array(
      z.object({
        productId: z.string().min(2),
        receivedBps: z.number().int().min(0),
        rejectedBps: z.number().int().min(0).default(0),
        unitCostPaise: z.number().int().min(0),
        batchNumber: z.string().trim().max(64).optional(),
        expiryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      }),
    )
    .min(1),
});

const billSchema = z.object({
  supplierId: z.string().min(2).max(64),
  poId: z.string().max(64).optional(),
  grnId: z.string().max(64).optional(),
  supplierInvoiceNumber: z.string().trim().min(1).max(80),
  invoiceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  taxablePaise: z.number().int().min(0),
  taxPaise: z.number().int().min(0),
  items: z.array(z.unknown()).default([]),
});

const paySupplierSchema = z.object({
  amountPaise: z.number().int().positive(),
  method: z.enum(['cash', 'bank_transfer', 'upi', 'cheque']).default('bank_transfer'),
  reference: z.string().max(120).optional(),
});

export function createPurchasesRouter(): Router {
  const router = Router();

  // Suppliers
  router.get('/suppliers', requirePermission('purchases.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('suppliers', { where: [{ column: 'tenant_id', value: req.auth!.tenantId }], limit: 200 });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/suppliers', requirePermission('purchases.manage'), validateBody(supplierSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof supplierSchema>;
      const created = await req.store.insertRow('suppliers', {
        supplier_id: makeId('sup'),
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.supplierCode}`,
        supplier_code: input.supplierCode,
        name: input.name,
        mobile: input.mobile,
        email: input.email ?? '',
        gstin: input.gstin ?? '',
        address: input.address ?? '',
        payment_terms_days: input.paymentTermsDays,
        credit_limit_paise: input.creditLimitPaise,
        outstanding_paise: 0,
        status: 'active',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.patch(
    '/suppliers/:supplierId',
    requirePermission('purchases.manage'),
    validateBody(
      z.object({
        name: z.string().trim().min(2).max(150).optional(),
        mobile: z.string().trim().regex(/^[0-9+]{10,15}$/).optional(),
        email: z.string().trim().email().or(z.literal('')).optional(),
        gstin: z.string().trim().toUpperCase().max(20).optional(),
        address: z.string().trim().max(255).optional(),
        paymentTermsDays: z.number().int().min(0).max(180).optional(),
        creditLimitPaise: z.number().int().min(0).optional(),
      }),
    ),
    async (req, res, next) => {
      try {
        const sup = await req.store.findOne<{ ROWID: string }>('suppliers', [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'supplier_id', value: String(req.params.supplierId) },
        ]);
        if (!sup) throw new AppError('NOT_FOUND', 'Supplier not found');
        const input = req.body as Record<string, string | number | undefined>;
        const updated = await req.store.updateByRowId('suppliers', sup.ROWID, {
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.mobile !== undefined ? { mobile: input.mobile } : {}),
          ...(input.email !== undefined ? { email: input.email } : {}),
          ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
          ...(input.address !== undefined ? { address: input.address } : {}),
          ...(input.paymentTermsDays !== undefined ? { payment_terms_days: input.paymentTermsDays } : {}),
          ...(input.creditLimitPaise !== undefined ? { credit_limit_paise: input.creditLimitPaise } : {}),
        });
        res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/suppliers/:supplierId/statement', requirePermission('purchases.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const supplierId = String(req.params.supplierId);
      const supplier = await req.store.findOne('suppliers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'supplier_id', value: supplierId },
      ]);
      if (!supplier) throw new AppError('NOT_FOUND', 'Supplier not found');
      const [bills, payments] = await Promise.all([
        req.store.findMany('purchase_bills', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'supplier_id', value: supplierId }],
          orderBy: { column: 'created_at', direction: 'DESC' },
          limit: 100,
        }),
        req.store.findMany('supplier_payments', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'supplier_id', value: supplierId }],
          orderBy: { column: 'created_at', direction: 'DESC' },
          limit: 100,
        }),
      ]);
      res.status(200).json({ success: true, data: { supplier, bills, payments }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Purchase Orders
  router.get('/orders', requirePermission('purchases.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('purchase_orders', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders', requirePermission('purchases.manage'), validateBody(poSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof poSchema>;
      const tenantId = req.auth!.tenantId;
      const branchId = input.branchId ?? req.auth!.branchId ?? '';
      const wh = await ensureDefaultWarehouse(req.store, tenantId, branchId);
      const totalPaise = input.items.reduce((acc, it) => addPaise(acc, multiplyPaise(it.unitCostPaise, it.qtyBps)), 0);
      const poId = makeId('po');
      const poNumber = `PO-${Date.now().toString(36).toUpperCase()}`;
      const now = nowIso();

      const created = await req.store.insertRow('purchase_orders', {
        po_id: poId,
        tenant_id: tenantId,
        tenant_key: `${tenantId}::${poNumber}`,
        po_number: poNumber,
        branch_id: branchId,
        warehouse_id: wh.warehouse_id,
        supplier_id: input.supplierId,
        items_json: JSON.stringify(input.items),
        total_paise: totalPaise,
        status: 'draft',
        expected_date: input.expectedDate ?? '',
        created_by: req.auth!.userId,
        approved_by: '',
        created_at: now,
        updated_at: now,
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orders/:poId/approve', requirePermission('purchases.approve'), async (req, res, next) => {
    try {
      const po = await req.store.findOne<{ ROWID: string; po_id: string; status: string }>('purchase_orders', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'po_id', value: String(req.params.poId) },
      ]);
      if (!po) throw new AppError('NOT_FOUND', 'Purchase order not found');
      const updated = await req.store.updateByRowId('purchase_orders', po.ROWID, {
        status: 'approved',
        approved_by: req.auth!.userId,
        updated_at: nowIso(),
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Goods Receipt Note (updates stock_balances, stock_ledger & creates product_batches)
  router.post('/goods-receipts', requirePermission('purchases.manage'), validateBody(grnSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof grnSchema>;
      const tenantId = req.auth!.tenantId;
      const po = await req.store.findOne<{ ROWID: string; po_id: string; supplier_id: string; warehouse_id: string; branch_id: string; status: string }>('purchase_orders', [
        { column: 'tenant_id', value: tenantId },
        { column: 'po_id', value: input.poId },
      ]);
      if (!po) throw new AppError('NOT_FOUND', 'Purchase order not found');
      if (po.status !== 'approved' && po.status !== 'partially_received') {
        throw new AppError('CONFLICT', 'Only approved purchase orders can receive goods');
      }

      const grnId = makeId('grn');
      const now = nowIso();
      for (const item of input.items) {
        if (item.receivedBps <= 0) continue;
        const batchId = makeId('bat');
        await req.store.insertRow('product_batches', {
          batch_id: batchId,
          tenant_id: tenantId,
          warehouse_id: po.warehouse_id,
          product_id: item.productId,
          batch_number: item.batchNumber || `GRN-${grnId.slice(-6).toUpperCase()}`,
          supplier_id: po.supplier_id,
          mfg_date: '',
          expiry_date: item.expiryDate ?? '',
          received_bps: item.receivedBps,
          remaining_bps: item.receivedBps,
          purchase_cost_paise: item.unitCostPaise,
          status: 'active',
          created_at: now,
        });
        await applyStockMovement(req.store, {
          tenantId,
          warehouseId: po.warehouse_id,
          branchId: po.branch_id,
          productId: item.productId,
          batchId,
          movementType: 'purchase_receipt',
          qtyDeltaBps: item.receivedBps,
          unitCostPaise: item.unitCostPaise,
          referenceType: 'grn',
          referenceId: grnId,
          reason: `GRN for PO ${po.po_id}`,
          actorUserId: req.auth!.userId,
          allowNegative: true,
        });
      }

      const grn = await req.store.insertRow('goods_receipts', {
        grn_id: grnId,
        tenant_id: tenantId,
        po_id: po.po_id,
        supplier_id: po.supplier_id,
        warehouse_id: po.warehouse_id,
        branch_id: po.branch_id,
        items_json: JSON.stringify(input.items),
        status: 'received',
        received_by: req.auth!.userId,
        created_at: now,
      });

      await req.store.updateByRowId('purchase_orders', po.ROWID, { status: 'received', updated_at: now });
      res.status(201).json({ success: true, data: grn, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Purchase Bill with 3-way match check against PO
  router.get('/bills', requirePermission('purchases.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('purchase_bills', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/bills', requirePermission('purchases.manage'), validateBody(billSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof billSchema>;
      const tenantId = req.auth!.tenantId;
      const totalPaise = addPaise(input.taxablePaise, input.taxPaise);
      let matchStatus: 'pending' | 'three_way_matched' | 'discrepancy' = 'pending';

      if (input.poId && input.grnId) {
        const po = await req.store.findOne<{ total_paise: number }>('purchase_orders', [
          { column: 'tenant_id', value: tenantId },
          { column: 'po_id', value: input.poId },
        ]);
        const grn = await req.store.findOne('goods_receipts', [
          { column: 'tenant_id', value: tenantId },
          { column: 'grn_id', value: input.grnId },
        ]);
        if (po && grn) {
          matchStatus = Number(po.total_paise) === totalPaise ? 'three_way_matched' : 'discrepancy';
        }
      }

      const bill = await req.store.insertRow('purchase_bills', {
        bill_id: makeId('bil'),
        tenant_id: tenantId,
        tenant_key: `${tenantId}::${input.supplierId}::${input.supplierInvoiceNumber}`,
        supplier_id: input.supplierId,
        po_id: input.poId ?? '',
        grn_id: input.grnId ?? '',
        supplier_invoice_number: input.supplierInvoiceNumber,
        invoice_date: input.invoiceDate,
        taxable_paise: input.taxablePaise,
        tax_paise: input.taxPaise,
        total_paise: totalPaise,
        paid_paise: 0,
        match_status: matchStatus,
        status: 'posted',
        items_json: JSON.stringify(input.items),
        created_at: nowIso(),
      });

      const supplier = await req.store.findOne<{ ROWID: string; outstanding_paise: number }>('suppliers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'supplier_id', value: input.supplierId },
      ]);
      if (supplier) {
        await req.store.updateByRowId('suppliers', supplier.ROWID, {
          outstanding_paise: addPaise(Number(supplier.outstanding_paise), totalPaise),
        });
      }

      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'purchase.bill_posted',
        entityType: 'purchase_bill',
        entityId: String(bill.bill_id),
        afterState: { totalPaise, matchStatus },
      });

      res.status(201).json({ success: true, data: bill, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/bills/:billId/pay', requirePermission('finance.manage'), validateBody(paySupplierSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const bill = await req.store.findOne<{ ROWID: string; bill_id: string; supplier_id: string; total_paise: number; paid_paise: number }>('purchase_bills', [
        { column: 'tenant_id', value: tenantId },
        { column: 'bill_id', value: String(req.params.billId) },
      ]);
      if (!bill) throw new AppError('NOT_FOUND', 'Purchase bill not found');
      const input = req.body as z.infer<typeof paySupplierSchema>;
      const nextPaid = addPaise(Number(bill.paid_paise), input.amountPaise);
      if (nextPaid > Number(bill.total_paise)) throw new AppError('VALIDATION_ERROR', 'Payment exceeds remaining bill balance');

      await req.store.updateByRowId('purchase_bills', bill.ROWID, {
        paid_paise: nextPaid,
        status: nextPaid === Number(bill.total_paise) ? 'paid' : 'partially_paid',
      });
      const supplier = await req.store.findOne<{ ROWID: string; outstanding_paise: number }>('suppliers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'supplier_id', value: bill.supplier_id },
      ]);
      if (supplier) {
        await req.store.updateByRowId('suppliers', supplier.ROWID, {
          outstanding_paise: Math.max(0, Number(supplier.outstanding_paise) - input.amountPaise),
        });
      }
      const payment = await req.store.insertRow('supplier_payments', {
        spay_id: makeId('spy'),
        tenant_id: tenantId,
        supplier_id: bill.supplier_id,
        bill_id: bill.bill_id,
        amount_paise: input.amountPaise,
        method: input.method,
        reference: input.reference ?? '',
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: payment, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
