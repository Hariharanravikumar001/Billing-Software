# Product Requirements & System Architecture Document
## Smart Retail OS — AI-Powered Multilingual Retail Management & Supermarket POS Ecosystem

**Status:** Phase 1 Foundation Approved | **Target Cloud:** Zoho Catalyst (India DC — `Asia/Kolkata`)  
**Linked Project:** `BillingSoftware` (`81697000000222001`) | **Org ID:** `60091650180` (`HARI`)

---

## 1. Product Positioning & Vision

> "One complete operating system to manage every activity inside a retail business."

Built for Indian supermarkets, grocery shops, mini-markets, department stores, and independent retailers (Tamil Nadu first, expandable across India):
- Fast counter billing with full keyboard + touch + barcode + weighing-scale support.
- Multilingual across Tamil (`ta`), English (`en`), Hindi (`hi`), Telugu (`te`), Malayalam (`ml`), and Kannada (`kn`) with one canonical `product_id` per SKU.
- Offline-first POS (SQLite) with idempotent background sync.
- AI services grounded strictly in authorized backend APIs (no unrestricted DB access).
- Free launch tier with future SaaS subscription monetization ready in schema and entitlements.

---

## 2. Four Connected Applications + Optional Storefront

| App | Package | Stack | Primary Purpose | Phase |
|---|---|---|---|---|
| **Web Administration** | `apps/web` | React, TypeScript, Vite, Tailwind CSS | Back-office management, onboarding, RBAC, catalog, finance, reports, AI | Phase 1 (shell) → 2–9 |
| **Windows Desktop POS** | `apps/desktop` | Electron + React + TypeScript + SQLite | Counter billing, scanner, thermal/A4 printer, cash drawer, scale, offline sync | Phase 5 |
| **Android Mobile App** | `apps/mobile` | React Native + SQLite + Native modules | Owner/employee mobile cockpit, voice assistant, barcode/OCR scan, approvals | Phase 6 |
| **SaaS Super-Admin** | `apps/web` (`/super-admin`) / separate build | React + TypeScript | Strictly isolated software-company tenant, plan, entitlement, security ops | Phase 1 (API) → 8 |
| **Online Storefront** | `apps/storefront` | React + TypeScript | Optional customer-facing e-commerce synced with POS stock | Phase 9 |
| **Cloud Backend API** | `apps/api` | Node.js 22 + Express on **Catalyst AppSail** | Versioned REST API `/api/v1/*`, tenant isolation, RBAC, audit, business logic | Phase 1 → 10 |

---

## 3. Verified Zoho Catalyst Platform Constraints (India DC)

These constraints were verified against official `docs.catalyst.zoho.com` documentation and the live `BillingSoftware` project:

| Service | Verified Constraint / Capability | Architectural Response |
|---|---|---|
| **Data Store Columns** | Up to **100 columns/table** by default; system adds `ROWID`, `CREATORID`, `CREATEDTIME`, `MODIFIEDTIME` | Normalize wide entities into header + item + detail tables; stay well under 40 columns/table |
| **Data Store Types** | `varchar` (≤255), `text` (≤10,000, no index/default), `encrypted text` (≤10,000), `int` (4-byte), `bigint` (8-byte), `double`, `boolean`, `date`, `datetime`, `foreign key` (`ON-DELETE-SET-NULL` / `ON-DELETE-CASCADE`) | Store money in `bigint` integer paise; secrets/tokens never stored raw; store SHA-256 hashes or `encrypted text` for PII |
| **Unique Constraints** | `is_unique` applies to a **single column** only, AND max **2 unique `varchar` columns per table** (verified live on `BillingSoftware` IN DC) | Use deterministic composite key columns (`tenant_key = "{tenant_id}::{code}"`) with `is_unique: true`, max 2 unique varchar columns per table |
| **ZCQL Limits** | Max **300 rows** and **30 columns** per `SELECT` query; no multi-table ACID transactions | All list endpoints paginate with `limit ≤ 200` and explicit column projections; use `idempotency_records`, immutable ledgers, and optimistic `version` checks |
| **Table Quota** | Not publicly fixed at a hard number; contact `support@zohocatalyst.com` if raising past defaults | Roll out tables per phase (16 tables in Phase 1) and validate table count before each phase |
| **Node.js Runtime** | **Node.js 24, 22, 18** supported (Node 20 EOL/deprecated) | Target **Node.js 22 LTS** for AppSail & Functions |
| **AppSail** | Express app must listen on `process.env.X_ZOHO_CATALYST_LISTEN_PORT`; call `catalyst.initialize(req)` inside request scope | Single modular Express monolith (`apps/api`) with clean domain module boundaries under `src/modules/` |
| **Catalyst Roles** | Live project has `App Administrator` (`81697000000222006`) and `App User` (`81697000000222007`, default) | Reserve `App Administrator` + `platform_admins` table for SaaS Super-Admin; assign shop owners/staff to `App User` and enforce fine-grained RBAC in `roles`/`permissions`/`role_permissions` |
| **Stratus / Cache / Search / Signals / Cron / Circuits / Mail / Push** | Availability and quotas vary by DC and tier | Behind provider interfaces in `apps/api/src/lib/` so modules remain testable and DC-safe |

