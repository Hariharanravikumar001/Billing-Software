import React, { useCallback, useEffect, useState } from 'react';
import { Printer, RotateCcw, Eye } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { useAuth } from '../contexts/AuthContext';
import { Alert, Badge, Button, Card, Input, Modal, Select } from '../components/ui';

interface SaleRow {
  sale_id: string;
  invoice_number: string;
  customer_id?: string;
  receipt_language: string;
  grand_total_paise: number;
  paid_paise: number;
  due_paise: number;
  total_tax_paise: number;
  cgst_paise: number;
  sgst_paise: number;
  igst_paise: number;
  channel: string;
  status: string;
  created_at: string;
}

interface SaleDetail {
  sale: SaleRow;
  items: Array<{ product_id: string; product_name: string; quantity_bps: number; unit: string; unit_price_paise: number; line_total_paise: number; cgst_paise: number; sgst_paise: number }>;
  payments: Array<{ payment_id: string; method: string; amount_paise: number; reference?: string }>;
  returns: Array<{ return_id: string; credit_note_number: string; refund_total_paise: number; refund_method: string; reason: string; created_at: string }>;
}

const inr = (p: number) => `₹${(Number(p || 0) / 100).toFixed(2)}`;

export const SalesPage: React.FC = () => {
  const { t, lang } = useI18n();
  const { hasPermission } = useAuth();
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [filter, setFilter] = useState('');
  const [detail, setDetail] = useState<SaleDetail | null>(null);
  const [returnTarget, setReturnTarget] = useState<SaleDetail | null>(null);
  const [returnMethod, setReturnMethod] = useState<'cash' | 'upi' | 'card' | 'store_credit'>('cash');
  const [returnReason, setReturnReason] = useState('Customer returned item');
  const [returnQtyMap, setReturnQtyMap] = useState<Record<string, string>>({});
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<SaleRow[]>('/pos/sales?limit=100');
      setSales(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load sales');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function openInvoice(saleId: string, forReturn = false) {
    setError(null);
    try {
      const res = await apiRequest<SaleDetail>(`/pos/sales/${saleId}`);
      if (forReturn) {
        setReturnTarget(res.data);
        const init: Record<string, string> = {};
        for (const it of res.data.items) {
          init[it.product_id] = String(Number(it.quantity_bps) / 1000);
        }
        setReturnQtyMap(init);
      } else {
        setDetail(res.data);
      }
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load invoice');
    }
  }

  async function submitReturn(e: React.FormEvent) {
    e.preventDefault();
    if (!returnTarget) return;
    setError(null);
    const items = returnTarget.items
      .map((it) => ({ productId: it.product_id, quantityBps: Math.round(Number(returnQtyMap[it.product_id] || 0) * 1000) }))
      .filter((it) => it.quantityBps > 0);
    if (items.length === 0) {
      setError('Enter return quantity for at least one item');
      return;
    }
    try {
      const res = await apiRequest<{ credit_note_number: string; refund_total_paise: number }>('/pos/returns', {
        method: 'POST',
        body: { saleId: returnTarget.sale.sale_id, refundMethod: returnMethod, reason: returnReason, items },
      });
      setInfo(`${lang === 'ta' ? 'கிரெடிட் நோட் உருவாக்கப்பட்டது' : 'Credit Note issued'}: ${res.data.credit_note_number} · ${inr(res.data.refund_total_paise)}`);
      setReturnTarget(null);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Return failed');
    }
  }

  const visible = sales.filter((s) => {
    const q = filter.trim().toLowerCase();
    if (!q) return true;
    return s.invoice_number.toLowerCase().includes(q) || s.status.toLowerCase().includes(q) || (s.customer_id ?? '').toLowerCase().includes(q);
  });

  const totalSales = sales.reduce((a, s) => a + Number(s.grand_total_paise), 0);
  const totalDue = sales.reduce((a, s) => a + Number(s.due_paise), 0);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">{lang === 'ta' ? 'விற்பனை பில்கள் & திரும்பப்பெறல்' : 'Sales Invoices & Returns'}</h1>
        <Input
          placeholder={lang === 'ta' ? 'பில் எண் / நிலை தேடு...' : 'Search invoice # or status...'}
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="w-64"
        />
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <Card className="p-4">
          <div className="text-xs text-slate-500">{lang === 'ta' ? 'மொத்த பில்கள்' : 'Total Invoices'}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{sales.length}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500">{lang === 'ta' ? 'மொத்த விற்பனை' : 'Gross Invoiced'}</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">{inr(totalSales)}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-slate-500">{lang === 'ta' ? 'கடன் பாக்கி (பில்கள்)' : 'Credit Due on Bills'}</div>
          <div className="mt-1 text-2xl font-bold text-rose-700">{inr(totalDue)}</div>
        </Card>
      </div>

      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">{lang === 'ta' ? 'பில் எண்' : 'Invoice #'}</th>
              <th className="px-4 py-3">{lang === 'ta' ? 'தேதி' : 'Date'}</th>
              <th className="px-4 py-3">{lang === 'ta' ? 'மொத்தம்' : 'Total'}</th>
              <th className="px-4 py-3">{lang === 'ta' ? 'செலுத்தியது' : 'Paid'}</th>
              <th className="px-4 py-3">{lang === 'ta' ? 'பாக்கி' : 'Due'}</th>
              <th className="px-4 py-3">{t.common.status}</th>
              <th className="px-4 py-3">{t.common.actions}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {visible.map((s) => (
              <tr key={s.sale_id}>
                <td className="whitespace-nowrap px-4 py-3 font-mono text-xs font-semibold text-slate-900">{s.invoice_number}</td>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(s.created_at).toLocaleString()}</td>
                <td className="px-4 py-3 font-medium">{inr(s.grand_total_paise)}</td>
                <td className="px-4 py-3 text-emerald-700">{inr(s.paid_paise)}</td>
                <td className="px-4 py-3 font-medium text-rose-700">{inr(s.due_paise)}</td>
                <td className="px-4 py-3">
                  <Badge tone={s.status === 'returned' ? 'amber' : Number(s.due_paise) > 0 ? 'rose' : 'green'}>
                    {s.status}
                  </Badge>
                </td>
                <td className="flex gap-2 px-4 py-3">
                  <Button variant="secondary" onClick={() => void openInvoice(s.sale_id, false)}>
                    <Eye className="h-3.5 w-3.5" /> {lang === 'ta' ? 'ரசீது' : 'View'}
                  </Button>
                  {hasPermission('pos.refund') && s.status !== 'returned' && (
                    <Button variant="secondary" onClick={() => void openInvoice(s.sale_id, true)}>
                      <RotateCcw className="h-3.5 w-3.5" /> {lang === 'ta' ? 'திரும்பப்பெறு' : 'Return'}
                    </Button>
                  )}
                </td>
              </tr>
            ))}
            {visible.length === 0 && (
              <tr><td colSpan={7} className="px-4 py-6 text-center text-slate-500">{t.common.noData}</td></tr>
            )}
          </tbody>
        </table>
      </Card>

      <Modal open={Boolean(detail)} title={detail ? `Invoice ${detail.sale.invoice_number}` : ''} onClose={() => setDetail(null)}>
        {detail && (
          <div className="space-y-4">
            <div className="flex flex-wrap justify-between gap-2 text-xs text-slate-600">
              <span>Date: {new Date(detail.sale.created_at).toLocaleString()}</span>
              <span>Status: <strong>{detail.sale.status}</strong></span>
              <span>Language: {detail.sale.receipt_language.toUpperCase()}</span>
            </div>
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs text-slate-600">
                <tr><th className="px-3 py-2">Item</th><th className="px-3 py-2">Qty</th><th className="px-3 py-2">Rate</th><th className="px-3 py-2 text-right">Total</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {detail.items.map((it, idx) => (
                  <tr key={idx}>
                    <td className="px-3 py-2 font-medium">{it.product_name}</td>
                    <td className="px-3 py-2">{Number(it.quantity_bps) / 1000} {it.unit}</td>
                    <td className="px-3 py-2">{inr(it.unit_price_paise)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{inr(it.line_total_paise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="space-y-1 rounded-lg bg-slate-50 p-3 text-xs">
              <div className="flex justify-between"><span>CGST</span><span>{inr(detail.sale.cgst_paise)}</span></div>
              <div className="flex justify-between"><span>SGST</span><span>{inr(detail.sale.sgst_paise)}</span></div>
              <div className="flex justify-between border-t border-slate-200 pt-1 text-sm font-bold"><span>Grand Total</span><span>{inr(detail.sale.grand_total_paise)}</span></div>
            </div>
            <div>
              <div className="mb-1 text-xs font-semibold text-slate-700">Payment Breakdown</div>
              <div className="flex flex-wrap gap-2">
                {detail.payments.map((p) => (
                  <Badge key={p.payment_id} tone={p.method === 'credit' ? 'rose' : 'green'}>
                    {p.method.toUpperCase()}: {inr(p.amount_paise)}
                  </Badge>
                ))}
              </div>
            </div>
            {detail.returns.length > 0 && (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs">
                <div className="font-semibold text-amber-900">Returns / Credit Notes</div>
                {detail.returns.map((r) => (
                  <div key={r.return_id} className="mt-1 flex justify-between">
                    <span>{r.credit_note_number} ({r.refund_method}) — {r.reason}</span>
                    <strong>{inr(r.refund_total_paise)}</strong>
                  </div>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => window.print()}>
                <Printer className="h-3.5 w-3.5" /> {lang === 'ta' ? 'ரசீது அச்சிடு' : 'Print Receipt'}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={Boolean(returnTarget)} title={returnTarget ? `Return / Credit Note — ${returnTarget.sale.invoice_number}` : ''} onClose={() => setReturnTarget(null)}>
        {returnTarget && (
          <form onSubmit={(e) => void submitReturn(e)} className="space-y-4">
            <div className="space-y-2">
              {returnTarget.items.map((it) => (
                <div key={it.product_id} className="flex items-center justify-between gap-3 rounded-lg bg-slate-50 p-3">
                  <div>
                    <div className="text-sm font-medium">{it.product_name}</div>
                    <div className="text-xs text-slate-500">Sold: {Number(it.quantity_bps) / 1000} {it.unit} · {inr(it.line_total_paise)}</div>
                  </div>
                  <Input
                    label="Return Qty"
                    type="number"
                    step="0.001"
                    min="0"
                    max={Number(it.quantity_bps) / 1000}
                    value={returnQtyMap[it.product_id] ?? '0'}
                    onChange={(e) => setReturnQtyMap({ ...returnQtyMap, [it.product_id]: e.target.value })}
                    className="w-28"
                  />
                </div>
              ))}
            </div>
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <Select label="Refund Method" value={returnMethod} onChange={(e) => setReturnMethod(e.target.value as typeof returnMethod)}>
                <option value="cash">Cash</option>
                <option value="upi">UPI</option>
                <option value="card">Card</option>
                <option value="store_credit">Store Credit</option>
              </Select>
              <Input label="Reason" value={returnReason} onChange={(e) => setReturnReason(e.target.value)} required />
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => setReturnTarget(null)}>{t.common.cancel}</Button>
              <Button type="submit" variant="danger">Issue Credit Note & Restock</Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
};
