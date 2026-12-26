import { Router } from 'express';
import { z } from 'zod';
import { addPaise, calculateGstPaise, multiplyPaise } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { requireIdempotencyOptional } from '../../middleware/idempotency';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { clampPagination } from '../../lib/zcql';
import { recordAudit } from '../audit/service';
import { applyStockMovement, consumeFefoBatch, ensureDefaultWarehouse } from '../inventory/service';

const openSessionSchema = z.object({
  branchId: z.string().min(2).max(64).optional(),
  registerId: z.string().min(2).max(64).optional(),
  openingCashPaise: z.number().int().min(0),
});

const cashMoveSchema = z.object({
  movementType: z.enum(['cash_in', 'cash_out', 'petty_cash']),
  amountPaise: z.number().int().positive(),
  reason: z.string().trim().min(3).max(255),
});

const closeSessionSchema = z.object({
  closingCashPaise: z.number().int().min(0),
  notes: z.string().trim().max(255).optional(),
});

const checkoutSchema = z.object({
  sessionId: z.string().min(2).max(64),
  customerId: z.string().max(64).optional(),
  walkInName: z.string().trim().max(120).optional(),
  walkInMobile: z.string().trim().max(15).optional(),
  cashReceivedPaise: z.number().int().min(0).optional(),
  receiptLanguage: z.enum(['ta', 'en', 'hi', 'te', 'ml', 'kn']).default('en'),
  interState: z.boolean().default(false),
  billDiscountPaise: z.number().int().min(0).default(0),
  allowNegativeStock: z.boolean().default(false),
  clientOperationId: z.string().max(80).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().min(2).max(64),
        quantityBps: z.number().int().positive(),
        unitPricePaise: z.number().int().min(0).optional(),
        lineDiscountPaise: z.number().int().min(0).default(0),
      }),
    )
    .min(1),
  payments: z
    .array(
      z.object({
        method: z.enum(['cash', 'upi', 'card', 'bank_transfer', 'credit', 'store_credit', 'gift_card']),
        amountPaise: z.number().int().positive(),
        reference: z.string().max(120).optional(),
      }),
    )
    .min(1),
});

const holdBillSchema = z.object({
  sessionId: z.string().min(2).max(64),
  label: z.string().trim().min(1).max(120),
  cart: z.unknown(),
});

const returnSchema = z.object({
  saleId: z.string().min(2).max(64),
  refundMethod: z.enum(['cash', 'upi', 'card', 'store_credit']).default('cash'),
  reason: z.string().trim().min(3).max(255),
  items: z.array(z.object({ productId: z.string().min(2), quantityBps: z.number().int().positive() })).min(1),
});

async function nextInvoiceNumber(store: Express.Request['store'], tenantId: string, branchId: string): Promise<string> {
  const tenantKey = `${tenantId}::${branchId}::INV`;
  const seq = await store.findOne<{ ROWID: string; prefix: string; next_number: number }>('invoice_sequences', [
    { column: 'tenant_key', value: tenantKey },
  ]);
  if (!seq) {
    await store.insertRow('invoice_sequences', {
      seq_id: makeId('seq'),
      tenant_id: tenantId,
      tenant_key: tenantKey,
      prefix: 'INV',
      next_number: 2,
      updated_at: nowIso(),
    });
    return 'INV-000001';
  }
  const num = Number(seq.next_number);
  await store.updateByRowId('invoice_sequences', seq.ROWID, { next_number: num + 1, updated_at: nowIso() });
  return `${seq.prefix}-${String(num).padStart(6, '0')}`;
}

