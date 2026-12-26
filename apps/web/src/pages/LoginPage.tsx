import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Globe, KeyRound, LogOut, ShieldCheck } from 'lucide-react';
import { apiRequest, ApiClientError, setSavedAccount } from '../lib/api';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Card, Input } from '../components/ui';

export const LoginPage: React.FC = () => {
  const { setSessionAndLoad, savedAccount, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const navigate = useNavigate();

  // If this device has a saved account with a 6-digit PIN configured, default directly to fast PIN Unlock!
  const [mode, setMode] = useState<'pin' | 'password'>(savedAccount?.hasPinSet ? 'pin' : 'password');
  const [pin, setPin] = useState('');
  const [identifier, setIdentifier] = useState(savedAccount?.email ?? '');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handlePasswordLogin(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ sessionToken: string }>('/auth/login', {
        method: 'POST',
        body: { identifier, password },
      });
      await setSessionAndLoad(res.data.sessionToken);
      navigate('/dashboard');
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePinUnlock(e: React.FormEvent) {
    e.preventDefault();
    if (!savedAccount) return;
    setError(null);
    setSubmitting(true);
    try {
      const res = await apiRequest<{ sessionToken: string }>('/auth/pin/unlock', {
        method: 'POST',
        deviceToken: savedAccount.deviceToken,
        body: { employeeCode: savedAccount.employeeCode, pin },
      });
      await setSessionAndLoad(res.data.sessionToken);
      navigate('/dashboard');
    } catch (err) {
      setPin('');
      setError(err instanceof ApiClientError ? err.message : 'PIN unlock failed');
    } finally {
      setSubmitting(false);
    }
  }

  function handleForgetAccount() {
    setSavedAccount(null);
    void logout(true);
    setIdentifier('');
    setPassword('');
    setPin('');
    setMode('password');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-2xl font-bold text-indigo-700">{t.appName}</h1>
            <p className="mt-1 text-xs text-slate-500">{t.tagline}</p>
          </div>
          <button
            type="button"
            onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
            className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            <Globe className="h-3.5 w-3.5" />
            {lang === 'en' ? 'தமிழ்' : 'English'}
          </button>
        </div>

        <Card className="p-6">
          {mode === 'pin' && savedAccount ? (
            <div className="space-y-5">
              <div className="flex items-start justify-between gap-3 rounded-xl border border-indigo-100 bg-indigo-50 p-3.5">
                <div>
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-indigo-700">
                    <ShieldCheck className="h-4 w-4" />
                    {lang === 'ta' ? 'நம்பகமான சாதனம் — விரைவு PIN உள்நுழைவு' : 'Trusted Device — Quick PIN Unlock'}
                  </div>
                  <div className="mt-1 text-sm font-bold text-slate-900">{savedAccount.shopName}</div>
                  <div className="text-xs text-slate-600">{savedAccount.employeeName} · {savedAccount.email}</div>
                </div>
                <Badge tone="indigo">{savedAccount.employeeCode}</Badge>
              </div>

              <form onSubmit={(e) => void handlePinUnlock(e)} className="space-y-4">
                {error && <Alert tone="error">{error}</Alert>}
                <div>
                  <label className="mb-1.5 block text-center text-xs font-semibold text-slate-600">
                    {lang === 'ta' ? 'உங்கள் 6-இலக்க PIN எண்ணை உள்ளிடவும்' : 'Enter your 6-digit Quick Unlock PIN'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    value={pin}
                    onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                    placeholder="••••••"
                    autoFocus
                    required
                    className="w-full rounded-xl border-2 border-indigo-200 bg-white px-4 py-3 text-center font-mono text-2xl font-bold tracking-[0.5em] text-slate-900 focus:border-indigo-600 focus:outline-none"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', '⌫'].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => {
                        if (k === 'C') setPin('');
                        else if (k === '⌫') setPin((p) => p.slice(0, -1));
                        else setPin((p) => (p.length < 6 ? p + k : p));
                      }}
                      className="rounded-lg border border-slate-200 bg-slate-50 py-2.5 text-base font-bold text-slate-800 hover:bg-indigo-50"
                    >
                      {k}
                    </button>
                  ))}
                </div>
                <Button type="submit" disabled={submitting || pin.length !== 6} className="w-full">
                  <KeyRound className="h-4 w-4" />
                  {submitting ? t.common.loading : (lang === 'ta' ? 'PIN மூலம் திற' : 'Unlock Shop')}
                </Button>
              </form>

              <div className="flex items-center justify-between border-t border-slate-100 pt-4 text-xs">
                <button type="button" onClick={() => setMode('password')} className="font-medium text-indigo-600 hover:underline">
                  {lang === 'ta' ? 'மின்னஞ்சல் & கடவுச்சொல் பயன்படுத்து' : 'Use Email & Password'}
                </button>
                <button type="button" onClick={handleForgetAccount} className="inline-flex items-center gap-1 font-medium text-rose-600 hover:underline">
                  <LogOut className="h-3 w-3" />
                  {lang === 'ta' ? 'கணக்கை மாற்று' : 'Forget Account'}
                </button>
              </div>
              <p className="text-center text-[11px] text-slate-400">
                {lang === 'ta'
                  ? 'மென்பொருளை uninstall செய்தால் அல்லது சாதனத்தை நீக்கினால் தானாக வெளியேறிவிடும்.'
                  : 'Uninstalling the desktop app or clearing device storage automatically logs out and requires Email + Password again.'}
              </p>
            </div>
          ) : (
            <>
              <h2 className="text-lg font-semibold text-slate-900">{t.auth.loginTitle}</h2>
              <p className="mt-1 text-sm text-slate-500">
                {lang === 'ta'
                  ? 'முதல் முறை மின்னஞ்சல்/கடவுச்சொல் மூலம் உள்நுழையவும் — பிறகு 6-இலக்க PIN அமைக்கலாம்'
                  : 'One-time sign-in with email & password — then enable 6-digit Quick PIN unlock on this device'}
              </p>

              <form onSubmit={(e) => void handlePasswordLogin(e)} className="mt-5 space-y-4">
                {error && <Alert tone="error">{error}</Alert>}
                <Input
                  label={t.auth.identifierLabel}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="owner@shop.in"
                  required
                />
                <Input
                  label={t.auth.passwordLabel}
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <Button type="submit" disabled={submitting} className="w-full">
                  {submitting ? t.common.loading : t.auth.signIn}
                </Button>
              </form>

              {savedAccount?.hasPinSet && (
                <button
                  type="button"
                  onClick={() => setMode('pin')}
                  className="mt-3 w-full text-center text-xs font-medium text-indigo-600 hover:underline"
                >
                  {lang === 'ta' ? '← 6-இலக்க PIN உள்நுழைவுக்கு திரும்பு' : '← Back to 6-digit PIN Unlock'}
                </button>
              )}

              <p className="mt-5 text-center text-sm text-slate-600">
                {t.auth.newShop}{' '}
                <Link to="/register" className="inline-block whitespace-nowrap font-medium text-indigo-600 hover:underline">
                  {t.auth.registerShop}
                </Link>
              </p>
              <div className="mt-3 flex items-center justify-center gap-4 border-t border-slate-100 pt-3 text-xs text-slate-500">
                <Link to="/" className="hover:text-indigo-700 hover:underline">Product Overview</Link>
                <Link to="/download" className="hover:text-indigo-700 hover:underline">Download Win / Mac / Android</Link>
              </div>
            </>
          )}
        </Card>
      </div>
    </div>
  );
};
