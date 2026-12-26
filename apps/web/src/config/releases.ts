/**
 * Central release & direct-download configuration for Smart Retail OS.
 *
 * How updates work automatically:
 * 1. Push new web/API code -> deploy to Zoho Catalyst -> ALL Windows, macOS,
 *    Linux, Android, and Web users receive the latest UI & features instantly.
 * 2. Push a git tag (e.g. `v0.2.0`) or run the GitHub Actions workflow ->
 *    fresh installers publish automatically to `releases/latest/download/*`.
 * 3. Once published on Google Play, set `PLAY_STORE_URL` below to enable the
 *    direct "Get it on Google Play" button.
 */
export const RELEASE_CONFIG = {
  version: 'v0.1.0',
  webAppUrl: 'https://billingsoftware-60091650180.development.catalystserverless.in/app/index.html',
  githubRepo: 'https://github.com/Hariharanravikumar001/Billing-Software',
  releasesUrl: 'https://github.com/Hariharanravikumar001/Billing-Software/releases',
  latestReleaseBase: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download',
  // Set your live Google Play URL once deployed, e.g.:
  // 'https://play.google.com/store/apps/details?id=com.smartretailos.app'
  playStoreUrl: '' as string,
  downloads: {
    windowsExe: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-Windows-x64.exe',
    windowsZip: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-Windows-x64.zip',
    macArmDmg: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-macOS-arm64.dmg',
    macX64Dmg: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-macOS-x64.dmg',
    linuxAppImage: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-Linux-x64.AppImage',
    linuxDeb: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-Linux-x64.deb',
    androidApk: 'https://github.com/Hariharanravikumar001/Billing-Software/releases/latest/download/SmartRetailOS-Android.apk',
  },
} as const;
