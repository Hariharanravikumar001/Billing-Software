# Database Design — Zoho Catalyst Data Store Schema (144+ Tables)

**Primary Store:** Zoho Catalyst CloudScale Data Store (`BillingSoftware` — `81697000000222001`)  
**Conventions:**
- Every table uses Catalyst's automatic system columns: `ROWID` (PK, 64-bit int), `CREATORID`, `CREATEDTIME`, `MODIFIEDTIME`.
- Cross-device/external references use stable prefixed string IDs (`ten_`, `mem_`, `br_`, `reg_`, `emp_`, `rol_`, `dev_`, `ses_`, `aud_`, `prd_`, `sal_`, etc.) with `is_unique: true`.
- Every tenant-owned table includes `tenant_id` (`varchar(64)`, mandatory, indexed).
- Single-column `is_unique` enforces composite tenant uniqueness via `tenant_key` (`varchar(255)` formatted `<tenant_id>::<key>`).
- All monetary columns end in `_paise` and use `bigint`.
- Timestamps stored in ISO-8601 UTC strings (`varchar(40)`) or Catalyst `datetime` (`YYYY-MM-DD HH:MM:SS`).
- Retention: financial, stock ledger, and audit tables are **immutable** (never hard-deleted).

---

## 1. Core Entity-Relationship Diagram

```mermaid
erDiagram
    TENANTS ||--o{ TENANT_MEMBERSHIPS : has
    TENANTS ||--o{ BRANCHES : operates
    TENANTS ||--o{ EMPLOYEES : employs
    TENANTS ||--o{ ROLES : defines
    TENANTS ||--o{ TENANT_SETTINGS : configures
    BRANCHES ||--o{ REGISTERS : contains
    BRANCHES ||--o{ WAREHOUSES : links
    ROLES ||--o{ ROLE_PERMISSIONS : grants
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : maps
    EMPLOYEES ||--o{ TENANT_MEMBERSHIPS : joins
    EMPLOYEES ||--o| PIN_CREDENTIALS : unlocks
    REGISTERED_DEVICES ||--o{ USER_SESSIONS : binds
    TENANTS ||--o{ PRODUCTS : owns
    PRODUCTS ||--o{ PRODUCT_TRANSLATIONS : translates
    PRODUCTS ||--o{ PRODUCT_BATCHES : tracks
    PRODUCTS ||--o{ STOCK_LEDGER : moves
    TENANTS ||--o{ POS_SESSIONS : opens
    POS_SESSIONS ||--o{ SALES : records
    SALES ||--o{ SALE_ITEMS : contains
    SALES ||--o{ SALE_PAYMENTS : settles
    TENANTS ||--o{ SUPPLIERS : buys_from
    PURCHASE_ORDERS ||--o{ GOODS_RECEIPTS : receives
    GOODS_RECEIPTS ||--o{ PURCHASE_BILLS : matches
    TENANTS ||--o{ CUSTOMERS : serves
    CUSTOMERS ||--o{ CUSTOMER_CREDIT_ACCOUNTS : owes
    TENANTS ||--o{ JOURNAL_ENTRIES : posts
    JOURNAL_ENTRIES ||--o{ JOURNAL_ENTRY_LINES : balances
    TENANTS ||--o{ SHOP_SUBSCRIPTIONS : subscribes
    SUBSCRIPTION_PLANS ||--o{ SHOP_SUBSCRIPTIONS : governs
```

---

## 2. Phase 1 Live Data Store Tables (16 Tables — Created in Catalyst Dev)

