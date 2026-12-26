import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bot,
  CheckCircle2,
  Download,
  Globe,
  Laptop,
  Lock,
  Monitor,
  Package,
  ReceiptText,
  ShieldCheck,
  Smartphone,
  Store,
  TrendingUp,
  Users,
  Wallet,
  Warehouse,
} from 'lucide-react';
import { useI18n } from '../contexts/I18nContext';
import { useAuth } from '../contexts/AuthContext';
import { Badge, Card } from '../components/ui';

const GITHUB_URL = 'https://github.com/Hariharanravikumar001/Billing-Software';
const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-700';
const btnSecondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50';

export const LandingPage: React.FC = () => {
  const { lang, setLang } = useI18n();
  const { user } = useAuth();
  const isTa = lang === 'ta';

  const features = [
    {
      icon: ReceiptText,
      title: isTa ? 'வேகமான POS & Walk-in பில்லிங்' : 'Fast POS & Walk-in Billing',
      desc: isTa
        ? 'பார்கோடு ஸ்கேன், Cash/UPI/Card/Bank Transfer/Split, சில்லறை மாற்ற கணக்கீடு, நிறுத்தி வைத்த பில்கள் & தமிழ்/ஆங்கில ரசீதுகள்.'
        : 'Barcode scan, Cash/UPI/Card/Bank Transfer/Split tenders, instant change calculator, hold/resume/discard bills, and Tamil/English receipts.',
    },
    {
      icon: Wallet,
      title: isTa ? 'ஆஃப்லைன் கடன் (Khata) & அட்வான்ஸ்' : 'Offline Credit (Khata) & Advances',
      desc: isTa
        ? 'கவுண்டரில் மட்டுமே கடன் விற்பனை, கடன் வரம்பு பாதுகாப்பு, வாடிக்கையாளர் அட்வான்ஸ் இருப்பு & முழு லெட்ஜர் அறிக்கை.'
        : 'Credit sales strictly at the offline counter with credit limits, prepaid customer advance balances, and complete Khata statements.',
    },
    {
      icon: Package,
      title: isTa ? '6-மொழி பொருட்கள் & படங்கள்' : '6-Language Catalog & Product Images',
      desc: isTa
        ? 'தமிழ், ஆங்கிலம், இந்தி, தெலுங்கு, மலையாளம், கன்னடம் — பொருள் படங்கள், MRP, மொத்த விலை, CSV இறக்குமதி/ஏற்றுமதி & பார்கோடு லேபிள்.'
        : 'Tamil, English, Hindi, Telugu, Malayalam, Kannada with product photos, MRP, wholesale pricing, CSV import/export, and barcode labels.',
    },
    {
      icon: Warehouse,
      title: isTa ? 'FEFO இருப்பு & பேட்ச் கண்காணிப்பு' : 'FEFO Inventory & Expiry Batches',
      desc: isTa
        ? 'மாற்ற முடியாத ஸ்டாக் லெட்ஜர், தொடக்க இருப்பு, சேதப் பதிவு, பேட்ச் எண்கள் மற்றும் காலாவதி எச்சரிக்கை.'
        : 'Authoritative stock ledger, opening stock, wastage tracking, batch numbers, and First-Expiry-First-Out rotation.',
    },
    {
      icon: Store,
      title: isTa ? 'வாடிக்கையாளர் ஆன்லைன் கடை' : 'Customer Online Storefront',
      desc: isTa
        ? 'பெயர்/மொபைல் கட்டாயமில்லை (Guest Checkout), Cash/UPI/Card/Bank Transfer, தமிழ் தேடல் & நேரடி POS இருப்பு ஒத்திசைவு.'
        : 'Optional guest checkout, Cash/UPI/Card/Bank Transfer (no online credit), Tamil product search, pickup/delivery, and order tracking.',
    },
    {
      icon: TrendingUp,
      title: isTa ? 'கொள்முதல், GST & நிதி அறிக்கைகள்' : 'Purchases, GST & Finance',
      desc: isTa
        ? 'PO → ஒப்புதல் → GRN → 3-way பில் → பகுதி கட்டணம், CGST/SGST/IGST சுருக்கம், செலவுகள் & சமநிலை ஜர்னல்.'
        : 'PO → Approve → GRN → 3-way matched Bill → partial payments, CGST/SGST/IGST reports, expenses, Trial Balance, and CSV exports.',
    },
    {
      icon: Bot,
      title: isTa ? 'ShopGPT AI, FreshGuard & ProfitGuard' : 'ShopGPT AI, FreshGuard & ProfitGuard',
      desc: isTa
        ? 'தமிழ்/ஆங்கில வணிக கேள்விகள், காலாவதி தள்ளுபடி பரிந்துரை, குறைந்த லாப எச்சரிக்கை & பில் OCR வரைவு.'
        : 'Tamil & English business commands with RBAC/confirmation gates, expiry markdown tips, anomaly alerts, and invoice OCR drafts.',
    },
    {
      icon: Lock,
      title: isTa ? 'ஒருமுறை உள்நுழைவு & 6-இலக்க PIN' : 'One-Time Login & 6-Digit Quick PIN',
      desc: isTa
        ? 'முதல் முறை மின்னஞ்சல்/கடவுச்சொல். பிறகு நம்பகமான சாதனத்தில் 6-இலக்க PIN மூலம் உடனே திறக்கலாம்; uninstall செய்தால் தானாக வெளியேறும்.'
        : 'Sign in once with email/password, then unlock instantaneously with a hashed 6-digit PIN on trusted devices (auto-logs out on uninstall).',
    },
    {
      icon: Users,
      title: isTa ? '10 பொறுப்புகள் & ஊழியர் வருகைப்பதிவு' : '10 System Roles & Attendance',
      desc: isTa
        ? 'Owner முதல் Cashier, Auditor வரை பின்தள அனுமதி பாதுகாப்பு, கிளை/கவுண்டர் நிர்வாகம் & வருகைப்பதிவு Clock In/Out.'
        : 'Backend-enforced RBAC across 10 roles, multi-branch POS registers, immutable audit trail, and employee clock-in/out.',
    },
  ];

  const platforms = [
    { icon: Monitor, name: 'Windows POS', meta: 'Windows 10/11 · .exe' },
    { icon: Laptop, name: 'macOS POS', meta: 'Apple Silicon & Intel · .dmg' },
    { icon: Smartphone, name: 'Android Mobile', meta: 'APK & Play Store .aab' },
    { icon: Globe, name: 'Web Admin & Store', meta: isTa ? 'உடனே பயன்படுத்தலாம்' : 'Live Cloud · Zero Install' },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-700 text-xs font-extrabold text-white shadow-sm">
              POS
            </div>
            <div>
              <div className="text-base font-bold leading-tight text-indigo-700">Smart Retail OS</div>
              <div className="hidden text-[10px] font-medium text-slate-500 sm:block">
                {isTa ? 'பன்மொழி சில்லறை வணிக இயங்குதளம்' : 'AI Multilingual Retail Platform'}
              </div>
            </div>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <a href="#features" className="hover:text-indigo-700">{isTa ? 'வசதிகள்' : 'Features'}</a>
            <Link to="/download" className="hover:text-indigo-700">{isTa ? 'பதிவிறக்கம்' : 'Download'}</Link>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="hover:text-indigo-700">GitHub</a>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(isTa ? 'en' : 'ta')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Globe className="h-3.5 w-3.5" />
              {isTa ? 'English' : 'தமிழ்'}
            </button>
            {user ? (
              <Link to="/dashboard" className={btnPrimary}>
                {isTa ? 'முகப்புக்குச் செல்' : 'Go to Dashboard'}
              </Link>
            ) : (
              <>
                <Link to="/login" className={`${btnSecondary} px-3 py-1.5 text-xs md:text-sm`}>
                  {isTa ? 'உள்நுழை' : 'Sign In'}
                </Link>
                <Link to="/register" className={`${btnPrimary} hidden px-3.5 py-1.5 text-xs sm:inline-flex md:text-sm`}>
                  {isTa ? 'இலவசமாகத் தொடங்கு' : 'Start Free'}
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Hero Section */}
      <section className="border-b border-slate-200 bg-gradient-to-b from-white via-indigo-50/40 to-slate-50">
        <div className="mx-auto grid max-w-6xl grid-cols-1 items-center gap-10 px-4 py-14 md:px-6 lg:grid-cols-2 lg:py-20">
          <div className="space-y-6">
            <Badge tone="indigo">
              {isTa ? 'Zoho Catalyst கிளவுட் · இலவச அறிமுகம்' : 'Powered by Zoho Catalyst · Free Launch'}
            </Badge>
            <h1 className={`text-3xl font-extrabold tracking-tight text-slate-900 sm:text-4xl lg:text-5xl ${isTa ? 'leading-[1.35]' : 'leading-tight'}`}>
              {isTa ? (
                <>உங்கள் கடைக்கு தேவையான <span className="text-indigo-700">முழுமையான POS & வணிக இயங்குதளம்</span></>
              ) : (
                <>One Operating System for <span className="text-indigo-700">Every Retail Business Activity</span></>
              )}
            </h1>
            <p className="max-w-xl text-base leading-relaxed text-slate-600">
              {isTa
                ? 'சூப்பர்மார்க்கெட், மளிகைக் கடை & சில்லறை வணிகர்களுக்கான தமிழ்/ஆங்கில பில்லிங், கடன்/அட்வான்ஸ் (Khata), FEFO இருப்பு, கொள்முதல், GST அறிக்கைகள், ஆன்லைன் கடை மற்றும் ShopGPT AI.'
                : 'Built for Indian supermarkets, grocery shops, and retail stores. Multilingual Tamil/English billing, offline-only Khata & customer advances, FEFO inventory, GST reports, online ordering, and AI intelligence.'}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to={user ? '/dashboard' : '/register'} className={`${btnPrimary} px-5 py-3 font-semibold shadow-sm`}>
                {user ? (isTa ? 'முகப்புக்குச் செல்' : 'Open Dashboard') : (isTa ? 'இலவச கடை கணக்கு உருவாக்கு' : 'Register Free Shop')}
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/download" className={`${btnSecondary} px-5 py-3 font-semibold`}>
                <Download className="h-4 w-4" />
                {isTa ? 'Win / Mac / Android பதிவிறக்கம்' : 'Download Win / Mac / Android'}
              </Link>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 pt-1 text-xs font-medium text-slate-600">
              <span className="inline-flex items-center gap-1.5"><CheckCircle2 className="h-4 w-4 text-emerald-600" /> {isTa ? 'கிரெடிட் கார்டு தேவையில்லை' : 'Free Launch — No Card Needed'}</span>
              <span className="inline-flex items-center gap-1.5"><ShieldCheck className="h-4 w-4 text-indigo-600" /> {isTa ? '10 பொறுப்புகள் & தனித்தனி தரவு பாதுகாப்பு' : '10-Role RBAC & Tenant Isolation'}</span>
            </div>
          </div>

          {/* Interactive-looking Live POS Snapshot Card */}
          <Card className="overflow-hidden border-slate-200 bg-white shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 bg-slate-900 px-4 py-2.5 text-xs text-white">
              <span className="font-semibold">Smart Retail OS — Counter POS</span>
              <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[11px] font-medium text-emerald-300">Live Cloud</span>
            </div>
            <div className="space-y-3 p-5 text-sm">
              <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">பொன்னி அரிசி 1கிலோ</div>
                  <div className="text-xs text-slate-500">Ponni Rice 1kg · GST 5%</div>
                </div>
                <span className="font-bold text-indigo-700">₹60.00</span>
              </div>
              <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50 px-3.5 py-2.5">
                <div>
                  <div className="font-semibold text-slate-900">ஆச்சி மிளகாய் தூள் 100g</div>
                  <div className="text-xs text-slate-500">Aachi Chilli Powder · GST 5%</div>
                </div>
                <span className="font-bold text-indigo-700">₹38.00</span>
              </div>
              <div className="space-y-1 border-t border-dashed border-slate-200 pt-3 text-xs text-slate-600">
                <div className="flex justify-between"><span>CGST (2.5%)</span><span>₹2.33</span></div>
                <div className="flex justify-between"><span>SGST (2.5%)</span><span>₹2.34</span></div>
                <div className="flex justify-between pt-1 text-base font-extrabold text-slate-900">
                  <span>{isTa ? 'மொத்த தொகை' : 'Grand Total'}</span>
                  <span>₹98.00</span>
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center text-[11px] font-semibold">
                <div className="rounded-lg bg-emerald-50 py-2 text-emerald-800">Cash / Change</div>
                <div className="rounded-lg bg-indigo-50 py-2 text-indigo-800">UPI / Card</div>
                <div className="rounded-lg bg-amber-50 py-2 text-amber-800">Khata / Advance</div>
              </div>
            </div>
          </Card>
        </div>
      </section>

      {/* Platforms Strip */}
      <section className="mx-auto max-w-6xl px-4 py-10 md:px-6">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
          {platforms.map(({ icon: Icon, name, meta }) => (
            <Link key={name} to="/download" className="group">
              <Card className="flex items-center gap-3 p-4 transition group-hover:border-indigo-300 group-hover:shadow-md">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                  <Icon className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold text-slate-900">{name}</div>
                  <div className="truncate text-[11px] text-slate-500">{meta}</div>
                </div>
              </Card>
            </Link>
          ))}
        </div>
      </section>

      {/* Features Grid */}
      <section id="features" className="mx-auto max-w-6xl px-4 py-12 md:px-6">
        <div className="mb-10 max-w-2xl">
          <h2 className="text-2xl font-extrabold text-slate-900 sm:text-3xl">
            {isTa ? 'அனைத்து வணிக செயல்பாடுகளும் ஒரே இடத்தில்' : 'Everything Your Retail Shop Needs'}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            {isTa
              ? 'ஆஃப்லைன் கவுண்டர் பில்லிங் முதல் ஆன்லைன் கடை & GST கணக்குகள் வரை.'
              : 'Real, backend-backed workflows verified with automated tests and live Zoho Catalyst Data Store.'}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
          {features.map(({ icon: Icon, title, desc }) => (
            <Card key={title} className="space-y-3 p-5 transition hover:border-indigo-200 hover:shadow-md">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                <Icon className="h-5 w-5" />
              </div>
              <h3 className="text-base font-bold text-slate-900">{title}</h3>
              <p className="text-sm leading-relaxed text-slate-600">{desc}</p>
            </Card>
          ))}
        </div>
      </section>

      {/* CTA Banner */}
      <section className="mx-auto max-w-6xl px-4 pb-16 pt-6 md:px-6">
        <Card className="flex flex-col items-start justify-between gap-6 border-indigo-200 bg-indigo-700 p-8 text-white md:flex-row md:items-center">
          <div className="space-y-2">
            <h2 className="text-2xl font-extrabold">
              {isTa ? 'இன்றே உங்கள் கடையை டிஜிட்டல் ஆக்குங்கள்' : 'Ready to Modernize Your Retail Counter?'}
            </h2>
            <p className="text-sm text-indigo-100">
              {isTa
                ? 'இலவச அறிமுக திட்டம் — கிளைகள், ஊழியர்கள் & முழு POS வசதிகள்.'
                : 'Start free during launch — provision your shop, primary branch, counter, and 10 roles in seconds.'}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Link
              to={user ? '/dashboard' : '/register'}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-white px-4 py-2 text-sm font-semibold text-indigo-800 transition hover:bg-indigo-50"
            >
              {user ? (isTa ? 'முகப்புக்குச் செல்' : 'Open Dashboard') : (isTa ? 'கடை பதிவு செய்' : 'Create Free Account')}
            </Link>
            <Link
              to="/download"
              className="inline-flex items-center justify-center gap-2 rounded-lg border border-indigo-300 bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-500"
            >
              <Download className="h-4 w-4" />
              {isTa ? 'பதிவிறக்கப் பக்கம்' : 'Downloads'}
            </Link>
          </div>
        </Card>
      </section>

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-4 py-6 text-xs text-slate-500 md:px-6">
          <span>© {new Date().getFullYear()} Smart Retail OS · Built on Zoho Catalyst</span>
          <div className="flex flex-wrap gap-4">
            <Link to="/download" className="hover:text-indigo-700">Download Apps</Link>
            <Link to="/login" className="hover:text-indigo-700">Sign In</Link>
            <Link to="/register" className="hover:text-indigo-700">Register Shop</Link>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="hover:text-indigo-700">GitHub</a>
          </div>
        </div>
      </footer>
    </div>
  );
};
