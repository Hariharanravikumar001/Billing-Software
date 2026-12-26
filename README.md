# Smart Retail OS — AI-Powered Multilingual Retail Management & Supermarket POS

Built on **Zoho Catalyst** (`BillingSoftware` / `81697000000222001`, Org `60091650180`, India DC — `Asia/Kolkata`).

## Workspace Structure
- `packages/shared` — Integer paise math, GST splits, 33-key RBAC catalog, 10 system roles, error codes, Tamil/English dictionaries.
- `apps/api` — Node.js 22 + Express backend for **Catalyst AppSail** (`/api/v1/*`): auth, tenancy, branches, registers, roles, employees, audit logs, multilingual products, POS billing/shifts/returns, inventory ledger & FEFO batches, procurement (PO → GRN → 3-way match bill), CRM/loyalty, double-entry journals & GST/P&L, offline sync engine, ShopGPT voice AI, FreshGuard/VendorIQ/ProfitGuard, workflows, SaaS subscriptions/signed webhooks, storefront, and optional Zoho integrations.
- `apps/web` — React + TypeScript + Tailwind Web Administration panel with live Tamil/English toggle.
- `apps/desktop` — Windows Desktop POS (Phase 5): SQLite offline schema, weighted EAN-13 barcode parser, ESC/POS receipt formatter, sync worker.
- `apps/mobile` — Android Mobile App (Phase 6): React Native typed API client & offline queue contract.
- `apps/storefront` — Online Storefront client (Phase 9) wired to `/api/v1/storefront/:tenantId/*`.
- `docs/` — Architecture, 144-table DB blueprint, API contract, security/RBAC spec, client/offline/AI spec, roadmap & QA plan.

## Quick Commands
```powershell
npm install
npm run build     # Builds @retail/shared, @retail/api, and @retail/web
npm test          # Runs full Phases 1–9 Vitest QA suite
npm run dev:api   # Starts API locally on :9000
npm run dev:web   # Starts Web Admin on :5173 (proxies /api to :9000)
```

## Deploy to Zoho Catalyst Development
```powershell
npm run build
catalyst deploy
```
*(Ensure `DATA_STORE_MODE=catalyst` in Catalyst AppSail environment variables — memory mode is hard-blocked when `NODE_ENV=production`.)*
