import React from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import { Bot, Building2, ClipboardList, FileSpreadsheet, Globe, KeyRound, LayoutDashboard, Lock, LogOut, Menu, Package, Plug, ReceiptText, Settings, ShieldAlert, ShieldCheck, ShoppingBag, Store, UserRound, Users, Wallet, Warehouse, X } from 'lucide-react';
import { useAuth } from '../contexts/AuthContext';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Button, Modal } from './ui';

export const Layout: React.FC = () => {
  const { user, savedAccount, hasPermission, saveDevicePin, lockCounter, logout } = useAuth();
  const { t, lang, setLang } = useI18n();
  const [mobileMenuOpen, setMobileMenuOpen] = React.useState(false);
  const [showPinSetup, setShowPinSetup] = React.useState(false);
  const [pinInput, setPinInput] = React.useState('');
  const [pinConfirm, setPinConfirm] = React.useState('');
  const [pinError, setPinError] = React.useState<string | null>(null);
  const [pinSuccess, setPinSuccess] = React.useState<string | null>(null);

  // Prompt newly logged-in owner/staff once to save this device + set a 6-digit Quick Unlock PIN
  const needsPinPrompt = Boolean(user?.employee && (!savedAccount?.hasPinSet || savedAccount.email !== user.email));

  async function handleSavePin(e: React.FormEvent) {
    e.preventDefault();
    setPinError(null);
    setPinSuccess(null);
    if (!/^[0-9]{6}$/.test(pinInput)) {
      setPinError(lang === 'ta' ? 'சரியாக 6 இலக்க எண்களை உள்ளிடவும்.' : 'PIN must be exactly 6 digits.');
      return;
    }
    if (pinInput !== pinConfirm) {
      setPinError(lang === 'ta' ? 'இரண்டு PIN எண்களும் பொருந்தவில்லை.' : 'PINs do not match.');
      return;
    }
    try {
      await saveDevicePin(pinInput, `${String(user?.tenant?.shop_name ?? 'Shop')} Counter`);
      setPinSuccess(lang === 'ta' ? '6-இலக்க PIN சேமிக்கப்பட்டது! அடுத்த முறை விரைவாக உள்நுழையலாம்.' : '6-digit Quick Unlock PIN saved on this device!');
      setPinInput('');
      setPinConfirm('');
      setTimeout(() => setShowPinSetup(false), 900);
    } catch (err) {
      setPinError(err instanceof Error ? err.message : 'Failed to save PIN');
    }
  }

  const navItems = [
    { to: '/dashboard', label: t.nav.dashboard, icon: LayoutDashboard, show: true },
    { to: '/pos', label: t.nav.pos, icon: ReceiptText, show: hasPermission('pos.access') },
    { to: '/sales', label: lang === 'ta' ? 'விற்பனை & திரும்பப்பெறல்' : 'Sales & Returns', icon: FileSpreadsheet, show: hasPermission('sales.view') },
    { to: '/orders', label: lang === 'ta' ? 'ஆன்லைன் ஆர்டர்கள்' : 'Online Orders', icon: Store, show: hasPermission('sales.view') },
    { to: '/products', label: t.nav.products, icon: Package, show: hasPermission('products.view') },
    { to: '/inventory', label: t.nav.inventory, icon: Warehouse, show: hasPermission('inventory.view') },
    { to: '/purchases', label: t.nav.purchases, icon: ShoppingBag, show: hasPermission('purchases.view') },
    { to: '/customers', label: t.nav.customers, icon: UserRound, show: hasPermission('customers.view') },
    { to: '/finance', label: t.nav.finance, icon: Wallet, show: hasPermission('finance.view') || hasPermission('reports.view') },
    { to: '/ai', label: t.nav.ai, icon: Bot, show: hasPermission('ai.use') },
    { to: '/integrations', label: t.nav.integrations, icon: Plug, show: hasPermission('settings.view') },
    { to: '/branches', label: t.nav.branches, icon: Building2, show: hasPermission('branches.view') },
    { to: '/employees', label: t.nav.employees, icon: Users, show: hasPermission('employees.view') },
    { to: '/roles', label: t.nav.roles, icon: ShieldCheck, show: hasPermission('roles.view') },
    { to: '/audit-logs', label: t.nav.auditLogs, icon: ClipboardList, show: hasPermission('audit.view') },
    { to: '/settings', label: t.nav.settings, icon: Settings, show: hasPermission('settings.view') },
    { to: '/super-admin', label: t.nav.superAdmin, icon: ShieldAlert, show: Boolean(user?.isSuperAdmin) },
  ].filter((item) => item.show);

  const shopName = String(user?.tenant?.shop_name ?? t.appName);

  return (
    <div className="flex min-h-screen bg-slate-50">
      {/* Mobile Slide-Out Navigation Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="fixed inset-0 bg-slate-900/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative z-10 flex w-64 max-w-[82vw] flex-col bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3.5">
              <div>
                <div className="text-sm font-bold text-indigo-700">{t.appName}</div>
                <div className="truncate text-[11px] text-slate-500">{shopName}</div>
              </div>
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setMobileMenuOpen(false)}
                className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="flex-1 space-y-0.5 overflow-y-auto p-2">
              {navItems.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  end={to === '/dashboard'}
                  onClick={() => setMobileMenuOpen(false)}
                  className={({ isActive }) =>
                    `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition ${
                      isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                    }`
                  }
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{label}</span>
                </NavLink>
              ))}
            </nav>
            <div className="border-t border-slate-200 p-2">
              {savedAccount?.hasPinSet && (
                <button
                  onClick={() => { setMobileMenuOpen(false); void lockCounter(); }}
                  className="mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                >
                  <Lock className="h-3.5 w-3.5" />
                  {lang === 'ta' ? 'கவுண்டர் பூட்டு (PIN)' : 'Lock Counter (PIN)'}
                </button>
              )}
              <button
                onClick={() => { setMobileMenuOpen(false); setPinError(null); setPinSuccess(null); setShowPinSetup(true); }}
                className="mb-1 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
              >
                <KeyRound className="h-3.5 w-3.5" />
                {savedAccount?.hasPinSet ? (lang === 'ta' ? '6-இலக்க PIN மாற்று' : 'Change 6-Digit PIN') : (lang === 'ta' ? '6-இலக்க PIN அமை' : 'Set 6-Digit PIN')}
              </button>
              <button
                onClick={() => { setMobileMenuOpen(false); void logout(true); }}
                className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-rose-700 hover:bg-rose-50"
              >
                <LogOut className="h-3.5 w-3.5" />
                {t.nav.logout}
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Sticky Full-Height Sidebar (Sign out stays visible inside 800px height!) */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white md:flex">
        <div className="border-b border-slate-200 px-5 py-3">
          <div className="text-base font-bold text-indigo-700">{t.appName}</div>
          <div className="mt-0.5 truncate text-xs text-slate-500">{shopName}</div>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-2.5">
          {navItems.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === '/dashboard'}
              className={({ isActive }) =>
                `flex items-center gap-2.5 rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                  isActive ? 'bg-indigo-50 text-indigo-700' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span className="truncate">{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-200 bg-white p-2.5">
          <div className="mb-1.5 flex items-center justify-between gap-2 px-2">
            <span className="truncate text-[11px] font-medium text-slate-700" title={user?.email ?? user?.userId}>
              {user?.email ?? user?.userId}
            </span>
            <Badge tone="indigo">{user?.roleCode}</Badge>
          </div>
          {savedAccount?.hasPinSet && (
            <button
              onClick={() => void lockCounter()}
              className="mb-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
            >
              <Lock className="h-3.5 w-3.5" />
              {lang === 'ta' ? 'கவுண்டர் பூட்டு (PIN)' : 'Lock Counter (PIN)'}
            </button>
          )}
          <button
            onClick={() => { setPinError(null); setPinSuccess(null); setShowPinSetup(true); }}
            className="mb-0.5 flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-100"
          >
            <KeyRound className="h-3.5 w-3.5" />
            {savedAccount?.hasPinSet ? (lang === 'ta' ? '6-இலக்க PIN மாற்று' : 'Change 6-Digit PIN') : (lang === 'ta' ? '6-இலக்க PIN அமை' : 'Set 6-Digit PIN')}
          </button>
          <button
            onClick={() => void logout(true)}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-rose-50 hover:text-rose-700"
          >
            <LogOut className="h-3.5 w-3.5" />
            {t.nav.logout}
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white px-4 md:px-6">
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              type="button"
              aria-label="Open navigation menu"
              onClick={() => setMobileMenuOpen(true)}
              className="rounded-lg border border-slate-200 p-1.5 text-slate-700 hover:bg-slate-100 md:hidden"
            >
              <Menu className="h-5 w-5" />
            </button>
            <span className="truncate text-sm font-semibold text-slate-800">{shopName}</span>
            <span className="hidden sm:inline-flex"><Badge tone="green">{t.nav.phaseBadge}</Badge></span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              onClick={() => setLang(lang === 'en' ? 'ta' : 'en')}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Globe className="h-3.5 w-3.5" />
              {lang === 'en' ? 'தமிழ்' : 'English'}
            </button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-6xl flex-1 p-6">
          {needsPinPrompt && (
            <div className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-900">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 shrink-0 text-indigo-700" />
                <span>
                  {lang === 'ta'
                    ? 'இந்த சாதனத்தில் கணக்கு சேமிக்கப்பட்டு அடுத்த முறை 6-இலக்க PIN மூலம் உள்நுழைய அமைக்கவும்.'
                    : 'Save this shop account on this device and set a 6-digit Quick Unlock PIN (auto-logs out on uninstall).'}
                </span>
              </div>
              <Button onClick={() => setShowPinSetup(true)} className="px-3 py-1.5 text-xs">
                {lang === 'ta' ? '6-இலக்க PIN அமை' : 'Set 6-Digit PIN'}
              </Button>
            </div>
          )}
          <Outlet />
        </main>
        <Modal
          open={showPinSetup}
          title={lang === 'ta' ? '6-இலக்க விரைவு PIN அமைக்கவும்' : 'Set 6-Digit Quick Unlock PIN'}
          onClose={() => setShowPinSetup(false)}
          maxWidth="max-w-sm"
        >
          <form onSubmit={(e) => void handleSavePin(e)} className="space-y-3">
            <p className="text-xs text-slate-600">
              {lang === 'ta'
                ? 'மின்னஞ்சல் & கடவுச்சொல் ஒரு முறை மட்டுமே. அடுத்த முறை இந்த 6-இலக்க PIN மூலம் உடனே திறக்கலாம்.'
                : 'After this one-time setup, reopen the app and unlock instantly with your 6-digit PIN. Uninstalling automatically logs out.'}
            </p>
            {pinError && <Alert tone="error">{pinError}</Alert>}
            {pinSuccess && <Alert tone="success">{pinSuccess}</Alert>}
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={lang === 'ta' ? 'புதிய 6-இலக்க PIN' : 'New 6-digit PIN'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.4em]"
              required
            />
            <input
              type="password"
              inputMode="numeric"
              maxLength={6}
              value={pinConfirm}
              onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 6))}
              placeholder={lang === 'ta' ? 'PIN உறுதிப்படுத்து' : 'Confirm 6-digit PIN'}
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-center font-mono text-lg tracking-[0.4em]"
              required
            />
            <Button type="submit" className="w-full">
              {lang === 'ta' ? 'சாதனத்தில் PIN சேமி' : 'Save PIN & Trust This Device'}
            </Button>
          </form>
        </Modal>
      </div>
    </div>
  );
};
