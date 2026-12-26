# Smart Retail OS — Android Mobile App (`apps/mobile`)

Phase 6 React Native mobile cockpit connected to `/api/v1/*` on Zoho Catalyst AppSail (`BillingSoftware`).

## Included Architecture Files
- [src/apiClient.ts](./src/apiClient.ts) — Typed REST client covering dashboard overview, ShopGPT voice commands, FreshGuard expiry alerts, barcode lookup, attendance clock-in/out, and customer credit collection.
- [src/offlineTypes.ts](./src/offlineTypes.ts) — SQLite offline queue contract mirroring `apps/desktop`.

## Native Android Setup (Required Before Play Store / APK Build)
1. Initialize React Native Android wrapper (`npx @react-native-community/cli init` or Expo prebuild) targeting Android SDK 34+.
2. Wire native permissions in `AndroidManifest.xml`: `CAMERA` (barcode/invoice OCR), `RECORD_AUDIO` (ShopGPT voice), `USE_BIOMETRIC` (fingerprint unlock), `POST_NOTIFICATIONS` (Catalyst Push).
3. Before enabling paid digital subscriptions in Android distribution, review Google Play Billing / India alternative billing compliance.
