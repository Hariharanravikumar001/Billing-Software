import { Router } from 'express';
import { z } from 'zod';
import { addPaise, SUPPORTED_LANGUAGES } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { applyStockMovement, ensureDefaultWarehouse } from '../inventory/service';
import { recordAudit } from '../audit/service';

const commandSchema = z.object({
  transcript: z.string().trim().min(2).max(500),
  languageCode: z.enum(SUPPORTED_LANGUAGES).default('ta'),
});

const workflowSchema = z.object({
  name: z.string().trim().min(2).max(120),
  triggerEvent: z.enum(['low_stock', 'near_expiry', 'credit_overdue', 'high_discount', 'cash_shortage']),
  conditions: z.record(z.unknown()).default({}),
  actions: z.array(z.record(z.unknown())).min(1),
});

const invoiceOcrSchema = z.object({
  rawText: z.string().trim().min(10).max(10000),
  supplierName: z.string().trim().max(150).optional(),
});

/**
 * Controlled multilingual intent classifier (ShopGPT).
 * Never runs arbitrary SQL/ZCQL — maps strictly to approved read APIs or confirmation-gated mutation drafts.
 */
function parseRetailIntent(transcript: string): {
  intent: string;
  mutating: boolean;
  extracted?: { productQuery?: string; qty?: number; customerName?: string; amountRupees?: number };
} {
  const lower = transcript.toLowerCase();

  // Today's sales (Tamil + English + Hindi)
  if (/விற்பனை|sales|revenue|today|இன்னைக்கு|आज.*बिक्री/.test(lower)) {
    return { intent: 'report.today_sales', mutating: false };
  }
  // Low stock / what to buy
  if (/வாங்கணும்|reorder|low stock|buy|பொருட்கள்.*வாங்க|purchase/.test(lower)) {
    return { intent: 'inventory.reorder_suggestions', mutating: false };
  }
  // Expiring / FreshGuard
  if (/expiry|expire|காலாவதி|freshguard/.test(lower)) {
    return { intent: 'ai.freshguard_alerts', mutating: false };
  }
  // Customer dues query MUST run before credit mutation regex so "Total customer credit outstanding" never triggers a draft!
  if (/நிலுவை|outstanding|dues|balance due|how much.*credit/.test(lower)) {
    return { intent: 'customers.outstanding_summary', mutating: false };
  }
  // Profit/margin query
  if (/லாபம்|profit|margin/.test(lower)) {
    return { intent: 'report.profit_summary', mutating: false };
  }
  // Add stock mutation (Tamil/English)
  if (/ஸ்டாக்.*சேர்|add stock|stock.*add/.test(lower)) {
    const qtyMatch = lower.match(/(\d+(?:\.\d+)?)/);
    const qty = qtyMatch ? Number(qtyMatch[1]) : 1;
    const productQuery = transcript.replace(/ஸ்டாக்|சேர்க்கவும்|சேர்|add|stock|கிலோ|kg|\d+/gi, '').trim() || 'item';
    return { intent: 'inventory.add_stock_draft', mutating: true, extracted: { productQuery, qty } };
  }
  // Record customer credit mutation (requires explicit action verb + credit/கடன்)
  if (/கடன்.*பதிவு|record.*credit|add.*credit|record.*due/.test(lower)) {
    const amtMatch = lower.match(/(\d+)/);
    const amountRupees = amtMatch ? Number(amtMatch[1]) : 0;
    const customerName = transcript.replace(/க்கு|ரூபாய்|கடன்|பதிவு|செய்|record|add|credit|rs|inr|\d+/gi, '').trim() || 'Customer';
    return { intent: 'customer.record_credit_draft', mutating: true, extracted: { customerName, amountRupees } };
  }

  return { intent: 'unknown', mutating: false };
}

