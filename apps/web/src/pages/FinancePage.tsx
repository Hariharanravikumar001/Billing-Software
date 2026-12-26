import React, { useCallback, useEffect, useState } from 'react';
import { Download } from 'lucide-react';
import { apiDownloadFile, apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Select } from '../components/ui';

interface Overview {
  billCount: number;
  grossSalesPaise: number;
  returnsPaise?: number;
  netSalesPaise: number;
  cogsPaise?: number;
  estimatedGrossProfitPaise: number;
  operatingExpensesPaise: number;
  estimatedNetProfitPaise: number;
  receivablesPaise: number;
  customerAdvancesPaise?: number;
  payablesPaise: number;
  inventoryValuationPaise: number;
  byPaymentMethod?: Record<string, number>;
  gst: {
    outputCgstPaise?: number;
    outputSgstPaise?: number;
    outputIgstPaise?: number;
    outputGstTotalPaise: number;
    inputGstPaise: number;
    netGstLiabilityPaise: number;
  };
}

interface ExpenseRow { expense_id: string; category: string; amount_paise: number; payment_method: string; expense_date: string; description: string; }
interface TrialBalance { balanced: boolean; grandDebitPaise: number; grandCreditPaise: number; accounts: Array<{ accountCode: string; debitPaise: number; creditPaise: number }>; }

const inr = (p: number) => `₹${(Number(p || 0) / 100).toFixed(2)}`;