### 2.1 `tenants`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `tenant_id` | varchar(64) | yes | yes | yes | Stable ID (`ten_<ulid>`) |
| `shop_name` | varchar(150) | no | yes | yes | Registered business name |
| `business_type` | varchar(64) | no | yes | yes | `supermarket`, `grocery`, `minimarket`, `department_store`, `kirana`, `other` |
| `owner_user_id` | varchar(128) | no | yes | yes | Verified Catalyst User ID / internal auth ID |
| `mobile` | varchar(20) | no | yes | yes | Primary E.164 or 10-digit Indian mobile |
| `email` | varchar(190) | no | yes | yes | Primary verified email |
| `address` | text | no | yes | no | Full street address |
| `city` | varchar(100) | no | no | yes | City / town |
| `district` | varchar(100) | no | yes | yes | District (e.g., Chennai, Coimbatore) |
| `state` | varchar(100) | no | yes | yes | State (e.g., Tamil Nadu) |
| `pincode` | varchar(12) | no | yes | yes | Indian PIN code (6 digits) |
| `gst_registered` | boolean | no | yes | no | Whether GST registered |
| `gstin` | varchar(20) | no | no | yes | 15-char GSTIN when registered |
| `currency` | varchar(8) | no | yes | no | ISO currency (`INR`) |
| `timezone` | varchar(64) | no | yes | no | IANA timezone (`Asia/Kolkata`) |
| `default_language` | varchar(8) | no | yes | no | `ta`, `en`, `hi`, `te`, `ml`, `kn` |
| `status` | varchar(32) | no | yes | yes | `active`, `onboarding`, `suspended`, `closed` |
| `onboarding_step` | int | no | yes | no | Current onboarding wizard step (1..5) |
| `created_at` | varchar(40) | no | yes | yes | ISO UTC timestamp |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |
| `version` | int | no | yes | no | Optimistic concurrency version |

### 2.2 `tenant_settings`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `setting_id` | varchar(64) | yes | yes | yes | `set_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<setting_key>` |
| `setting_key` | varchar(120) | no | yes | yes | e.g., `receipt.language`, `pos.allow_negative_stock` |
| `setting_value` | text | no | yes | no | JSON-encoded value |
| `category` | varchar(64) | no | yes | yes | `shop`, `locale`, `receipt`, `tax`, `pos`, `security`, `notifications` |
| `updated_by` | varchar(128) | no | yes | no | Actor user ID |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.3 `branches`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `branch_id` | varchar(64) | yes | yes | yes | `br_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<branch_code>` |
| `branch_name` | varchar(150) | no | yes | yes | Display name |
| `branch_code` | varchar(32) | no | yes | yes | Short code (e.g., `MAIN`) |
| `address` | text | no | no | no | Branch address |
| `contact` | varchar(30) | no | no | no | Contact phone |
| `gstin` | varchar(20) | no | no | no | Optional branch-specific GSTIN |
| `is_primary` | boolean | no | yes | no | Primary shop branch flag |
| `status` | varchar(24) | no | yes | yes | `active`, `inactive` |
| `created_at` | varchar(40) | no | yes | no | ISO UTC timestamp |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.4 `registers`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `register_id` | varchar(64) | yes | yes | yes | `reg_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `branch_id` | varchar(64) | no | yes | yes | Linked branch |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<branch_id>::<register_code>` |
| `register_name` | varchar(100) | no | yes | yes | Display name (e.g., `Counter 1`) |
| `register_code` | varchar(32) | no | yes | yes | Short code (e.g., `POS-1`) |
| `device_id` | varchar(64) | no | no | yes | Bound `registered_devices.device_id` |
| `status` | varchar(24) | no | yes | yes | `active`, `inactive`, `maintenance` |
| `created_at` | varchar(40) | no | yes | no | ISO UTC timestamp |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.5 `employees`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `employee_id` | varchar(64) | yes | yes | yes | `emp_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<employee_code>` |
| `employee_code` | varchar(32) | no | yes | yes | Shop employee ID (`EMP001`) |
| `full_name` | varchar(150) | no | yes | yes | Employee full name |
| `mobile` | varchar(20) | no | yes | yes | Mobile number |
| `email` | varchar(190) | no | no | yes | Email address |
| `department` | varchar(64) | no | no | yes | e.g., `billing`, `inventory`, `management` |
| `designation` | varchar(80) | no | no | no | Job title |
| `branch_id` | varchar(64) | no | yes | yes | Assigned primary branch |
| `register_id` | varchar(64) | no | no | yes | Optional assigned register |
| `joining_date` | varchar(16) | no | yes | no | `YYYY-MM-DD` |
| `preferred_language` | varchar(8) | no | yes | no | App UI language |
| `voice_language` | varchar(8) | no | no | no | Voice recognition language |
| `status` | varchar(24) | no | yes | yes | `active`, `inactive`, `suspended`, `terminated` |
| `created_at` | varchar(40) | no | yes | no | ISO UTC timestamp |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.6 `roles`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `role_id` | varchar(64) | yes | yes | yes | `rol_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<role_code>` |
| `role_code` | varchar(48) | no | yes | yes | e.g., `owner`, `cashier`, `custom_supervisor` |
| `role_name` | varchar(100) | no | yes | yes | Display name |
| `description` | varchar(255) | no | no | no | Summary |
| `is_system_role` | boolean | no | yes | no | Built-in role flag (cannot delete) |
| `data_scope` | varchar(24) | no | yes | no | `tenant`, `branch`, `own` |
| `status` | varchar(24) | no | yes | yes | `active`, `inactive` |
| `created_at` | varchar(40) | no | yes | no | ISO UTC timestamp |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.7 `permissions` (Global catalog seeded by server)
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `permission_id` | varchar(64) | yes | yes | yes | `prm_<key>` |
| `permission_key` | varchar(100) | yes | yes | yes | e.g., `pos.discount.apply` |
| `module` | varchar(48) | no | yes | yes | Module name |
| `action` | varchar(48) | no | yes | yes | Action name |
| `description` | varchar(255) | no | no | no | Human-readable meaning |