export function createAiRouter(): Router {
  const router = Router();

  // ShopGPT Voice / Text Assistant (grounded, RBAC-scoped, confirmation-gated)
  router.post('/shopgpt/command', requirePermission('ai.use'), validateBody(commandSchema), async (req, res, next) => {
    try {
      const { transcript, languageCode } = req.body as z.infer<typeof commandSchema>;
      const tenantId = req.auth!.tenantId;
      const parsed = parseRetailIntent(transcript);
      const now = nowIso();

      let response: Record<string, unknown> = {};

      if (parsed.intent === 'report.today_sales' || parsed.intent === 'report.profit_summary') {
        if (!req.auth!.permissions.has('sales.view') && !req.auth!.permissions.has('reports.view')) {
          throw new AppError('FORBIDDEN', 'Your role cannot query sales/profit reports via ShopGPT');
        }
        const sales = await req.store.findMany<{ sale_id: string; grand_total_paise: number; estimated_cost_paise: number }>('sales', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        });
        const totalPaise = sales.reduce((a, s) => addPaise(a, Number(s.grand_total_paise)), 0);
        const costPaise = sales.reduce((a, s) => addPaise(a, Number(s.estimated_cost_paise)), 0);
        const profitPaise = totalPaise - costPaise;
        response = {
          intent: parsed.intent,
          requiresConfirmation: false,
          answer:
            languageCode === 'ta'
              ? `மொத்த விற்பனை: ₹${(totalPaise / 100).toFixed(2)} (${sales.length} பில்கள்). மதிப்பிடப்பட்ட மொத்த லாபம்: ₹${(profitPaise / 100).toFixed(2)}.`
              : `Total sales: ₹${(totalPaise / 100).toFixed(2)} across ${sales.length} bill(s). Estimated gross profit: ₹${(profitPaise / 100).toFixed(2)}.`,
          data: { billCount: sales.length, totalSalesPaise: totalPaise, estimatedGrossProfitPaise: profitPaise },
          citations: { source: 'sales', recordIds: sales.slice(0, 5).map((s) => s.sale_id) },
        };
      } else if (parsed.intent === 'inventory.reorder_suggestions') {
        const products = await req.store.findMany<{ product_id: string; name: string; reorder_level: number }>('products', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        });
        const balances = await req.store.findMany<{ product_id: string; on_hand_bps: number }>('stock_balances', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        });
        const balMap = new Map(balances.map((b) => [b.product_id, Number(b.on_hand_bps)]));
        const low = products.filter((p) => (balMap.get(p.product_id) ?? 0) <= Number(p.reorder_level) * 1000);
        response = {
          intent: parsed.intent,
          requiresConfirmation: false,
          answer:
            languageCode === 'ta'
              ? `${low.length} பொருட்கள் குறைந்த ஸ்டாக் அளவில் உள்ளன.`
              : `${low.length} product(s) are at or below reorder level.`,
          data: low.map((p) => ({
            productId: p.product_id,
            name: p.name,
            onHand: (balMap.get(p.product_id) ?? 0) / 1000,
            reorderLevel: p.reorder_level,
            recommendedQty: Math.max(10, Number(p.reorder_level) * 2),
          })),
          citations: { source: 'products+stock_balances', recordIds: low.slice(0, 5).map((p) => p.product_id) },
        };
      } else if (parsed.intent === 'customers.outstanding_summary') {
        const customers = await req.store.findMany<{ customer_id: string; name: string; outstanding_paise: number }>('customers', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        });
        const duePaise = customers.reduce((a, c) => addPaise(a, Math.max(0, Number(c.outstanding_paise))), 0);
        const advancePaise = customers.reduce((a, c) => addPaise(a, Math.max(0, -Number(c.outstanding_paise))), 0);
        response = {
          intent: parsed.intent,
          requiresConfirmation: false,
          answer:
            advancePaise > 0
              ? `Total customer credit due: ₹${(duePaise / 100).toFixed(2)}. Customer advance balances held: ₹${(advancePaise / 100).toFixed(2)}.`
              : `Total customer credit outstanding: ₹${(duePaise / 100).toFixed(2)}.`,
          data: { outstandingPaise: duePaise, customerAdvancesPaise: advancePaise, count: customers.filter((c) => Number(c.outstanding_paise) > 0).length },
          citations: { source: 'customers', recordIds: customers.slice(0, 5).map((c) => c.customer_id) },
        };
      } else if (parsed.mutating) {
        const actionId = makeId('aiact');
        const summary =
          parsed.intent === 'inventory.add_stock_draft'
            ? `Add ${parsed.extracted?.qty ?? 1} unit(s) stock for "${parsed.extracted?.productQuery}"`
            : `Record ₹${parsed.extracted?.amountRupees ?? 0} credit for "${parsed.extracted?.customerName}"`;

        await req.store.insertRow('ai_action_requests', {
          action_id: actionId,
          tenant_id: tenantId,
          requested_by: req.auth!.userId,
          intent: parsed.intent,
          arguments_json: JSON.stringify(parsed.extracted ?? {}),
          summary,
          status: 'awaiting_confirmation',
          result_json: '',
          created_at: now,
          updated_at: now,
        });

        response = {
          intent: parsed.intent,
          requiresConfirmation: true,
          actionId,
          summary,
          answer:
            languageCode === 'ta'
              ? `இந்த செயலை உறுதிப்படுத்தவும்: ${summary}`
              : `Please confirm before I execute: ${summary}`,
        };
      } else {
        response = {
          intent: 'unknown',
          requiresConfirmation: false,
          answer:
            languageCode === 'ta'
              ? 'மன்னிக்கவும், அந்த கட்டளையைப் புரிந்து கொள்ள முடியவில்லை. விற்பனை, லாபம், ஸ்டாக் அல்லது கடன் குறித்து கேளுங்கள்.'
              : 'Sorry, I did not understand that command. Ask about sales, profit, low stock, expiry, or customer dues.',
        };
      }

      await req.store.insertRow('voice_command_logs', {
        cmd_id: makeId('vcm'),
        tenant_id: tenantId,
        user_id: req.auth!.userId,
        language_code: languageCode,
        transcript,
        detected_intent: parsed.intent,
        response_json: JSON.stringify(response),
        created_at: now,
      });

      res.status(200).json({ success: true, data: response, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Explicit human confirmation gate for mutating AI actions
  router.post('/shopgpt/actions/:actionId/confirm', requirePermission('ai.use'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const action = await req.store.findOne<{
        ROWID: string;
        action_id: string;
        intent: string;
        arguments_json: string;
        status: string;
      }>('ai_action_requests', [
        { column: 'tenant_id', value: tenantId },
        { column: 'action_id', value: String(req.params.actionId) },
      ]);
      if (!action) throw new AppError('NOT_FOUND', 'AI action request not found');
      if (action.status !== 'awaiting_confirmation') throw new AppError('CONFLICT', 'Action already processed');

      const args = JSON.parse(action.arguments_json) as { productQuery?: string; qty?: number };
      let outcome: Record<string, unknown> = { executed: true };

      if (action.intent === 'inventory.add_stock_draft') {
        if (!req.auth!.permissions.has('inventory.adjust')) {
          throw new AppError('FORBIDDEN', 'Missing inventory.adjust permission to confirm stock addition');
        }
        const products = await req.store.findMany<{ product_id: string; name: string }>('products', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 100,
        });
        const match = products.find((p) => p.name.toLowerCase().includes((args.productQuery ?? '').toLowerCase())) ?? products[0];
        if (!match) throw new AppError('NOT_FOUND', 'No matching product found for stock update');
        const wh = await ensureDefaultWarehouse(req.store, tenantId, req.auth!.branchId ?? '');
        const resStock = await applyStockMovement(req.store, {
          tenantId,
          warehouseId: wh.warehouse_id,
          branchId: wh.branch_id,
          productId: match.product_id,
          movementType: 'adjustment',
          qtyDeltaBps: Math.round((args.qty ?? 1) * 1000),
          unitCostPaise: 0,
          referenceType: 'ai_action',
          referenceId: action.action_id,
          reason: `Confirmed ShopGPT stock addition`,
          actorUserId: req.auth!.userId,
          allowNegative: true,
        });
        outcome = { productId: match.product_id, productName: match.name, ...resStock };
      }

      await req.store.updateByRowId('ai_action_requests', action.ROWID, {
        status: 'executed',
        result_json: JSON.stringify(outcome),
        updated_at: nowIso(),
      });
      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'ai.action_confirmed',
        entityType: 'ai_action_request',
        entityId: action.action_id,
        afterState: outcome,
      });

      res.status(200).json({ success: true, data: { actionId: action.action_id, status: 'executed', outcome }, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // FreshGuard: Near-expiry FEFO monitor & clearance markdown suggestions
  router.get('/freshguard', requirePermission('inventory.view'), async (req, res, next) => {
    try {
      const days = Number(req.query.days ?? 30);
      const cutoff = new Date(Date.now() + days * 86400_000).toISOString().slice(0, 10);
      const batches = await req.store.findMany<{
        batch_id: string;
        product_id: string;
        batch_number: string;
        expiry_date?: string;
        remaining_bps: number;
        status: string;
      }>('product_batches', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 300,
      });
      const atRisk = batches
        .filter((b) => b.status === 'active' && Number(b.remaining_bps) > 0 && b.expiry_date && b.expiry_date <= cutoff)
        .map((b) => {
          const daysLeft = Math.ceil((new Date(b.expiry_date!).getTime() - Date.now()) / 86400_000);
          return {
            batchId: b.batch_id,
            productId: b.product_id,
            batchNumber: b.batch_number,
            expiryDate: b.expiry_date,
            remainingQty: Number(b.remaining_bps) / 1000,
            daysLeft,
            suggestedMarkdownPercent: daysLeft <= 7 ? 30 : daysLeft <= 15 ? 20 : 10,
          };
        });
      res.status(200).json({ success: true, data: atRisk, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // ProfitGuard: Anomaly detector (below-cost sales, high discounts, cash variances)
  router.get('/profitguard', requirePermission('reports.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const [sales, sessions] = await Promise.all([
        req.store.findMany<{ sale_id: string; invoice_number: string; grand_total_paise: number; estimated_cost_paise: number; discount_paise: number }>('sales', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ session_id: string; cash_diff_paise: number; status: string }>('pos_sessions', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 100,
        }),
      ]);

      const alerts: Array<{ type: string; severity: string; entityId: string; message: string }> = [];
      for (const s of sales) {
        if (Number(s.grand_total_paise) < Number(s.estimated_cost_paise)) {
          alerts.push({
            type: 'below_cost_sale',
            severity: 'critical',
            entityId: s.sale_id,
            message: `Invoice ${s.invoice_number} sold below estimated purchase cost`,
          });
        }
        if (Number(s.grand_total_paise) > 0 && Number(s.discount_paise) / Number(s.grand_total_paise) > 0.25) {
          alerts.push({
            type: 'abnormal_discount',
            severity: 'warning',
            entityId: s.sale_id,
            message: `Invoice ${s.invoice_number} has >25% discount applied`,
          });
        }
      }
      for (const sh of sessions) {
        if (sh.status === 'closed' && Math.abs(Number(sh.cash_diff_paise)) >= 5000) {
          alerts.push({
            type: 'cash_variance',
            severity: 'warning',
            entityId: sh.session_id,
            message: `Shift ${sh.session_id} closed with ₹${(Number(sh.cash_diff_paise) / 100).toFixed(2)} cash variance`,
          });
        }
      }
      res.status(200).json({ success: true, data: alerts, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // VendorIQ: Supplier price/discrepancy summary
  router.get('/vendoriq', requirePermission('purchases.view'), async (req, res, next) => {
    try {
      const bills = await req.store.findMany<{ supplier_id: string; match_status: string; total_paise: number }>('purchase_bills', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 300,
      });
      const stats = new Map<string, { bills: number; totalPaise: number; discrepancies: number }>();
      for (const b of bills) {
        const cur = stats.get(b.supplier_id) ?? { bills: 0, totalPaise: 0, discrepancies: 0 };
        cur.bills += 1;
        cur.totalPaise += Number(b.total_paise);
        if (b.match_status === 'discrepancy') cur.discrepancies += 1;
        stats.set(b.supplier_id, cur);
      }
      const data = Array.from(stats.entries()).map(([supplierId, v]) => ({ supplierId, ...v }));
      res.status(200).json({ success: true, data, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // AI Invoice Scanner draft parser (human verification required before posting)
  router.post('/invoice-scan/draft', requirePermission('purchases.manage'), validateBody(invoiceOcrSchema), async (req, res) => {
    const { rawText, supplierName } = req.body as z.infer<typeof invoiceOcrSchema>;
    const invMatch = rawText.match(/(?:INV|BILL|NO)[:#\s-]*([A-Z0-9/-]+)/i);
    const totalMatch = rawText.match(/(?:TOTAL|GRAND\s*TOTAL)[:\s₹Rs.]*(\d+(?:\.\d{1,2})?)/i);
    const supMatch = rawText.match(/(?:SUPPLIER|VENDOR|FROM)[:\s-]+([^\r\n]+)/i);
    res.status(200).json({
      success: true,
      data: {
        requiresHumanVerification: true,
        supplierName: supplierName?.trim() || supMatch?.[1]?.trim() || 'Unverified Supplier',
        detectedInvoiceNumber: invMatch?.[1] ?? '',
        detectedTotalPaise: totalMatch ? Math.round(Number(totalMatch[1]) * 100) : 0,
        status: 'draft',
      },
      meta: { requestId: req.requestId },
    });
  });

  // Smart Purchase Assistant: Reorder quantity & expected cash requirement
  router.get('/smart-purchase', requirePermission('purchases.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const [products, balances] = await Promise.all([
        req.store.findMany<{ product_id: string; name: string; reorder_level: number; purchase_price_paise: number }>('products', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'status', value: 'active' }],
          limit: 300,
        }),
        req.store.findMany<{ product_id: string; on_hand_bps: number }>('stock_balances', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
      ]);
      const balMap = new Map(balances.map((b) => [b.product_id, Number(b.on_hand_bps)]));
      const recommendations = products
        .filter((p) => (balMap.get(p.product_id) ?? 0) <= Number(p.reorder_level) * 1000)
        .map((p) => {
          const onHandQty = (balMap.get(p.product_id) ?? 0) / 1000;
          const recommendedQty = Math.max(10, Number(p.reorder_level) * 2 - onHandQty);
          const estimatedCostPaise = Math.round(recommendedQty * Number(p.purchase_price_paise));
          return { productId: p.product_id, name: p.name, onHandQty, reorderLevel: p.reorder_level, recommendedQty, estimatedCostPaise };
        });
      const totalEstimatedCashPaise = recommendations.reduce((acc, r) => addPaise(acc, r.estimatedCostPaise), 0);
      res.status(200).json({
        success: true,
        data: { count: recommendations.length, totalEstimatedCashPaise, recommendations },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Workflow definitions & Notifications
  router.get('/workflows', requirePermission('settings.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('workflow_definitions', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 50,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/workflows', requirePermission('settings.manage'), validateBody(workflowSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof workflowSchema>;
      const created = await req.store.insertRow('workflow_definitions', {
        workflow_id: makeId('wfl'),
        tenant_id: req.auth!.tenantId,
        name: input.name,
        trigger_event: input.triggerEvent,
        conditions_json: JSON.stringify(input.conditions),
        actions_json: JSON.stringify(input.actions),
        status: 'active',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/notifications', async (req, res, next) => {
    try {
      const rows = await req.store.findMany('notifications', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 50,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
