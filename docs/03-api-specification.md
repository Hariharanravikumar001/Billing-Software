# REST API Specification — `/api/v1/`

## 1. Standards

- **Base path:** `/api/v1`
- **Content-Type:** `application/json` (UTF-8 for Tamil/Hindi/Telugu/Malayalam/Kannada scripts)
- **Authentication:** `Authorization: Bearer <session_token>` OR verified Zoho Catalyst Auth request session cookie/header.
- **Tenant Isolation:** `tenant_id` is NEVER accepted from client body/query/header for tenant-scoped operations. Always derived server-side from verified session + `tenant_memberships`.
- **Idempotency:** Mutating `POST` routes support `X-Idempotency-Key: <unique-key>`. Duplicate key + same payload returns cached response; duplicate key + different payload returns `409 IDEMPOTENCY_KEY_REUSED`.
- **Pagination:** `?page=1&limit=25` (hard max `limit=100`, strictly under ZCQL's 300-row ceiling).
- **Standard Envelope:**
```json
{ "success": true, "data": {}, "meta": { "requestId": "req_...", "page": 1, "limit": 25, "total": 12 } }
```
- **Standard Error:**
```json
{ "success": false, "error": { "code": "FORBIDDEN", "message": "Permission denied", "details": {} }, "meta": { "requestId": "req_..." } }
```

## 2. Standard Error Codes

`VALIDATION_ERROR` (400), `UNAUTHORIZED` (401), `PIN_LOCKED` (423), `PIN_EXPIRED` (401), `FORBIDDEN` (403), `SUPER_ADMIN_REQUIRED` (403), `NOT_FOUND` (404), `CONFLICT` (409), `IDEMPOTENCY_KEY_REUSED` (409), `VERSION_CONFLICT` (409), `TENANT_SUSPENDED` (403), `RATE_LIMITED` (429), `INTERNAL_ERROR` (500).

---

## 3. Phase 1 Implemented Endpoints

### Health
- `GET /api/v1/health` — Public health check (reports service, data store mode, version, timestamp; no secrets).

### Auth (`/api/v1/auth`)
| Method | Route | Auth | Permission | Audit Event | Notes |
|---|---|---|---|---|---|
| `POST` | `/auth/register-shop` | Public | — | `tenant.registered` | Creates tenant, owner membership, primary branch, first register, 10 system roles + default permissions, default settings, initial session. Supports `X-Idempotency-Key`. |
| `POST` | `/auth/login` | Public | — | `auth.login` | Email or mobile + password. Checks rate limits & logs `login_attempts`. Never leaks whether account exists. |
| `POST` | `/auth/logout` | Session | — | `auth.logout` | Revokes current session immediately. |
| `GET` | `/auth/me` | Session | — | — | Returns user, tenant, membership, role, permissions, assigned branch. |
| `GET` | `/auth/sessions` | Session | — | — | Lists active sessions for current user. |
| `POST` | `/auth/sessions/:sessionId/revoke` | Session | `self` or `employees.manage` | `auth.session_revoked` | Revokes specific session. |
| `POST` | `/auth/devices/register` | Session | `settings.manage` or `pos.access` | `device.registered` | Registers Windows POS / Android / Web device; returns one-time `device_token` (stored hashed). |
| `GET` | `/auth/devices` | Session | `settings.view` | — | Lists registered devices (excludes secret hash). |
| `POST` | `/auth/devices/:deviceId/revoke` | Session | `settings.manage` | `device.revoked` | Revokes device trust and terminates linked sessions. |
| `POST` | `/auth/pin/unlock` | Device Token | — | `auth.pin_unlock` | 6-digit PIN quick unlock on a **trusted, registered device** only. 5-attempt lockout for 15 minutes; rejects expired temporary PINs. |

### Tenants & Settings (`/api/v1/tenants`)
| Method | Route | Auth | Permission | Audit Event |
|---|---|---|---|---|
| `GET` | `/tenants/current` | Session | `tenant.view` | — |
| `PATCH` | `/tenants/current` | Session | `settings.manage` | `tenant.updated` |
| `GET` | `/tenants/settings` | Session | `settings.view` | — |
| `PUT` | `/tenants/settings` | Session | `settings.manage` | `tenant.settings_updated` |
| `PATCH` | `/tenants/onboarding` | Session | `settings.manage` | `tenant.onboarding_updated` |

### Branches & Registers (`/api/v1/branches`)
| Method | Route | Auth | Permission | Audit Event |
|---|---|---|---|---|
| `GET` | `/branches` | Session | `branches.view` | — |
| `POST` | `/branches` | Session | `branches.manage` | `branch.created` |
| `PATCH` | `/branches/:branchId` | Session | `branches.manage` | `branch.updated` |
| `GET` | `/branches/:branchId/registers` | Session | `branches.view` | — |
| `POST` | `/branches/:branchId/registers` | Session | `branches.manage` | `register.created` |
| `PATCH` | `/branches/:branchId/registers/:registerId` | Session | `branches.manage` | `register.updated` |

### Roles & Permissions (`/api/v1/roles`, `/api/v1/permissions`)
| Method | Route | Auth | Permission | Audit Event |
|---|---|---|---|---|
| `GET` | `/permissions` | Session | `roles.view` | — |
| `GET` | `/roles` | Session | `roles.view` | — |
| `POST` | `/roles` | Session | `roles.manage` | `role.created` |
| `PUT` | `/roles/:roleId/permissions` | Session | `roles.manage` | `role.permissions_updated` |

### Employees (`/api/v1/employees`)
| Method | Route | Auth | Permission | Audit Event |
|---|---|---|---|---|
| `GET` | `/employees` | Session | `employees.view` | — |
| `GET` | `/employees/:employeeId` | Session | `employees.view` | — |
| `POST` | `/employees` | Session | `employees.manage` | `employee.created` |
| `PATCH` | `/employees/:employeeId` | Session | `employees.manage` | `employee.updated` |
| `POST` | `/employees/:employeeId/status` | Session | `employees.manage` | `employee.status_changed` |
| `POST` | `/employees/:employeeId/pin` | Session | `employees.manage` | `employee.pin_issued` |

### Audit Logs (`/api/v1/audit-logs`)
| Method | Route | Auth | Permission | Audit Event |
|---|---|---|---|---|
| `GET` | `/audit-logs` | Session | `audit.view` | — (read-only, paginated, tenant-filtered) |

### SaaS Super-Admin (`/api/v1/super-admin`) — STRICTLY ISOLATED
| Method | Route | Auth | Guard | Audit Event |
|---|---|---|---|---|
| `GET` | `/super-admin/tenants` | Session | `SUPER_ADMIN` (`App Administrator` + `platform_admins`) | — |
| `POST` | `/super-admin/tenants/:tenantId/status` | Session | `SUPER_ADMIN` | `platform.tenant_status_changed` |
| `GET` | `/super-admin/audit-logs` | Session | `SUPER_ADMIN` | — |

---

## 4. Planned API Groups (Phases 2–9)

`/products`, `/product-translations`, `/categories`, `/barcodes`, `/pricing`, `/inventory`, `/warehouses`, `/stock-transfers`, `/stock-counts`, `/pos`, `/sessions`, `/sales`, `/invoices`, `/returns`, `/refunds`, `/payments`, `/customers`, `/loyalty`, `/suppliers`, `/purchases`, `/purchase-orders`, `/goods-receipts`, `/vendor-bills`, `/expenses`, `/finance`, `/gst`, `/reports`, `/notifications`, `/voice`, `/ai`, `/workflows`, `/approvals`, `/subscriptions`, `/integrations`, `/sync`.
