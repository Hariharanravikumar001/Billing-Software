import React, { useCallback, useEffect, useState } from 'react';
import { Banknote, Minus, Plus, Printer, Trash2, UserPlus } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Modal, ProductThumb, Select } from '../components/ui';

interface Product {
  product_id: string;
  name: string;
  display_name?: string;
  image_url?: string;
  sku: string;
  barcode?: string;
  selling_price_paise: number;
  unit: string;
}
interface Customer {
  customer_id: string;
  name: string;
  mobile: string;
  credit_limit_paise: number;
  outstanding_paise: number;
  due_paise?: number;
  advance_paise?: number;
}
interface Session { session_id: string; status: string; expected_cash_paise: number; total_sales_paise: number; bill_count: number; }
interface HeldBill { held_id: string; label: string; cart_json: string; }
interface ReceiptData {
  invoiceNumber: string;
  grandTotalPaise: number;
  language: string;
  issuedAt: string;
  walkInName?: string;
  walkInMobile?: string;
  cashReceivedPaise?: number;
  changeDuePaise?: number;
  dueAfterPaise?: number;
  advanceAfterPaise?: number;
  items: Array<{ name: string; qty: number; unit: string; totalPaise: number }>;
  cgstPaise: number;
  sgstPaise: number;
}

export const PosPage: React.FC = () => {
  const { t, lang } = useI18n();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [heldBills, setHeldBills] = useState<HeldBill[]>([]);
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Array<{ product: Product; qty: number }>>([]);
  const [customerId, setCustomerId] = useState('');
  const [walkInName, setWalkInName] = useState('');
  const [walkInMobile, setWalkInMobile] = useState('');
  const [cashReceivedInr, setCashReceivedInr] = useState('');
  const [isOnline, setIsOnline] = useState(() => (typeof navigator !== 'undefined' ? navigator.onLine : true));
  const [discountInr, setDiscountInr] = useState('0');
  const [openingCash, setOpeningCash] = useState('1000');
  const [closingCash, setClosingCash] = useState('');
  const [showCloseBox, setShowCloseBox] = useState(false);
  const [showCashMove, setShowCashMove] = useState(false);
  const [cashMoveForm, setCashMoveForm] = useState({ type: 'cash_in' as 'cash_in' | 'cash_out' | 'petty_cash', amountInr: '', reason: '' });
  const [showQuickCust, setShowQuickCust] = useState(false);
  const [quickCust, setQuickCust] = useState({ name: '', mobile: '', creditLimitInr: '5000' });
  const [method, setMethod] = useState<'cash' | 'upi' | 'card' | 'bank_transfer' | 'credit' | 'store_credit' | 'split'>('cash');
  const [payRef, setPayRef] = useState('');
  const [splitCash, setSplitCash] = useState('0');
  const [splitUpi, setSplitUpi] = useState('0');
  const [splitCard, setSplitCard] = useState('0');
  const [splitCredit, setSplitCredit] = useState('0');
  const [receiptLang, setReceiptLang] = useState<'en' | 'ta'>(lang);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeSession = sessions.find((s) => s.status === 'open') ?? null;
  const selectedCustomer = customers.find((c) => c.customer_id === customerId) ?? null;

  const load = useCallback(async () => {
    try {
      const [sRes, pRes, cRes, hRes] = await Promise.all([
        apiRequest<Session[]>('/pos/sessions'),
        apiRequest<Product[]>(`/products?lang=${lang}&limit=200`),
        apiRequest<Customer[]>('/customers').catch(() => ({ data: [] as Customer[] })),
        apiRequest<HeldBill[]>('/pos/held-bills').catch(() => ({ data: [] as HeldBill[] })),
      ]);
      setSessions(sRes.data);
      setProducts(pRes.data);
      setCustomers(cRes.data);
      setHeldBills(hRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load POS');
    }
  }, [lang]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const onUp = () => setIsOnline(true);
    const onDown = () => setIsOnline(false);
    window.addEventListener('online', onUp);
    window.addEventListener('offline', onDown);
    return () => {
      window.removeEventListener('online', onUp);
      window.removeEventListener('offline', onDown);
    };
  }, []);

  const subtotalPaise = cart.reduce((sum, line) => sum + Number(line.product.selling_price_paise) * line.qty, 0);
  const billDiscountPaise = Math.max(0, Math.round(Number(discountInr || 0) * 100));
  const grandTotalPaise = Math.max(0, subtotalPaise - billDiscountPaise);

  function addProductToCart(p: Product) {
    setCart((prev) => {
      const idx = prev.findIndex((i) => i.product.product_id === p.product_id);
      if (idx >= 0) return prev.map((it, i) => (i === idx ? { ...it, qty: it.qty + 1 } : it));
      return [...prev, { product: p, qty: 1 }];
    });
  }

  function handleBarcodeEnter(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return;
    const q = search.trim().toLowerCase();
    if (!q) return;
    const exact = products.find((p) => (p.barcode ?? '').toLowerCase() === q || p.sku.toLowerCase() === q);
    if (exact) {
      e.preventDefault();
      addProductToCart(exact);
      setSearch('');
    }
  }

  async function createQuickCustomer(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<Customer>('/customers', {
        method: 'POST',
        body: {
          name: quickCust.name,
          mobile: quickCust.mobile,
          creditLimitPaise: Math.round(Number(quickCust.creditLimitInr || 0) * 100),
        },
      });
      setCustomers((prev) => [...prev, res.data]);
      setCustomerId(res.data.customer_id);
      setShowQuickCust(false);
      setQuickCust({ name: '', mobile: '', creditLimitInr: '5000' });
      setInfoMsg(`Customer "${res.data.name}" added & selected.`);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Could not create customer');
    }
  }

  async function openShift() {
    setError(null);
    try {
      await apiRequest('/pos/sessions/open', { method: 'POST', body: { openingCashPaise: Math.round(Number(openingCash) * 100) } });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to open shift');
    }
  }

  async function recordCashMovement(e: React.FormEvent) {
    e.preventDefault();
    if (!activeSession) return;
    setError(null);
    try {
      await apiRequest(`/pos/sessions/${activeSession.session_id}/cash-movement`, {
        method: 'POST',
        body: {
          movementType: cashMoveForm.type,
          amountPaise: Math.round(Number(cashMoveForm.amountInr) * 100),
          reason: cashMoveForm.reason,
        },
      });
      setShowCashMove(false);
      setCashMoveForm({ type: 'cash_in', amountInr: '', reason: '' });
      setInfoMsg('Cash drawer movement recorded.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Cash movement failed');
    }
  }

  async function closeShift() {
    if (!activeSession) return;
    setError(null);
    try {
      const res = await apiRequest<{ zReport: { billCount: number; expectedCashPaise: number; closingCashPaise: number; cashDiffPaise: number } }>(
        `/pos/sessions/${activeSession.session_id}/close`,
        { method: 'POST', body: { closingCashPaise: Math.round(Number(closingCash || 0) * 100) } },
      );
      setShowCloseBox(false);
      setInfoMsg(
        `${t.pos.zReportTitle}: Bills=${res.data.zReport.billCount}, Expected ₹${(res.data.zReport.expectedCashPaise / 100).toFixed(2)}, Diff ₹${(res.data.zReport.cashDiffPaise / 100).toFixed(2)}`,
      );
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to close shift');
    }
  }

  async function showXReport() {
    if (!activeSession) return;
    try {
      const res = await apiRequest<{ billCount: number; totalSalesPaise: number; expectedCashPaise: number }>(
        `/pos/sessions/${activeSession.session_id}/x-report`,
      );
      setInfoMsg(
        `${t.pos.xReport}: Bills=${res.data.billCount}, Sales ₹${(res.data.totalSalesPaise / 100).toFixed(2)}, Expected Cash ₹${(res.data.expectedCashPaise / 100).toFixed(2)}`,
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'X-Report failed');
    }
  }

  async function holdBill() {
    if (!activeSession || cart.length === 0) return;
    try {
      await apiRequest('/pos/held-bills', {
        method: 'POST',
        body: { sessionId: activeSession.session_id, label: `Cart ₹${(grandTotalPaise / 100).toFixed(2)}`, cart },
      });
      setCart([]);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Hold failed');
    }
  }

  async function resumeHeld(h: HeldBill) {
    try {
      const parsed = JSON.parse(h.cart_json) as Array<{ product: Product; qty: number }>;
      setCart(parsed);
      await apiRequest(`/pos/held-bills/${h.held_id}/status`, { method: 'POST', body: { status: 'resumed' } });
      await load();
    } catch {
      setError('Failed to resume held bill');
    }
  }

  async function discardHeld(h: HeldBill) {
    try {
      await apiRequest(`/pos/held-bills/${h.held_id}/status`, { method: 'POST', body: { status: 'discarded' } });
      setInfoMsg(`Discarded held bill: ${h.label}`);
      await load();
    } catch {
      setError('Failed to discard held bill');
    }
  }

  async function checkout() {
    if (!activeSession || cart.length === 0) return;
    setError(null);
    setInfoMsg(null);

    const payments =
      method === 'split'
        ? [
            ...(Number(splitCash) > 0 ? [{ method: 'cash', amountPaise: Math.round(Number(splitCash) * 100) }] : []),
            ...(Number(splitUpi) > 0 ? [{ method: 'upi', amountPaise: Math.round(Number(splitUpi) * 100), reference: payRef || undefined }] : []),
            ...(Number(splitCard) > 0 ? [{ method: 'card', amountPaise: Math.round(Number(splitCard) * 100), reference: payRef || undefined }] : []),
            ...(Number(splitCredit) > 0 ? [{ method: 'credit', amountPaise: Math.round(Number(splitCredit) * 100) }] : []),
          ]
        : [{ method, amountPaise: grandTotalPaise, reference: payRef || undefined }];

    const cashAdded = payments.filter((p) => p.method === 'cash').reduce((a, p) => a + p.amountPaise, 0);
    const creditAdded = payments.filter((p) => p.method === 'credit').reduce((a, p) => a + p.amountPaise, 0);
    const advanceUsed = payments.filter((p) => p.method === 'store_credit').reduce((a, p) => a + p.amountPaise, 0);
    const cashReceivedPaise = cashAdded > 0 && cashReceivedInr ? Math.round(Number(cashReceivedInr) * 100) : undefined;

    try {
      const res = await apiRequest<{ receipt: ReceiptData }>('/pos/checkout', {
        method: 'POST',
        idempotencyKey: `pos_${activeSession.session_id}_${Date.now()}`,
        body: {
          sessionId: activeSession.session_id,
          customerId: customerId || undefined,
          walkInName: !customerId && walkInName.trim() ? walkInName.trim() : undefined,
          walkInMobile: !customerId && walkInMobile.trim() ? walkInMobile.trim() : undefined,
          cashReceivedPaise,
          receiptLanguage: receiptLang,
          billDiscountPaise,
          allowNegativeStock: true,
          items: cart.map((c) => ({ productId: c.product.product_id, quantityBps: c.qty * 1000 })),
          payments,
        },
      });
      setReceipt(res.data.receipt);
      setCart([]);
      setWalkInName('');
      setWalkInMobile('');
      setCashReceivedInr('');
      setDiscountInr('0');
      setPayRef('');
      setSplitCash('0');
      setSplitUpi('0');
      setSplitCard('0');
      setSplitCredit('0');
      if ((creditAdded > 0 || advanceUsed > 0) && customerId) {
        setCustomers((prev) =>
          prev.map((c) =>
            c.customer_id === customerId
              ? { ...c, outstanding_paise: Number(c.outstanding_paise) + creditAdded + advanceUsed }
              : c,
          ),
        );
      }
      setSessions((prev) =>
        prev.map((s) =>
          s.session_id === activeSession.session_id
            ? {
                ...s,
                bill_count: Number(s.bill_count) + 1,
                expected_cash_paise: Number(s.expected_cash_paise) + cashAdded,
                total_sales_paise: Number(s.total_sales_paise) + grandTotalPaise,
              }
            : s,
        ),
      );
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Checkout failed');
    }
  }

  const visibleProducts = products.filter((p) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.name.toLowerCase().includes(q) ||
      (p.display_name ?? '').toLowerCase().includes(q) ||
      p.sku.toLowerCase().includes(q) ||
      (p.barcode ?? '').toLowerCase().includes(q)
    );
  });

  const custBalPaise = selectedCustomer ? Number(selectedCustomer.outstanding_paise) : 0;
  const custDuePaise = Math.max(0, custBalPaise);
  const custAdvancePaise = Math.max(0, -custBalPaise);
  const availCreditPaise = selectedCustomer && Number(selectedCustomer.credit_limit_paise) > 0
    ? Math.max(0, Number(selectedCustomer.credit_limit_paise) - custBalPaise)
    : null;
  const cashTenderPaise = cashReceivedInr ? Math.round(Number(cashReceivedInr) * 100) : grandTotalPaise;
  const changePreviewPaise = method === 'cash' ? Math.max(0, cashTenderPaise - grandTotalPaise) : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h1 className="text-xl font-bold text-slate-900">{t.pos.title}</h1>
          <Badge tone={isOnline ? 'green' : 'amber'}>{isOnline ? 'Online' : 'Offline Mode'}</Badge>
        </div>
        {activeSession ? (
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="green">
              {t.pos.shiftOpen} · {t.pos.bills}: {activeSession.bill_count} · {t.pos.expectedCash}: ₹{(Number(activeSession.expected_cash_paise) / 100).toFixed(2)}
            </Badge>
            <Button variant="secondary" onClick={() => setShowCashMove(true)}><Banknote className="h-3.5 w-3.5" /> Cash In/Out</Button>
            <Button variant="secondary" onClick={() => void showXReport()}>{t.pos.xReport}</Button>
            <Button variant="secondary" onClick={() => setShowCloseBox((v) => !v)}>{t.pos.closeShift}</Button>
          </div>
        ) : (
          <div className="flex items-end gap-2">
            <Input label={t.pos.openingFloat} type="number" value={openingCash} onChange={(e) => setOpeningCash(e.target.value)} className="w-32" />
            <Button onClick={() => void openShift()}>{t.pos.openShift}</Button>
          </div>
        )}
      </div>

      {showCloseBox && activeSession && (
        <Card className="flex flex-wrap items-end gap-3 p-4">
          <Input label={t.pos.closingCash} type="number" value={closingCash} onChange={(e) => setClosingCash(e.target.value)} className="w-48" />
          <Button variant="danger" onClick={() => void closeShift()}>{t.pos.confirmClose}</Button>
        </Card>
      )}

      {error && <Alert tone="error">{error}</Alert>}
      {infoMsg && <Alert tone="info">{infoMsg}</Alert>}
      {receipt && (
        <Card className="border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold text-emerald-900">
              {t.pos.billDone}: <strong>{receipt.invoiceNumber}</strong> · ₹{(receipt.grandTotalPaise / 100).toFixed(2)} ({receipt.language.toUpperCase()})
            </div>
            <Button variant="secondary" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> {t.pos.printReceipt}</Button>
          </div>
          <div className="mt-2 space-y-1 text-xs text-emerald-800">
            {(receipt.walkInName || receipt.walkInMobile) && (
              <div>Customer: <strong>{receipt.walkInName || 'Walk-in'}</strong> {receipt.walkInMobile ? `(${receipt.walkInMobile})` : ''}</div>
            )}
            {receipt.items.map((it, idx) => (
              <div key={idx} className="flex justify-between"><span>{it.name} ({it.qty}{it.unit})</span><span>₹{(it.totalPaise / 100).toFixed(2)}</span></div>
            ))}
            <div className="border-t border-emerald-200 pt-1 text-[11px]">CGST: ₹{(receipt.cgstPaise / 100).toFixed(2)} · SGST: ₹{(receipt.sgstPaise / 100).toFixed(2)}</div>
            {Boolean(receipt.changeDuePaise && receipt.changeDuePaise > 0) && (
              <div className="text-[11px] font-semibold">Cash Received: ₹{((receipt.cashReceivedPaise ?? 0) / 100).toFixed(2)} · Change Returned: ₹{((receipt.changeDuePaise ?? 0) / 100).toFixed(2)}</div>
            )}
            {receipt.advanceAfterPaise !== undefined && receipt.advanceAfterPaise > 0 && (
              <div className="text-[11px] font-semibold text-emerald-900">Remaining Advance Balance: ₹{(receipt.advanceAfterPaise / 100).toFixed(2)}</div>
            )}
            {receipt.dueAfterPaise !== undefined && receipt.dueAfterPaise > 0 && (
              <div className="text-[11px] font-semibold text-rose-700">Updated Due Balance: ₹{(receipt.dueAfterPaise / 100).toFixed(2)}</div>
            )}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card className="p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">{t.pos.quickPicker}</h2>
              <Input
                placeholder={t.pos.searchPlaceholder}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={handleBarcodeEnter}
                className="w-full sm:w-72"
              />
            </div>
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3">
              {visibleProducts.map((p) => (
                <button
                  key={p.product_id}
                  onClick={() => addProductToCart(p)}
                  className="flex items-center gap-3 rounded-lg border border-slate-200 p-2.5 text-left transition hover:border-indigo-400 hover:bg-indigo-50"
                >
                  <ProductThumb src={p.image_url} name={p.name} className="h-12 w-12" />
                  <div className="min-w-0 flex-1">
                    <div className="line-clamp-2 text-xs font-semibold leading-tight text-slate-900">{lang === 'ta' ? (p.display_name || p.name) : p.name}</div>
                    <div className="mt-0.5 text-xs font-semibold text-indigo-700">₹{(Number(p.selling_price_paise) / 100).toFixed(2)} / {p.unit}</div>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          {heldBills.length > 0 && (
            <Card className="p-4">
              <h3 className="mb-2 text-xs font-semibold text-slate-600">{t.pos.heldBills}</h3>
              <div className="flex flex-wrap gap-2">
                {heldBills.map((h) => (
                  <div key={h.held_id} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 p-1">
                    <Button variant="secondary" onClick={() => void resumeHeld(h)} className="px-2.5 py-1 text-xs">{t.pos.resume}: {h.label}</Button>
                    <Button variant="danger" onClick={() => void discardHeld(h)} aria-label={`Discard ${h.label}`} className="px-2 py-1 text-xs">
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>

        <Card className="p-4">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">{t.pos.activeCart}</h2>
            {cart.length > 0 && (
              <button type="button" onClick={() => setCart([])} className="text-xs font-medium text-rose-600 hover:underline">
                {lang === 'ta' ? 'கூடை காலி செய்' : 'Clear Cart'}
              </button>
            )}
          </div>
          <div className="space-y-2">
            {cart.map((line) => (
              <div key={line.product.product_id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-2 py-1.5 text-sm">
                <ProductThumb src={line.product.image_url} name={line.product.name} className="h-8 w-8" />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-semibold">{lang === 'ta' ? (line.product.display_name || line.product.name) : line.product.name}</div>
                  <div className="text-[11px] text-slate-500">₹{((Number(line.product.selling_price_paise) * line.qty) / 100).toFixed(2)}</div>
                </div>
                <div className="flex items-center gap-1">
                  <button type="button" aria-label={`Decrease ${line.product.name} quantity`} onClick={() => setCart((p) => p.map((i) => i.product.product_id === line.product.product_id ? { ...i, qty: Math.max(1, i.qty - 1) } : i))} className="rounded border bg-white p-1"><Minus className="h-3 w-3" /></button>
                  <span className="w-5 text-center text-xs font-semibold">{line.qty}</span>
                  <button type="button" aria-label={`Increase ${line.product.name} quantity`} onClick={() => setCart((p) => p.map((i) => i.product.product_id === line.product.product_id ? { ...i, qty: i.qty + 1 } : i))} className="rounded border bg-white p-1"><Plus className="h-3 w-3" /></button>
                  <button type="button" aria-label={`Remove ${line.product.name}`} onClick={() => setCart((p) => p.filter((i) => i.product.product_id !== line.product.product_id))} className="rounded border bg-white p-1 text-rose-600"><Trash2 className="h-3 w-3" /></button>
                </div>
              </div>
            ))}
            {cart.length === 0 && <p className="text-xs text-slate-500">{t.pos.emptyCart}</p>}
          </div>

          <div className="mt-4 space-y-3 border-t border-slate-200 pt-4">
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Select label={t.pos.customer} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
                  <option value="">{t.pos.walkIn}</option>
                  {customers.map((c) => {
                    const bal = Number(c.outstanding_paise);
                    const tag = bal < 0 ? `Advance ₹${(Math.abs(bal) / 100).toFixed(0)}` : `Due ₹${(bal / 100).toFixed(0)}`;
                    return (
                      <option key={c.customer_id} value={c.customer_id}>
                        {c.name} ({c.mobile}) — {tag}
                      </option>
                    );
                  })}
                </Select>
              </div>
              <Button type="button" variant="secondary" onClick={() => setShowQuickCust(true)} title="Quick Add Credit Customer" className="px-2.5">
                <UserPlus className="h-4 w-4" />
              </Button>
            </div>

            {!selectedCustomer && (
              <div className="grid grid-cols-2 gap-2 rounded-lg border border-dashed border-slate-200 bg-slate-50 p-2">
                <Input placeholder="Walk-in Name (opt)" value={walkInName} onChange={(e) => setWalkInName(e.target.value)} />
                <Input placeholder="Mobile (optional)" value={walkInMobile} onChange={(e) => setWalkInMobile(e.target.value)} />
              </div>
            )}

            {selectedCustomer && (
              <div className="rounded-lg bg-indigo-50 px-3 py-2 text-[11px] text-indigo-800">
                {custAdvancePaise > 0 ? (
                  <>Advance Available: <strong className="text-emerald-700">₹{(custAdvancePaise / 100).toFixed(2)}</strong></>
                ) : (
                  <>Due: <strong className="text-rose-700">₹{(custDuePaise / 100).toFixed(2)}</strong></>
                )}
                {availCreditPaise !== null && (
                  <> · Credit Limit Left: <strong>₹{(availCreditPaise / 100).toFixed(2)}</strong></>
                )}
              </div>
            )}

            <Input label={t.pos.discount} type="number" step="0.01" value={discountInr} onChange={(e) => setDiscountInr(e.target.value)} />
            <div className="flex justify-between text-xs text-slate-500"><span>{t.pos.subtotal}</span><span>₹{(subtotalPaise / 100).toFixed(2)}</span></div>
            <div className="flex justify-between text-base font-bold"><span>{t.pos.total}</span><span>₹{(grandTotalPaise / 100).toFixed(2)}</span></div>

            <Select label={t.pos.paymentMode} value={method} onChange={(e) => setMethod(e.target.value as typeof method)}>
              <option value="cash">{t.pos.cash}</option>
              <option value="upi">{t.pos.upi}</option>
              <option value="card">{t.pos.card}</option>
              <option value="bank_transfer">Bank Transfer</option>
              <option value="credit">{t.pos.credit} — Offline Counter Only</option>
              <option value="store_credit">Customer Advance Balance</option>
              <option value="split">{t.pos.splitMode}</option>
            </Select>

            {method === 'cash' && grandTotalPaise > 0 && (
              <div className="space-y-1.5 rounded-lg bg-emerald-50 p-2.5">
                <Input label="Cash Received ₹ (optional)" type="number" step="0.01" value={cashReceivedInr} onChange={(e) => setCashReceivedInr(e.target.value)} placeholder={(grandTotalPaise / 100).toFixed(2)} />
                <div className="flex flex-wrap gap-1">
                  <button type="button" onClick={() => setCashReceivedInr((grandTotalPaise / 100).toFixed(2))} className="rounded border bg-white px-2 py-0.5 text-[11px] font-medium">Exact</button>
                  {[100, 200, 500, 2000].map((amt) => (
                    <button key={amt} type="button" onClick={() => setCashReceivedInr(String(amt))} className="rounded border bg-white px-2 py-0.5 text-[11px] font-medium">₹{amt}</button>
                  ))}
                </div>
                {cashReceivedInr && (
                  <div className="text-xs font-bold text-emerald-800">Change to Return: ₹{(changePreviewPaise / 100).toFixed(2)}</div>
                )}
              </div>
            )}

            {(method === 'upi' || method === 'card' || method === 'bank_transfer' || method === 'split') && (
              <Input label="Ref / UTR (optional)" value={payRef} onChange={(e) => setPayRef(e.target.value)} placeholder="UPI / Card ref" />
            )}

            {method === 'split' && (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Input label={t.pos.cashAmt} type="number" value={splitCash} onChange={(e) => setSplitCash(e.target.value)} />
                  <Input label={t.pos.upiAmt} type="number" value={splitUpi} onChange={(e) => setSplitUpi(e.target.value)} />
                  <Input label="Card ₹" type="number" value={splitCard} onChange={(e) => setSplitCard(e.target.value)} />
                  <Input label={t.pos.creditAmt} type="number" value={splitCredit} onChange={(e) => setSplitCredit(e.target.value)} />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const paidSoFar = Math.round((Number(splitCash || 0) + Number(splitUpi || 0) + Number(splitCard || 0)) * 100);
                    const rem = Math.max(0, grandTotalPaise - paidSoFar);
                    setSplitCredit((rem / 100).toFixed(2));
                  }}
                  className="text-xs font-medium text-indigo-700 hover:underline"
                >
                  Put remaining balance into Credit (Khata)
                </button>
              </div>
            )}

            <Select label={t.pos.receiptLang} value={receiptLang} onChange={(e) => setReceiptLang(e.target.value as 'en' | 'ta')}>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="en">English</option>
            </Select>

            <div className="flex gap-2">
              <Button variant="secondary" onClick={() => void holdBill()} disabled={!activeSession || cart.length === 0}>{t.pos.holdBill}</Button>
              <Button onClick={() => void checkout()} disabled={!activeSession || cart.length === 0} className="flex-1">{t.pos.completeBill}</Button>
            </div>
          </div>
        </Card>
      </div>

      <Modal open={showQuickCust} title="Quick Add Credit Customer" onClose={() => setShowQuickCust(false)} maxWidth="max-w-md">
        <form onSubmit={(e) => void createQuickCustomer(e)} className="space-y-3">
          <Input label="Customer Name" value={quickCust.name} onChange={(e) => setQuickCust({ ...quickCust, name: e.target.value })} required />
          <Input label="Mobile (10 digits)" value={quickCust.mobile} onChange={(e) => setQuickCust({ ...quickCust, mobile: e.target.value })} required />
          <Input label="Credit Limit ₹" type="number" value={quickCust.creditLimitInr} onChange={(e) => setQuickCust({ ...quickCust, creditLimitInr: e.target.value })} />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowQuickCust(false)}>{t.common.cancel}</Button>
            <Button type="submit">Add & Select</Button>
          </div>
        </form>
      </Modal>

      <Modal open={showCashMove} title="Cash Drawer Movement" onClose={() => setShowCashMove(false)} maxWidth="max-w-md">
        <form onSubmit={(e) => void recordCashMovement(e)} className="space-y-3">
          <Select label="Type" value={cashMoveForm.type} onChange={(e) => setCashMoveForm({ ...cashMoveForm, type: e.target.value as typeof cashMoveForm.type })}>
            <option value="cash_in">Cash In (+)</option>
            <option value="cash_out">Cash Out (-)</option>
            <option value="petty_cash">Petty Cash Expense (-)</option>
          </Select>
          <Input label="Amount ₹" type="number" step="0.01" value={cashMoveForm.amountInr} onChange={(e) => setCashMoveForm({ ...cashMoveForm, amountInr: e.target.value })} required />
          <Input label="Reason" value={cashMoveForm.reason} onChange={(e) => setCashMoveForm({ ...cashMoveForm, reason: e.target.value })} required />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setShowCashMove(false)}>{t.common.cancel}</Button>
            <Button type="submit">Record Movement</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
