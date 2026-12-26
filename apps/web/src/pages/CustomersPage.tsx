import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, Edit3 } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Modal, Select } from '../components/ui';

interface Customer {
  customer_id: string;
  name: string;
  mobile: string;
  email?: string;
  gstin?: string;
  tier: string;
  credit_limit_paise: number;
  outstanding_paise: number;
  due_paise?: number;
  advance_paise?: number;
  loyalty_points: number;
  status?: string;
}

interface Statement {
  customer: Customer;
  creditTransactions: Array<{ ctx_id: string; tx_type: string; amount_paise: number; balance_after_paise: number; reason: string; created_at: string }>;
  loyaltyTransactions: Array<{ ltx_id: string; tx_type: string; points_delta: number; balance_after: number; created_at: string }>;
  invoices: Array<{ sale_id: string; invoice_number: string; grand_total_paise: number; due_paise: number; status: string; created_at: string }>;
}

const inr = (p: number) => {
  const n = Number(p || 0) / 100;
  return n < 0 ? `-₹${Math.abs(n).toFixed(2)}` : `₹${n.toFixed(2)}`;
};
const formatBal = (p: number) => {
  const n = Number(p || 0);
  if (n < 0) return `Advance ₹${(Math.abs(n) / 100).toFixed(2)}`;
  if (n > 0) return `Due ₹${(n / 100).toFixed(2)}`;
  return '₹0.00';
};

