# Implementation Roadmap, QA Strategy & Deployment/DR Plan

## 1. Ten-Phase Delivery Plan

| Phase | Scope | Status |
|---|---|---|
| **Phase 1** | Architecture, Catalyst setup, 16 foundation Data Store tables, AppSail Express API, Auth, Tenant isolation, RBAC, Branches/Registers, Employees, PIN policy, Audit logs, Idempotency, Web Admin shell (ta/en), automated tests | **In Progress (Current)** |
| **Phase 2** | Products, Multilingual product engine (6 scripts), Barcodes, POS billing, Pricing/Promotions, Split payments, Receipts, Cashier sessions (X/Z reports) | Pending |
| **Phase 3** | Stock ledger, Warehouses, Batches & FEFO expiry, Transfers, Counts, Suppliers, POs, GRNs, 3-way matching | Pending |
| **Phase 4** | Customers, CRM, Credit accounts, Loyalty, Expenses, Chart of Accounts, Journals, GST & Financial reports, Workforce basics | Pending |
| **Phase 5** | Windows Desktop POS (Electron + SQLite), hardware adapters, offline sync engine | Pending |
| **Phase 6** | Android Mobile App (React Native), biometric unlock, camera scan, push notifications | Pending |
| **Phase 7** | ShopGPT voice assistant, AI Invoice Scanner, FreshGuard, VendorIQ, ProfitGuard, SmartShelf, Workflows | Pending |
| **Phase 8** | SaaS Super-Admin UI, Subscriptions, Feature entitlements, Signed payment webhooks, Support cases | Pending |
| **Phase 9** | Online Storefront, omnichannel stock reservation, optional Zoho ecosystem integrations | Pending |
| **Phase 10** | Security pen-test, load testing, backup/restore drills, monitoring, production rollout | Pending |

## 2. QA & Automated Testing Matrix

- **Unit tests:** Integer paise arithmetic & GST splits, `scrypt` password/PIN hashing & lockout, `zcqlEscape()` injection defense, permission matrices.
- **Integration / Security tests:** Shop registration atomicity/bootstrapping, duplicate registration idempotency, login & failed attempt logging, device registration & trusted-device PIN unlock (retry lockout & temp PIN expiry), **cross-tenant isolation** (Tenant A cannot read/mutate Tenant B records or spoof `tenant_id`), **cross-branch RBAC scope**, **super-admin isolation** (shop owner rejected with `403 SUPER_ADMIN_REQUIRED`), immutable audit log verification.
- **Future phase gates:** Concurrent POS stock reservation tests, offline replay deduplication, signed webhook tampering rejection, Tamil/Indic receipt glyph rendering verification.

## 3. Environments, Deployment & Disaster Recovery

- **Environments:** Separate Catalyst `Development` (current: `60091650180` / `billingsoftware-60091650180.development`) and `Production` environments. Never deploy untested migrations straight to Production.
- **Database migrations:** Schema changes tracked declaratively under `apps/api/src/db/schema/` and applied via Catalyst CLI/MCP scripts.
- **Backups & DR:** Scheduled nightly Catalyst Data Store exports to Stratus archival bucket + metadata manifest (`backup_jobs`), tested quarterly by restoring into an isolated staging project. Target RPO ≤ 24h (1h for sales ledger exports), RTO ≤ 4h.
- **Observability:** Structured JSON logs with `requestId` correlation, error-rate alerts, Catalyst AppSail health probe `/api/v1/health`, and immutable `audit_logs`.
