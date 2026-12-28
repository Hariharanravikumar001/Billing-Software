import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import QRCode from 'qrcode';
import {
  Apple,
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Globe,
  Monitor,
  QrCode,
  Smartphone,
  Terminal,
} from 'lucide-react';
import { useI18n } from '../contexts/I18nContext';
import { useAuth } from '../contexts/AuthContext';
import { RELEASE_CONFIG } from '../config/releases';
import { Modal } from '../components/ui';

type PlatformId = 'macos' | 'windows' | 'linux' | 'android' | 'web';

function detectPlatform(): PlatformId {
  if (typeof navigator === 'undefined') return 'windows';
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes('android')) return 'android';
  if (ua.includes('mac os') || ua.includes('macintosh')) return 'macos';
  if (ua.includes('linux')) return 'linux';
  return 'windows';
}

const CopySnippet: React.FC<{ label: string; command: string }> = ({ label, command }) => {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  }

  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5 text-xs font-medium text-slate-600">
        <Terminal className="h-3.5 w-3.5 text-slate-400" />
        <span>{label}</span>
      </div>
      <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5">
        <code className="overflow-x-auto whitespace-nowrap font-mono text-xs text-slate-800">{command}</code>
        <button
          type="button"
          onClick={() => void handleCopy()}
          aria-label={`Copy ${label}`}
          className="shrink-0 rounded-lg p-1.5 text-slate-500 transition hover:bg-white hover:text-slate-900"
        >
          {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </button>
      </div>
    </div>
  );
};

