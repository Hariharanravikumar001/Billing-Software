# Desktop, Android, Offline Sync, AI/Voice & Zoho Integrations Specification

## 1. Windows Desktop POS (`apps/desktop` — Phase 5)
- **Stack:** Electron + React + TypeScript + SQLite (`better-sqlite3`).
- **Hardware Adapters (behind IPC interfaces):**
  - USB/HID Barcode scanner (keyboard-wedge burst detector + prefix/suffix parsing + EAN-13 weighted barcode parser).
  - Thermal ESC/POS (USB & TCP/IP 9100) + A4 PDF printer with Unicode font rendering verified for Tamil/Hindi/Telugu/Malayalam/Kannada scripts.
  - Cash drawer kick pulse via ESC/POS printer RJ11.
  - Serial RS-232 / USB weighing scale reader.
  - Secondary customer display window.
- **Reliability:** Auto-update channel (`application_versions`), crash recovery of active cart drafts, multi-register binding (`registered_devices`).

## 2. Android Mobile App (`apps/mobile` — Phase 6)
- **Stack:** React Native + TypeScript + SQLite + native Android bridges.
- **Key Workflows:** Role-based dashboard, camera barcode/QR scan, stock counting, supplier invoice capture for OCR, expiry alerts (FreshGuard), credit collection, attendance clock-in/out, approvals, biometric unlock (Android BiometricPrompt), FCM push via Catalyst Push Notifications, offline read/queue.

## 3. Offline-First Synchronisation Protocol
- Local SQLite stores catalogue snapshot, pricing/tax rules, active cart, committed sales, receipts, and `sync_queue`.
- Every queued mutation carries: `operation_id` (UUID/ULID), `idempotency_key`, `device_id`, `tenant_id`, `register_id`, `entity_type`, `payload_json`, `local_timestamp`, `retry_count`, `sync_status` (`pending`, `syncing`, `synced`, `conflict`, `failed`).
- Server validates device trust + idempotency before applying to Catalyst Data Store.
- **Conflict rule:** Completed sales are **never silently overwritten**. Price/stock conflicts create a reviewable exception record preserving the original counter transaction.
- Exponential backoff retries (5s → 30s → 2m → 10m → manual alert).

## 4. AI & Voice Architecture (`apps/api/src/modules/ai`, `voice` — Phase 7)
- **Controlled Tool Calling:** LLM never receives DB credentials or raw ZCQL access. It emits structured intents mapped to allowlisted backend API functions executed with the **caller's own RBAC context**.
- **Confirmation Gate:** Any mutating command (e.g., adding stock, recording ₹500 customer credit, drafting PO/bill) produces an `ai_action_request` awaiting explicit user confirmation before execution.
- **Grounding:** Every numeric answer cites exact `report`/`record` IDs returned by backend services; incomplete data is stated explicitly.
- **Languages:** `ta`, `en`, `hi`, `te`, `ml`, `kn` with separate employee UI, STT, TTS, and customer receipt language preferences.
- **Specialized Services:** ShopGPT, SmartShelf, FreshGuard (FEFO), VendorIQ, ProfitGuard, Smart Purchase Assistant, AI Invoice Scanner (human-verified before posting), Business Coach.

## 5. Optional Zoho Ecosystem Integrations (Phase 9)
- System remains 100% standalone when disconnected.
- Record ownership rules:
  - **Zoho Books:** Optional accounting sync target (invoices, bills, journals, contacts).
  - **Zoho Inventory:** Optional warehouse sync if customer uses Inventory externally.
  - **Zoho CRM:** Optional customer/lead sync.
  - **Zoho Analytics:** Optional read-only BI export warehouse.
  - **Zoho Desk:** Optional support ticket bridge.
  - **Zoho Mail / Campaigns / Flow / WorkDrive:** Optional comms, automation, document archive.
- OAuth 2.0 tokens stored encrypted server-side, automatic refresh, rate-limit backoff, `integration_logs`, manual disconnect.
