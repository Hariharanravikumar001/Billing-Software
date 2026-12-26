import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Globe } from 'lucide-react';
import { apiRequest, ApiClientError, setSavedAccount } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Button, Card, Input, Select } from '../components/ui';

const FIELD_LABELS: Record<string, { en: string; ta: string }> = {
  ownerFullName: { en: 'Owner Full Name', ta: 'உரிமையாளர் முழுப் பெயர்' },
  shopName: { en: 'Shop Name', ta: 'கடையின் பெயர்' },
  mobile: { en: 'Mobile Number', ta: 'மொபைல் எண்' },
  email: { en: 'Email Address', ta: 'மின்னஞ்சல் முகவரி' },
  password: { en: 'Password', ta: 'கடவுச்சொல்' },
  address: { en: 'Shop Address', ta: 'கடை முகவரி' },
  district: { en: 'District', ta: 'மாவட்டம்' },
  state: { en: 'State', ta: 'மாநிலம்' },
  pincode: { en: 'PIN Code', ta: 'அஞ்சல் குறியீடு' },
  gstin: { en: 'GSTIN', ta: 'GSTIN' },
};

const BUSINESS_OPTIONS = [
  { value: 'supermarket', en: 'Supermarket', ta: 'சூப்பர்மார்க்கெட் (Supermarket)' },
  { value: 'grocery', en: 'Grocery', ta: 'மளிகைக் கடை (Grocery)' },
  { value: 'minimarket', en: 'Mini-market', ta: 'மினி-மார்க்கெட் (Mini-market)' },
  { value: 'department_store', en: 'Department Store', ta: 'டிபார்ட்மென்ட் ஸ்டோர்' },
  { value: 'kirana', en: 'Kirana', ta: 'கிரானா / சில்லறை கடை' },
  { value: 'other', en: 'Other', ta: 'மற்றவை (Other)' },
] as const;

const GSTIN_REGEX = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;