export const DownloadPage: React.FC = () => {
  const { lang, setLang } = useI18n();
  const { user } = useAuth();
  const isTa = lang === 'ta';
  const [tab, setTab] = useState<PlatformId>(() => detectPlatform());
  const [qrOpen, setQrOpen] = useState(false);

  const tabs: Array<{ id: PlatformId; label: string; icon: React.ComponentType<{ className?: string }> }> = useMemo(
    () => [
      { id: 'macos', label: 'macOS', icon: Apple },
      { id: 'windows', label: 'Windows', icon: Monitor },
      { id: 'linux', label: 'Linux', icon: Terminal },
      { id: 'android', label: 'Android', icon: Smartphone },
      { id: 'web', label: isTa ? 'இணையம் (Web)' : 'Web App', icon: Globe },
    ],
    [isTa],
  );

  const qrTargetUrl = RELEASE_CONFIG.playStoreUrl || RELEASE_CONFIG.webAppUrl;
  const [qrDataUrl, setQrDataUrl] = useState<string>('');

  useEffect(() => {
    let active = true;
    QRCode.toDataURL(qrTargetUrl, { width: 240, margin: 2, color: { dark: '#0f172a', light: '#ffffff' } })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });
    return () => {
      active = false;
    };
  }, [qrTargetUrl]);

  const hasPlayStore = Boolean(RELEASE_CONFIG.playStoreUrl);

  return (
    <div
      className="min-h-screen text-slate-900"
      style={{
        background:
          'radial-gradient(ellipse 85% 55% at 50% -5%, rgba(191, 219, 254, 0.72), rgba(241, 245, 249, 0.65) 55%, #f8fafc 100%)',
      }}
    >
      {/* Top Navbar */}
      <header className="sticky top-0 z-40 border-b border-slate-200/70 bg-white/80 backdrop-blur-md">
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 md:px-6">
          <Link to="/" className="flex items-center gap-2.5">
            <img
              src="./app-icon.png"
              alt="Smart Retail OS"
              onError={(e) => {
                (e.currentTarget as HTMLImageElement).src = './icon.svg';
              }}
              className="h-8 w-8 rounded-lg shadow-sm"
            />
            <span className="text-base font-bold tracking-tight text-slate-900">Smart Retail OS</span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm font-medium text-slate-600 md:flex">
            <Link to="/" className="hover:text-slate-900">{isTa ? 'முகப்பு' : 'Overview'}</Link>
            <Link to="/download" className="font-semibold text-slate-900">{isTa ? 'பதிவிறக்கம்' : 'Downloads'}</Link>
            <Link to="/register" className="hover:text-slate-900">{isTa ? 'கடை பதிவு' : 'Register Shop'}</Link>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setLang(isTa ? 'en' : 'ta')}
              className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              <Globe className="h-3.5 w-3.5" />
              {isTa ? 'EN' : 'தமிழ்'}
            </button>
            <Link
              to={user ? '/dashboard' : '/login'}
              className="inline-flex items-center gap-1 rounded-full border border-slate-300 bg-white px-4 py-1.5 text-xs font-semibold text-slate-800 transition hover:bg-slate-50"
            >
              {user ? (isTa ? 'டாஷ்போர்டு' : 'Dashboard') : (isTa ? 'திறக்க' : 'Open web app')}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
            <a
              href="#platform-panel"
              className="hidden items-center gap-1.5 rounded-full bg-slate-900 px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-slate-800 sm:inline-flex"
            >
              {isTa ? 'பதிவிறக்கம்' : 'Download'}
              <Download className="h-3.5 w-3.5" />
            </a>
          </div>
        </div>
      </header>

      {/* Main Centered Hero (Antigravity-style clean OS Tabs) */}
      <main id="platform-panel" className="mx-auto max-w-5xl px-4 pb-16 pt-10 md:px-6 md:pt-14">
        <div className="flex flex-col items-center text-center">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-sky-200 bg-white/90 px-4 py-1.5 text-xs font-medium text-slate-700 shadow-sm">
            <span className="h-2 w-2 rounded-full bg-emerald-500" />
            <span>
              {isTa
                ? 'புதிய அம்சங்கள் Windows, Mac, Linux & Android-ல் தானாக அப்டேட் ஆகும்'
                : 'Cloud-connected apps auto-update across Windows, macOS, Linux & Android'}
            </span>
          </div>

          <img
            src="./app-icon.png"
            alt="Smart Retail OS App Icon"
            onError={(e) => {
              (e.currentTarget as HTMLImageElement).src = './icon.svg';
            }}
            className="mb-4 h-16 w-16 rounded-2xl shadow-md"
          />

          <h1 className="text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl">
            {isTa ? 'Smart Retail OS பதிவிறக்கம்' : 'Download Smart Retail OS'}
          </h1>

          {/* OS Tab Bar */}
          <div
            role="tablist"
            aria-label="Operating system downloads"
            className="mt-8 flex flex-wrap items-center justify-center gap-2 border-b border-slate-200/90 px-2 sm:gap-5"
          >
            {tabs.map(({ id, label, icon: Icon }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`inline-flex items-center gap-2 border-b-2 px-2 pb-3 text-sm font-medium transition ${
                    active
                      ? 'border-slate-900 text-slate-900'
                      : 'border-transparent text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <Icon className="h-4 w-4" />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {/* Active OS Download Panel */}
          <div className="mt-10 w-full max-w-2xl space-y-4">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <h2 className="text-xl font-bold text-slate-900">
                {tab === 'android'
                  ? 'Smart Retail OS Mobile'
                  : tab === 'web'
                  ? 'Smart Retail OS Web & PWA'
                  : 'Smart Retail OS App'}
              </h2>
              <span className="rounded-full border border-slate-300 bg-white px-2.5 py-0.5 text-xs font-semibold text-slate-700">
                {RELEASE_CONFIG.version}
              </span>
            </div>

            {tab === 'windows' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <a
                    href={RELEASE_CONFIG.downloads.windowsExe}
                    className="inline-flex items-center gap-2.5 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
                  >
                    <Monitor className="h-4 w-4" />
                    {isTa ? 'Windows (x64) பதிவிறக்கம்' : 'Download for x64 (.exe)'}
                  </a>
                  <a
                    href={RELEASE_CONFIG.downloads.windowsZip}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    {isTa ? 'Portable ZIP' : 'Download ZIP'}
                  </a>
                </div>
                <p className="text-xs text-slate-500">
                  Windows 10 / 11 (64-bit) · USB/Network ESC/POS thermal printer &amp; barcode scanner ready · Auto-updates with cloud app
                </p>
              </div>
            )}

            {tab === 'macos' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <a
                    href={RELEASE_CONFIG.downloads.macArmDmg}
                    className="inline-flex items-center gap-2.5 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
                  >
                    <Apple className="h-4 w-4" />
                    {isTa ? 'Apple Silicon (M1–M4) பதிவிறக்கம்' : 'Download for Apple Silicon (.dmg)'}
                  </a>
                  <a
                    href={RELEASE_CONFIG.downloads.macX64Dmg}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Intel (.dmg)
                  </a>
                </div>
                <p className="text-xs text-slate-500">
                  macOS 12 Monterey or later · Native Cmd+P receipt printing · Auto-updates with cloud app
                </p>
              </div>
            )}

            {tab === 'linux' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <a
                    href={RELEASE_CONFIG.downloads.linuxAppImage}
                    className="inline-flex items-center gap-2.5 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
                  >
                    <Terminal className="h-4 w-4" />
                    {isTa ? 'Linux AppImage பதிவிறக்கம்' : 'Download AppImage (x64)'}
                  </a>
                  <a
                    href={RELEASE_CONFIG.downloads.linuxDeb}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                  >
                    <Download className="h-4 w-4" />
                    Ubuntu / Debian (.deb)
                  </a>
                </div>
                <p className="text-xs text-slate-500">
                  Ubuntu 20.04+, Debian, Fedora, Linux Mint (64-bit) · Run chmod +x and launch directly, or install via dpkg -i
                </p>
              </div>
            )}

            {tab === 'android' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-3">
                  {hasPlayStore ? (
                    <a
                      href={RELEASE_CONFIG.playStoreUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-2.5 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
                    >
                      <Smartphone className="h-4 w-4" />
                      Get it on Google Play
                    </a>
                  ) : (
                    <a
                      href={RELEASE_CONFIG.downloads.androidApk}
                      className="inline-flex items-center gap-2.5 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
                    >
                      <Download className="h-4 w-4" />
                      {isTa ? 'Android APK பதிவிறக்கம்' : 'Download Android APK'}
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                  >
                    <QrCode className="h-4 w-4" />
                    QR code
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  {hasPlayStore
                    ? 'Android 8.0 or later · Automatic Play Store updates · Also supports instant Chrome PWA install'
                    : 'Android 8.0 or later · Google Play Store link activates automatically once published · Or open in Chrome on Android and tap Install App'}
                </p>
              </div>
            )}

            {tab === 'web' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-center gap-3">
                  <Link
                    to={user ? '/dashboard' : '/register'}
                    className="inline-flex items-center gap-2.5 rounded-full bg-slate-900 px-7 py-3.5 text-sm font-semibold text-white shadow-sm transition hover:bg-slate-800"
                  >
                    <Globe className="h-4 w-4" />
                    {user ? (isTa ? 'டாஷ்போர்டு திற' : 'Open Dashboard') : (isTa ? 'இலவச கடை பதிவு செய்' : 'Launch & Register Free')}
                  </Link>
                  <button
                    type="button"
                    onClick={() => setQrOpen(true)}
                    className="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-6 py-3.5 text-sm font-semibold text-slate-800 transition hover:bg-slate-50"
                  >
                    <QrCode className="h-4 w-4" />
                    QR code
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Works immediately in Chrome, Edge, Safari, and Firefox on any device · Always on the latest version
                </p>
              </div>
            )}

            <div className="pt-1">
              <a
                href={RELEASE_CONFIG.releasesUrl}
                target="_blank"
                rel="noreferrer"
                className="text-xs font-medium text-slate-600 underline-offset-4 hover:text-slate-900 hover:underline"
              >
                {isTa ? 'அனைத்து பதிப்புகளையும் பார் →' : 'View previous releases →'}
              </a>
            </div>
          </div>
        </div>

        {/* Lower Usage / CLI / Setup Card (like Antigravity CLI card) */}
        <section className="mt-12 rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm md:p-8">
          <div className="grid grid-cols-1 gap-8 md:grid-cols-5 md:items-start">
            <div className="space-y-2 md:col-span-2">
              <div className="flex items-center gap-2">
                <h3 className="text-xl font-bold text-slate-900">
                  {tab === 'linux'
                    ? 'Linux Usage & Setup'
                    : tab === 'android'
                    ? 'Android Build & Updates'
                    : tab === 'macos'
                    ? 'macOS Build & Updates'
                    : tab === 'windows'
                    ? 'Windows Build & Updates'
                    : 'Auto-Update & Cloud Sync'}
                </h3>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-2 py-0.5 text-[11px] font-medium text-slate-600">
                  {RELEASE_CONFIG.version}
                </span>
              </div>
              <p className="text-sm leading-relaxed text-slate-600">
                {tab === 'linux'
                  ? 'Run the portable AppImage directly on any 64-bit Linux distro, or install the .deb package on Ubuntu/Debian.'
                  : tab === 'android'
                  ? 'Build a signed APK or Play Store AAB with Expo EAS. Installed apps auto-load every cloud update deployed to Zoho Catalyst.'
                  : 'All desktop shells connect directly to the live Zoho Catalyst backend and web bundle, so every update you deploy rolls out immediately on reload.'}
              </p>
            </div>

            <div className="space-y-3 md:col-span-3">
              {tab === 'linux' && (
                <>
                  <CopySnippet
                    label="AppImage (run directly)"
                    command="chmod +x SmartRetailOS-Linux-x64.AppImage && ./SmartRetailOS-Linux-x64.AppImage"
                  />
                  <CopySnippet
                    label="Ubuntu / Debian (.deb)"
                    command="sudo dpkg -i SmartRetailOS-Linux-x64.deb"
                  />
                </>
              )}
              {tab === 'windows' && (
                <>
                  <CopySnippet
                    label="Windows PowerShell (build local .exe)"
                    command="cd apps/desktop; npm install; npm run dist:win"
                  />
                  <CopySnippet
                    label="Windows Launch (portable)"
                    command=".\SmartRetailOS-Windows-x64.exe"
                  />
                </>
              )}
              {tab === 'macos' && (
                <>
                  <CopySnippet
                    label="macOS Terminal (build .dmg)"
                    command="cd apps/desktop && npm install && npm run dist:mac"
                  />
                  <CopySnippet
                    label="Clear Gatekeeper flag if unsigned"
                    command='xattr -cr "/Applications/Smart Retail OS.app"'
                  />
                </>
              )}
              {tab === 'android' && (
                <>
                  <CopySnippet
                    label="Build Direct APK (Expo EAS)"
                    command="cd apps/mobile && npm install && npx eas-cli build --platform android --profile preview"
                  />
                  <CopySnippet
                    label="Build Play Store AAB"
                    command="npx eas-cli build --platform android --profile production"
                  />
                </>
              )}
              {tab === 'web' && (
                <>
                  <CopySnippet
                    label="Live Web App URL"
                    command={RELEASE_CONFIG.webAppUrl}
                  />
                  <CopySnippet
                    label="Tag a New Auto-Release on GitHub"
                    command="git tag v0.2.0 && git push origin v0.2.0"
                  />
                </>
              )}
            </div>
          </div>
        </section>

        {/* Bottom Summary Bar Card (matching Antigravity's bottom card) */}
        <section className="mt-5 flex flex-col items-start justify-between gap-4 rounded-3xl border border-slate-200/90 bg-white p-6 shadow-sm sm:flex-row sm:items-center md:px-8">
          <div className="space-y-1">
            <h3 className="text-lg font-bold text-slate-900">Smart Retail OS App</h3>
            <p className="text-xs text-slate-600">
              Desktop installers are available for Windows, macOS, and Linux, plus Android APK / Play Store and instant Web PWA access.
            </p>
          </div>
          <Link
            to={user ? '/dashboard' : '/login'}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-slate-300 bg-white px-5 py-2.5 text-sm font-semibold text-slate-900 transition hover:bg-slate-50"
          >
            {user ? (isTa ? 'டாஷ்போர்டு திற' : 'Open Dashboard') : (isTa ? 'திறக்க' : 'Open web app')}
            <ArrowUpRight className="h-4 w-4" />
          </Link>
        </section>
      </main>

      {/* QR Code Modal */}
      <Modal
        open={qrOpen}
        title={hasPlayStore ? 'Scan to Open Google Play' : 'Scan to Open Smart Retail OS on Mobile'}
        onClose={() => setQrOpen(false)}
        maxWidth="max-w-xs"
      >
        <div className="flex flex-col items-center space-y-3 text-center">
          {qrDataUrl ? (
            <img
              src={qrDataUrl}
              alt="QR Code for Smart Retail OS Mobile"
              className="h-56 w-56 rounded-xl border border-slate-200 bg-white p-2"
            />
          ) : (
            <div className="flex h-56 w-56 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 text-xs text-slate-500">
              Generating QR code...
            </div>
          )}
          <p className="text-xs text-slate-600">
            {hasPlayStore
              ? 'Scan with your Android camera to install from Google Play.'
              : 'Scan with your Android camera, open in Chrome, and tap ⋮ → Install app.'}
          </p>
          <a
            href={qrTargetUrl}
            target="_blank"
            rel="noreferrer"
            className="text-xs font-semibold text-indigo-700 hover:underline"
          >
            Open link directly ↗
          </a>
        </div>
      </Modal>
    </div>
  );
};
