import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Select } from '../components/ui';

interface Balance { balance_id: string; product_id: string; on_hand_bps: number; reserved_bps: number; avg_cost_paise: number; }
interface Ledger { ledger_id: string; product_id: string; movement_type: string; qty_delta_bps: number; balance_after_bps: number; reason: string; }
interface Batch { batch_id: string; product_id: string; batch_number: string; expiry_date?: string; remaining_bps: number; status: string; }
interface Product { product_id: string; name: string; sku: string; }

export const InventoryPage: React.FC = () => {
  const { t } = useI18n();
  const [balances, setBalances] = useState<Balance[]>([]);
  const [ledger, setLedger] = useState<Ledger[]>([]);
  const [batches, setBatches] = useState<Batch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [form, setForm] = useState({ productId: '', movementType: 'opening', qty: '10', unitCostInr: '0', batchNumber: '', expiryDate: '', reason: 'Opening stock' });
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [b, l, bt, p] = await Promise.all([
        apiRequest<Balance[]>('/inventory/balances'),
        apiRequest<Ledger[]>('/inventory/ledger'),
        apiRequest<Batch[]>('/inventory/batches'),
        apiRequest<Product[]>('/products'),
      ]);
      setBalances(b.data);
      setLedger(l.data);
      setBatches(bt.data);
      setProducts(p.data);
      setForm((prev) => ({ ...prev, productId: prev.productId || p.data[0]?.product_id || '' }));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load inventory');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function applyMovement(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    const rawDelta = Math.round(Number(form.qty) * 1000);
    const qtyDeltaBps = form.movementType === 'wastage' ? -Math.abs(rawDelta) : rawDelta;
    try {
      await apiRequest('/inventory/adjustments', {
        method: 'POST',
        body: {
          productId: form.productId,
          movementType: form.movementType,
          qtyDeltaBps,
          unitCostPaise: Math.round(Number(form.unitCostInr || 0) * 100),
          batchNumber: form.batchNumber || undefined,
          expiryDate: form.expiryDate || undefined,
          reason: form.reason,
        },
      });
      setForm((prev) => ({ ...prev, batchNumber: '', expiryDate: '' }));
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Stock adjustment failed');
    }
  }

  const prodLabel = (productId: string) => {
    const p = products.find((x) => x.product_id === productId);
    return p ? `${p.name} (${p.sku})` : productId;
  };

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.inventory.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}

      <Card className="p-5">
        <h2 className="mb-3 text-sm font-semibold">{t.inventory.adjustTitle}</h2>
        <form onSubmit={(e) => void applyMovement(e)} className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <Select label={t.inventory.product} value={form.productId} onChange={(e) => setForm({ ...form, productId: e.target.value })}>
            {products.map((p) => <option key={p.product_id} value={p.product_id}>{p.name} ({p.sku})</option>)}
          </Select>
          <Select label={t.inventory.type} value={form.movementType} onChange={(e) => setForm({ ...form, movementType: e.target.value })}>
            <option value="opening">{t.inventory.opening}</option>
            <option value="adjustment">{t.inventory.adjustment}</option>
            <option value="wastage">{t.inventory.wastage}</option>
          </Select>
          <Input label={t.inventory.qty} type="number" step="0.001" value={form.qty} onChange={(e) => setForm({ ...form, qty: e.target.value })} required />
          <Input label={t.inventory.unitCost} type="number" step="0.01" value={form.unitCostInr} onChange={(e) => setForm({ ...form, unitCostInr: e.target.value })} />
          <Input label={t.inventory.batchNo} value={form.batchNumber} onChange={(e) => setForm({ ...form, batchNumber: e.target.value })} />
          <Input label={t.inventory.expiryDate} type="date" value={form.expiryDate} onChange={(e) => setForm({ ...form, expiryDate: e.target.value })} />
          <Input label={t.inventory.reason} value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} required />
          <div className="self-end"><Button type="submit" disabled={!form.productId}>{t.inventory.applyBtn}</Button></div>
        </form>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{t.inventory.balances}</div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr><th className="px-4 py-2">{t.inventory.colProduct}</th><th className="px-4 py-2">{t.inventory.colOnHand}</th><th className="px-4 py-2">{t.inventory.colReserved}</th><th className="px-4 py-2">{t.inventory.colAvgCost}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {balances.map((b) => (
                <tr key={b.balance_id}>
                  <td className="px-4 py-2 font-medium text-slate-900">{prodLabel(b.product_id)}</td>
                  <td className="px-4 py-2">{(Number(b.on_hand_bps) / 1000).toFixed(3)}</td>
                  <td className="px-4 py-2">{(Number(b.reserved_bps) / 1000).toFixed(3)}</td>
                  <td className="px-4 py-2">₹{(Number(b.avg_cost_paise) / 100).toFixed(2)}</td>
                </tr>
              ))}
              {balances.length === 0 && <tr><td colSpan={4} className="px-4 py-5 text-center text-slate-500">{t.inventory.empty}</td></tr>}
            </tbody>
          </table>
        </Card>

        <Card className="overflow-x-auto">
          <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{t.inventory.batches}</div>
          <table className="w-full text-left text-sm">
            <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
              <tr><th className="px-4 py-2">{t.inventory.batchNo}</th><th className="px-4 py-2">{t.inventory.expiryDate}</th><th className="px-4 py-2">{t.inventory.colOnHand}</th><th className="px-4 py-2">{t.common.status}</th></tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {batches.map((bt) => (
                <tr key={bt.batch_id}>
                  <td className="px-4 py-2 font-mono text-xs">{bt.batch_number}</td>
                  <td className="px-4 py-2 text-xs">{bt.expiry_date || '—'}</td>
                  <td className="px-4 py-2">{(Number(bt.remaining_bps) / 1000).toFixed(3)}</td>
                  <td className="px-4 py-2"><Badge tone={bt.status === 'active' ? 'green' : 'slate'}>{bt.status}</Badge></td>
                </tr>
              ))}
              {batches.length === 0 && <tr><td colSpan={4} className="px-4 py-5 text-center text-slate-500">{t.common.noData}</td></tr>}
            </tbody>
          </table>
        </Card>
      </div>

      <Card className="overflow-x-auto">
        <div className="border-b border-slate-200 px-4 py-3 text-sm font-semibold">{t.inventory.ledger}</div>
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
            <tr><th className="px-4 py-2">{t.inventory.colType}</th><th className="px-4 py-2">{t.inventory.colProduct}</th><th className="px-4 py-2">{t.inventory.colDelta}</th><th className="px-4 py-2">{t.inventory.colAfter}</th><th className="px-4 py-2">{t.inventory.colReason}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {ledger.map((l) => (
              <tr key={l.ledger_id}>
                <td className="px-4 py-2"><Badge tone="indigo">{l.movement_type}</Badge></td>
                <td className="px-4 py-2 font-medium text-slate-900">{prodLabel(l.product_id)}</td>
                <td className="px-4 py-2 font-mono">{(Number(l.qty_delta_bps) / 1000).toFixed(3)}</td>
                <td className="px-4 py-2 font-mono">{(Number(l.balance_after_bps) / 1000).toFixed(3)}</td>
                <td className="px-4 py-2 text-xs text-slate-600">{l.reason}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
};
