import React, { useEffect, useState } from 'react';
import { apiRequest } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Card } from '../components/ui';

interface AuditRow {
  audit_id: string;
  action: string;
  entity_type: string;
  entity_id: string;
  actor_user_id: string;
  actor_role: string;
  created_at: string;
}

export const AuditLogsPage: React.FC = () => {
  const { t } = useI18n();
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<AuditRow[]>('/audit-logs?limit=50')
      .then((res) => setRows(res.data))
      .catch((err: Error) => setError(err.message));
  }, []);

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.auditLogs.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      <Card className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
            <tr>
              <th className="px-4 py-3">{t.auditLogs.colTimestamp}</th>
              <th className="px-4 py-3">{t.auditLogs.colAction}</th>
              <th className="px-4 py-3">{t.auditLogs.colEntity}</th>
              <th className="px-4 py-3">{t.auditLogs.colActorRole}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.map((r) => (
              <tr key={r.audit_id}>
                <td className="px-4 py-3 text-xs text-slate-500">{new Date(r.created_at).toLocaleString()}</td>
                <td className="px-4 py-3"><Badge tone="indigo">{r.action}</Badge></td>
                <td className="px-4 py-3 font-mono text-xs text-slate-600">{r.entity_type} / {r.entity_id}</td>
                <td className="px-4 py-3 text-xs text-slate-600">{r.actor_role || 'system'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
    </div>
  );
};