### 2.8 `role_permissions`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `rp_id` | varchar(64) | yes | yes | yes | `rp_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<role_id>::<permission_key>` |
| `role_id` | varchar(64) | no | yes | yes | Role reference |
| `permission_key` | varchar(100) | no | yes | yes | Permission reference |
| `allowed` | boolean | no | yes | no | Explicit allow/deny flag |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.9 `tenant_memberships`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `membership_id` | varchar(64) | yes | yes | yes | `mem_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<user_id>` |
| `user_id` | varchar(128) | no | yes | yes | Auth identity ID |
| `employee_id` | varchar(64) | no | no | yes | Linked employee record |
| `role_id` | varchar(64) | no | yes | yes | Assigned role |
| `branch_id` | varchar(64) | no | no | yes | Assigned branch scope (null = tenant-wide if role allows) |
| `email` | varchar(190) | no | no | yes | Login email lookup |
| `mobile` | varchar(20) | no | no | yes | Login mobile lookup |
| `password_hash` | varchar(255) | no | no | no | scrypt hash (`salt:hash`) for email/mobile auth |
| `status` | varchar(24) | no | yes | yes | `active`, `invited`, `suspended`, `revoked` |
| `joined_at` | varchar(40) | no | yes | no | ISO UTC timestamp |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.10 `registered_devices`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `device_id` | varchar(64) | yes | yes | yes | `dev_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `branch_id` | varchar(64) | no | no | yes | Assigned branch |
| `register_id` | varchar(64) | no | no | yes | Optional POS register |
| `device_name` | varchar(120) | no | yes | no | Friendly name |
| `device_type` | varchar(32) | no | yes | yes | `windows_pos`, `android_mobile`, `web_browser` |
| `device_secret_hash` | varchar(255) | no | yes | no | SHA-256 hash of device trust token |
| `app_version` | varchar(32) | no | no | no | Client version |
| `status` | varchar(24) | no | yes | yes | `trusted`, `pending`, `revoked` |
| `last_seen_at` | varchar(40) | no | no | yes | ISO UTC timestamp |
| `created_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.11 `user_sessions`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `session_id` | varchar(64) | yes | yes | yes | `ses_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Resolved tenant ID |
| `user_id` | varchar(128) | no | yes | yes | Verified user ID |
| `membership_id` | varchar(64) | no | yes | yes | Active membership ID |
| `device_id` | varchar(64) | no | no | yes | Optional registered device |
| `token_hash` | varchar(128) | yes | yes | yes | SHA-256 hash of opaque bearer token |
| `ip_address` | varchar(64) | no | no | no | Client IP |
| `user_agent` | varchar(255) | no | no | no | Client UA summary |
| `expires_at` | varchar(40) | no | yes | yes | ISO UTC expiry |
| `revoked_at` | varchar(40) | no | no | yes | Revocation timestamp |
| `created_at` | varchar(40) | no | yes | yes | ISO UTC timestamp |

### 2.12 `pin_credentials`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `pin_id` | varchar(64) | yes | yes | yes | `pin_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<employee_id>` |
| `employee_id` | varchar(64) | no | yes | yes | Employee reference |
| `pin_hash` | varchar(255) | no | yes | no | scrypt salted hash of 6-digit PIN |
| `is_temporary` | boolean | no | yes | no | True when issued by owner/admin |
| `expires_at` | varchar(40) | no | no | yes | Required when `is_temporary = true` |
| `failed_attempts` | int | no | yes | no | Consecutive failures |
| `locked_until` | varchar(40) | no | no | yes | Lockout expiry after 5 failures |
| `updated_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

