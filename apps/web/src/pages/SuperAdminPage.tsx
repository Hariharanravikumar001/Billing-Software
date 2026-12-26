import React, { useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Card } from '../components/ui';

interface Tenant { tenant_id: string; shop_name: string; business_type: string; status: string; state: string; }

export const SuperAdminPage: React.FC = () => {
  const { t } = useI18n();
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<Tenant[]>('/super-admin/tenants')
      .then((res) => setTenants(res.data))
      .catch((err: unknown) => setError(err instanceof ApiClientError ? err.message : t.superAdmin.accessDenied));
  }, [t.superAdmin.accessDenied]);

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">{t.superAdmin.title}</h1>
        <Badge tone="rose">{t.superAdmin.scopeBadge}</Badge>
      </div>
      {error && <Alert tone="error">{error}</Alert>}
      {!error && (
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="bg-slate-50 text-xs font-semibold text-slate-600">
            <tr><th className="px-4 py-3">{t.superAdmin.colTenantId}</th><th className="px-4 py-3">{t.superAdmin.colShop}</th><th className="px-4 py-3">{t.superAdmin.colType}</th><th className="px-4 py-3">{t.superAdmin.colState}</th><th className="px-4 py-3">{t.superAdmin.colStatus}</th></tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {tenants.map((t) => (
              <tr key={t.tenant_id}>
                <td className="px-4 py-3 font-mono text-xs">{t.tenant_id}</td>
                <td className="px-4 py-3 font-medium">{t.shop_name}</td>
                <td className="px-4 py-3 text-slate-600">{t.business_type}</td>
                <td className="px-4 py-3 text-slate-600">{t.state}</td>
                <td className="px-4 py-3"><Badge tone={t.status === 'active' ? 'green' : 'amber'}>{t.status}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      )}
    </div>
  );
};
