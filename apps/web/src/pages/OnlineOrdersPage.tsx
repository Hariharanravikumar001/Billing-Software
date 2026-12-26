import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card } from '../components/ui';

interface OnlineOrder {
  order_id: string;
  customer_name: string;
  customer_mobile: string;
  fulfilment_type: string;
  delivery_address?: string;
  payment_method?: string;
  payment_status?: string;
  payment_reference?: string;
  notes?: string;
  items_json: string;
  total_paise: number;
  status: string;
  created_at: string;
}

const inr = (p: number) => `₹${(Number(p || 0) / 100).toFixed(2)}`;
const STATUS_FLOW = ['placed', 'confirmed', 'packed', 'ready', 'delivered', 'cancelled'] as const;

export const OnlineOrdersPage: React.FC = () => {
  const { user } = useAuth();
  const { lang } = useI18n();
  const [orders, setOrders] = useState<OnlineOrder[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await apiRequest<OnlineOrder[]>('/integrations/online-orders');
      setOrders(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load online orders');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function updateStatus(orderId: string, status: string, paymentStatus?: string) {
    setError(null);
    try {
      await apiRequest(`/integrations/online-orders/${orderId}/status`, {
        method: 'PATCH',
        body: { status, ...(paymentStatus ? { paymentStatus } : {}) },
      });
      setInfo(`Order ${orderId} updated to ${status}${paymentStatus ? ` (${paymentStatus})` : ''}`);
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to update order');
    }
  }

  const tenantId = String(user?.tenant?.tenant_id ?? '');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold text-slate-900">{lang === 'ta' ? 'ஆன்லைன் கடை ஆர்டர்கள்' : 'Online Store Orders'}</h1>
        {tenantId && (
          <a
            href={`#/store/${tenantId}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
          >
            <ExternalLink className="h-3.5 w-3.5" />
            {lang === 'ta' ? 'கடை இணையதளத்தைத் திற' : 'Open Live Storefront'}
          </a>
        )}
      </div>

      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      <div className="space-y-4">
        {orders.map((o) => {
          let items: Array<{ name?: string; qtyBps?: number; lineTotalPaise?: number }> = [];
          try {
            items = JSON.parse(o.items_json || '[]');
          } catch {
            items = [];
          }
          return (
            <Card key={o.order_id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900">{o.order_id}</span>
                    <Badge tone={o.status === 'delivered' ? 'green' : o.status === 'cancelled' ? 'rose' : 'indigo'}>{o.status}</Badge>
                    <Badge tone="amber">{o.fulfilment_type}</Badge>
                    <Badge tone={o.payment_status === 'paid' ? 'green' : o.payment_status === 'credit_due' ? 'rose' : 'slate'}>
                      {(o.payment_method || 'cash').toUpperCase()} · {o.payment_status || 'pending'}
                    </Badge>
                  </div>
                  <div className="mt-1 text-sm font-medium text-slate-800">
                    {o.customer_name} {o.customer_mobile && o.customer_mobile !== 'N/A' ? `· ${o.customer_mobile}` : ''}
                  </div>
                  {o.delivery_address && <div className="text-xs text-slate-500">Address: {o.delivery_address}</div>}
                  {o.payment_reference && <div className="text-xs text-slate-500">Ref: {o.payment_reference}</div>}
                  {o.notes && <div className="text-xs text-slate-500">Note: {o.notes}</div>}
                </div>
                <div className="text-right">
                  <div className="text-lg font-bold text-slate-900">{inr(o.total_paise)}</div>
                  <div className="text-xs text-slate-400">{new Date(o.created_at).toLocaleString()}</div>
                </div>
              </div>

              <div className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-700">
                {items.map((it, idx) => (
                  <span key={idx} className="mr-3 inline-block">
                    {it.name || 'Item'} × {Number(it.qtyBps ?? 1000) / 1000}
                  </span>
                ))}
              </div>

              <div className="flex flex-wrap gap-2">
                {STATUS_FLOW.filter((s) => s !== o.status).map((s) => (
                  <Button
                    key={s}
                    variant={s === 'cancelled' ? 'danger' : 'secondary'}
                    onClick={() => void updateStatus(o.order_id, s)}
                    className="px-3 py-1 text-xs"
                  >
                    Mark {s}
                  </Button>
                ))}
                {o.payment_status !== 'paid' && o.status !== 'cancelled' && (
                  <Button onClick={() => void updateStatus(o.order_id, o.status, 'paid')} className="px-3 py-1 text-xs">
                    Mark Paid
                  </Button>
                )}
              </div>
            </Card>
          );
        })}
        {orders.length === 0 && (
          <Card className="p-8 text-center text-sm text-slate-500">
            {lang === 'ta' ? 'இதுவரை ஆன்லைன் ஆர்டர்கள் இல்லை.' : 'No online orders placed yet.'}
          </Card>
        )}
      </div>
    </div>
  );
};
