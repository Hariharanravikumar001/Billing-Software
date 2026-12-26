import { Router } from 'express';
import { z } from 'zod';
import { addPaise } from '@retail/shared';
import { requirePermission } from '../../middleware/rbac';
import { validateBody } from '../../middleware/validate';
import { AppError } from '../../lib/errors';
import { makeId, nowIso } from '../../lib/id';
import { recordAudit } from '../audit/service';

const expenseSchema = z.object({
  branchId: z.string().max(64).optional(),
  category: z.string().trim().min(2).max(64),
  amountPaise: z.number().int().positive(),
  taxPaise: z.number().int().min(0).default(0),
  paymentMethod: z.enum(['cash', 'upi', 'card', 'bank_transfer']).default('cash'),
  expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(3).max(255),
});

const journalSchema = z.object({
  entryDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().trim().min(3).max(255),
  referenceType: z.enum(['sale', 'expense', 'manual', 'reversal']).default('manual'),
  referenceId: z.string().max(64).optional(),
  lines: z
    .array(
      z.object({
        accountCode: z.string().min(2).max(24),
        debitPaise: z.number().int().min(0),
        creditPaise: z.number().int().min(0),
      }),
    )
    .min(2),
});

const attendanceSchema = z.object({
  employeeId: z.string().min(2).max(64),
  action: z.enum(['clock_in', 'clock_out']),
});

const DEFAULT_ACCOUNTS = [
  { code: '1001', name: 'Cash on Hand', type: 'asset' },
  { code: '1002', name: 'Bank / UPI Clearing', type: 'asset' },
  { code: '1100', name: 'Customer Receivables', type: 'asset' },
  { code: '1200', name: 'Inventory Asset', type: 'asset' },
  { code: '2001', name: 'Supplier Payables', type: 'liability' },
  { code: '2100', name: 'Output GST Payable', type: 'liability' },
  { code: '1300', name: 'Input GST Credit', type: 'asset' },
  { code: '3001', name: 'Owner Equity', type: 'equity' },
  { code: '4001', name: 'Retail Sales Revenue', type: 'income' },
  { code: '5001', name: 'Cost of Goods Sold', type: 'expense' },
  { code: '5100', name: 'Operating Expenses', type: 'expense' },
];

