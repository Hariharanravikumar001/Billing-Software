import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, ApiClientError } from '../lib/api';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Button, Card, Input, Select } from '../components/ui';

interface TenantProfile {
  shop_name: string;
  address: string;
  city?: string;
  district: string;
  state: string;
  pincode: string;
  default_language: string;
}

interface SettingItem {
  key: string;
  value: unknown;
  category: string;
  updatedAt: string;
}

export const SettingsPage: React.FC = () => {
  const { t, lang } = useI18n();
  const isTa = lang === 'ta';
  const [profile, setProfile] = useState<TenantProfile | null>(null);
  const [settings, setSettings] = useState<SettingItem[]>([]);
  const [invoicePrefix, setInvoicePrefix] = useState('INV');
  const [receiptFooter, setReceiptFooter] = useState('Thank you! Visit again.');
  const [returnPolicy, setReturnPolicy] = useState('Returns accepted within 7 days with original bill.');
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [curRes, setRes] = await Promise.all([
        apiRequest<TenantProfile>('/tenants/current'),
        apiRequest<SettingItem[]>('/tenants/settings'),
      ]);
      setProfile(curRes.data);
      setSettings(setRes.data);
      const getVal = (k: string, fb: string) => {
        const hit = setRes.data.find((x) => x.key === k);
        return typeof hit?.value === 'string' ? hit.value : fb;
      };
      setInvoicePrefix(getVal('receipt.invoice_prefix', 'INV'));
      setReceiptFooter(getVal('receipt.footer_message', 'Thank you! Visit again.'));
      setReturnPolicy(getVal('receipt.return_policy', 'Returns accepted within 7 days with original bill.'));
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Failed to load settings');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    if (!profile) return;
    setError(null);
    setInfo(null);
    try {
      await apiRequest('/tenants/current', {
        method: 'PATCH',
        body: {
          shopName: profile.shop_name,
          address: profile.address,
          city: profile.city || '',
          district: profile.district,
          state: profile.state,
          pincode: profile.pincode,
          defaultLanguage: profile.default_language,
        },
      });
      await apiRequest('/tenants/settings', {
        method: 'PUT',
        body: {
          settings: [
            { key: 'receipt.invoice_prefix', value: invoicePrefix, category: 'receipt' },
            { key: 'receipt.footer_message', value: receiptFooter, category: 'receipt' },
            { key: 'receipt.return_policy', value: returnPolicy, category: 'receipt' },
          ],
        },
      });
      setInfo('Shop profile & receipt settings saved.');
      await load();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Save failed');
    }
  }

  return (
    <div className="space-y-6">
      <h1 className="text-xl font-bold text-slate-900">{t.settings.title}</h1>
      {error && <Alert tone="error">{error}</Alert>}
      {info && <Alert tone="success">{info}</Alert>}

      {profile && (
        <Card className="p-5">
          <h2 className="mb-4 text-sm font-semibold text-slate-900">
            {isTa ? 'கடை சுயவிவரம் & ரசீது அமைப்புகள்' : 'Edit Shop Profile & Receipt Settings'}
          </h2>
          <form onSubmit={(e) => void saveProfile(e)} className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input label={isTa ? 'கடையின் பெயர்' : 'Shop Name'} value={profile.shop_name} onChange={(e) => setProfile({ ...profile, shop_name: e.target.value })} required />
            <Select label={isTa ? 'இயல்புநிலை மொழி' : 'Default Language'} value={profile.default_language} onChange={(e) => setProfile({ ...profile, default_language: e.target.value })}>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="te">తెలుగు (Telugu)</option>
              <option value="ml">മലയാളം (Malayalam)</option>
              <option value="kn">ಕನ್ನಡ (Kannada)</option>
            </Select>
            <div className="md:col-span-2">
              <Input label={isTa ? 'முகவரி' : 'Address'} value={profile.address} onChange={(e) => setProfile({ ...profile, address: e.target.value })} required />
            </div>
            <Input label={isTa ? 'நகரம்' : 'City'} value={profile.city ?? ''} onChange={(e) => setProfile({ ...profile, city: e.target.value })} />
            <Input label={isTa ? 'மாவட்டம்' : 'District'} value={profile.district} onChange={(e) => setProfile({ ...profile, district: e.target.value })} required />
            <Input label={isTa ? 'மாநிலம்' : 'State'} value={profile.state} onChange={(e) => setProfile({ ...profile, state: e.target.value })} required />
            <Input label={isTa ? 'அஞ்சல் குறியீடு' : 'PIN Code'} value={profile.pincode} onChange={(e) => setProfile({ ...profile, pincode: e.target.value })} required />
            <Input label={isTa ? 'பில் எண் முன்னொட்டு' : 'Invoice Prefix'} value={invoicePrefix} onChange={(e) => setInvoicePrefix(e.target.value.toUpperCase())} />
            <Input label={isTa ? 'ரசீது அடிக்குறிப்பு' : 'Receipt Footer Message'} value={receiptFooter} onChange={(e) => setReceiptFooter(e.target.value)} />
            <div className="md:col-span-2">
              <Input label={isTa ? 'திரும்பப் பெறும் கொள்கை' : 'Return Policy'} value={returnPolicy} onChange={(e) => setReturnPolicy(e.target.value)} />
            </div>
            <div className="md:col-span-2">
              <Button type="submit">{t.common.save}</Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="divide-y divide-slate-100">
        {settings.map((s) => (
          <div key={s.key} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3.5 text-sm">
            <div>
              <div className="font-mono text-xs font-semibold text-slate-800">{s.key}</div>
              <div className="text-xs text-slate-500">{t.settings.categoryPrefix}: {s.category}</div>
            </div>
            <code className="rounded bg-slate-100 px-2 py-1 text-xs text-slate-700">{JSON.stringify(s.value)}</code>
          </div>
        ))}
      </Card>
    </div>
  );
};
