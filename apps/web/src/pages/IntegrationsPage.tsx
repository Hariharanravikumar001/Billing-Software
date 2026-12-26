import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Modal } from '../components/ui';

interface Integration { conn_id: string; provider: string; status: string; external_org_id?: string; }
interface SubInfo { subscription: { plan_code: string; billing_cycle: string; status: string }; paidCheckoutEnabled: boolean; }

const PROVIDERS = ['zoho_books', 'zoho_inventory', 'zoho_crm', 'zoho_analytics', 'zoho_desk', 'whatsapp'] as const;

export const IntegrationsPage: React.FC = () => {
  const { t } = useI18n();
  const [list, setList] = useState<Integration[]>([]);
  const [sub, setSub] = useState<SubInfo | null>(null);
  const [preview, setPreview] = useState<{ provider: string; payload: unknown } | null>(null);
  const [configProvider, setConfigProvider] = useState<string | null>(null);
  const [configOrgId, setConfigOrgId] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [iRes, sRes] = await Promise.all([
        apiRequest<Integration[]>('/integrations'),
        apiRequest<SubInfo>('/subscriptions/current'),
      ]);
      setList(iRes.data);
      setSub(sRes.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load integrations');
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveConfig(e: React.FormEvent) {
    e.preventDefault();
    if (!configProvider || !configOrgId.trim()) return;
    setError(null);
    try {
      await apiRequest('/integrations', { method: 'PUT', body: { provider: configProvider, externalOrgId: configOrgId.trim() } });
      setInfo(`Saved ${configProvider.replace(/_/g, ' ').toUpperCase()} mapping (OAuth/API token required in server env for live sync).`);
      setConfigProvider(null);
      setConfigOrgId('');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Update failed');
    }
  }

  async function disconnect(provider: string) {
    setError(null);
    try {
      await apiRequest(`/integrations/${provider}/disconnect`, { method: 'POST' });
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Disconnect failed');
    }
  }

  async function previewPayload(provider: string) {
    setError(null);
    try {
      const res = await apiRequest<{ mode?: string; payload: unknown }>(`/integrations/${provider}/preview-sync`, { method: 'POST' });
      setPreview({ provider, payload: { mode: res.data.mode ?? 'preview_only_oauth_required', payload: res.data.payload } });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Preview failed');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.integrations.title}</h1>
      <Alert tone="info">{t.integrations.oauthWarning}</Alert>
      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      {sub && (
        <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
          <div>
            <div className="text-sm font-semibold text-slate-900">{t.integrations.currentPlan}: {sub.subscription.plan_code}</div>
            <div className="text-xs text-slate-500">{t.integrations.freeNote}</div>
          </div>
          <Badge tone="green">{sub.subscription.status}</Badge>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PROVIDERS.map((p) => {
          const row = list.find((i) => i.provider === p);
          const configured = row?.status === 'connected';
          return (
            <Card key={p} className="flex flex-col justify-between gap-3 p-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900">{p.replace(/_/g, ' ').toUpperCase()}</span>
                  <span className="whitespace-nowrap">
                    <Badge tone={configured ? 'amber' : 'slate'}>
                      {configured ? t.integrations.statusConfigured : t.integrations.statusDisconnected}
                    </Badge>
                  </span>
                </div>
                {row?.external_org_id && <div className="font-mono text-[11px] text-slate-500">ID: {row.external_org_id}</div>}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() => {
                    setConfigProvider(p);
                    setConfigOrgId(row?.external_org_id ?? '');
                  }}
                >
                  {t.integrations.configure}
                </Button>
                <Button variant="secondary" onClick={() => void previewPayload(p)}>{t.integrations.previewPayload}</Button>
                {configured && <Button variant="secondary" onClick={() => void disconnect(p)}>{t.integrations.disconnect}</Button>}
              </div>
            </Card>
          );
        })}
      </div>

      {preview && (
        <Card className="p-4">
          <div className="mb-2 text-xs font-semibold text-slate-700">Live Sync Payload Preview — {preview.provider.toUpperCase()}</div>
          <pre className="max-h-72 overflow-auto rounded-lg bg-slate-900 p-3 text-xs text-emerald-300">
            {JSON.stringify(preview.payload, null, 2)}
          </pre>
        </Card>
      )}

      <Modal
        open={Boolean(configProvider)}
        title={configProvider ? `Configure ${configProvider.replace(/_/g, ' ').toUpperCase()}` : ''}
        onClose={() => setConfigProvider(null)}
        maxWidth="max-w-md"
      >
        <form onSubmit={(e) => void saveConfig(e)} className="space-y-3">
          <p className="text-xs text-slate-600">
            Enter your external Organization / Business Account ID. Live API calls also require your OAuth 2.0 / API token configured in server environment variables.
          </p>
          <Input
            label="Organization / Account ID"
            value={configOrgId}
            onChange={(e) => setConfigOrgId(e.target.value)}
            placeholder="e.g. 60091650180"
            required
          />
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setConfigProvider(null)}>{t.common.cancel}</Button>
            <Button type="submit">{t.common.save}</Button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