---

## 4. High-Level System Architecture

```mermaid
flowchart TB
    subgraph Clients["Client Applications"]
        W["Web Admin (React + TS)"]
        D["Windows POS (Electron + SQLite)"]
        M["Android App (React Native + SQLite)"]
        S["Online Storefront (React + TS)"]
        SA["SaaS Super-Admin"]
    end

    subgraph Catalyst["Zoho Catalyst Cloud (IN DC — BillingSoftware)"]
        APIG["API Gateway & TLS"]
        APP["AppSail Express API (/api/v1/*)"]
        FN["Catalyst Functions (Cron / Signals / Async Jobs)"]
        AUTH["Catalyst Auth & User Management"]
        DS["Catalyst Data Store + ZCQL"]
        STR["Catalyst Stratus (Receipts, Invoices, Images)"]
        CACHE["Catalyst Cache (Hot Config, Permissions)"]
        SEARCH["Catalyst Search (Multilingual Catalog Index)"]
        MAIL["Catalyst Mail / Push"]
    end

    subgraph External["Optional External Providers"]
        AI["LLM / Speech / OCR Provider (Server-side only)"]
        PAY["Payment Gateway (Signed Webhooks)"]
        ZOHO["Zoho Books / CRM / Analytics / Desk (OAuth 2.0)"]
    end

    W & D & M & S & SA --> APIG --> APP
    APP --> AUTH
    APP --> DS
    APP --> STR
    APP --> CACHE
    APP --> SEARCH
    APP --> MAIL
    APP --> FN
    FN --> DS
    APP --> AI
    APP --> PAY
    APP --> ZOHO
```

---

## 5. Complete Feature-to-Catalyst Mapping Matrix

