# Implementation Status Matrix

| Layer | Implemented & Verified | Pending External Hardware / Credentials / Approval |
|---|---|---|
| **Zoho Catalyst Data Store** | 16 Phase 1 tables **live** in Development (`81697000000222001`); 42 Phase 2–9 tables declaratively defined in `apps/api/src/db/schema/` (verified ≤2 unique `varchar` cols/table) | Provisioning remaining 42 tables in live Catalyst Development & Production |
| **Backend API (`apps/api`)** | 14 modular Express route groups under `/api/v1/*`, compiled cleanly (`tsc`) and tested with Vitest + Supertest | Live deployment via `catalyst deploy` |
| **Web Admin (`apps/web`)** | 12 live routes (`Login`, `Register`, `Dashboard`, `POS`, `Products`, `Inventory`, `Purchases`, `Customers`, `Finance`, `ShopGPT AI`, `Plan & Zoho`, `Branches`, `Employees`, `Roles`, `Audit Logs`, `Settings`, `Super-Admin`), zero mock data, Tamil/English switch | Cross-browser Playwright visual regression run against live deployed URL |
| **Windows POS (`apps/desktop`)** | SQLite schema, EAN-13 weighted barcode parser, 58/80mm ESC/POS formatter, exponential-backoff sync worker (`tsc --noEmit` green) | Electron installer packaging, USB/TCP thermal printer & cash drawer hardware test |
| **Android App (`apps/mobile`)** | `MobileApiClient`, offline queue schema (`offlineTypes.ts`) | React Native native build, camera/audio/biometric device testing, Play Billing compliance check |
| **Storefront (`apps/storefront`)** | Public catalog + order client wired to `/api/v1/storefront/:tenantId/*` (`tsc --noEmit` green) | Full storefront UI deployment & payment gateway activation |