export const RegisterShopPage: React.FC = () => {
  const { setSessionAndLoad } = useAuth();
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();
  const [form, setForm] = useState({
    ownerFullName: '',
    mobile: '',
    email: '',
    password: '',
    shopName: '',
    businessType: 'supermarket',
    address: '',
    city: '',
    district: 'Chennai',
    state: 'Tamil Nadu',
    pincode: '',
    gstRegistered: false,
    gstin: '',
    preferredLanguage: lang,
  });
  const [error, setError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);

  function updateField<K extends keyof typeof form>(key: K, value: (typeof form)[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
  }

  function validateLocally(cleanMobile: string, cleanPin: string, cleanGstin: string): Record<string, string> {
    const errs: Record<string, string> = {};
    if (form.ownerFullName.trim().length < 2) errs.ownerFullName = lang === 'ta' ? 'குறைந்தது 2 எழுத்துக்கள் தேவை.' : 'Enter at least 2 characters.';
    if (form.shopName.trim().length < 2) errs.shopName = lang === 'ta' ? 'குறைந்தது 2 எழுத்துக்கள் தேவை.' : 'Enter at least 2 characters.';
    if (!/^[0-9+]{10,15}$/.test(cleanMobile)) errs.mobile = lang === 'ta' ? '10–15 இலக்க மொபைல் எண்ணை உள்ளிடவும்.' : 'Enter a valid 10–15 digit mobile number.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) errs.email = lang === 'ta' ? 'சரியான மின்னஞ்சல் முகவரியை உள்ளிடவும்.' : 'Enter a valid email address.';
    if (form.password.length < 8) errs.password = lang === 'ta' ? 'கடவுச்சொல் குறைந்தது 8 எழுத்துக்கள் இருக்க வேண்டும்.' : 'Password must be at least 8 characters.';
    if (form.address.trim().length < 5) errs.address = lang === 'ta' ? 'முகவரி குறைந்தது 5 எழுத்துக்கள் இருக்க வேண்டும்.' : 'Address must be at least 5 characters.';
    if (form.district.trim().length < 2) errs.district = lang === 'ta' ? 'மாவட்டத்தை உள்ளிடவும்.' : 'Enter district name.';
    if (form.state.trim().length < 2) errs.state = lang === 'ta' ? 'மாநிலத்தை உள்ளிடவும்.' : 'Enter state name.';
    if (!/^[0-9]{6}$/.test(cleanPin)) errs.pincode = lang === 'ta' ? 'சரியான 6-இலக்க அஞ்சல் குறியீட்டை உள்ளிடவும்.' : 'Enter a valid 6-digit Indian PIN code.';
    if (form.gstRegistered && !GSTIN_REGEX.test(cleanGstin)) {
      errs.gstin = lang === 'ta' ? 'சரியான 15-எழுத்து GSTIN எண்ணை உள்ளிடவும் (எ.கா. 33ABCDE1234F1Z5).' : 'Enter a valid 15-character GSTIN (e.g. 33ABCDE1234F1Z5).';
    }
    return errs;
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFieldErrors({});

    const cleanMobile = form.mobile.replace(/[\s-]/g, '');
    const cleanPin = form.pincode.replace(/\D/g, '').slice(0, 6);
    const cleanGstin = form.gstin.trim().toUpperCase().replace(/\s/g, '');

    const localErrs = validateLocally(cleanMobile, cleanPin, cleanGstin);
    if (Object.keys(localErrs).length > 0) {
      setFieldErrors(localErrs);
      const summary = Object.entries(localErrs)
        .map(([k, msg]) => `${FIELD_LABELS[k]?.[lang] ?? k}: ${msg}`)
        .join(' · ');
      setError(summary);
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        ...form,
        ownerFullName: form.ownerFullName.trim(),
        shopName: form.shopName.trim(),
        email: form.email.trim().toLowerCase(),
        mobile: cleanMobile,
        address: form.address.trim(),
        city: form.city.trim(),
        district: form.district.trim(),
        state: form.state.trim(),
        pincode: cleanPin,
        gstin: form.gstRegistered ? cleanGstin : undefined,
      };
      const res = await apiRequest<{ sessionToken: string }>('/auth/register-shop', {
        method: 'POST',
        body: payload,
        idempotencyKey: `webreg_${Date.now()}_${payload.email}`,
      });
      // Apply the shop owner's chosen language immediately
      if (form.preferredLanguage === 'ta' || form.preferredLanguage === 'en') {
        setLang(form.preferredLanguage);
      }
      // Clear any previous shop's saved device token before loading the newly registered owner
      setSavedAccount(null);
      await setSessionAndLoad(res.data.sessionToken);
      navigate('/dashboard');
    } catch (err) {
      if (err instanceof ApiClientError) {
        const details = Array.isArray(err.payload.details)
          ? (err.payload.details as Array<{ path?: string; message?: string }>)
          : [];
        if (details.length > 0) {
          const map: Record<string, string> = {};
          const parts: string[] = [];
          for (const d of details) {
            const key = String(d.path ?? '');
            const msg = String(d.message ?? err.message);
            if (key) map[key] = msg;
            parts.push(key ? `${FIELD_LABELS[key]?.[lang] ?? key}: ${msg}` : msg);
          }
          setFieldErrors(map);
          setError(parts.join(' · '));
        } else {
          setError(err.message);
        }
      } else {
        setError(lang === 'ta' ? 'பதிவு தோல்வியடைந்தது. மீண்டும் முயற்சிக்கவும்.' : 'Registration failed. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 px-4 py-10">
      <div className="mx-auto max-w-2xl space-y-6">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-indigo-700">{t.auth.registerTitle}</h1>
            <p className="mt-1 text-sm text-slate-600">{t.auth.registerSubtitle}</p>
          </div>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
          >
            <Globe className="h-3.5 w-3.5" />
            {lang === 'en' ? 'தமிழ்' : 'English'}
          </button>
        </div>

        <Card className="p-6">
          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {error && (
              <div className="md:col-span-2">
                <Alert tone="error">{error}</Alert>
              </div>
            )}
            <div>
              <Input label={`${t.auth.ownerName} *`} value={form.ownerFullName} onChange={(e) => updateField('ownerFullName', e.target.value)} placeholder="Aravind Kumar" />
              {fieldErrors.ownerFullName && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.ownerFullName}</p>}
            </div>
            <div>
              <Input label={`${t.auth.shopName} *`} value={form.shopName} onChange={(e) => updateField('shopName', e.target.value)} placeholder="Sri Murugan Super Mart" />
              {fieldErrors.shopName && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.shopName}</p>}
            </div>
            <div>
              <Input label={`${t.auth.mobile} *`} value={form.mobile} onChange={(e) => updateField('mobile', e.target.value)} placeholder="9840012345" inputMode="tel" />
              {fieldErrors.mobile && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.mobile}</p>}
            </div>
            <div>
              <Input label={`${t.auth.email} *`} type="email" value={form.email} onChange={(e) => updateField('email', e.target.value)} placeholder="owner@yourshop.in" />
              {fieldErrors.email && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.email}</p>}
            </div>
            <div>
              <Input label={`${t.auth.passwordLabel} * (min 8)`} type="password" value={form.password} onChange={(e) => updateField('password', e.target.value)} placeholder="••••••••" />
              {fieldErrors.password && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.password}</p>}
            </div>
            <Select label={t.auth.businessType} value={form.businessType} onChange={(e) => updateField('businessType', e.target.value)}>
              {BUSINESS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>{opt[lang]}</option>
              ))}
            </Select>
            <div className="md:col-span-2">
              <Input label={`${t.auth.address} *`} value={form.address} onChange={(e) => updateField('address', e.target.value)} placeholder="12 Gandhi Road, Near Bus Stand" />
              {fieldErrors.address && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.address}</p>}
            </div>
            <Input label={t.auth.city} value={form.city} onChange={(e) => updateField('city', e.target.value)} placeholder="Chennai" />
            <div>
              <Input label={`${t.auth.district} *`} value={form.district} onChange={(e) => updateField('district', e.target.value)} />
              {fieldErrors.district && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.district}</p>}
            </div>
            <div>
              <Input label={`${t.auth.state} *`} value={form.state} onChange={(e) => updateField('state', e.target.value)} />
              {fieldErrors.state && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.state}</p>}
            </div>
            <div>
              <Input label={`${t.auth.pincode} * (6 digits)`} value={form.pincode} onChange={(e) => updateField('pincode', e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="600001" inputMode="numeric" maxLength={6} />
              {fieldErrors.pincode && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.pincode}</p>}
            </div>
            <Select label={t.auth.preferredLanguage} value={form.preferredLanguage} onChange={(e) => updateField('preferredLanguage', e.target.value as 'ta' | 'en')}>
              <option value="ta">தமிழ் (Tamil)</option>
              <option value="en">English</option>
              <option value="hi">हिन्दी (Hindi)</option>
              <option value="te">తెలుగు (Telugu)</option>
              <option value="ml">മലയാളം (Malayalam)</option>
              <option value="kn">ಕನ್ನಡ (Kannada)</option>
            </Select>
            <div className="flex flex-col justify-end">
              <span className="mb-1 text-xs font-medium text-slate-700">GST</span>
              <label className="flex h-[38px] items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-sm text-slate-700">
                <input type="checkbox" checked={form.gstRegistered} onChange={(e) => updateField('gstRegistered', e.target.checked)} />
                {t.auth.gstRegistered}
              </label>
            </div>
            {form.gstRegistered && (
              <div className="md:col-span-2">
                <Input label={`${t.auth.gstin} *`} value={form.gstin} onChange={(e) => updateField('gstin', e.target.value.toUpperCase())} placeholder="33ABCDE1234F1Z5" maxLength={15} />
                {fieldErrors.gstin && <p className="mt-1 text-[11px] text-rose-600">{fieldErrors.gstin}</p>}
              </div>
            )}
            <div className="md:col-span-2 flex flex-wrap items-center justify-between gap-3 pt-2">
              <Link to="/login" className="text-sm text-slate-600 hover:underline">
                {t.auth.haveAccount}{' '}
                <span className="inline-block whitespace-nowrap font-medium text-indigo-600">{t.auth.signIn}</span>
              </Link>
              <Button type="submit" disabled={submitting}>
                {submitting ? t.common.loading : t.auth.registerShop}
              </Button>
            </div>
          </form>
        </Card>
      </div>
    </div>
  );
};
