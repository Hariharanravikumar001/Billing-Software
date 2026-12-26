import React from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowLeft,
  CheckCircle2,
  ExternalLink,
  Globe,
  Laptop,
  Monitor,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../contexts/I18nContext';
import { Alert, Badge, Card } from '../components/ui';

const GITHUB_REPO = 'https://github.com/Hariharanravikumar001/Billing-Software';
const RELEASES_URL = `${GITHUB_REPO}/releases`;
const ACTIONS_URL = `${GITHUB_REPO}/actions/workflows/build-apps.yml`;
const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2 text-sm font-medium text-white transition hover:bg-indigo-700';
const btnSecondary = 'inline-flex items-center justify-center gap-2 rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-50';

export const DownloadPage: React.FC = () => {
  const { lang, setLang } = useI18n();
  const isTa = lang === 'ta';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          <div className="flex items-center gap-3">
            <Link to="/" className="inline-flex items-center gap-1.5 text-sm font-semibold text-indigo-700 hover:underline">
              <ArrowLeft className="h-4 w-4" />
              Smart Retail OS
            </Link>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(isTa ? 'en' : 'ta')}
              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100"
            >
              <Globe className="h-3.5 w-3.5" />
              {isTa ? 'English' : 'தமிழ்'}
            </button>
            <Link to="/login" className={`${btnSecondary} px-3 py-1.5 text-xs`}>{isTa ? 'உள்நுழை' : 'Sign In'}</Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl space-y-8 px-4 py-12 md:px-6">
        <div className="max-w-2xl space-y-2">
          <Badge tone="indigo">{isTa ? 'பதிவிறக்க மையம்' : 'Software Download Center'}</Badge>
          <h1 className="text-3xl font-extrabold tracking-tight text-slate-900">
            {isTa ? 'Windows, Mac & Android செயலிகள்' : 'Download Smart Retail OS'}
          </h1>
          <p className="text-sm text-slate-600">
            {isTa
              ? 'உடனே பயன்படுத்த இணையதளம்/PWA-ஐ திறக்கவும், அல்லது GitHub Releases / build script மூலம் Windows (.exe), macOS (.dmg) மற்றும் Android (.apk) பதிப்புகளைப் பெறவும்.'
              : 'Launch the live cloud app instantly on any device, or build & download native installers for Windows (.exe), macOS (.dmg), and Android (.apk / Play Store .aab) directly from the official GitHub repository.'}
          </p>
        </div>

        <Alert tone="info">
          {isTa
            ? 'குறிப்பு: Windows (.exe), macOS (.dmg) மற்றும் Android (.apk) கோப்புகள் GitHub Actions / Expo EAS மூலம் உருவாக்கப்பட்டு GitHub Releases-ல் பதிவேற்றப்படும். போலியான பதிவிறக்க இணைப்புகள் எதுவும் இல்லை.'
            : 'Honest release note: Pre-built signed .exe, .dmg, and .apk binaries are produced via GitHub Actions / Expo EAS and published to GitHub Releases. Until you run the build workflow, use the verified build commands below or install the live Android/Desktop PWA instantly.'}
        </Alert>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
          {/* Web & Instant PWA */}
          <Card className="flex flex-col justify-between gap-4 border-emerald-200 bg-white p-6">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
                  <Globe className="h-6 w-6" />
                </div>
                <Badge tone="green">{isTa ? 'நேரடியாக உள்ளது' : 'Live Now'}</Badge>
              </div>
              <h2 className="text-xl font-bold text-slate-900">Web App & Instant Install (PWA)</h2>
              <p className="text-sm text-slate-600">
                {isTa
                  ? 'பதிவிறக்கம் தேவையில்லை. Android Chrome அல்லது Desktop Edge/Chrome-ல் "Install App" மூலம் உடனே பயன்படுத்தலாம்.'
                  : 'Zero download required. Open in Chrome or Edge on Android, Windows, or Mac and tap "Install app / Add to Home screen" for a standalone app icon.'}
              </p>
              <ul className="space-y-1 text-xs text-slate-600">
                <li className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Works on Windows, macOS, Android & iOS</li>
                <li className="flex items-center gap-1.5"><CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> Full Tamil & English UI + 6-digit Quick PIN</li>
              </ul>
            </div>
            <div className="flex flex-wrap gap-2">
              <Link to="/register" className={btnPrimary}>{isTa ? 'கடை பதிவு செய்' : 'Launch & Register Shop'}</Link>
              <Link to="/login" className={btnSecondary}>{isTa ? 'உள்நுழை' : 'Open Login'}</Link>
            </div>
          </Card>

          {/* Android APK / Play Store */}
          <Card className="flex flex-col justify-between gap-4 p-6">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-700">
                  <Smartphone className="h-6 w-6" />
                </div>
                <Badge tone="amber">APK / Play Store .aab</Badge>
              </div>
              <h2 className="text-xl font-bold text-slate-900">Android Mobile App</h2>
              <p className="text-sm text-slate-600">
                Expo React Native Android shell (<code>apps/mobile</code>, SDK 52, package <code>com.smartretailos.app</code>) with hardware back button &amp; offline retry screen.
              </p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] text-emerald-300">
{`cd apps/mobile
npm install
npx eas-cli login
npx eas-cli build --platform android --profile preview`}
              </pre>
              <p className="text-[11px] text-slate-500">For Google Play Store <code>.aab</code>, replace <code>preview</code> with <code>production</code>.</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={RELEASES_URL} target="_blank" rel="noreferrer" className={btnSecondary}>
                <ExternalLink className="h-4 w-4" /> GitHub Releases (.apk)
              </a>
              <a href={ACTIONS_URL} target="_blank" rel="noreferrer" className={btnSecondary}>
                <Terminal className="h-4 w-4" /> Run Cloud Build
              </a>
            </div>
          </Card>

          {/* Windows Desktop */}
          <Card className="flex flex-col justify-between gap-4 p-6">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
                  <Monitor className="h-6 w-6" />
                </div>
                <Badge tone="indigo">Windows 10/11 · .exe</Badge>
              </div>
              <h2 className="text-xl font-bold text-slate-900">Windows Desktop POS</h2>
              <p className="text-sm text-slate-600">
                Electron desktop shell (<code>apps/desktop</code>) with NSIS installer &amp; portable targets, barcode parser, ESC/POS thermal receipt printer helper, and auto-logout when uninstalled.
              </p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] text-sky-300">
{`cd apps/desktop
npm install
npm run dist:win`}
              </pre>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={RELEASES_URL} target="_blank" rel="noreferrer" className={btnSecondary}>
                <ExternalLink className="h-4 w-4" /> GitHub Releases (.exe)
              </a>
              <a href={ACTIONS_URL} target="_blank" rel="noreferrer" className={btnSecondary}>
                <Terminal className="h-4 w-4" /> Build on Actions
              </a>
            </div>
          </Card>

          {/* macOS Desktop */}
          <Card className="flex flex-col justify-between gap-4 p-6">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-slate-100 text-slate-800">
                  <Laptop className="h-6 w-6" />
                </div>
                <Badge tone="indigo">macOS · .dmg / .zip</Badge>
              </div>
              <h2 className="text-xl font-bold text-slate-900">macOS Desktop POS</h2>
              <p className="text-sm text-slate-600">
                Apple Silicon &amp; Intel Electron build (<code>apps/desktop</code>) with native <code>Cmd+P</code> receipt printing, reload shortcuts, single-instance lock, and offline fallback screen.
              </p>
              <pre className="overflow-x-auto rounded-lg bg-slate-900 p-3 text-[11px] text-slate-200">
{`cd apps/desktop
npm install
npm run dist:mac`}
              </pre>
            </div>
            <div className="flex flex-wrap gap-2">
              <a href={RELEASES_URL} target="_blank" rel="noreferrer" className={btnSecondary}>
                <ExternalLink className="h-4 w-4" /> GitHub Releases (.dmg)
              </a>
              <a href={ACTIONS_URL} target="_blank" rel="noreferrer" className={btnSecondary}>
                <Terminal className="h-4 w-4" /> Build on Actions
              </a>
            </div>
          </Card>
        </div>

        <Card className="flex flex-wrap items-center justify-between gap-4 p-6">
          <div>
            <h3 className="text-base font-bold text-slate-900">Source Code & Automated Release Workflow</h3>
            <p className="text-xs text-slate-600">
              All Windows, macOS, and Android builds are produced from <code>.github/workflows/build-apps.yml</code>.
            </p>
          </div>
          <a href={GITHUB_REPO} target="_blank" rel="noreferrer" className={btnSecondary}>
            <ExternalLink className="h-4 w-4" /> View GitHub Repository
          </a>
        </Card>
      </main>
    </div>
  );
};