export function createFinanceRouter(): Router {
  const router = Router();

  router.get('/accounts', requirePermission('finance.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      let rows = await req.store.findMany('chart_of_accounts', {
        where: [{ column: 'tenant_id', value: tenantId }],
        limit: 100,
      });
      if (rows.length === 0) {
        rows = await req.store.insertRows(
          'chart_of_accounts',
          DEFAULT_ACCOUNTS.map((a) => ({
            account_id: makeId('acc'),
            tenant_id: tenantId,
            tenant_key: `${tenantId}::${a.code}`,
            code: a.code,
            name: a.name,
            account_type: a.type,
            status: 'active',
          })),
        );
      }
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Balanced double-entry journal (totalDebits === totalCredits strictly enforced)
  router.post('/journals', requirePermission('finance.manage'), validateBody(journalSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof journalSchema>;
      const totalDebit = input.lines.reduce((acc, l) => addPaise(acc, l.debitPaise), 0);
      const totalCredit = input.lines.reduce((acc, l) => addPaise(acc, l.creditPaise), 0);
      if (totalDebit === 0 || totalDebit !== totalCredit) {
        throw new AppError(
          'VALIDATION_ERROR',
          `Unbalanced journal entry: debits (${totalDebit}) must equal credits (${totalCredit}) and be > 0`,
        );
      }

      const journal = await req.store.insertRow('journal_entries', {
        journal_id: makeId('jrn'),
        tenant_id: req.auth!.tenantId,
        branch_id: req.auth!.branchId ?? '',
        entry_date: input.entryDate,
        description: input.description,
        reference_type: input.referenceType,
        reference_id: input.referenceId ?? '',
        lines_json: JSON.stringify(input.lines),
        total_debit_paise: totalDebit,
        total_credit_paise: totalCredit,
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });

      await recordAudit(req, {
        tenantId: req.auth!.tenantId,
        actorUserId: req.auth!.userId,
        actorRole: req.auth!.roleCode,
        action: 'finance.journal_posted',
        entityType: 'journal_entry',
        entityId: String(journal.journal_id),
        afterState: { totalDebit, totalCredit },
      });

      res.status(201).json({ success: true, data: journal, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/journals', requirePermission('finance.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('journal_entries', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.get('/expenses', requirePermission('finance.view'), async (req, res, next) => {
    try {
      const rows = await req.store.findMany('expenses', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'expense_date', direction: 'DESC' },
        limit: 100,
      });
      res.status(200).json({ success: true, data: rows, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  router.post('/expenses', requirePermission('finance.manage'), validateBody(expenseSchema), async (req, res, next) => {
    try {
      const input = req.body as z.infer<typeof expenseSchema>;
      const created = await req.store.insertRow('expenses', {
        expense_id: makeId('exp'),
        tenant_id: req.auth!.tenantId,
        branch_id: input.branchId ?? req.auth!.branchId ?? '',
        category: input.category,
        amount_paise: input.amountPaise,
        tax_paise: input.taxPaise,
        payment_method: input.paymentMethod,
        expense_date: input.expenseDate,
        description: input.description,
        actor_user_id: req.auth!.userId,
        created_at: nowIso(),
      });
      res.status(201).json({ success: true, data: created, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  // Real Owner Dashboard KPIs, Profit & Loss, and GST Summary (integer paise!)
  router.get('/reports/overview', requirePermission('reports.view'), async (req, res, next) => {
    try {
      const tenantId = req.auth!.tenantId;
      const [sales, returns, expenses, bills, customers, suppliers, balances, payments] = await Promise.all([
        req.store.findMany<{
          grand_total_paise: number;
          taxable_paise: number;
          cgst_paise: number;
          sgst_paise: number;
          igst_paise: number;
          total_tax_paise: number;
          estimated_cost_paise: number;
          status: string;
        }>('sales', { where: [{ column: 'tenant_id', value: tenantId }], limit: 300 }),
        req.store.findMany<{ refund_total_paise: number }>('sales_returns', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ amount_paise: number; tax_paise: number }>('expenses', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ total_paise: number; tax_paise: number }>('purchase_bills', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ outstanding_paise: number }>('customers', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ outstanding_paise: number }>('suppliers', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ on_hand_bps: number; avg_cost_paise: number }>('stock_balances', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
        req.store.findMany<{ method: string; amount_paise: number }>('sale_payments', {
          where: [{ column: 'tenant_id', value: tenantId }],
          limit: 300,
        }),
      ]);

      const grossSalesPaise = sales.reduce((a, s) => addPaise(a, Number(s.grand_total_paise)), 0);
      const returnsPaise = returns.reduce((a, r) => addPaise(a, Number(r.refund_total_paise)), 0);
      const netSalesPaise = grossSalesPaise - returnsPaise;
      const cogsPaise = sales.reduce((a, s) => addPaise(a, Number(s.estimated_cost_paise)), 0);
      const operatingExpensesPaise = expenses.reduce((a, e) => addPaise(a, Number(e.amount_paise)), 0);
      const estimatedGrossProfitPaise = netSalesPaise - cogsPaise;
      const estimatedNetProfitPaise = estimatedGrossProfitPaise - operatingExpensesPaise;

      const outputCgstPaise = sales.reduce((a, s) => addPaise(a, Number(s.cgst_paise)), 0);
      const outputSgstPaise = sales.reduce((a, s) => addPaise(a, Number(s.sgst_paise)), 0);
      const outputIgstPaise = sales.reduce((a, s) => addPaise(a, Number(s.igst_paise)), 0);
      const outputGstTotalPaise = outputCgstPaise + outputSgstPaise + outputIgstPaise;
      const inputGstPaise = bills.reduce((a, b) => addPaise(a, Number(b.tax_paise)), 0) + expenses.reduce((a, e) => addPaise(a, Number(e.tax_paise)), 0);

      const receivablesPaise = customers.reduce((a, c) => addPaise(a, Math.max(0, Number(c.outstanding_paise))), 0);
      const customerAdvancesPaise = customers.reduce((a, c) => addPaise(a, Math.max(0, -Number(c.outstanding_paise))), 0);
      const payablesPaise = suppliers.reduce((a, s) => addPaise(a, Number(s.outstanding_paise)), 0);
      const inventoryValuationPaise = balances.reduce(
        (a, b) => a + Math.round((Math.max(0, Number(b.on_hand_bps)) * Number(b.avg_cost_paise)) / 1000),
        0,
      );

      const byPaymentMethod: Record<string, number> = {};
      for (const p of payments) {
        byPaymentMethod[p.method] = (byPaymentMethod[p.method] ?? 0) + Number(p.amount_paise);
      }

      res.status(200).json({
        success: true,
        data: {
          billCount: sales.length,
          grossSalesPaise,
          returnsPaise,
          netSalesPaise,
          cogsPaise,
          estimatedGrossProfitPaise,
          operatingExpensesPaise,
          estimatedNetProfitPaise,
          receivablesPaise,
          customerAdvancesPaise,
          payablesPaise,
          inventoryValuationPaise,
          byPaymentMethod,
          gst: {
            outputCgstPaise,
            outputSgstPaise,
            outputIgstPaise,
            outputGstTotalPaise,
            inputGstPaise,
            netGstLiabilityPaise: outputGstTotalPaise - inputGstPaise,
          },
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Sales CSV export (safe formula-injection neutralizer)
  router.get('/reports/sales-export.csv', requirePermission('reports.export'), async (req, res, next) => {
    try {
      const sales = await req.store.findMany<{
        invoice_number: string;
        created_at: string;
        grand_total_paise: number;
        total_tax_paise: number;
        status: string;
      }>('sales', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        orderBy: { column: 'created_at', direction: 'DESC' },
        limit: 300,
      });
      const safeCell = (v: unknown) => {
        const s = String(v ?? '');
        const neutralized = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
        return `"${neutralized.replace(/"/g, '""')}"`;
      };
      const lines = [
        'invoice_number,date,grand_total_inr,total_tax_inr,status',
        ...sales.map((s) =>
          [
            safeCell(s.invoice_number),
            safeCell(s.created_at),
            (Number(s.grand_total_paise) / 100).toFixed(2),
            (Number(s.total_tax_paise) / 100).toFixed(2),
            safeCell(s.status),
          ].join(','),
        ),
      ];
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename="sales-report.csv"');
      res.status(200).send(lines.join('\n'));
    } catch (err) {
      next(err);
    }
  });

  // Trial Balance computed from double-entry journal_entries
  router.get('/reports/trial-balance', requirePermission('finance.view'), async (req, res, next) => {
    try {
      const journals = await req.store.findMany<{ lines_json: string }>('journal_entries', {
        where: [{ column: 'tenant_id', value: req.auth!.tenantId }],
        limit: 300,
      });
      const totals = new Map<string, { debitPaise: number; creditPaise: number }>();
      let grandDebitPaise = 0;
      let grandCreditPaise = 0;
      for (const j of journals) {
        const lines = JSON.parse(j.lines_json) as Array<{ accountCode: string; debitPaise: number; creditPaise: number }>;
        for (const l of lines) {
          const cur = totals.get(l.accountCode) ?? { debitPaise: 0, creditPaise: 0 };
          cur.debitPaise = addPaise(cur.debitPaise, Number(l.debitPaise));
          cur.creditPaise = addPaise(cur.creditPaise, Number(l.creditPaise));
          totals.set(l.accountCode, cur);
          grandDebitPaise = addPaise(grandDebitPaise, Number(l.debitPaise));
          grandCreditPaise = addPaise(grandCreditPaise, Number(l.creditPaise));
        }
      }
      res.status(200).json({
        success: true,
        data: {
          balanced: grandDebitPaise === grandCreditPaise,
          grandDebitPaise,
          grandCreditPaise,
          accounts: Array.from(totals.entries()).map(([accountCode, v]) => ({ accountCode, ...v })),
        },
        meta: { requestId: req.requestId },
      });
    } catch (err) {
      next(err);
    }
  });

  // Attendance clock-in/out
  router.post('/attendance', requirePermission('employees.view'), validateBody(attendanceSchema), async (req, res, next) => {
    try {
      const { employeeId, action } = req.body as z.infer<typeof attendanceSchema>;
      const tenantId = req.auth!.tenantId;
      const now = nowIso();
      const workDate = now.slice(0, 10);

      if (action === 'clock_in') {
        const rec = await req.store.insertRow('attendance_records', {
          attendance_id: makeId('att'),
          tenant_id: tenantId,
          branch_id: req.auth!.branchId ?? '',
          employee_id: employeeId,
          work_date: workDate,
          clock_in_at: now,
          clock_out_at: '',
          status: 'present',
        });
        res.status(201).json({ success: true, data: rec, meta: { requestId: req.requestId } });
        return;
      }

      const open = await req.store.findOne<{ ROWID: string }>('attendance_records', [
        { column: 'tenant_id', value: tenantId },
        { column: 'employee_id', value: employeeId },
        { column: 'work_date', value: workDate },
      ]);
      if (!open) throw new AppError('NOT_FOUND', 'No clock-in record found for today');
      const updated = await req.store.updateByRowId('attendance_records', open.ROWID, { clock_out_at: now });
      res.status(200).json({ success: true, data: updated, meta: { requestId: req.requestId } });
    } catch (err) {
      next(err);
    }
  });

  return router;
}
