# Security, Multi-Tenant Isolation & RBAC Specification

## 1. Non-Negotiable Security Rules

1. **Zero Trust for Client Tenant IDs** — Request bodies, query strings, and custom headers containing `tenant_id` are ignored on all tenant endpoints. `req.auth.tenantId` is populated solely by verified server-side auth middleware from `user_sessions` / `tenant_memberships`.
2. **Backend-Enforced RBAC** — Every protected endpoint calls `requirePermission('<module>.<action>')`. Hiding buttons in React is purely UX.
3. **Strict SaaS Super-Admin Isolation** — Shop `owner` role has zero permissions under `/api/v1/super-admin/*`. Super-Admin requires a verified `platform_admins` row with `status = 'active'` (and in Catalyst production, Catalyst role `App Administrator` / `81697000000222006`).
4. **No Raw Secrets in DB or Logs** —
   - Passwords hashed with `crypto.scryptSync` + 16-byte random salt (`scrypt$N$salt$hash`), verified via `crypto.timingSafeEqual`.
   - 6-digit PINs hashed identically with per-employee random salt.
   - Opaque session tokens (`32` random bytes base64url) & device trust tokens stored only as SHA-256 hashes.
   - Logger automatically redacts `password`, `pin`, `token`, `authorization`, `secret`, `deviceToken`, `cardNumber`, `cvv`.
5. **PIN Policy** — Quick unlock requires a **trusted, registered device** (`X-Device-Token` verified against `registered_devices`). Max 5 failed attempts → 15-minute lockout (`423 PIN_LOCKED`). Temporary PINs expire (`expires_at`, default 24h) and require reset on first full login.
6. **Financial & Audit Integrity** —
   - Monetary values strictly integer paise (`bigint`).
   - Posted financial records, stock ledger entries, and audit logs are append-only; corrections use reversals.
   - Payment webhooks (Phase 8+) must verify HMAC signatures server-side before activating entitlements.
7. **Injection & Input Safety** — All inputs validated via Zod schemas; all ZCQL literals escaped via allowlist + `zcqlEscape()`. Rate-limiting applied to auth/PIN routes.

## 2. Default System Roles (Provisioned per Tenant on Registration)

| Role Code | Data Scope | Key Access |
|---|---|---|
| `owner` | `tenant` | Full shop control across all modules (NO SaaS super-admin access) |
| `general_manager` | `tenant` | Operations, catalog, inventory, purchases, sales, reports, employees (view/manage), finance view |
| `store_manager` | `branch` | Branch-scoped POS, discounts, refunds, inventory, shifts, staff oversight |
| `cashier` | `own` | POS billing, barcode scan, own cashier session, limited discounts, returns request |
| `inventory_manager` | `branch` | Products, stock ledger, adjustments, transfers, counts, batches, expiry, wastage |
| `purchase_manager` | `tenant` | Suppliers, requisitions, POs, GRNs, bills, returns |
| `accountant` | `tenant` | Finance, journals, expenses, bank/payment reconciliation, GST, financial exports |
| `sales_executive` | `branch` | Sales orders, customers, credit view, POS billing |
| `delivery_staff` | `own` | Assigned delivery orders, customer contact view, status updates |
| `auditor` | `tenant` | Read-only access to sales, inventory, purchases, finance, GST, reports, audit logs |

## 3. Data Scope Enforcement

- `tenant`: Permitted across all branches in `req.auth.tenantId`.
- `branch`: Restricted to `req.auth.branchId` (cross-branch requests return `403 FORBIDDEN`).
- `own`: Restricted to records owned by `req.auth.employeeId` / `req.auth.userId`.
