import { Router } from 'express';
import { z } from 'zod';
import { addPaise } from '@retail/shared';
import { SUPPORTED_LANGUAGES } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';

const createCustomerSchema = z.object({
  name: z.string().trim().min(2).max(150),
  mobile: z.string().trim().regex(/^[0-9+]{10,15}$/),
  email: z.string().trim().email().optional(),
  gstin: z.string().trim().toUpperCase().max(20).optional(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).default('ta'),
  tier: z.enum(['regular', 'silver', 'gold', 'wholesale']).default('regular'),
  creditLimitPaise: z.number().int().min(0).default(0),
  promoConsent: z.boolean().default(false),
});

const creditPaymentSchema = z.object({
  amountPaise: z.number().int().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer']).default('cash'),
  reference: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(2).max(200).default('Customer credit collection'),
  allowAdvance: z.boolean().default(true),
});

const advanceDepositSchema = z.object({
  amountPaise: z.number().int().positive(),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer']).default('cash'),
  reference: z.string().trim().max(100).optional(),
  reason: z.string().trim().min(2).max(200).default('Customer advance deposit'),
});

const adjustBalanceSchema = z.object({
  deltaPaise: z.number().int().refine((v) => v !== 0, 'Adjustment cannot be zero'),
  reason: z.string().trim().min(3).max(220),
});

function decorateCustomerBalance<T extends { outstanding_paise?: number }>(row: T) {
  const bal = Number(row.outstanding_paise ?? 0);
  return {
    ...row,
    due_paise: Math.max(0, bal),
    advance_paise: Math.max(0, -bal),
  };
}

const updateCustomerSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  email: z.string().trim().email().or(z.literal('')).optional(),
  gstin: z.string().trim().toUpperCase().max(20).optional(),
  preferredLanguage: z.enum(SUPPORTED_LANGUAGES).optional(),
  tier: z.enum(['regular', 'silver', 'gold', 'wholesale']).optional(),
  creditLimitPaise: z.number().int().min(0).optional(),
  promoConsent: z.boolean().optional(),
  status: z.enum(['active', 'blocked']).optional(),
});

const redeemSchema = z.object({
  points: z.number().int().positive(),
  referenceId: z.string().max(64).optional(),
});

