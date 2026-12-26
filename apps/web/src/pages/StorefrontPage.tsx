import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Minus, Plus, Search, ShoppingCart, Trash2 } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { Alert, Badge, Button, Card, Input, ProductThumb } from '../components/ui';

interface StoreProduct {
  product_id: string;
  sku?: string;
  name: string;
  tamil_name?: string;
  translations?: Array<{ language_code: string; product_name: string }>;
  description?: string;
  image_url?: string;
  category_id?: string;
  unit: string;
  selling_price_paise: number;
  mrp_paise?: number;
  available_qty?: number | null;
}

interface StoreCategory {
  category_id: string;
  name: string;
}

interface PlacedOrder {
  order_id: string;
  customer_name: string;
  customer_mobile: string;
  fulfilment_type: string;
  payment_method: string;
  payment_status: string;
  total_paise: number;
  status: string;
}

const PAYMENT_OPTIONS = [
  { id: 'cash', label: 'Cash / Pay at Pickup', hint: 'Pay when collecting order' },
  { id: 'upi', label: 'UPI (GPay / PhonePe)', hint: 'Enter UTR or pay at pickup' },
  { id: 'card', label: 'Debit / Credit Card', hint: 'Card swipe or online ref' },
  { id: 'bank_transfer', label: 'Bank Transfer / NEFT', hint: 'Enter transfer reference' },
] as const;

