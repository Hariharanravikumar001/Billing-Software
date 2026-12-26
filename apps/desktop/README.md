# Smart Retail OS — Windows Desktop POS (`apps/desktop`)

Planned for **Phase 5**. See [05-clients-offline-ai.md](../../docs/05-clients-offline-ai.md).

- Runtime: Electron + React + TypeScript + SQLite (`better-sqlite3`).
- Connects to `/api/v1/*` on Zoho Catalyst AppSail (`BillingSoftware`).
- Hardware adapters: USB/HID barcode scanner, ESC/POS thermal & A4 printers (Unicode Indic font verified), cash drawer pulse, RS-232/USB weighing scale, customer display.
- Offline-first sync queue with idempotency keys and non-destructive conflict exceptions.