### 2.13 `login_attempts`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `attempt_id` | varchar(64) | yes | yes | yes | `lga_<id>` |
| `tenant_id` | varchar(64) | no | no | yes | Resolved tenant if known |
| `identifier` | varchar(190) | no | yes | yes | Email / mobile / employee code |
| `method` | varchar(32) | no | yes | yes | `password`, `catalyst_auth`, `pin_unlock` |
| `succeeded` | boolean | no | yes | yes | Outcome |
| `failure_reason` | varchar(80) | no | no | no | Machine code (never logs raw secret) |
| `device_id` | varchar(64) | no | no | yes | Device if supplied |
| `ip_address` | varchar(64) | no | no | yes | Source IP |
| `created_at` | varchar(40) | no | yes | yes | ISO UTC timestamp |

### 2.14 `audit_logs` (Immutable append-only)
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `audit_id` | varchar(64) | yes | yes | yes | `aud_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Owning tenant (`PLATFORM` for super-admin ops) |
| `branch_id` | varchar(64) | no | no | yes | Branch scope if applicable |
| `actor_user_id` | varchar(128) | no | yes | yes | Who performed the action |
| `actor_role` | varchar(64) | no | no | no | Role code at action time |
| `action` | varchar(100) | no | yes | yes | e.g., `employee.created`, `role.permissions_updated` |
| `entity_type` | varchar(64) | no | yes | yes | Target entity |
| `entity_id` | varchar(128) | no | yes | yes | Target ID |
| `before_state` | text | no | no | no | Redacted JSON snapshot |
| `after_state` | text | no | no | no | Redacted JSON snapshot |
| `reason` | varchar(255) | no | no | no | Optional operator reason |
| `request_id` | varchar(64) | no | no | yes | Correlation ID |
| `ip_address` | varchar(64) | no | no | no | Source IP |
| `created_at` | varchar(40) | no | yes | yes | ISO UTC timestamp |

### 2.15 `idempotency_records`
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `idempotency_id` | varchar(64) | yes | yes | yes | `idp_<id>` |
| `tenant_id` | varchar(64) | no | yes | yes | Tenant or `PUBLIC` for registration |
| `tenant_key` | varchar(255) | yes | yes | yes | `<tenant_id>::<method>::<path>::<key>` |
| `idempotency_key` | varchar(160) | no | yes | yes | Client-supplied key |
| `request_hash` | varchar(128) | no | yes | no | SHA-256 of canonical request body |
| `status_code` | int | no | yes | no | Cached HTTP status |
| `response_body` | text | no | yes | no | Cached JSON response |
| `expires_at` | varchar(40) | no | yes | yes | Cleanup TTL (24h–7d) |
| `created_at` | varchar(40) | no | yes | yes | ISO UTC timestamp |

### 2.16 `platform_admins` (SaaS Super-Admin isolation)
| Column | Type | Unique | Mandatory | Index | Description |
|---|---|---|---|---|---|
| `admin_id` | varchar(64) | yes | yes | yes | `pad_<id>` |
| `user_id` | varchar(128) | yes | yes | yes | Verified Catalyst User ID |
| `email` | varchar(190) | yes | yes | yes | Admin email |
| `scope` | varchar(48) | no | yes | yes | `super_admin`, `support`, `billing_ops`, `security_auditor` |
| `status` | varchar(24) | no | yes | yes | `active`, `suspended` |
| `created_at` | varchar(40) | no | yes | no | ISO UTC timestamp |

---

## 3. Planned Tables for Phases 2–9 (128 Additional Tables)

Every table below follows the exact same `tenant_id`, `tenant_key`, `_paise`, optimistic `version`, and immutable ledger rules:

- **Phase 2 — Product & Multilingual Engine (17 tables):** `products`, `product_translations`, `product_aliases`, `product_barcodes`, `product_variants`, `product_attributes`, `product_images`, `product_categories`, `brands`, `units`, `unit_conversions`, `tax_categories`, `product_price_lists`, `price_list_items`, `product_bundles`, `product_bundle_items`, `product_suppliers`.
- **Phase 2 — POS & Sales (21 tables):** `pos_sessions`, `cash_movements`, `sales`, `sale_items`, `sale_payments`, `payment_transactions`, `payment_allocations`, `held_bills`, `sales_returns`, `sales_return_items`, `refunds`, `credit_notes`, `sales_order`, `sales_order_items`, `invoice_sequences`, `receipt_templates`, `discounts`, `promotion_rules`, `coupons`, `gift_cards`, `store_credits`.
- **Phase 3 — Inventory & Warehouse (16 tables):** `warehouses`, `warehouse_locations`, `stock_balances`, `stock_ledger`, `stock_reservations`, `stock_adjustments`, `stock_adjustment_items`, `stock_transfers`, `stock_transfer_items`, `stock_counts`, `stock_count_items`, `product_batches`, `serial_numbers`, `expiry_alerts`, `wastage_records`, `stock_reorder_rules`.
- **Phase 3 — Procurement & Suppliers (16 tables):** `suppliers`, `supplier_contacts`, `purchase_requisitions`, `purchase_requisition_items`, `purchase_orders`, `purchase_order_items`, `goods_receipts`, `goods_receipt_items`, `purchase_bills`, `purchase_bill_items`, `supplier_payments`, `supplier_credits`, `supplier_returns`, `supplier_return_items`, `supplier_quotations`, `supplier_quotation_items`.
- **Phase 4 — Customer & CRM (14 tables):** `customers`, `customer_addresses`, `customer_credit_accounts`, `customer_credit_transactions`, `customer_payments`, `loyalty_accounts`, `loyalty_transactions`, `loyalty_rules`, `customer_segments`, `customer_complaints`, `support_tickets`, `customer_communications`, `marketing_campaigns`, `campaign_recipients`.
- **Phase 4 — Finance & GST (12 tables):** `chart_of_accounts`, `journal_entries`, `journal_entry_lines`, `expenses`, `expense_categories`, `bank_accounts`, `bank_transactions`, `payment_reconciliations`, `financial_periods`, `tax_transactions`, `gst_returns`, `credit_debit_notes`.
- **Phase 4/6 — Workforce (7 tables):** `attendance_records`, `shifts`, `shift_assignments`, `leave_requests`, `employee_tasks`, `employee_targets`, `payroll_exports`.
- **Phase 7 — AI, Voice & Automation (12 tables):** `voice_command_logs`, `ai_action_requests`, `ai_action_results`, `ai_recommendations`, `invoice_ocr_jobs`, `invoice_ocr_items`, `workflow_definitions`, `workflow_executions`, `approval_requests`, `approval_history`, `notifications`, `notification_preferences`.
- **Phase 8/5/9 — SaaS Platform, Sync & Ops (15 tables):** `subscription_plans`, `plan_features`, `shop_subscriptions`, `subscription_payments`, `payment_webhook_events`, `shop_feature_entitlements`, `support_cases`, `system_announcements`, `application_versions`, `integration_connections`, `integration_logs`, `data_export_jobs`, `backup_jobs`, `sync_devices`, `sync_operations`.

> **Total:** 16 (Phase 1) + 128 (Phases 2–9) = **144 normalized tables** matching the master specification. Validate Data Store project table quota with Zoho Catalyst Support before Phase 7/8 deployment.