export const StorefrontPage: React.FC = () => {
  const { tenantId = '' } = useParams();
  const [shopName, setShopName] = useState('');
  const [products, setProducts] = useState<StoreProduct[]>([]);
  const [categories, setCategories] = useState<StoreCategory[]>([]);
  const [selectedCat, setSelectedCat] = useState('');
  const [search, setSearch] = useState('');
  const [cart, setCart] = useState<Array<{ product: StoreProduct; qty: number }>>([]);
  const [customerName, setCustomerName] = useState('');
  const [customerMobile, setCustomerMobile] = useState('');
  const [fulfilmentType, setFulfilmentType] = useState<'pickup' | 'delivery'>('pickup');
  const [deliveryAddress, setDeliveryAddress] = useState('');
  const [paymentMethod, setPaymentMethod] = useState<(typeof PAYMENT_OPTIONS)[number]['id']>('cash');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [doneOrder, setDoneOrder] = useState<PlacedOrder | null>(null);
  const [trackId, setTrackId] = useState('');
  const [trackedOrder, setTrackedOrder] = useState<PlacedOrder | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ shopName: string; categories?: StoreCategory[]; products: StoreProduct[] }>(`/storefront/${encodeURIComponent(tenantId)}/catalog`)
      .then((res) => {
        setShopName(res.data.shopName);
        setProducts(res.data.products);
        setCategories(res.data.categories ?? []);
      })
      .catch((err: unknown) => setError(err instanceof ApiClientError ? err.message : 'Store unavailable'));
  }, [tenantId]);

  const totalPaise = cart.reduce((a, l) => a + Number(l.product.selling_price_paise) * l.qty, 0);
  const itemCount = cart.reduce((a, l) => a + l.qty, 0);

  function addToCart(p: StoreProduct) {
    setCart((prev) => {
      const i = prev.findIndex((x) => x.product.product_id === p.product_id);
      if (i >= 0) return prev.map((it, idx) => (idx === i ? { ...it, qty: it.qty + 1 } : it));
      return [...prev, { product: p, qty: 1 }];
    });
  }

  async function placeOrder(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (fulfilmentType === 'delivery' && deliveryAddress.trim().length < 5) {
      setError('Please enter a delivery address (at least 5 characters) for Home Delivery orders.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiRequest<PlacedOrder>(`/storefront/${encodeURIComponent(tenantId)}/orders`, {
        method: 'POST',
        body: {
          customerName: customerName.trim(),
          customerMobile: customerMobile.trim(),
          fulfilmentType,
          deliveryAddress: fulfilmentType === 'delivery' ? deliveryAddress.trim() : '',
          paymentMethod,
          paymentReference: paymentReference.trim(),
          notes: notes.trim(),
          items: cart.map((l) => ({ productId: l.product.product_id, qtyBps: l.qty * 1000 })),
        },
      });
      setDoneOrder(res.data);
      setCart([]);
      setPaymentReference('');
      setNotes('');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Order failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function trackOrder() {
    if (!trackId.trim()) return;
    setError(null);
    try {
      const res = await apiRequest<PlacedOrder>(`/storefront/${encodeURIComponent(tenantId)}/orders/${encodeURIComponent(trackId.trim())}`);
      setTrackedOrder(res.data);
    } catch (err) {
      setTrackedOrder(null);
      setError(err instanceof ApiClientError ? err.message : 'Order not found');
    }
  }

  const visibleProducts = products.filter((p) => {
    if (selectedCat && p.category_id !== selectedCat) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    const trMatch = (p.translations ?? []).some((tr) => tr.product_name.toLowerCase().includes(q));
    return (
      p.name.toLowerCase().includes(q) ||
      (p.tamil_name ?? '').toLowerCase().includes(q) ||
      trMatch ||
      (p.sku ?? '').toLowerCase().includes(q) ||
      (p.description ?? '').toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div>
            <h1 className="text-2xl font-bold text-indigo-700">{shopName || 'Online Store'}</h1>
            <p className="text-xs text-slate-500">Order online with Cash, UPI, Card, or Bank Transfer — live POS inventory sync</p>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="green">Live Storefront</Badge>
            <Badge tone="indigo">
              <ShoppingCart className="mr-1 h-3.5 w-3.5" /> {itemCount} item(s) · ₹{(totalPaise / 100).toFixed(2)}
            </Badge>
          </div>
        </div>

        {error && <Alert tone="error">{error}</Alert>}
        {doneOrder && (
          <Card className="border-emerald-200 bg-emerald-50 p-5">
            <div className="text-sm font-bold text-emerald-900">
              Order Confirmed — {doneOrder.order_id} ({doneOrder.customer_name})
            </div>
            <div className="mt-1 grid grid-cols-2 gap-2 text-xs text-emerald-800 md:grid-cols-4">
              <div>Total: <strong>₹{(Number(doneOrder.total_paise) / 100).toFixed(2)}</strong></div>
              <div>Payment: <strong>{(doneOrder.payment_method || paymentMethod).toUpperCase()}</strong></div>
              <div>Fulfilment: <strong>{doneOrder.fulfilment_type}</strong></div>
              <div>Status: <strong>{doneOrder.status} ({doneOrder.payment_status})</strong></div>
            </div>
            <div className="mt-3">
              <Button variant="secondary" onClick={() => window.print()} className="text-xs">Print Order Receipt</Button>
            </div>
          </Card>
        )}

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
          <div className="space-y-4 lg:col-span-2">
            <Card className="flex flex-wrap items-center gap-3 p-3">
              <div className="relative flex-1">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search groceries, staples, brands..."
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:bg-white focus:outline-none"
                />
              </div>
              <div className="flex flex-wrap gap-1.5">
                <button
                  onClick={() => setSelectedCat('')}
                  className={`rounded-full px-3 py-1 text-xs font-medium ${!selectedCat ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}
                >
                  All
                </button>
                {categories.map((c) => (
                  <button
                    key={c.category_id}
                    onClick={() => setSelectedCat(c.category_id)}
                    className={`rounded-full px-3 py-1 text-xs font-medium ${selectedCat === c.category_id ? 'bg-indigo-600 text-white' : 'bg-slate-100 text-slate-700'}`}
                  >
                    {c.name}
                  </button>
                ))}
              </div>
            </Card>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {visibleProducts.map((p) => {
                const outOfStock = p.available_qty !== null && p.available_qty !== undefined && p.available_qty <= 0;
                return (
                  <Card key={p.product_id} className="flex flex-col justify-between overflow-hidden p-4">
                    <div className="flex gap-3">
                      <ProductThumb src={p.image_url} name={p.name} className="h-20 w-20" />
                      <div className="min-w-0 flex-1">
                        <div className="font-semibold text-slate-900">{p.name}</div>
                        {p.tamil_name && <div className="text-xs text-indigo-600">{p.tamil_name}</div>}
                        {p.description && <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{p.description}</p>}
                        <div className="mt-1.5 flex items-baseline gap-2">
                          <span className="text-base font-bold text-indigo-700">₹{(Number(p.selling_price_paise) / 100).toFixed(2)}</span>
                          <span className="text-xs text-slate-500">/ {p.unit}</span>
                          {Number(p.mrp_paise ?? 0) > Number(p.selling_price_paise) && (
                            <span className="text-xs text-slate-400 line-through">₹{(Number(p.mrp_paise) / 100).toFixed(2)}</span>
                          )}
                        </div>
                        {p.available_qty !== null && p.available_qty !== undefined && (
                          <div className="mt-1">
                            <Badge tone={outOfStock ? 'rose' : 'green'}>
                              {outOfStock ? 'Out of stock' : `${p.available_qty} ${p.unit} available`}
                            </Badge>
                          </div>
                        )}
                      </div>
                    </div>
                    <Button className="mt-3 w-full" variant="secondary" disabled={outOfStock} onClick={() => addToCart(p)}>
                      {outOfStock ? 'Unavailable' : 'Add to Cart'}
                    </Button>
                  </Card>
                );
              })}
              {visibleProducts.length === 0 && (
                <Card className="col-span-2 p-8 text-center text-sm text-slate-500">No products match your search.</Card>
              )}
            </div>
          </div>

          <div className="space-y-4">
            <Card className="p-5">
              <h2 className="mb-3 text-base font-bold text-slate-900">Checkout</h2>

              <div className="max-h-56 space-y-2 overflow-y-auto">
                {cart.map((l) => (
                  <div key={l.product.product_id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-2 text-xs">
                    <ProductThumb src={l.product.image_url} name={l.product.name} className="h-9 w-9" />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-semibold text-slate-900">{l.product.name}</div>
                      <div className="text-slate-500">₹{((Number(l.product.selling_price_paise) * l.qty) / 100).toFixed(2)}</div>
                    </div>
                    <div className="flex items-center gap-1">
                      <button type="button" aria-label={`Decrease ${l.product.name} quantity`} onClick={() => setCart((p) => p.map((x) => x.product.product_id === l.product.product_id ? { ...x, qty: Math.max(1, x.qty - 1) } : x))} className="rounded border bg-white p-1"><Minus className="h-3 w-3" /></button>
                      <span className="w-5 text-center font-semibold">{l.qty}</span>
                      <button type="button" aria-label={`Increase ${l.product.name} quantity`} onClick={() => setCart((p) => p.map((x) => x.product.product_id === l.product.product_id ? { ...x, qty: x.qty + 1 } : x))} className="rounded border bg-white p-1"><Plus className="h-3 w-3" /></button>
                      <button type="button" aria-label={`Remove ${l.product.name}`} onClick={() => setCart((p) => p.filter((x) => x.product.product_id !== l.product.product_id))} className="rounded border bg-white p-1 text-rose-600"><Trash2 className="h-3 w-3" /></button>
                    </div>
                  </div>
                ))}
                {cart.length === 0 && <p className="py-2 text-xs text-slate-500">Your cart is empty. Add products to checkout.</p>}
              </div>

              <div className="my-3 flex justify-between border-t border-slate-200 pt-3 text-base font-bold">
                <span>Total</span>
                <span>₹{(totalPaise / 100).toFixed(2)}</span>
              </div>

              <form onSubmit={(e) => void placeOrder(e)} className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setFulfilmentType('pickup')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold ${fulfilmentType === 'pickup' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600'}`}
                  >
                    Store Pickup
                  </button>
                  <button
                    type="button"
                    onClick={() => setFulfilmentType('delivery')}
                    className={`rounded-lg border px-3 py-2 text-xs font-semibold ${fulfilmentType === 'delivery' ? 'border-indigo-500 bg-indigo-50 text-indigo-700' : 'border-slate-200 bg-white text-slate-600'}`}
                  >
                    Home Delivery
                  </button>
                </div>

                {fulfilmentType === 'delivery' && (
                  <Input
                    label="Delivery Address *"
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Door #, Street, Area, PIN"
                    required
                  />
                )}

                <Input
                  label="Your Name (optional)"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Guest checkout if left blank"
                />
                <Input
                  label="Mobile Number (optional)"
                  value={customerMobile}
                  onChange={(e) => setCustomerMobile(e.target.value)}
                  placeholder="9840123456"
                />

                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-700">Payment Method</span>
                  <div className="space-y-1.5">
                    {PAYMENT_OPTIONS.map((opt) => (
                      <label
                        key={opt.id}
                        className={`flex cursor-pointer items-start gap-2 rounded-lg border p-2 text-xs ${
                          paymentMethod === opt.id ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="radio"
                          name="paymentMethod"
                          checked={paymentMethod === opt.id}
                          onChange={() => setPaymentMethod(opt.id)}
                          className="mt-0.5"
                        />
                        <div>
                          <div className="font-semibold text-slate-900">{opt.label}</div>
                          <div className="text-[11px] text-slate-500">{opt.hint}</div>
                        </div>
                      </label>
                    ))}
                  </div>
                </div>

                {(paymentMethod === 'upi' || paymentMethod === 'card' || paymentMethod === 'bank_transfer') && (
                  <Input
                    label="Payment Ref / UTR (optional)"
                    value={paymentReference}
                    onChange={(e) => setPaymentReference(e.target.value)}
                    placeholder="UTR / Auth Code"
                  />
                )}

                <Input
                  label="Order Notes (optional)"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Pack separately, call before delivery..."
                />

                <Button type="submit" disabled={cart.length === 0 || submitting} className="w-full">
                  {submitting ? 'Placing Order...' : `Place Order · ₹${(totalPaise / 100).toFixed(2)}`}
                </Button>
              </form>
            </Card>

            <Card className="space-y-2 p-4">
              <div className="text-xs font-bold text-slate-700">Track Order Status</div>
              <div className="flex gap-2">
                <Input placeholder="ord_..." value={trackId} onChange={(e) => setTrackId(e.target.value)} className="flex-1" />
                <Button variant="secondary" onClick={() => void trackOrder()}>Track</Button>
              </div>
              {trackedOrder && (
                <div className="rounded-lg bg-slate-50 p-2.5 text-xs">
                  <div className="font-semibold">{trackedOrder.order_id}</div>
                  <div>Status: <Badge tone="indigo">{trackedOrder.status}</Badge></div>
                  <div>Payment: {trackedOrder.payment_method.toUpperCase()} · {trackedOrder.payment_status}</div>
                </div>
              )}
            </Card>
          </div>
        </div>
      </div>
    </div>
  );
};