export function createCustomersRouter(): Router {
  const router = Router();

  router.get('/', requirePermission('customers.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany<{ outstanding_paise: number }>('customers', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'name', direction: 'ASC' },
        limit: 200,
      });
      res.status(200).json({ success: true, data: rows.map(decorateCustomerBalance), meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/', requirePermission('customers.manage'), validateBody(createCustomerSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof createCustomerSchema>;
      const created = await req.store.insertRow('customers', {
        customer_id: makeId('cus'),
        tenant_id: req.auth!.tenantId,
        tenant_key: `${req.auth!.tenantId}::${input.mobile}`,
        name: input.name,
        mobile: input.mobile,
        email: input.email ?? '',
        gstin: input.gstin ?? '',
        preferred_language: input.preferredLanguage,
        tier: input.tier,
        credit_limit_paise: input.creditLimitPaise,
        outstanding_paise: 0,
        loyalty_points: 0,
        promo_consent: input.promoConsent,
        status: 'active',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.patch('/:customerId', requirePermission('customers.manage'), validateBody(updateCustomerSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const customer = await req.store.findOne<{ ROWID: string; customer_id: string }>('customers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'customer_id', value: String(req.params.customerId) },
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
      const input = req.body as z.infer<typeof updateCustomerSchema>;
      const updated = await req.store.updateByRowId('customers', customer.ROWID, {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.email !== undefined ? { email: input.email } : {}),
        ...(input.gstin !== undefined ? { gstin: input.gstin } : {}),
        ...(input.preferredLanguage !== undefined ? { preferred_language: input.preferredLanguage } : {}),
        ...(input.tier !== undefined ? { tier: input.tier } : {}),
        ...(input.creditLimitPaise !== undefined ? { credit_limit_paise: input.creditLimitPaise } : {}),
        ...(input.promoConsent !== undefined ? { promo_consent: input.promoConsent } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
      });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/:customerId/statement', requirePermission('customers.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const customerId = String(req.params.customerId);
      const customer = await req.store.findOne<{ outstanding_paise: number }>('customers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'customer_id', value: customerId },
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
      const [creditTransactions, loyaltyTransactions, invoices] = await Promise.all([
        req.store.findMany('customer_credit_transactions', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'customer_id', value: customerId }],
          orderBy: { column: 'created_at', direction: 'DESC' },
          limit: 100,
        }),
        req.store.findMany('loyalty_transactions', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'customer_id', value: customerId }],
          orderBy: { column: 'created_at', direction: 'DESC' },
          limit: 50,
        }),
        req.store.findMany('sales', {
          where: [{ column: 'tenant_id', value: tenantId }, { column: 'customer_id', value: customerId }],
          orderBy: { column: 'created_at', direction: 'DESC' },
          limit: 50,
        }),
      ]);
      res.status(200).json({
        success: true,
        data: { customer: decorateCustomerBalance(customer), creditTransactions, loyaltyTransactions, invoices },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:customerId/collect-credit', requirePermission('customers.manage'), validateBody(creditPaymentSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const customer = await req.store.findOne<{ ROWID: string; customer_id: string; outstanding_paise: number }>('customers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'customer_id', value: String(req.params.customerId) },
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
      const { amountPaise, paymentMethod, reference, reason, allowAdvance } = req.body as z.infer<typeof creditPaymentSchema>;
      const prevBal = Number(customer.outstanding_paise);
      const nextDue = addPaise(prevBal, -amountPaise);
      if (nextDue < 0 && !allowAdvance) {
        throw new AppError('VALIDATION_ERROR', 'Collection amount exceeds outstanding credit balance');
      }

      const txType = prevBal <= 0 ? 'advance_deposit' : nextDue < 0 ? 'payment_with_advance' : 'payment';
      await req.store.updateByRowId('customers', customer.ROWID, { outstanding_paise: nextDue });
      const formattedReason = `${reason}${nextDue < 0 ? ` (incl. advance ₹${(-nextDue / 100).toFixed(2)})` : ''} [${paymentMethod.toUpperCase()}${reference ? ` · ${reference}` : ''}]`.slice(0, 255);
      const tx = await req.store.insertRow('customer_credit_transactions', {
        ctx_id: makeId('ctx'),
        tenant_id: tenantId,
        customer_id: customer.customer_id,
        tx_type: txType,
        amount_paise: -amountPaise,
        balance_after_paise: nextDue,
        reference_id: reference ?? '',
        reason: formattedReason,
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });
      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: nextDue < 0 ? 'customer.advance_recorded' : 'customer.credit_collected',
        entityType: 'customer',
        entityId: customer.customer_id,
        afterState: { amountPaise, paymentMethod, reference, balanceAfterPaise: nextDue, advancePaise: Math.max(0, -nextDue) },
      });
      res.status(201).json({
        success: true,
        data: { ...tx, due_paise: Math.max(0, nextDue), advance_paise: Math.max(0, -nextDue) },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Explicit advance amount deposit (prepaid Khata balance for future offline bills)
  router.post('/:customerId/advance', requirePermission('customers.manage'), validateBody(advanceDepositSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const customer = await req.store.findOne<{ ROWID: string; customer_id: string; outstanding_paise: number }>('customers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'customer_id', value: String(req.params.customerId) },
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
      const { amountPaise, paymentMethod, reference, reason } = req.body as z.infer<typeof advanceDepositSchema>;
      const nextBal = addPaise(Number(customer.outstanding_paise), -amountPaise);
      await req.store.updateByRowId('customers', customer.ROWID, { outstanding_paise: nextBal });
      const tx = await req.store.insertRow('customer_credit_transactions', {
        ctx_id: makeId('ctx'),
        tenant_id: tenantId,
        customer_id: customer.customer_id,
        tx_type: 'advance_deposit',
        amount_paise: -amountPaise,
        balance_after_paise: nextBal,
        reference_id: reference ?? '',
        reason: `${reason} [${paymentMethod.toUpperCase()}${reference ? ` · ${reference}` : ''}]`.slice(0, 255),
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });
      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'customer.advance_deposited',
        entityType: 'customer',
        entityId: customer.customer_id,
        afterState: { amountPaise, paymentMethod, duePaise: Math.max(0, nextBal), advancePaise: Math.max(0, -nextBal) },
      });
      res.status(201).json({
        success: true,
        data: { ...tx, due_paise: Math.max(0, nextBal), advance_paise: Math.max(0, -nextBal) },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Khata maintenance adjustment (owner/manager only with mandatory reason)
  router.post('/:customerId/adjust-balance', requirePermission('customers.manage'), validateBody(adjustBalanceSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const customer = await req.store.findOne<{ ROWID: string; customer_id: string; outstanding_paise: number }>('customers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'customer_id', value: String(req.params.customerId) },
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
      const { deltaPaise, reason } = req.body as z.infer<typeof adjustBalanceSchema>;
      const prevBal = Number(customer.outstanding_paise);
      const nextBal = addPaise(prevBal, deltaPaise);
      await req.store.updateByRowId('customers', customer.ROWID, { outstanding_paise: nextBal });
      const tx = await req.store.insertRow('customer_credit_transactions', {
        ctx_id: makeId('ctx'),
        tenant_id: tenantId,
        customer_id: customer.customer_id,
        tx_type: 'adjustment',
        amount_paise: deltaPaise,
        balance_after_paise: nextBal,
        reference_id: '',
        reason,
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });
      await recordAudit(req, {
        tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'customer.khata_adjusted',
        entityType: 'customer',
        entityId: customer.customer_id,
        beforeState: { balancePaise: prevBal },
        afterState: { deltaPaise, balanceAfterPaise: nextBal, reason },
      });
      res.status(201).json({
        success: true,
        data: { ...tx, due_paise: Math.max(0, nextBal), advance_paise: Math.max(0, -nextBal) },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  router.post('/:customerId/redeem-points', requirePermission('customers.manage'), validateBody(redeemSchema), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const customer = await req.store.findOne<{ ROWID: string; customer_id: string; loyalty_points: number }>('customers', [
        { column: 'tenant_id', value: tenantId },
        { column: 'customer_id', value: String(req.params.customerId) },
      ]);
      if (!customer) throw new AppError('NOT_FOUND', 'Customer not found');
      const { points, referenceId } = req.body as z.infer<typeof redeemSchema>;
      const nextPts = Number(customer.loyalty_points ?? 0) - points;
      if (nextPts < 0) throw new AppError('CONFLICT', 'Insufficient loyalty points');

      await req.store.updateByRowId('customers', customer.ROWID, { loyalty_points: nextPts });
      const tx = await req.store.insertRow('loyalty_transactions', {
        ltx_id: makeId('ltx'),
        tenant_id: tenantId,
        customer_id: customer.customer_id,
        tx_type: 'redeem',
        points_delta: -points,
        balance_after: nextPts,
        reference_id: referenceId ?? '',
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: tx, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