| Domain Module | Frontend / Client | Backend Module (`/api/v1/*`) | Catalyst Services | Primary Data Store Tables |
|---|---|---|---|---|
| **Auth, Tenancy & Security** | Web, Desktop, Mobile, Super-Admin | `auth`, `tenants`, `branches`, `roles`, `employees`, `audit` | AppSail, Auth, User Mgmt, Data Store, Cache, Mail | `tenants`, `tenant_memberships`, `branches`, `registers`, `employees`, `roles`, `permissions`, `role_permissions`, `user_sessions`, `registered_devices`, `pin_credentials`, `login_attempts`, `audit_logs`, `tenant_settings`, `platform_admins`, `idempotency_records` |
| **Products & Multilingual Engine** | Web, Desktop, Mobile, Storefront | `products`, `product-translations`, `categories`, `barcodes`, `pricing` | AppSail, Data Store, Stratus, Search, Cache | `products`, `product_translations`, `product_aliases`, `product_barcodes`, `product_variants`, `product_attributes`, `product_images`, `product_categories`, `brands`, `units`, `unit_conversions`, `tax_categories`, `product_price_lists`, `price_list_items`, `product_bundles`, `product_bundle_items`, `product_suppliers` |
| **Inventory & Warehouses** | Web, Desktop, Mobile | `inventory`, `warehouses`, `stock-transfers`, `stock-counts` | AppSail, Data Store, Signals, Cron | `warehouses`, `warehouse_locations`, `stock_balances`, `stock_ledger`, `stock_reservations`, `stock_adjustments`, `stock_adjustment_items`, `stock_transfers`, `stock_transfer_items`, `stock_counts`, `stock_count_items`, `product_batches`, `serial_numbers`, `expiry_alerts`, `wastage_records`, `stock_reorder_rules` |
| **POS Billing & Cashier Sessions** | Desktop, Web, Mobile | `pos`, `sessions`, `sales`, `invoices`, `returns`, `refunds`, `payments` | AppSail, Data Store, Stratus, Cache | `pos_sessions`, `cash_movements`, `sales`, `sale_items`, `sale_payments`, `payment_transactions`, `payment_allocations`, `held_bills`, `sales_returns`, `sales_return_items`, `refunds`, `credit_notes`, `sales_order`, `sales_order_items`, `invoice_sequences`, `receipt_templates`, `discounts`, `promotion_rules`, `coupons`, `gift_cards`, `store_credits` |
| **Procurement & Suppliers** | Web, Mobile | `suppliers`, `purchases`, `purchase-orders`, `goods-receipts`, `vendor-bills` | AppSail, Data Store, Stratus, Circuits | `suppliers`, `supplier_contacts`, `purchase_requisitions`, `purchase_requisition_items`, `purchase_orders`, `purchase_order_items`, `goods_receipts`, `goods_receipt_items`, `purchase_bills`, `purchase_bill_items`, `supplier_payments`, `supplier_credits`, `supplier_returns`, `supplier_return_items`, `supplier_quotations`, `supplier_quotation_items` |
| **Customers & CRM** | Web, Desktop, Mobile, Storefront | `customers`, `loyalty` | AppSail, Data Store, Mail, Connections | `customers`, `customer_addresses`, `customer_credit_accounts`, `customer_credit_transactions`, `customer_payments`, `loyalty_accounts`, `loyalty_transactions`, `loyalty_rules`, `customer_segments`, `customer_complaints`, `support_tickets`, `customer_communications`, `marketing_campaigns`, `campaign_recipients` |
| **Finance & GST** | Web | `expenses`, `finance`, `gst` | AppSail, Data Store, Cron | `chart_of_accounts`, `journal_entries`, `journal_entry_lines`, `expenses`, `expense_categories`, `bank_accounts`, `bank_transactions`, `payment_reconciliations`, `financial_periods`, `tax_transactions`, `gst_returns`, `credit_debit_notes` |
| **Workforce Management** | Web, Mobile | `employees` (attendance/shifts/leaves) | AppSail, Data Store, Push | `attendance_records`, `shifts`, `shift_assignments`, `leave_requests`, `employee_tasks`, `employee_targets`, `payroll_exports` |
| **AI, Voice & Workflows** | Mobile, Web, Desktop | `voice`, `ai`, `workflows`, `approvals`, `notifications` | AppSail, Signals, Cron, Stratus, Push, Mail | `voice_command_logs`, `ai_action_requests`, `ai_action_results`, `ai_recommendations`, `invoice_ocr_jobs`, `invoice_ocr_items`, `workflow_definitions`, `workflow_executions`, `approval_requests`, `approval_history`, `notifications`, `notification_preferences` |
| **SaaS Platform & Sync** | Super-Admin, Desktop, Mobile | `super-admin`, `subscriptions`, `integrations`, `sync` | AppSail, API Gateway, Data Store, Cron, Stratus | `subscription_plans`, `plan_features`, `shop_subscriptions`, `subscription_payments`, `payment_webhook_events`, `shop_feature_entitlements`, `support_cases`, `system_announcements`, `application_versions`, `integration_connections`, `integration_logs`, `data_export_jobs`, `backup_jobs`, `sync_devices`, `sync_operations`, `idempotency_records` |

---

## 6. Key Architectural Decisions (ADRs)

1. **Modular Monolith on Catalyst AppSail (`apps/api`)** — Simplifies transactional coordination, middleware consistency, local testing, and deployment while keeping strict per-module folder boundaries (`src/modules/<name>/{routes,service,repository,schema}.ts`).
2. **Integer Paise Everywhere** — All monetary values use `bigint` integer paise (`₹100.50` = `10050`). Never store or compute money with IEEE-754 floats.
3. **Immutable Financial & Stock Ledgers** — Posted sales, stock movements, cash movements, journal entries, and audit logs are append-only. Corrections create compensating reversal entries with mandatory reason and actor attribution.
4. **Composite Tenant Keys** — Because Catalyst Data Store supports single-column `is_unique`, unique-per-tenant identifiers use `tenant_key` (`"<tenant_id>::<value>"`).
5. **Derived Tenant Context** — `tenant_id` is **never** read from untrusted client payloads or headers; it is derived exclusively on the server from verified identity + active `tenant_memberships`.
6. **Strict SaaS vs. Tenant Separation** — Shop owners can never access `/api/v1/super-admin/*`. Platform admins require both Catalyst `App Administrator` and an active `platform_admins` record.
