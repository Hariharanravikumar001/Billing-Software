import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Card } from '../components/ui';

interface Role {
  role_id: string;
  role_code: string;
  role_name: string;
  description: string;
  is_system_role: boolean;
  data_scope: string;
  permissions: string[];
}

export const RolesPage: React.FC = () => {
  const { t } = useI18n();
  const [roles, setRoles] = useState<Role[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<Role[]>('/roles')
      .then((res) => setRoles(res.data))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.roles.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {roles.map((r) => (
          <Card key={r.role_id} className="p-5">
            <div className="flex items-start justify-between">
              <div>
                <div className="text-base font-semibold text-slate-900">{r.role_name}</div>
                <div className="mt-0.5 text-xs text-slate-500">{r.description}</div>
              </div>
              <Badge tone="indigo">{r.data_scope}</Badge>
            </div>
            <div className="mt-3 flex flex-wrap gap-1.5">
              {r.permissions.slice(0, 12).map((p) => (
                <Badge key={p} tone="slate">{p}</Badge>
              ))}
              {r.permissions.length > 12 && <Badge tone="amber">+{r.permissions.length - 12} {t.roles.moreSuffix}</Badge>}
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
};