export function createPosRouter(): Router {
  const router = Router();

  // Cashier Sessions
  router.get('/sessions', requirePermission('pos.access'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('pos_sessions', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'opened_at', direction: 'DESC' },
        limit: 50,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/open', requirePermission('pos.access'), validateBody(openSessionSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof openSessionSchema>;
      const tenantId = req.auth!.tenantId;
      const branchId = input.branchId ?? req.auth!.branchId ?? '';
      let registerId = input.registerId ?? '';
      if (!registerId) {
        const reg = await req.store.findOne<{ register_id: string }>('registers', [
          { column: 'tenant_id', value: tenantId },
          { column: 'branch_id', value: branchId },
        ]);
        if (!reg) throw new AppError('NOT_FOUND', 'No register found for this branch');
        registerId = reg.register_id;
      }

      const now = nowIso();
      const sessionId = makeId('shf');
      const created = await req.store.insertRow('pos_sessions', {
        session_id: sessionId,
        tenant_id: tenantId,
        branch_id: branchId,
        register_id: registerId,
        cashier_user_id: req.auth!.userId,
        opening_cash_paise: input.openingCashPaise,
        expected_cash_paise: input.openingCashPaise,
        closing_cash_paise: 0,
        cash_diff_paise: 0,
        total_sales_paise: 0,
        bill_count: 0,
        status: 'open',
        opened_at: now,
        closed_at: '',
        notes: '',
      });

      await req.store.insertRow('cash_movements', {
        movement_id: makeId('cmv'),
        tenant_id: tenantId,
        branch_id: branchId,
        session_id: sessionId,
        movement_type: 'opening',
        amount_paise: input.openingCashPaise,
        reason: 'Opening cash float',
        actor_user_id: req.auth!.userId,
        created_at: now,
      });

      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:sessionId/cash-movement', requirePermission('pos.access'), validateBody(cashMoveSchema), async (req, res, next) => {
    try {
      const session = await req.store.findOne<{ ROWID: string; session_id: string; branch_id: string; expected_cash_paise: number; status: string }>('pos_sessions', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'session_id', value: String(req.params.sessionId) },
      ]);
      if (!session || session.status !== 'open') throw new AppError('CONFLICT', 'POS session is not open');
      const input = req.body as z.infer<typeof cashMoveSchema>;
      const signed = input.movementType === 'cash_in' ? input.amountPaise : -input.amountPaise;

      await req.store.insertRow('cash_movements', {
        movement_id: makeId('cmv'),
        tenant_id: req.auth!.tenantId,
        branch_id: session.branch_id,
        session_id: session.session_id,
        movement_type: input.movementType,
        amount_paise: signed,
        reason: input.reason,
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });
      const updated = await req.store.updateByRowId('pos_sessions', session.ROWID, {
        expected_cash_paise: addPaise(Number(session.expected_cash_paise), signed),
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/sessions/:sessionId/close', requirePermission('pos.access'), validateBody(closeSessionSchema), async (req, res, next) => {
    try {
      const session = await req.store.findOne<{
        ROWID: string;
        session_id: string;
        branch_id: string;
        opening_cash_paise: number;
        expected_cash_paise: number;
        total_sales_paise: number;
        bill_count: number;
        status: string;
      }>('pos_sessions', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'session_id', value: String(req.params.sessionId) },
      ]);
      if (!session || session.status !== 'open') throw new AppError('CONFLICT', 'POS session is already closed');
      const input = req.body as z.infer<typeof closeSessionSchema>;
      const cashDiffPaise = input.closingCashPaise - Number(session.expected_cash_paise);

      const updated = await req.store.updateByRowId('pos_sessions', session.ROWID, {
        closing_cash_paise: input.closingCashPaise,
        cash_diff_paise: cashDiffPaise,
        status: 'closed',
        closed_at: nowIso(),
        notes: input.notes ?? '',
      });

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        branchId: session.branch_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'pos.session_closed',
        entityType: 'pos_session',
        entityId: session.session_id,
        afterState: { expectedCashPaise: session.expected_cash_paise, closingCashPaise: input.closingCashPaise, cashDiffPaise },
      });

      res.status(200).json({
        success: true,
        data: {
          session: updated,
          zReport: {
            sessionId: session.session_id,
            billCount: Number(session.bill_count),
            totalSalesPaise: Number(session.total_sales_paise),
            openingCashPaise: Number(session.opening_cash_paise),
            expectedCashPaise: Number(session.expected_cash_paise),
            closingCashPaise: input.closingCashPaise,
            cashDiffPaise,
          },
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // X Report (mid-shift snapshot without closing)
  router.get('/sessions/:sessionId/x-report', requirePermission('pos.access'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const sessionId = String(req.params.sessionId);
      const session = await req.store.findOne<{
        session_id: string;
        status: string;
        opening_cash_paise: number;
        expected_cash_paise: number;
        total_sales_paise: number;
        bill_count: number;
        opened_at: string;
      }>('pos_sessions', [
        { column: 'tenant_id', value: tenantId },
        { column: 'session_id', value: sessionId },
      ]);
      if (!session) throw new AppError('NOT_FOUND', 'POS session not found');
      const movements = await req.store.findMany('cash_movements', {
        where: [{ column: 'tenant_id', value: tenantId }, { column: 'session_id', value: sessionId }],
        limit: 200,
      });
      res.status(200).json({
        success: true,
        data: {
          reportType: 'X_REPORT',
          generatedAt: nowIso(),
          sessionId: session.session_id,
          status: session.status,
          openedAt: session.opened_at,
          billCount: Number(session.bill_count),
          totalSalesPaise: Number(session.total_sales_paise),
          openingCashPaise: Number(session.opening_cash_paise),
          expectedCashPaise: Number(session.expected_cash_paise),
          movements,
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Promotions CRUD
  router.get('/promotions', requirePermission('pos.access'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('promotions', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post(
    '/promotions',
    requirePermission('settings.manage'),
    validateBody(
      z.object({
        name: z.string().trim().min(2).max(120),
        promoType: z.enum(['percent', 'fixed', 'bogo', 'threshold', 'coupon']),
        couponCode: z.string().trim().toUpperCase().max(48).optional(),
        discountBps: z.number().int().min(0).max(9000).default(0),
        discountPaise: z.number().int().min(0).default(0),
        minBillPaise: z.number().int().min(0).default(0),
        priority: z.number().int().min(1).max(100).default(10),
        stackable: z.boolean().default(false),
        startsAt: z.string().optional(),
        endsAt: z.string().optional(),
      }),
    ),
    async (req, res, next) => {
      try {
        const input = req.body as Record<string, string | number | boolean | undefined>;
        const created = await req.store.insertRow('promotions', {
          promo_id: makeId('prm'),
          tenant_id: req.auth!.tenantId,
          name: String(input.name),
          promo_type: String(input.promoType),
          coupon_code: String(input.couponCode ?? ''),
          discount_bps: Number(input.discountBps ?? 0),
          discount_paise: Number(input.discountPaise ?? 0),
          min_bill_paise: Number(input.minBillPaise ?? 0),
          rule_priority: Number(input.priority ?? 10),
          stackable: Boolean(input.stackable),
          starts_at: String(input.startsAt ?? ''),
          ends_at: String(input.endsAt ?? ''),
          status: 'active',
        });
        res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
      } catch (err) {
        next(err);
      }
    },
  );

  // Held Bills
  router.get('/held-bills', requirePermission('pos.access'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('held_bills', {
        where: [
          { column: 'tenant_id', value: req.auth!.tenantId },
          { column: 'status', value: 'held' },
        ],
        limit: 50,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/held-bills', requirePermission('pos.access'), validateBody(holdBillSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof holdBillSchema>;
      const created = await req.store.insertRow('held_bills', {
        held_id: makeId('hld'),
        tenant_id: req.auth!.tenantId,
        branch_id: req.auth!.branchId ?? '',
        session_id: input.sessionId,
        label: input.label,
        cart_json: JSON.stringify(input.cart),
        status: 'held',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/held-bills/:heldId/status', requirePermission('pos.access'), validateBody(z.object({ status: z.enum(['resumed', 'discarded']) })), async (req, res, next) => {
    try {
      const held = await req.store.findOne<{ ROWID: string }>('held_bills', [
        { column: 'tenant_id', value: req.auth!.tenantId },
        { column: 'held_id', value: String(req.params.heldId) },
      ]);
      if (!held) throw new AppError('NOT_FOUND', 'Held bill not found');
      const { status } = req.body as { status: 'resumed' | 'discarded' };
      const updated = await req.store.updateByRowId('held_bills', held.ROWID, { status });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Sale Detail & Reprint Payload
  router.get('/sales/:saleId', requirePermission('sales.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const saleId = String(req.params.saleId);
      const sale = await req.store.findOne('sales', [
        { column: 'tenant_id', value: tenantId },
        { column: 'sale_id', value: saleId },
      ]);
      if (!sale) throw new AppError('NOT_FOUND', 'Sale invoice not found');
      const [items, payments, returns] = await Promise.all([
        req.store.findMany('sale_items', { where: [{ column: 'tenant_id', value: tenantId }, { column: 'sale_id', value: saleId }], limit: 100 }),
        req.store.findMany('sale_payments', { where: [{ column: 'tenant_id', value: tenantId }, { column: 'sale_id', value: saleId }], limit: 20 }),
        req.store.findMany('sales_returns', { where: [{ column: 'tenant_id', value: tenantId }, { column: 'sale_id', value: saleId }], limit: 20 }),
      ]);
      res.status(200).json({ success: true, data: { sale, items, payments, returns }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Checkout — Idempotent, integer paise, GST split, FEFO batch + stock ledger + credit account update
  router.post(
    '/checkout',
    requirePermission('pos.sell'),
    requireIdempotencyOptional(),
    validateBody(checkoutSchema),
    async (req, res, next) => {
      try {
        const input = req.body as z.infer<typeof checkoutSchema>;
        const tenantId = req.auth!.tenantId;

        const session = await req.store.findOne<{
          ROWID: string;
          session_id: string;
          branch_id: string;
          register_id: string;
          expected_cash_paise: number;
          total_sales_paise: number;
          bill_count: number;
          status: string;
        }>('pos_sessions', [
          { column: 'tenant_id', value: tenantId },
          { column: 'session_id', value: input.sessionId },
        ]);
        if (!session || session.status !== 'open') {
          throw new AppError('CONFLICT', 'An open POS shift session is required to bill');
        }

        const warehouse = await ensureDefaultWarehouse(req.store, tenantId, session.branch_id);

        let subtotalPaise = 0;
        let lineDiscountsPaise = 0;
        let taxableTotal = 0;
        let cgstTotal = 0;
        let sgstTotal = 0;
        let igstTotal = 0;
        let taxTotal = 0;
        let grossTotal = 0;
        let estimatedCostTotal = 0;

        const computedItems: Array<{
          productId: string;
          productName: string;
          quantityBps: number;
          unit: string;
          unitPricePaise: number;
          discountPaise: number;
          taxablePaise: number;
          cgstPaise: number;
          sgstPaise: number;
          igstPaise: number;
          lineTotalPaise: number;
          unitCostPaise: number;
          productType: string;
        }> = [];

        for (const line of input.items) {
          const product = await req.store.findOne<{
            product_id: string;
            name: string;
            unit: string;
            product_type: string;
            gst_rate_bps: number;
            tax_inclusive: boolean;
            selling_price_paise: number;
            purchase_price_paise: number;
            min_selling_price_paise: number;
          }>('products', [
            { column: 'tenant_id', value: tenantId },
            { column: 'product_id', value: line.productId },
          ]);
          if (!product) throw new AppError('NOT_FOUND', `Product ${line.productId} not found`);

          // Price override permission guard
          let unitPricePaise = Number(product.selling_price_paise);
          if (line.unitPricePaise !== undefined && line.unitPricePaise !== unitPricePaise) {
            if (!req.auth!.permissions.has('pos.override_price')) {
              throw new AppError('FORBIDDEN', 'You do not have permission to override product price');
            }
            if (Number(product.min_selling_price_paise) > 0 && line.unitPricePaise < Number(product.min_selling_price_paise)) {
              throw new AppError('VALIDATION_ERROR', `Price below minimum selling price for ${product.name}`);
            }
            unitPricePaise = line.unitPricePaise;
          }

          if (line.lineDiscountPaise > 0 && !req.auth!.permissions.has('pos.discount')) {
            throw new AppError('FORBIDDEN', 'You do not have permission to apply discounts');
          }

          // Translate product name for receipt language
          const tr = await req.store.findOne<{ product_name: string }>('product_translations', [
            { column: 'tenant_key', value: `${tenantId}::${product.product_id}::${input.receiptLanguage}` },
          ]);

          const rawLineAmount = multiplyPaise(unitPricePaise, line.quantityBps);
          const discounted = Math.max(0, rawLineAmount - line.lineDiscountPaise);
          const gst = calculateGstPaise({
            amountPaise: discounted,
            rateBps: Number(product.gst_rate_bps),
            inclusive: Boolean(product.tax_inclusive),
            interState: input.interState,
          });
          const lineCost = multiplyPaise(Number(product.purchase_price_paise), line.quantityBps);

          subtotalPaise = addPaise(subtotalPaise, rawLineAmount);
          lineDiscountsPaise = addPaise(lineDiscountsPaise, line.lineDiscountPaise);
          taxableTotal = addPaise(taxableTotal, gst.taxablePaise);
          cgstTotal = addPaise(cgstTotal, gst.cgstPaise);
          sgstTotal = addPaise(sgstTotal, gst.sgstPaise);
          igstTotal = addPaise(igstTotal, gst.igstPaise);
          taxTotal = addPaise(taxTotal, gst.totalTaxPaise);
          grossTotal = addPaise(grossTotal, gst.grossPaise);
          estimatedCostTotal = addPaise(estimatedCostTotal, lineCost);

          computedItems.push({
            productId: product.product_id,
            productName: tr?.product_name ?? product.name,
            quantityBps: line.quantityBps,
            unit: product.unit,
            unitPricePaise,
            discountPaise: line.lineDiscountPaise,
            taxablePaise: gst.taxablePaise,
            cgstPaise: gst.cgstPaise,
            sgstPaise: gst.sgstPaise,
            igstPaise: gst.igstPaise,
            lineTotalPaise: gst.grossPaise,
            unitCostPaise: Number(product.purchase_price_paise),
            productType: product.product_type,
          });
        }

        if (input.billDiscountPaise > 0 && !req.auth!.permissions.has('pos.discount')) {
          throw new AppError('FORBIDDEN', 'You do not have permission to apply bill discounts');
        }
        const totalDiscountPaise = addPaise(lineDiscountsPaise, input.billDiscountPaise);
        const grandTotalPaise = Math.max(0, grossTotal - input.billDiscountPaise);

        const tenderSum = input.payments.reduce((acc, p) => addPaise(acc, p.amountPaise), 0);
        if (tenderSum !== grandTotalPaise) {
          throw new AppError(
            'VALIDATION_ERROR',
            `Split payment total (${tenderSum} paise) must equal grand total (${grandTotalPaise} paise)`,
          );
        }

        const creditPaise = input.payments.filter((p) => p.method === 'credit').reduce((acc, p) => addPaise(acc, p.amountPaise), 0);
        const advanceUsedPaise = input.payments.filter((p) => p.method === 'store_credit').reduce((acc, p) => addPaise(acc, p.amountPaise), 0);
        const cashPaise = input.payments.filter((p) => p.method === 'cash').reduce((acc, p) => addPaise(acc, p.amountPaise), 0);

        // Enforce customer credit limit & advance balance checks for offline counter sales
        if (creditPaise > 0 || advanceUsedPaise > 0) {
          if (!input.customerId) {
            throw new AppError('VALIDATION_ERROR', 'A customer account must be selected for Credit or Advance payments');
          }
          const customer = await req.store.findOne<{ ROWID: string; credit_limit_paise: number; outstanding_paise: number; status: string }>('customers', [
            { column: 'tenant_id', value: tenantId },
            { column: 'customer_id', value: input.customerId },
          ]);
          if (!customer || customer.status !== 'active') throw new AppError('NOT_FOUND', 'Active customer not found');
          const curBal = Number(customer.outstanding_paise);
          if (advanceUsedPaise > 0) {
            const availAdvance = Math.max(0, -curBal);
            if (advanceUsedPaise > availAdvance) {
              throw new AppError(
                'CONFLICT',
                `Insufficient advance balance. Available advance: ₹${(availAdvance / 100).toFixed(2)}`,
              );
            }
          }
          const newDue = addPaise(curBal, creditPaise + advanceUsedPaise);
          if (creditPaise > 0 && Number(customer.credit_limit_paise) > 0 && newDue > Number(customer.credit_limit_paise)) {
            throw new AppError(
              'CONFLICT',
              `Customer credit limit exceeded. Available credit: ₹${(Math.max(0, Number(customer.credit_limit_paise) - curBal) / 100).toFixed(2)}`,
            );
          }
        }

        // Pre-flight stock availability check across ALL lines BEFORE mutating any batch or balance
        if (!input.allowNegativeStock) {
          const requestedByProduct = new Map<string, number>();
          for (const item of computedItems) {
            if (item.productType === 'service') continue;
            requestedByProduct.set(item.productId, (requestedByProduct.get(item.productId) ?? 0) + item.quantityBps);
          }
          for (const [productId, neededBps] of requestedByProduct.entries()) {
            const bal = await req.store.findOne<{ on_hand_bps: number; reserved_bps: number }>('stock_balances', [
              { column: 'tenant_key', value: `${tenantId}::${warehouse.warehouse_id}::${productId}` },
            ]);
            const availableBps = Number(bal?.on_hand_bps ?? 0) - Number(bal?.reserved_bps ?? 0);
            if (availableBps < neededBps) {
              throw new AppError(
                'CONFLICT',
                `Insufficient available stock for product ${productId}. Available: ${availableBps / 1000}`,
              );
            }
          }
        }

        const saleId = makeId('sal');
        const invoiceNumber = await nextInvoiceNumber(req.store, tenantId, session.branch_id);
        const now = nowIso();

        // Deduct stock (non-service items) via FEFO + immutable stock ledger
        const itemRows = [];
        for (const item of computedItems) {
          let batchId = '';
          if (item.productType !== 'service') {
            await applyStockMovement(req.store, {
              tenantId,
              warehouseId: warehouse.warehouse_id,
              branchId: session.branch_id,
              productId: item.productId,
              movementType: 'sale',
              qtyDeltaBps: -item.quantityBps,
              unitCostPaise: item.unitCostPaise,
              referenceType: 'sale',
              referenceId: saleId,
              reason: `Sale ${invoiceNumber}`,
              actorUserId: req.auth!.userId,
              allowNegative: input.allowNegativeStock,
            });
            batchId = await consumeFefoBatch(req.store, tenantId, warehouse.warehouse_id, item.productId, item.quantityBps);
          }
          itemRows.push({
            sale_item_id: makeId('sli'),
            tenant_id: tenantId,
            sale_id: saleId,
            product_id: item.productId,
            product_name: item.productName,
            batch_id: batchId,
            quantity_bps: item.quantityBps,
            unit: item.unit,
            unit_price_paise: item.unitPricePaise,
            discount_paise: item.discountPaise,
            taxable_paise: item.taxablePaise,
            cgst_paise: item.cgstPaise,
            sgst_paise: item.sgstPaise,
            igst_paise: item.igstPaise,
            line_total_paise: item.lineTotalPaise,
            unit_cost_paise: item.unitCostPaise,
          });
        }

        const sale = await req.store.insertRow('sales', {
          sale_id: saleId,
          tenant_id: tenantId,
          tenant_key: `${tenantId}::${invoiceNumber}`,
          invoice_number: invoiceNumber,
          branch_id: session.branch_id,
          register_id: session.register_id,
          session_id: session.session_id,
          cashier_user_id: req.auth!.userId,
          customer_id: input.customerId ?? '',
          receipt_language: input.receiptLanguage,
          subtotal_paise: subtotalPaise,
          discount_paise: totalDiscountPaise,
          taxable_paise: taxableTotal,
          cgst_paise: cgstTotal,
          sgst_paise: sgstTotal,
          igst_paise: igstTotal,
          total_tax_paise: taxTotal,
          grand_total_paise: grandTotalPaise,
          paid_paise: grandTotalPaise - creditPaise,
          due_paise: creditPaise,
          estimated_cost_paise: estimatedCostTotal,
          channel: 'pos',
          status: 'completed',
          client_operation_id: input.clientOperationId ?? '',
          created_at: now,
        });

        await req.store.insertRows('sale_items', itemRows);
        await req.store.insertRows(
          'sale_payments',
          input.payments.map((p) => ({
            payment_id: makeId('pay'),
            tenant_id: tenantId,
            sale_id: saleId,
            method: p.method,
            amount_paise: p.amountPaise,
            reference: p.reference ?? '',
            created_at: now,
          })),
        );

        // Update session totals & cash movement
        await req.store.updateByRowId('pos_sessions', session.ROWID, {
          expected_cash_paise: addPaise(Number(session.expected_cash_paise), cashPaise),
          total_sales_paise: addPaise(Number(session.total_sales_paise), grandTotalPaise),
          bill_count: Number(session.bill_count) + 1,
        });
        if (cashPaise > 0) {
          await req.store.insertRow('cash_movements', {
            movement_id: makeId('cmv'),
            tenant_id: tenantId,
            branch_id: session.branch_id,
            session_id: session.session_id,
            movement_type: 'sale',
            amount_paise: cashPaise,
            reason: `Cash sale ${invoiceNumber}`,
            actor_user_id: req.auth!.userId,
            created_at: now,
          });
        }

        // Update customer credit, advance usage & loyalty points (1 point per ₹100)
        let balanceAfterPaise: number | undefined;
        if (input.customerId) {
          const customer = await req.store.findOne<{ ROWID: string; outstanding_paise: number; loyalty_points: number }>('customers', [
            { column: 'tenant_id', value: tenantId },
            { column: 'customer_id', value: input.customerId },
          ]);
          if (customer) {
            const newDue = addPaise(Number(customer.outstanding_paise), creditPaise + advanceUsedPaise);
            balanceAfterPaise = newDue;
            const earnedPts = Math.floor(grandTotalPaise / 10000);
            const newPts = Number(customer.loyalty_points ?? 0) + earnedPts;
            await req.store.updateByRowId('customers', customer.ROWID, { outstanding_paise: newDue, loyalty_points: newPts });
            if (advanceUsedPaise > 0) {
              await req.store.insertRow('customer_credit_transactions', {
                ctx_id: makeId('ctx'),
                tenant_id: tenantId,
                customer_id: input.customerId,
                tx_type: 'advance_used',
                amount_paise: advanceUsedPaise,
                balance_after_paise: addPaise(Number(customer.outstanding_paise), advanceUsedPaise),
                reference_id: saleId,
                reason: `Advance used on bill ${invoiceNumber}`,
                actor_user_id: req.auth!.userId,
                created_at: now,
              });
            }
            if (creditPaise > 0) {
              await req.store.insertRow('customer_credit_transactions', {
                ctx_id: makeId('ctx'),
                tenant_id: tenantId,
                customer_id: input.customerId,
                tx_type: 'credit_sale',
                amount_paise: creditPaise,
                balance_after_paise: newDue,
                reference_id: saleId,
                reason: `Credit bill ${invoiceNumber}`,
                actor_user_id: req.auth!.userId,
                created_at: now,
              });
            }
            if (earnedPts > 0) {
              await req.store.insertRow('loyalty_transactions', {
                ltx_id: makeId('ltx'),
                tenant_id: tenantId,
                customer_id: input.customerId,
                tx_type: 'earn',
                points_delta: earnedPts,
                balance_after: newPts,
                reference_id: saleId,
                created_at: now,
              });
            }
          }
        }

        const changeDuePaise = input.cashReceivedPaise && input.cashReceivedPaise > cashPaise
          ? input.cashReceivedPaise - cashPaise
          : 0;

        await recordAudit(req, {
          tenantId,
          branchId: session.branch_id,
          actorUserId: req.auth!.userId,
          actorRole: req.auth!.roleCode,
          action: 'pos.sale_completed',
          entityType: 'sale',
          entityId: saleId,
          afterState: { invoiceNumber, grandTotalPaise, creditPaise, advanceUsedPaise, itemCount: itemRows.length },
        });

        res.status(201).json({
          success: true,
          data: {
            sale,
            items: itemRows,
            payments: input.payments,
            receipt: {
              invoiceNumber,
              language: input.receiptLanguage,
              issuedAt: now,
              walkInName: input.walkInName || undefined,
              walkInMobile: input.walkInMobile || undefined,
              subtotalPaise,
              discountPaise: totalDiscountPaise,
              taxablePaise: taxableTotal,
              cgstPaise: cgstTotal,
              sgstPaise: sgstTotal,
              igstPaise: igstTotal,
              grandTotalPaise,
              creditPaise,
              advanceUsedPaise,
              cashReceivedPaise: input.cashReceivedPaise ?? cashPaise,
              changeDuePaise,
              ...(balanceAfterPaise !== undefined
                ? { dueAfterPaise: Math.max(0, balanceAfterPaise), advanceAfterPaise: Math.max(0, -balanceAfterPaise) }
                : {}),
              items: itemRows.map((it) => ({
                name: it.product_name,
                qty: it.quantity_bps / 1000,
                unit: it.unit,
                ratePaise: it.unit_price_paise,
                totalPaise: it.line_total_paise,
              })),
            },
          },
          meta: { requestId: req.requestId },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.get('/sales', requirePermission('sales.view'), async (req, res, next) => {
    try {
      const { page, limit, offset } = clampPagination(req.query.page, req.query.limit);
      const where = [{ column: 'tenant_id', value: req.auth!.tenantId }];
      const [rows, total] = await Promise.all([
        req.store.findMany('sales', { where, orderBy: { column: 'created_at', direction: 'DESC' }, offset, limit }),
        req.store.count('sales', where),
      ]);
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId, page, limit, total } });
    } catch (err) {
      next(err);
    }
  });

  // Sales Return — Immutable reversal + restock ledger + credit note
  router.post('/returns', requirePermission('pos.refund'), validateBody(returnSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof returnSchema>;
      const tenantId = req.auth!.tenantId;
      const sale = await req.store.findOne<{ ROWID: string; sale_id: string; branch_id: string; invoice_number: string; session_id: string }>('sales', [
        { column: 'tenant_id', value: tenantId },
        { column: 'sale_id', value: input.saleId },
      ]);
      if (!sale) throw new AppError('NOT_FOUND', 'Original sale not found');

      const saleItems = await req.store.findMany<{ product_id: string; quantity_bps: number; line_total_paise: number; unit_cost_paise: number }>('sale_items', {
        where: [{ column: 'tenant_id', value: tenantId }, { column: 'sale_id', value: sale.sale_id }],
        limit: 100,
      });

      const warehouse = await ensureDefaultWarehouse(req.store, tenantId, sale.branch_id);
      let refundTotalPaise = 0;
      const returnId = makeId('ret');

      for (const ret of input.items) {
        const orig = saleItems.find((s) => s.product_id === ret.productId);
        if (!orig) throw new AppError('VALIDATION_ERROR', `Product ${ret.productId} was not part of this sale`);
        if (ret.quantityBps > Number(orig.quantity_bps)) {
          throw new AppError('VALIDATION_ERROR', `Return quantity exceeds sold quantity for ${ret.productId}`);
        }
        const unitRefund = Math.round((Number(orig.line_total_paise) * ret.quantityBps) / Number(orig.quantity_bps));
        refundTotalPaise = addPaise(refundTotalPaise, unitRefund);

        await applyStockMovement(req.store, {
          tenantId,
          warehouseId: warehouse.warehouse_id,
          branchId: sale.branch_id,
          productId: ret.productId,
          movementType: 'sale_return',
          qtyDeltaBps: ret.quantityBps,
          unitCostPaise: Number(orig.unit_cost_paise),
          referenceType: 'sales_return',
          referenceId: returnId,
          reason: input.reason,
          actorUserId: req.auth!.userId,
          allowNegative: true,
        });
      }

      const creditNoteNumber = `CN-${sale.invoice_number.replace('INV-', '')}-${returnId.slice(-4).toUpperCase()}`;
      const created = await req.store.insertRow('sales_returns', {
        return_id: returnId,
        tenant_id: tenantId,
        branch_id: sale.branch_id,
        sale_id: sale.sale_id,
        credit_note_number: creditNoteNumber,
        refund_total_paise: refundTotalPaise,
        refund_method: input.refundMethod,
        reason: input.reason,
        actor_user_id: req.auth!.userId,
        items_json: JSON.stringify(input.items),
        created_at: nowIso(),
      });

      // Mark original sale as returned (never delete posted financial record)
      await req.store.updateByRowId('sales', sale.ROWID, { status: 'returned' });

      if (input.refundMethod === 'cash') {
        const session = await req.store.findOne<{ ROWID: string; expected_cash_paise: number; status: string }>('pos_sessions', [
          { column: 'tenant_id', value: tenantId },
          { column: 'session_id', value: sale.session_id },
        ]);
        if (session && session.status === 'open') {
          await req.store.updateByRowId('pos_sessions', session.ROWID, {
            expected_cash_paise: Number(session.expected_cash_paise) - refundTotalPaise,
          });
          await req.store.insertRow('cash_movements', {
            movement_id: makeId('cmv'),
            tenant_id: tenantId,
            branch_id: sale.branch_id,
            session_id: sale.session_id,
            movement_type: 'refund',
            amount_paise: -refundTotalPaise,
            reason: `Refund ${creditNoteNumber}`,
            actor_user_id: req.auth!.userId,
            created_at: nowIso(),
          });
        }
      }

      await recordAudit(req, {
        tenantId,
        branchId: sale.branch_id,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'pos.sale_returned',
        entityType: 'sales_return',
        entityId: returnId,
        afterState: { saleId: sale.sale_id, creditNoteNumber, refundTotalPaise },
        reason: input.reason,
      });

      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
