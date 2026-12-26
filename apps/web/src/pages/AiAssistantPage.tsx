import React, { useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input, Select } from '../components/ui';

interface AiResponse {
  intent: string;
  answer: string;
  requiresConfirmation: boolean;
  actionId?: string;
  summary?: string;
}

interface FreshGuardItem { batchId: string; batchNumber: string; expiryDate: string; remainingQty: number; daysLeft: number; suggestedMarkdownPercent: number; }
interface ProfitGuardItem { type: string; severity: string; entityId: string; message: string; }
interface OcrDraft { requiresHumanVerification: boolean; supplierName: string; detectedInvoiceNumber: string; detectedTotalPaise: number; status: string; }

export const AiAssistantPage: React.FC = () => {
  const { t, lang } = useI18n();
  const [transcript, setTranscript] = useState('இன்னைக்கு எவ்வளவு விற்பனை ஆச்சு?');
  const [languageCode, setLanguageCode] = useState<'ta' | 'en' | 'hi'>(lang);
  const [response, setResponse] = useState<AiResponse | null>(null);
  const [fresh, setFresh] = useState<FreshGuardItem[]>([]);
  const [anomalies, setAnomalies] = useState<ProfitGuardItem[]>([]);
  const [ocrText, setOcrText] = useState('SUPPLIER: Kaveri Foods\nINV: KF-9081\nTOTAL: 4520.00');
  const [ocrDraft, setOcrDraft] = useState<OcrDraft | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    void apiRequest<FreshGuardItem[]>('/ai/freshguard?days=60').then((r) => setFresh(r.data)).catch(() => {});
    void apiRequest<ProfitGuardItem[]>('/ai/profitguard').then((r) => setAnomalies(r.data)).catch(() => {});
  }, []);

  async function sendCommand(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<AiResponse>('/ai/shopgpt/command', {
        method: 'POST',
        body: { transcript, languageCode },
      });
      setResponse(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'ShopGPT command failed');
    }
  }

  async function confirmAction() {
    if (!response?.actionId) return;
    setError(null);
    try {
      await apiRequest(`/ai/shopgpt/actions/${response.actionId}/confirm`, { method: 'POST' });
      setResponse({ ...response, requiresConfirmation: false, answer: 'Action confirmed and executed securely.' });
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Confirmation failed');
    }
  }

  async function parseInvoiceDraft(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    try {
      const res = await apiRequest<OcrDraft>('/ai/invoice-scan/draft', {
        method: 'POST',
        body: { rawText: ocrText },
      });
      setOcrDraft(res.data);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Invoice scan failed');
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold text-slate-900">{t.ai.title}</h1>
        <Badge tone="indigo">{t.ai.badge}</Badge>
      </div>
      {error && <Alert tone="error">{error}</Alert>}

      <Card className="p-5">
        <form onSubmit={(e) => void sendCommand(e)} className="space-y-3">
          <div className="flex flex-col gap-3 md:flex-row">
            <div className="flex-1">
              <Input label={t.ai.commandLabel} value={transcript} onChange={(e) => setTranscript(e.target.value)} required />
            </div>
            <Select label={t.ai.language} value={languageCode} onChange={(e) => setLanguageCode(e.target.value as 'ta' | 'en' | 'hi')}>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
            </Select>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="submit">{t.ai.askBtn}</Button>
            <Button type="button" variant="secondary" onClick={() => setTranscript('நாளைக்கு என்ன பொருட்கள் வாங்கணும்?')}>Low Stock (TA)</Button>
            <Button type="button" variant="secondary" onClick={() => setTranscript('Total customer credit outstanding')}>Customer Dues</Button>
          </div>
        </form>
      </Card>

      {response && (
        <Card className="space-y-3 p-5">
          <div className="flex items-center gap-2">
            <Badge tone="indigo">{t.ai.intent}: {response.intent}</Badge>
          </div>
          <p className="text-sm text-slate-800">{response.answer}</p>
          {response.requiresConfirmation && response.actionId && (
            <Button onClick={() => void confirmAction()}>{t.ai.confirmBtn}</Button>
          )}
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">FreshGuard — Near-Expiry Alerts (60 days)</h2>
          <div className="space-y-2 text-xs">
            {fresh.map((f) => (
              <div key={f.batchId} className="flex items-center justify-between rounded-lg bg-amber-50 p-2.5">
                <div>
                  <div className="font-semibold">Batch {f.batchNumber} · {f.remainingQty} left</div>
                  <div className="text-slate-600">Expires {f.expiryDate} ({f.daysLeft}d left)</div>
                </div>
                <Badge tone="amber">Suggest {f.suggestedMarkdownPercent}% off</Badge>
              </div>
            ))}
            {fresh.length === 0 && <p className="text-slate-500">No batches expiring within 60 days.</p>}
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="mb-3 text-sm font-semibold">ProfitGuard — Margin & Cash Anomalies</h2>
          <div className="space-y-2 text-xs">
            {anomalies.map((a, idx) => (
              <div key={idx} className="flex items-center justify-between rounded-lg bg-rose-50 p-2.5">
                <span>{a.message}</span>
                <Badge tone="rose">{a.severity}</Badge>
              </div>
            ))}
            {anomalies.length === 0 && <p className="text-slate-500">No anomalies detected.</p>}
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <h2 className="mb-2 text-sm font-semibold">AI Invoice Scanner Draft (Human Verification Required)</h2>
        <form onSubmit={(e) => void parseInvoiceDraft(e)} className="space-y-3">
          <textarea
            rows={4}
            value={ocrText}
            onChange={(e) => setOcrText(e.target.value)}
            className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs"
          />
          <Button type="submit" variant="secondary">Extract Purchase Bill Draft</Button>
        </form>
        {ocrDraft && (
          <div className="mt-3 rounded-lg border border-indigo-200 bg-indigo-50 p-3 text-xs">
            Detected Invoice: <strong>{ocrDraft.detectedInvoiceNumber || 'N/A'}</strong> · Total: <strong>₹{(ocrDraft.detectedTotalPaise / 100).toFixed(2)}</strong> · Status: <Badge tone="amber">{ocrDraft.status} (verify before posting)</Badge>
          </div>
        )}
      </Card>
    </div>
  );
};
