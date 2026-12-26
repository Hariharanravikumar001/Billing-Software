import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Card } from '../components/ui';

interface SummaryResponse {
  tenant: { tenant_id: string; shop_name: string; status: string; default_language: string; onboarding_step: number } | null;
  counts: { branches: number; registers: number; employees: number; roles: number };
  recentAudit: Array<{ audit_id: string; action: string; entity_type: string; actor_user_id: string; created_at: string }>;
}

export const DashboardPage: React.FC = () => {
  const { t } = useI18n();
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<SummaryResponse>('/tenants/summary')
      .then((res) => setSummary(res.data))
      .catch((err: Error) => setError(err.message));
  }, []);

  if (error) return <Alert tone="error">{error}</Alert>;
  if (!summary) return <div className="text-sm text-slate-500">{t.common.loading}</div>;

  const cards = [
    { label: t.dashboard.branches, value: summary.counts.branches },
    { label: t.dashboard.registers, value: summary.counts.registers },
    { label: t.dashboard.employees, value: summary.counts.employees },
    { label: t.dashboard.roles, value: summary.counts.roles },
  ];

  const tenantId = summary.tenant?.tenant_id ?? '';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{summary.tenant?.shop_name ?? t.nav.dashboard}</h1>
          <p className="mt-1 text-xs text-slate-500">
            {t.dashboard.tenantId}: <code className="rounded bg-slate-100 px-1.5 py-0.5">{tenantId}</code>
          </p>
        </div>
        <div className="flex items-center gap-2">
          {tenantId && (
            <Link
              to={`/store/${tenantId}`}
              className="inline-flex items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              {t.dashboard.storefrontLink}
            </Link>
          )}
          <Badge tone={summary.tenant?.status === 'active' ? 'green' : 'amber'}>
            {summary.tenant?.status ?? 'onboarding'}
          </Badge>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
        {cards.map((c) => (
          <Card key={c.label} className="p-5">
            <div className="text-xs font-medium text-slate-500">{c.label}</div>
            <div className="mt-2 text-3xl font-bold text-slate-900">{c.value}</div>
          </Card>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">{t.dashboard.recentAudit}</h2>
          {summary.recentAudit.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500">{t.dashboard.noAudit}</p>
          ) : (
            <div className="mt-3 divide-y divide-slate-100">
              {summary.recentAudit.map((evt) => (
                <div key={evt.audit_id} className="flex items-center justify-between py-2.5 text-sm">
                  <div>
                    <div className="font-medium text-slate-800">{evt.action}</div>
                    <div className="text-xs text-slate-500">{evt.entity_type}</div>
                  </div>
                  <span className="text-xs text-slate-400">{new Date(evt.created_at).toLocaleString()}</span>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="p-5">
          <h2 className="text-sm font-semibold text-slate-900">{t.dashboard.roadmapTitle}</h2>
          <p className="mt-1 text-xs text-slate-500">{t.dashboard.roadmapSubtitle}</p>
          <div className="mt-3 space-y-2 text-xs text-slate-700">
            <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2.5"><Badge tone="green">Live</Badge><span>Auth, RBAC (10 roles), Multi-tenant, Audit Trail</span></div>
            <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2.5"><Badge tone="green">Live</Badge><span>POS (Cash, UPI, Card, Credit, Split, Hold, X/Z Reports)</span></div>
            <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2.5"><Badge tone="green">Live</Badge><span>Inventory Ledger, FEFO Batches, PO → GRN → Bill → Pay</span></div>
            <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2.5"><Badge tone="green">Live</Badge><span>Customers, Credit Collection, Loyalty, Finance, GST, ShopGPT</span></div>
            <div className="flex items-center gap-2 rounded-lg border border-slate-100 bg-slate-50 p-2.5"><Badge tone="amber">OAuth</Badge><span>Zoho Books / Inventory / CRM / Analytics / Desk / WhatsApp (BYO Keys)</span></div>
          </div>
        </Card>
      </div>
    </div>
  );
};
