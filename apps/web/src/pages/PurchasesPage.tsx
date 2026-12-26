import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Modal, Select } from '../components/ui';

interface Supplier { supplier_id: string; supplier_code: string; name: string; mobile: string; payment_terms_days?: number; credit_limit_paise?: number; outstanding_paise: number; }
interface PO { po_id: string; po_number: string; supplier_id: string; items_json: string; total_paise: number; status: string; }
interface Bill { bill_id: string; supplier_id: string; supplier_invoice_number: string; total_paise: number; paid_paise: number; match_status: string; status: string; }
interface Product { product_id: string; name: string; purchase_price_paise: number; }
interface SmartRec { count: number; totalEstimatedCashPaise: number; recommendations: Array<{ productId: string; name: string; onHandQty: number; reorderLevel: number; recommendedQty: number; estimatedCostPaise: number }>; }
interface SupplierStatement {
  supplier: Supplier;
  bills: Bill[];
  payments: Array<{ spay_id: string; bill_id: string; amount_paise: number; method: string; reference?: string; created_at: string }>;
}

const inr = (p: number) => `₹${(Number(p || 0) / 100).toFixed(2)}`;

export const PurchasesPage: React.FC = () => {
  const { t } = useI18n();
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [orders, setOrders] = useState<PO[]>([]);
  const [bills, setBills] = useState<Bill[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [smartRec, setSmartRec] = useState<SmartRec | null>(null);
  const [supStmt, setSupStmt] = useState<SupplierStatement | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [form, setForm] = useState({ supplierCode: '', name: '', mobile: '', paymentTermsDays: '30', creditLimitInr: '50000' });
  const [poForm, setPoForm] = useState({ supplierId: '', productId: '', qty: '10', unitCostInr: '40' });

  const load = useCallback(async () => {
    try {
      const [sRes, oRes, bRes, pRes, rRes] = await Promise.all([
        apiRequest<Supplier[]>('/purchases/suppliers'),
        apiRequest<PO[]>('/purchases/orders'),
        apiRequest<Bill[]>('/purchases/bills'),
        apiRequest<Product[]>('/products?limit=200'),
        apiRequest<SmartRec>('/ai/smart-purchase').catch(() => ({ data: null })),
      ]);
      setSuppliers(sRes.data);
      setOrders(oRes.data);
      setBills(bRes.data);
      setProducts(pRes.data);
      setSmartRec(rRes.data);
      setPoForm((prev) => ({
        ...prev,
        supplierId: prev.supplierId || sRes.data[0]?.supplier_id || '',
        productId: prev.productId || pRes.data[0]?.product_id || '',
      }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load purchases');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function addSupplier(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/purchases/suppliers', {
        method: 'POST',
        body: {
          supplierCode: form.supplierCode,
          name: form.name,
          mobile: form.mobile,
          paymentTermsDays: Number(form.paymentTermsDays || 30),
          creditLimitPaise: Math.round(Number(form.creditLimitInr || 0) * 100),
        },
      });
      setForm({ supplierCode: '', name: '', mobile: '', paymentTermsDays: '30', creditLimitInr: '50000' });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to add supplier');
    }
  }

  async function createPo(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      await apiRequest('/purchases/orders', {
        method: 'POST',
        body: {
          supplierId: poForm.supplierId,
          items: [{ productId: poForm.productId, qtyBps: Math.round(Number(poForm.qty) * 1000), unitCostPaise: Math.round(Number(poForm.unitCostInr) * 100) }],
        },
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create PO');
    }
  }

  async function approvePo(poId: string) {
    setError(null);
    try {
      await apiRequest(`/purchases/orders/${poId}/approve`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to approve PO');
    }
  }

  async function receiveGrn(po: PO) {
    setError(null);
    try {
      const items = JSON.parse(po.items_json) as Array<{ productId: string; qtyBps: number; unitCostPaise: number }>;
      const res = await apiRequest<{ grn_id: string }>('/purchases/goods-receipts', {
        method: 'POST',
        body: {
          poId: po.po_id,
          items: items.map((it) => ({
            productId: it.productId,
            receivedBps: it.qtyBps,
            unitCostPaise: it.unitCostPaise,
            batchNumber: `LOT-${Date.now().toString(36).toUpperCase()}`,
          })),
        },
      });
      setInfo(`GRN ${res.data.grn_id} received — stock ledger & FEFO batch updated.`);
      await apiRequest('/purchases/bills', {
        method: 'POST',
        body: {
          supplierId: po.supplier_id,
          poId: po.po_id,
          grnId: res.data.grn_id,
          supplierInvoiceNumber: `SUPINV-${po.po_number}`,
          invoiceDate: new Date().toISOString().slice(0, 10),
          taxablePaise: Number(po.total_paise),
          taxPaise: 0,
        },
      });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to receive GRN');
    }
  }

  async function payBill(bill: Bill) {
    const remaining = Number(bill.total_paise) - Number(bill.paid_paise);
    if (remaining <= 0) return;
    const raw = window.prompt(`Pay supplier bill ${bill.supplier_invoice_number} (Remaining ${inr(remaining)}):`, String(remaining / 100));
    if (!raw) return;
    const amt = Math.round(Number(raw) * 100);
    if (!Number.isFinite(amt) || amt <= 0) return;
    setError(null);
    try {
      await apiRequest(`/purchases/bills/${bill.bill_id}/pay`, {
        method: 'POST',
        body: { amountPaise: amt, method: 'bank_transfer', reference: `PAY-${bill.supplier_invoice_number}` },
      });
      setInfo(`Paid ${inr(amt)} for ${bill.supplier_invoice_number}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Payment failed');
    }
  }

  async function openSupStatement(s: Supplier) {
    setError(null);
    try {
      const res = await apiRequest<SupplierStatement>(`/purchases/suppliers/${s.supplier_id}/statement`);
      setSupStmt(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load supplier ledger');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.purchases.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      {smartRec && smartRec.count > 0 && (
        <Card className="border-amber-200 bg-amber-50 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="text-sm font-semibold text-amber-900">
              Smart Purchase Assistant — {smartRec.count} item(s) below reorder level
            </div>
            <Badge tone="amber">Est. Cash Needed: {inr(smartRec.totalEstimatedCashPaise)}</Badge>
          </div>
          <div className="mt-2 flex flex-wrap gap-2">
            {smartRec.recommendations.slice(0, 6).map((r) => (
              <Badge key={r.productId} tone="slate">{r.name}: buy {r.recommendedQty} ({inr(r.estimatedCostPaise)})</Badge>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">{t.purchases.addSupplier}</h2>
          <form onSubmit={(e) => void addSupplier(e)} className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Input label={t.purchases.code} value={form.supplierCode} onChange={(e) => setForm({ ...form, supplierCode: e.target.value.toUpperCase() })} placeholder="SUP01" required />
            <Input label={t.purchases.supplierName} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
            <Input label={t.purchases.mobile} value={form.mobile} onChange={(e) => setForm({ ...form, mobile: e.target.value })} required />
            <Input label="Credit Limit ₹" type="number" value={form.creditLimitInr} onChange={(e) => setForm({ ...form, creditLimitInr: e.target.value })} />
            <Input label="Payment Terms (days)" type="number" value={form.paymentTermsDays} onChange={(e) => setForm({ ...form, paymentTermsDays: e.target.value })} />
            <div className="self-end"><Button type="submit">{t.purchases.saveSupplier}</Button></div>
          </form>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">{t.purchases.createPo}</h2>
          <form onSubmit={(e) => void createPo(e)} className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <Select label={t.purchases.supplier} value={poForm.supplierId} onChange={(e) => setPoForm({ ...poForm, supplierId: e.target.value })}>
              {suppliers.map((s) => <option key={s.supplier_id} value={s.supplier_id}>{s.name}</option>)}
            </Select>
            <Select label={t.purchases.product} value={poForm.productId} onChange={(e) => setPoForm({ ...poForm, productId: e.target.value })}>
              {products.map((p) => <option key={p.product_id} value={p.product_id}>{p.name}</option>)}
            </Select>
            <Input label={t.purchases.qty} type="number" value={poForm.qty} onChange={(e) => setPoForm({ ...poForm, qty: e.target.value })} required />
            <Input label={t.purchases.unitCost} type="number" step="0.01" value={poForm.unitCostInr} onChange={(e) => setPoForm({ ...poForm, unitCostInr: e.target.value })} required />
            <div className="md:col-span-2"><Button type="submit" disabled={!poForm.supplierId || !poForm.productId}>{t.purchases.createPoBtn}</Button></div>
          </form>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{t.purchases.suppliers}</div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-4 py-2">{t.purchases.code}</th><th className="px-4 py-2">{t.purchases.supplierName}</th><th className="px-4 py-2">{t.purchases.payable}</th><th className="px-4 py-2">{t.common.actions}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {suppliers.map((s) => (
                <tr key={s.supplier_id}>
                  <td className="px-4 py-2 font-mono text-xs">{s.supplier_code}</td>
                  <td className="px-4 py-2">
                    <div className="font-medium">{s.name}</div>
                    <div className="text-[11px] text-slate-400">Net {s.payment_terms_days ?? 30}d · Limit {inr(s.credit_limit_paise ?? 0)}</div>
                  </td>
                  <td className="px-4 py-2 font-semibold text-amber-700">{inr(s.outstanding_paise)}</td>
                  <td className="px-4 py-2">
                    <Button variant="secondary" onClick={() => void openSupStatement(s)} className="px-2 py-1 text-xs">
                      <BookOpen className="h-3.5 w-3.5" /> Ledger
                    </Button>
                  </td>
                </tr>
              ))}
              {suppliers.length === 0 && <tr><td colSpan={4} className="px-4 py-4 text-center text-slate-500">{t.purchases.emptySuppliers}</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card className="overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{t.purchases.orders}</div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-4 py-2">PO #</th><th className="px-4 py-2">₹</th><th className="px-4 py-2">{t.common.status}</th><th className="px-4 py-2">{t.common.actions}</th></tr></thead>
            <tbody className="divide-y divide-slate-100">
              {orders.map((o) => (
                <tr key={o.po_id}>
                  <td className="px-4 py-2 font-mono text-xs">{o.po_number}</td>
                  <td className="px-4 py-2">{inr(o.total_paise)}</td>
                  <td className="px-4 py-2"><Badge tone={o.status === 'received' ? 'green' : 'indigo'}>{o.status}</Badge></td>
                  <td className="px-4 py-2">
                    {o.status === 'draft' && <Button variant="secondary" onClick={() => void approvePo(o.po_id)}>{t.purchases.approve}</Button>}
                    {o.status === 'approved' && <Button onClick={() => void receiveGrn(o)}>{t.purchases.receiveGrn}</Button>}
                  </td>
                </tr>
              ))}
              {orders.length === 0 && <tr><td colSpan={4} className="px-4 py-4 text-center text-slate-500">{t.purchases.emptyOrders}</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>

      <Card className="overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{t.purchases.bills}</div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs text-slate-600"><tr><th className="px-4 py-2">{t.purchases.colInvoice}</th><th className="px-4 py-2">{t.purchases.colMatch}</th><th className="px-4 py-2">{t.purchases.colTotalPaid}</th><th className="px-4 py-2">{t.common.status}</th><th className="px-4 py-2">{t.common.actions}</th></tr></thead>
          <tbody className="divide-y divide-slate-100">
            {bills.map((b) => (
              <tr key={b.bill_id}>
                <td className="px-4 py-2 font-mono text-xs">{b.supplier_invoice_number}</td>
                <td className="px-4 py-2"><Badge tone={b.match_status === 'three_way_matched' ? 'green' : 'amber'}>{b.match_status}</Badge></td>
                <td className="px-4 py-2">{inr(b.total_paise)} / {inr(b.paid_paise)}</td>
                <td className="px-4 py-2"><Badge tone={b.status === 'paid' ? 'green' : 'slate'}>{b.status}</Badge></td>
                <td className="px-4 py-2">
                  {b.status !== 'paid' && <Button onClick={() => void payBill(b)}>{t.purchases.pay}</Button>}
                </td>
              </tr>
            ))}
            {bills.length === 0 && <tr><td colSpan={5} className="px-4 py-4 text-center text-slate-500">{t.common.noData}</td></tr>}
          </tbody>
        </table>
      </Card>

      <Modal open={Boolean(supStmt)} title={supStmt ? `Supplier Statement — ${supStmt.supplier.name}` : ''} onClose={() => setSupStmt(null)} maxWidth="max-w-2xl">
        {supStmt && (
          <div className="space-y-4">
            <div className="flex flex-wrap gap-3 rounded-lg bg-slate-50 p-3 text-xs">
              <span>Payable: <strong className="text-amber-700">{inr(supStmt.supplier.outstanding_paise)}</strong></span>
              <span>Credit Limit: <strong>{inr(supStmt.supplier.credit_limit_paise ?? 0)}</strong></span>
              <span>Terms: <strong>Net {supStmt.supplier.payment_terms_days ?? 30} days</strong></span>
            </div>
            <div>
              <h4 className="mb-1 text-xs font-bold uppercase text-slate-500">Payment History</h4>
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50"><tr><th className="px-3 py-2">Date</th><th className="px-3 py-2">Method</th><th className="px-3 py-2">Amount</th><th className="px-3 py-2">Ref</th></tr></thead>
                <tbody className="divide-y divide-slate-100">
                  {supStmt.payments.map((p) => (
                    <tr key={p.spay_id}>
                      <td className="px-3 py-2">{new Date(p.created_at).toLocaleString()}</td>
                      <td className="px-3 py-2">{p.method.toUpperCase()}</td>
                      <td className="px-3 py-2 font-semibold">{inr(p.amount_paise)}</td>
                      <td className="px-3 py-2 font-mono">{p.reference}</td>
                    </tr>
                  ))}
                  {supStmt.payments.length === 0 && <tr><td colSpan={4} className="px-3 py-3 text-center text-slate-500">No supplier payments yet.</td></tr>}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