export const FinancePage: React.FC = () => {
  const { t } = useI18n();
  const [data, setData] = useState<Overview | null>(null);
  const [expenses, setExpenses] = useState<ExpenseRow[]>([]);
  const [tb, setTb] = useState<TrialBalance | null>(null);
  const [exp, setExp] = useState({ category: 'Rent', amountInr: '', paymentMethod: 'cash' as 'cash' | 'upi' | 'card' | 'bank_transfer', description: '' });
  const [jrn, setJrn] = useState({ description: '', debitCode: '5100', creditCode: '1001', amountInr: '' });
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [ovRes, expRes, tbRes] = await Promise.all([
        apiRequest<Overview>('/finance/reports/overview'),
        apiRequest<ExpenseRow[]>('/finance/expenses').catch(() => ({ data: [] as ExpenseRow[] })),
        apiRequest<TrialBalance>('/finance/reports/trial-balance').catch(() => ({ data: null })),
      ]);
      setData(ovRes.data);
      setExpenses(expRes.data);
      setTb(tbRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load finance report');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveExpense(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/finance/expenses', {
        method: 'POST',
        body: {
          category: exp.category,
          amountPaise: Math.round(Number(exp.amountInr) * 100),
          paymentMethod: exp.paymentMethod,
          expenseDate: new Date().toISOString().slice(0, 10),
          description: exp.description,
        },
      });
      setExp({ category: 'Rent', amountInr: '', paymentMethod: 'cash', description: '' });
      setInfo('Expense recorded.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to save expense');
    }
  }

  async function postJournal(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const amt = Math.round(Number(jrn.amountInr) * 100);
    if (!Number.isFinite(amt) || amt <= 0) return;
    try {
      await apiRequest('/finance/journals', {
        method: 'POST',
        body: {
          entryDate: new Date().toISOString().slice(0, 10),
          description: jrn.description,
          referenceType: 'manual',
          lines: [
            { accountCode: jrn.debitCode, debitPaise: amt, creditPaise: 0 },
            { accountCode: jrn.creditCode, debitPaise: 0, creditPaise: amt },
          ],
        },
      });
      setJrn({ description: '', debitCode: '5100', creditCode: '1001', amountInr: '' });
      setInfo('Balanced double-entry journal posted.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to post journal');
    }
  }

  async function exportSalesCsv() {
    setError(null);
    try {
      await apiDownloadFile('/finance/reports/sales-export.csv', 'sales-report.csv');
      setInfo('Sales CSV exported.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV export failed');
    }
  }

  if (error && !data) return <Alert tone="error">{error}</Alert>;
  if (!data) return <div className="text-sm text-slate-500">{t.common.loading}</div>;

  const cards = [
    { label: t.finance.netSales, value: inr(data.netSalesPaise) },
    { label: t.finance.grossProfit, value: inr(data.estimatedGrossProfitPaise) },
    { label: t.finance.expenses, value: inr(data.operatingExpensesPaise) },
    { label: t.finance.netProfit, value: inr(data.estimatedNetProfitPaise) },
    { label: t.finance.receivables, value: inr(data.receivablesPaise) },
    { label: 'Customer Advances', value: inr(data.customerAdvancesPaise ?? 0) },
    { label: t.finance.payables, value: inr(data.payablesPaise) },
    { label: t.finance.inventoryVal, value: inr(data.inventoryValuationPaise) },
    { label: t.finance.netGst, value: inr(data.gst.netGstLiabilityPaise) },
  ];

  const paymentEntries = Object.entries(data.byPaymentMethod ?? {});

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">{t.finance.title}</h1>
        <div className="flex items-center gap-2">
          <Badge tone="green">{t.finance.badge}</Badge>
          <Button variant="secondary" onClick={() => void exportSalesCsv()}>
            <Download className="h-3.5 w-3.5" /> Sales CSV
          </Button>
        </div>
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-4">
            <div className="text-xs font-medium text-slate-500">{c.label}</div>
            <div className="mt-2 text-2xl font-bold text-slate-900">{c.value}</div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">GST Summary</h2>
          <div className="space-y-1.5 text-sm">
            <div className="flex justify-between"><span>Output CGST</span><strong>{inr(data.gst.outputCgstPaise ?? 0)}</strong></div>
            <div className="flex justify-between"><span>Output SGST</span><strong>{inr(data.gst.outputSgstPaise ?? 0)}</strong></div>
            <div className="flex justify-between"><span>Output IGST</span><strong>{inr(data.gst.outputIgstPaise ?? 0)}</strong></div>
            <div className="flex justify-between border-t pt-1.5"><span>Total Output GST</span><strong>{inr(data.gst.outputGstTotalPaise)}</strong></div>
            <div className="flex justify-between"><span>Input Tax Credit (Purchases/Expenses)</span><strong>{inr(data.gst.inputGstPaise)}</strong></div>
            <div className="flex justify-between border-t pt-1.5 text-base font-bold text-indigo-700"><span>Net GST Liability</span><span>{inr(data.gst.netGstLiabilityPaise)}</span></div>
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Sales by Payment Method</h2>
          {paymentEntries.length > 0 ? (
            <div className="space-y-2 text-sm">
              {paymentEntries.map(([m, amt]) => (
                <div key={m} className="flex items-center justify-between rounded-lg bg-slate-50 px-3 py-2">
                  <Badge tone={m === 'credit' ? 'rose' : 'indigo'}>{m.toUpperCase()}</Badge>
                  <strong>{inr(amt)}</strong>
                </div>
              ))}
            </div>
          ) : (
            <p className="text-xs text-slate-500">No payments recorded yet.</p>
          )}
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">{t.finance.addExpense}</h2>
          <form onSubmit={(e) => void saveExpense(e)} className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Input label={t.finance.category} value={exp.category} onChange={(e) => setExp({ ...exp, category: e.target.value })} required />
            <Input label={t.finance.amount} type="number" step="0.01" value={exp.amountInr} onChange={(e) => setExp({ ...exp, amountInr: e.target.value })} required />
            <Select label="Method" value={exp.paymentMethod} onChange={(e) => setExp({ ...exp, paymentMethod: e.target.value as typeof exp.paymentMethod })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
            </Select>
            <Input label={t.finance.description} value={exp.description} onChange={(e) => setExp({ ...exp, description: e.target.value })} required />
            <div className="md:col-span-2"><Button type="submit">{t.finance.recordBtn}</Button></div>
          </form>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">Manual Journal Entry (Double-Entry)</h2>
          <form onSubmit={(e) => void postJournal(e)} className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Input label="Debit Account Code" value={jrn.debitCode} onChange={(e) => setJrn({ ...jrn, debitCode: e.target.value })} required />
            <Input label="Credit Account Code" value={jrn.creditCode} onChange={(e) => setJrn({ ...jrn, creditCode: e.target.value })} required />
            <Input label="Amount ₹" type="number" step="0.01" value={jrn.amountInr} onChange={(e) => setJrn({ ...jrn, amountInr: e.target.value })} required />
            <Input label="Narration" value={jrn.description} onChange={(e) => setJrn({ ...jrn, description: e.target.value })} required />
            <div className="md:col-span-2"><Button type="submit" variant="secondary">Post Balanced Journal</Button></div>
          </form>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <div className="border-b px-4 py-3 text-sm font-semibold">Operating Expenses</div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50"><tr><th className="px-4 py-2">Date</th><th className="px-4 py-2">Category</th><th className="px-4 py-2">Description</th><th className="px-4 py-2">Amount</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {expenses.map((e) => (
                <tr key={e.expense_id}>
                  <td className="px-4 py-2">{e.expense_date}</td>
                  <td className="px-4 py-2"><Badge>{e.category}</Badge></td>
                  <td className="px-4 py-2">{e.description}</td>
                  <td className="px-4 py-2 font-semibold">{inr(e.amount_paise)}</td>
                </tr>
              ))}
              {expenses.length === 0 && <tr><td colSpan={4} className="px-4 py-4 text-center text-slate-500">No expenses yet.</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card className="overflow-x-auto">
          <div className="flex items-center justify-between border-b px-4 py-3">
            <span className="text-sm font-semibold">Trial Balance</span>
            {tb && <Badge tone={tb.balanced ? 'green' : 'rose'}>{tb.balanced ? 'Balanced' : 'Unbalanced'}</Badge>}
          </div>
          <table className="w-full text-left text-xs">
            <thead className="bg-slate-50"><tr><th className="px-4 py-2">Account</th><th className="px-4 py-2">Debit</th><th className="px-4 py-2">Credit</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {(tb?.accounts ?? []).map((a) => (
                <tr key={a.accountCode}>
                  <td className="px-4 py-2 font-mono">{a.accountCode}</td>
                  <td className="px-4 py-2">{inr(a.debitPaise)}</td>
                  <td className="px-4 py-2">{inr(a.creditPaise)}</td>
                </tr>
              ))}
              {(!tb || tb.accounts.length === 0) && <tr><td colSpan={3} className="px-4 py-4 text-center text-slate-500">No journal entries posted yet.</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>
    </div>
  );
};