export const CustomersPage: React.FC = () => {
  const { t } = useI18n();
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', mobile: '', creditLimitInr: '5000', tier: 'regular' });
  const [collectTarget, setCollectTarget] = useState<Customer | null>(null);
  const [collectForm, setCollectForm] = useState({ amountInr: '', method: 'cash' as 'cash' | 'upi' | 'card' | 'bank_transfer', reference: '', reason: 'Counter credit collection' });
  const [advanceTarget, setAdvanceTarget] = useState<Customer | null>(null);
  const [advanceForm, setAdvanceForm] = useState({ amountInr: '', method: 'cash' as 'cash' | 'upi' | 'card' | 'bank_transfer', reference: '', reason: 'Customer advance deposit' });
  const [editTarget, setEditTarget] = useState<Customer | null>(null);
  const [editForm, setEditForm] = useState({ name: '', creditLimitInr: '5000', tier: 'regular', status: 'active' as 'active' | 'blocked' });
  const [statement, setStatement] = useState<Statement | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<Customer[]>('/customers');
      setCustomers(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load customers');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function addCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/customers', {
        method: 'POST',
        body: { name: form.name, mobile: form.mobile, tier: form.tier, creditLimitPaise: Math.round(Number(form.creditLimitInr || 0) * 100) },
      });
      setForm({ name: '', mobile: '', creditLimitInr: '5000', tier: 'regular' });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to add customer');
    }
  }

  async function submitCollect(e: React.FormEvent) {
    e.preventDefault();
    if (!collectTarget) return;
    const amt = Math.round(Number(collectForm.amountInr) * 100);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setError(null);
    try {
      await apiRequest(`/customers/${collectTarget.customer_id}/collect-credit`, {
        method: 'POST',
        body: { amountPaise: amt, paymentMethod: collectForm.method, reference: collectForm.reference || undefined, reason: collectForm.reason, allowAdvance: true },
      });
      setInfo(`Collected ${inr(amt)} from ${collectTarget.name} (${collectForm.method.toUpperCase()})`);
      setCollectTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Credit collection failed');
    }
  }

  async function submitAdvance(e: React.FormEvent) {
    e.preventDefault();
    if (!advanceTarget) return;
    const amt = Math.round(Number(advanceForm.amountInr) * 100);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setError(null);
    try {
      await apiRequest(`/customers/${advanceTarget.customer_id}/advance`, {
        method: 'POST',
        body: { amountPaise: amt, paymentMethod: advanceForm.method, reference: advanceForm.reference || undefined, reason: advanceForm.reason },
      });
      setInfo(`Added ${inr(amt)} advance deposit for ${advanceTarget.name} (${advanceForm.method.toUpperCase()})`);
      setAdvanceTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Advance deposit failed');
    }
  }

  async function submitEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editTarget) return;
    setError(null);
    try {
      await apiRequest(`/customers/${editTarget.customer_id}`, {
        method: 'PATCH',
        body: {
          name: editForm.name,
          creditLimitPaise: Math.round(Number(editForm.creditLimitInr || 0) * 100),
          tier: editForm.tier,
          status: editForm.status,
        },
      });
      setInfo(`Updated ${editForm.name}`);
      setEditTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update customer');
    }
  }

  async function openStatement(c: Customer) {
    setError(null);
    try {
      const res = await apiRequest<Statement>(`/customers/${c.customer_id}/statement`);
      setStatement(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load statement');
    }
  }

  async function redeemPoints(c: Customer) {
    const raw = window.prompt(`Redeem loyalty points from ${c.name} (Available: ${c.loyalty_points}):`, String(Math.min(10, c.loyalty_points)));
    if (!raw) return;
    const pts = Number(raw);
    if (!Number.isInteger(pts) || pts <= 0) return;
    setError(null);
    try {
      await apiRequest(`/customers/${c.customer_id}/redeem-points`, { method: 'POST', body: { points: pts } });
      setInfo(`Redeemed ${pts} points for ${c.name}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Redeem failed');
    }
  }

  const totalDuePaise = customers.reduce((a, c) => a + Math.max(0, Number(c.outstanding_paise)), 0);
  const totalAdvancePaise = customers.reduce((a, c) => a + Math.max(0, -Number(c.outstanding_paise)), 0);
  const dueCount = customers.filter((c) => Number(c.outstanding_paise) > 0).length;

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.customers.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        <Card className="p-4"><div className="text-xs text-slate-500">Total Customers</div><div className="mt-1 text-2xl font-bold">{customers.length}</div></Card>
        <Card className="p-4"><div className="text-xs text-slate-500">Accounts With Due</div><div className="mt-1 text-2xl font-bold text-amber-700">{dueCount}</div></Card>
        <Card className="p-4"><div className="text-xs text-slate-500">Total Khata Receivables</div><div className="mt-1 text-2xl font-bold text-rose-700">{inr(totalDuePaise)}</div></Card>
        <Card className="p-4"><div className="text-xs text-slate-500">Customer Advances Held</div><div className="mt-1 text-2xl font-bold text-emerald-700">{inr(totalAdvancePaise)}</div></Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">{t.customers.addTitle}</h2>
        <form onSubmit={(e) => void addCustomer(e)} className="grid grid-cols-1 gap-3 md:grid-cols-5">
          <Input label={t.customers.name} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
          <Input label={t.customers.mobile} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required />
          <Select label={t.customers.colTier} value={form.tier} onChange={(e) => setForm({ ...form, tier: e.target.value })}>
            <option value="regular">Regular</option>
            <option value="silver">Silver</option>
            <option value="gold">Gold</option>
            <option value="wholesale">Wholesale</option>
          </Select>
          <Input label={t.customers.creditLimit} type="number" value={form.creditLimitInr} onChange={(e) => setForm({ ...form, creditLimitInr: e.target.value })} />
          <div className="self-end"><Button type="submit">{t.customers.addBtn}</Button></div>
        </form>
      </Card>

      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">{t.customers.colName}</th>
              <th className="px-4 py-3">{t.customers.colMobile}</th>
              <th className="px-4 py-3">{t.customers.colTier}</th>
              <th className="px-4 py-3">{t.customers.colLimit}</th>
              <th className="px-4 py-3">{t.customers.colDue}</th>
              <th className="px-4 py-3">{t.customers.colPoints}</th>
              <th className="px-4 py-3">{t.common.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {customers.map((c) => {
              const limit = Number(c.credit_limit_paise);
              const due = Number(c.outstanding_paise);
              const nearLimit = limit > 0 && due >= limit * 0.8;
              return (
                <tr key={c.customer_id}>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{c.name}</div>
                    {c.status === 'blocked' && <Badge tone="rose">blocked</Badge>}
                    {nearLimit && <Badge tone="amber">near limit</Badge>}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{c.mobile}</td>
                  <td className="px-4 py-3"><Badge tone="indigo">{c.tier}</Badge></td>
                  <td className="px-4 py-3">{inr(limit)}</td>
                  <td className="px-4 py-3 font-semibold">
                    {due < 0 ? (
                      <span className="text-emerald-700">Advance {inr(Math.abs(due))}</span>
                    ) : due > 0 ? (
                      <span className="text-rose-700">{inr(due)}</span>
                    ) : (
                      <span className="text-slate-500">₹0.00</span>
                    )}
                  </td>
                  <td className="px-4 py-3">{c.loyalty_points}</td>
                  <td className="flex flex-wrap gap-1.5 px-4 py-3">
                    <Button variant="secondary" onClick={() => void openStatement(c)} className="px-2 py-1 text-xs" title="Khata Statement">
                      <BookOpen className="h-3.5 w-3.5" /> Ledger
                    </Button>
                    <Button
                      variant="secondary"
                      aria-label={`Edit ${c.name}`}
                      onClick={() => {
                        setEditTarget(c);
                        setEditForm({ name: c.name, creditLimitInr: String(limit / 100), tier: c.tier, status: (c.status as 'active' | 'blocked') || 'active' });
                      }}
                      className="px-2 py-1 text-xs"
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setAdvanceTarget(c);
                        setAdvanceForm({ amountInr: '500', method: 'cash', reference: '', reason: 'Customer advance deposit' });
                      }}
                      className="px-2.5 py-1 text-xs text-emerald-700"
                    >
                      + Advance ₹
                    </Button>
                    {due > 0 && (
                      <Button
                        variant="secondary"
                        onClick={() => {
                          setCollectTarget(c);
                          setCollectForm({ amountInr: String(due / 100), method: 'cash', reference: '', reason: 'Counter credit collection' });
                        }}
                        className="px-2.5 py-1 text-xs"
                      >
                        {t.customers.collectCredit}
                      </Button>
                    )}
                    {Number(c.loyalty_points) > 0 && (
                      <Button variant="secondary" onClick={() => void redeemPoints(c)} className="px-2.5 py-1 text-xs">{t.customers.redeemPts}</Button>
                    )}
                  </td>
                </tr>
              );
            })}
            {customers.length === 0 && <tr><td colSpan={7} className="px-4 py-5 text-center text-slate-500">{t.customers.empty}</td></tr>}
          </tbody>
        </table>
      </Card>

      <Modal open={Boolean(collectTarget)} title={collectTarget ? `Collect Credit — ${collectTarget.name}` : ''} onClose={() => setCollectTarget(null)} maxWidth="max-w-md">
        {collectTarget && (
          <form onSubmit={(e) => void submitCollect(e)} className="space-y-3">
            <div className="rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-800">
              Current Due: <strong>{inr(collectTarget.outstanding_paise)}</strong>
            </div>
            <Input label="Amount to Collect ₹" type="number" step="0.01" value={collectForm.amountInr} onChange={(e) => setCollectForm({ ...collectForm, amountInr: e.target.value })} required />
            <Select label="Payment Method" value={collectForm.method} onChange={(e) => setCollectForm({ ...collectForm, method: e.target.value as typeof collectForm.method })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
            </Select>
            <Input label="Reference / UTR (optional)" value={collectForm.reference} onChange={(e) => setCollectForm({ ...collectForm, reference: e.target.value })} />
            <Input label="Notes" value={collectForm.reason} onChange={(e) => setCollectForm({ ...collectForm, reason: e.target.value })} required />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setCollectTarget(null)}>{t.common.cancel}</Button>
              <Button type="submit">Record Payment</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(advanceTarget)} title={advanceTarget ? `Add Advance Amount — ${advanceTarget.name}` : ''} onClose={() => setAdvanceTarget(null)} maxWidth="max-w-md">
        {advanceTarget && (
          <form onSubmit={(e) => void submitAdvance(e)} className="space-y-3">
            <div className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">
              {Number(advanceTarget.outstanding_paise) < 0
                ? <>Current Advance: <strong>{inr(Math.abs(Number(advanceTarget.outstanding_paise)))}</strong></>
                : <>Current Due: <strong>{inr(Number(advanceTarget.outstanding_paise))}</strong> (any excess automatically becomes Advance balance)</>}
            </div>
            <Input label="Advance Deposit ₹" type="number" step="0.01" value={advanceForm.amountInr} onChange={(e) => setAdvanceForm({ ...advanceForm, amountInr: e.target.value })} required />
            <Select label="Payment Method" value={advanceForm.method} onChange={(e) => setAdvanceForm({ ...advanceForm, method: e.target.value as typeof advanceForm.method })}>
              <option value="cash">Cash</option>
              <option value="upi">UPI</option>
              <option value="card">Card</option>
              <option value="bank_transfer">Bank Transfer</option>
            </Select>
            <Input label="Reference / UTR (optional)" value={advanceForm.reference} onChange={(e) => setAdvanceForm({ ...advanceForm, reference: e.target.value })} />
            <Input label="Notes" value={advanceForm.reason} onChange={(e) => setAdvanceForm({ ...advanceForm, reason: e.target.value })} required />
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setAdvanceTarget(null)}>{t.common.cancel}</Button>
              <Button type="submit">Save Advance Deposit</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(editTarget)} title={editTarget ? `Edit Customer — ${editTarget.name}` : ''} onClose={() => setEditTarget(null)} maxWidth="max-w-md">
        {editTarget && (
          <form onSubmit={(e) => void submitEdit(e)} className="space-y-3">
            <Input label="Name" value={editForm.name} onChange={(e) => setEditForm({ ...editForm, name: e.target.value })} required />
            <Input label="Credit Limit ₹" type="number" value={editForm.creditLimitInr} onChange={(e) => setEditForm({ ...editForm, creditLimitInr: e.target.value })} />
            <Select label="Tier" value={editForm.tier} onChange={(e) => setEditForm({ ...editForm, tier: e.target.value })}>
              <option value="regular">Regular</option>
              <option value="silver">Silver</option>
              <option value="gold">Gold</option>
              <option value="wholesale">Wholesale</option>
            </Select>
            <Select label="Status" value={editForm.status} onChange={(e) => setEditForm({ ...editForm, status: e.target.value as 'active' | 'blocked' })}>
              <option value="active">Active</option>
              <option value="blocked">Blocked (prevent credit sales)</option>
            </Select>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>{t.common.cancel}</Button>
              <Button type="submit">{t.common.save}</Button>
            </div>
          </form>
        )}
      </Modal>

      <Modal open={Boolean(statement)} title={statement ? `Khata Statement — ${statement.customer.name}` : ''} onClose={() => setStatement(null)} maxWidth="max-w-3xl">
        {statement && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <span>Mobile: <strong>{statement.customer.mobile}</strong></span>
              <span>Credit Limit: <strong>{inr(statement.customer.credit_limit_paise)}</strong></span>
              <span>
                {Number(statement.customer.outstanding_paise) < 0 ? (
                  <strong className="text-emerald-700">{formatBal(statement.customer.outstanding_paise)}</strong>
                ) : (
                  <>Due: <strong className="text-rose-700">{inr(statement.customer.outstanding_paise)}</strong></>
                )}
              </span>
              <span>Loyalty Points: <strong>{statement.customer.loyalty_points}</strong></span>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-slate-500">Credit Ledger Transactions</h4>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Type</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Balance</th><th className="px-3 py-2">Reason</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {statement.creditTransactions.map((tx) => (
                    <tr key={tx.ctx_id}>
                      <td className="px-3 py-2 text-slate-500">{new Date(tx.created_at).toLocaleString()}</td>
                      <td className="px-3 py-2"><Badge tone={tx.tx_type === 'payment' ? 'green' : 'rose'}>{tx.tx_type}</Badge></td>
                      <td className="px-3 py-2 font-semibold">{Number(tx.amount_paise) > 0 ? `+${inr(tx.amount_paise)}` : inr(tx.amount_paise)}</td>
                      <td className="px-3 py-2">{formatBal(tx.balance_after_paise)}</td>
                      <td className="px-3 py-2">{tx.reason}</td>
                    </tr>
                  ))}
                  {statement.creditTransactions.length === 0 && <tr><td colSpan={5} className="px-3 py-3 text-center text-slate-500">No credit history yet.</td></tr>}
                </tbody>
              </table>
            </div>
            <div>
              <h4 className="mb-2 text-xs font-bold uppercase text-slate-500">Recent Invoices</h4>
              <div className="flex flex-wrap gap-2">
                {statement.invoices.map((inv) => (
                  <Badge key={inv.sale_id} tone={Number(inv.due_paise) > 0 ? 'rose' : 'slate'}>
                    {inv.invoice_number} · {inr(inv.grand_total_paise)} {Number(inv.due_paise) > 0 ? `(Due ${inr(inv.due_paise)})` : ''}
                  </Badge>
                ))}
                {statement.invoices.length === 0 && <span className="text-xs text-slate-500">No invoices yet.</span>}
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
