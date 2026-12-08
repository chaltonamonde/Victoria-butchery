# Changelog — Victoria Butchery Management System

All notable changes to this project are documented in this file.

## [0.5.8-daraja-sandbox-live] - 2026-12-08
### Added
- **Safaricom Daraja Sandbox Credentials Wired:** Configured Daraja Sandbox `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_SHORTCODE=174379`, `MPESA_CALLBACK_URL`, and cryptographically random `MPESA_CALLBACK_TOKEN` on Vercel (`production`, `preview`) while retaining `MPESA_ENV=sandbox` until Go-Live Paybill/Till credentials replace them.
- **PayBill / BuyGoods Flexibility & STK Auto-Refresh:** Added optional `MPESA_TRANSACTION_TYPE` (`CustomerPayBillOnline` | `CustomerBuyGoodsOnline`), `MPESA_PARTY_B`, empty-string fallback protection in `backend/src/config/env.ts` & `backend/src/lib/daraja.ts`, plus `refreshLiveData` polling & manual refresh button in `PaymentsCashierModule.tsx` when live STK requests are pending webhook callbacks.

## [0.5.7-security-cleanup] - 2026-12-08
### Security & Cleanup
- **Duplicate Infrastructure Removed:** Deleted unused duplicate Vercel project `victoria-butchery-ac2c` so all GitHub deployments target only the primary `victoria-butchery` service.
- **Auth Rate Limiting, Cache Isolation & Cost Privacy:** Added per-IP/email login throttling (`429 TOO_MANY_ATTEMPTS` after `8` failures), `Cache-Control: no-store` on `/api/auth/*`, default password rotation warning banner (`AppShell.tsx` + `WEAK_OR_REUSED_PASSWORD` guard), `X-Frame-Options: DENY` and `Permissions-Policy` headers in `vercel.json`, and product cost sanitization (`standardCostPerKg`) for non-finance roles in `bootstrap.routes.ts`.

## [0.5.6-coldroom-reconcile-payables] - 2026-12-08
### Added
- **Cold-Room Telemetry & Physical Stock Reconciliation:** Added `PATCH /api/stock/cold-rooms/:id` (with automatic `optimal`/`attention` drift alerting at `>2.5°C`) and `POST /api/stock/batches/:id/reconcile` (supporting cross-room transfers and scale reconciliation while protecting reserved order stock `409` and enforcing the `>15 kg` write-down approval guardrail `403`) plus UI modals in `StockColdRoomsModule.tsx`.
- **Supplier Payable Settlement:** Added `POST /api/purchases/suppliers/:id/pay` (`canEditFinance`, overpayment guard `409`, `SUPPLIER_PAYMENT` entry in `FinancialLedgerEntry`, audit log) and **Settle** payable modal on supplier cards in `PurchasesSuppliersModule.tsx`.

## [0.5.5-catalog-supplier-tools] - 2026-12-08
### Added
- **Catalog Cut Creation & 4-Tier Price Editing:** Added `POST /api/catalog/products` and `PATCH /api/catalog/products/:id/prices` (`backend/src/routes/catalog.routes.ts`) gated strictly to `canEditFinance` (`ADMIN` / `FINANCE`), with SKU uniqueness enforcement (`409 DUPLICATE_SKU`), 4-tier upsert, audit logging, shared `CatalogProductModal.tsx` UI across `CustomersCreditModule.tsx` and `StockColdRoomsModule.tsx`, and Vitest integration coverage.
- **Supplier Onboarding:** Added `POST /api/purchases/suppliers` (`backend/src/routes/purchases.routes.ts`) gated to `canEditStockAndOrders` (`ADMIN` / `OPS` / `PROCUREMENT`), `addSupplier` live/demo store actions, and **Onboard Supplier** modal in `PurchasesSuppliersModule.tsx`.

## [0.5.4-live-form-ids] - 2026-12-08
### Fixed
- **Live PostgreSQL CUID Compatibility Across All Modules:** Added `resolveOptionId` in `frontend/src/utils/formatters.ts` and replaced hardcoded demo seed IDs (`br-*`, `cr-*`, `prd-*`, `cust-*`) across `OrdersModule.tsx`, `PaymentsCashierModule.tsx`, `ProcessingPackagingModule.tsx`, `PurchasesSuppliersModule.tsx`, `StockColdRoomsModule.tsx`, `CustomersCreditModule.tsx`, `AccountsReportsModule.tsx`, and `UsersRolesModule.tsx` so every form selects valid database CUIDs in live production mode.

## [0.5.3-auth-hardening] - 2026-12-08
### Added & Changed
- **Production Auth Gate & Session Restore:** Wired `VITE_DEMO_MODE=false` lock in `VictoriaStore.tsx`, `App.tsx`, and `LiveLoginModal.tsx` (`StaffLoginGate`) so production deployments open straight to authenticated Staff Login without exposing seed/demo data, and added automatic session restore via `GET /api/auth/me` on page refresh.
- **Self-Service & Admin Password Management:** Added `PATCH /api/auth/password` (`auth.routes.ts`), Admin `PATCH /api/users/:id/password` (`users.routes.ts`), `ChangePasswordModal.tsx` in `AppShell.tsx`, Admin **Reset Password** modal in `UsersRolesModule.tsx`, and Vitest integration tests in `backend/tests/auth.rbac.test.ts` (18 total backend tests).

## [0.5.2-neon-bootstrap-fix] - 2026-12-07
### Fixed
- **Serverless Neon Connection Pool Fix (`backend/src/routes/bootstrap.routes.ts`):** Batched `/api/bootstrap`'s 18 Prisma queries into 6 sequential groups of 3 concurrent queries instead of a single 18-query burst so default serverless connection pools (`connection_limit=5`) and Neon `-pooler` endpoints never hit pool timeouts.
- **Neon Database Applied & Verified:** Ran `npx prisma migrate deploy` (`20261207000000_init`) and `prisma/seed.ts` against Neon PostgreSQL (`neondb`), verifying `200 OK` on `/api/health`, `/api/auth/login`, and `/api/bootstrap`.

## [0.5.1-vercel-services] - 2026-12-07
### Added & Changed
- **Unified Single-Project Vercel Services (`vercel.json`):** Added root `vercel.json` combining `backend` (`framework: "express"`, `entrypoint: "src/server.ts"`) and `frontend` (`framework: "vite"`, `outputDirectory: "dist"`) into a single Vercel project routing `/api/(.*)` to `backend` and `/(.*)` to `frontend`, and removed legacy `frontend/vercel.json`.
- **Serverless Express & Same-Origin Routing:** Exported Express `app` cleanly in `backend/src/server.ts` (gating `app.listen` behind `!process.env.VERCEL`), fixed `start` / `Dockerfile` paths to `dist/src/server.js`, added `postinstall: "prisma generate"`, reused global `PrismaClient` across warm production serverless instances, and trusted same-project Vercel URLs (`VERCEL_URL`, `VERCEL_BRANCH_URL`, `VERCEL_PROJECT_PRODUCTION_URL`) in `app.ts` and `env.ts`.
- **Frontend Same-Origin API & Vite Proxy:** Updated `frontend/src/api/victoriaApi.ts` to default `API_BASE` to `/api`, changed Vite `base` to `/` with a `/api -> http://localhost:4000` dev proxy in `frontend/vite.config.ts`, and normalized asset paths to `/images/...`.

## [0.5.0-phase4] - 2026-12-07
### Added
- **Safaricom M-Pesa Daraja STK Push & Webhook Reconciliation:** Added `MpesaStkRequest` model in `schema.prisma`, `backend/src/lib/daraja.ts`, and `backend/src/routes/mpesa.routes.ts` (`/api/payments/mpesa/stk-push`, idempotent `/api/payments/mpesa/callback`, and gated sandbox simulator `/api/payments/mpesa/simulate-callback`), plus STK Push & Simulator UI in `PaymentsCashierModule.tsx`.
- **KRA eTIMS Readiness Adapter:** Added `backend/src/lib/etims.ts` (`EXEMPT` / Tax Type `D` raw meat vs `VAT_16` / Tax Type `B` 16% processed items) and `GET /api/orders/:id/etims-preview`, plus an interactive eTIMS Tax Payload preview inside `BrandedDocumentModal.tsx`.
- **Production Deployment & Bundle Optimization:** Added `frontend/vercel.json`, `backend/Dockerfile`, `backend/railway.toml`, `backend/render.yaml`, Bearer token auth fallback in `victoriaApi.ts`, and Rolldown vendor chunk splitting (`react`, `framer-motion`, `lucide-react`) in `frontend/vite.config.ts`.
- **Automated Tests:** Added 4 Daraja + eTIMS tests in `backend/tests/daraja.etims.test.ts` (17 total backend tests passing).

## [0.4.0-phase3] - 2026-12-07
### Added
- Built full Phase 3 transactional backend APIs in `backend/src/routes/`: `orders.routes.ts`, `stock.routes.ts`, `processing.routes.ts`, `purchases.routes.ts`, `deliveries.routes.ts`, `customers.routes.ts`, `payments.routes.ts`, `approvals.routes.ts`, `reports.routes.ts`, and `bootstrap.routes.ts`.
- Extracted shared transactional rules into `backend/src/lib/domainRules.ts` and `backend/src/lib/audit.ts` (FEFO stock reservation/deduction, >30-day overdue hard lock, soft-block Finance override, processing yield & 100% cost conservation, wastage >15 kg Ops approval, PO > KSh 250k Finance approval, immutable payment receipts & ledger entries).
- Added 6 end-to-end critical flow integration tests in `backend/tests/flows.test.ts` (13 total backend tests passing across Auth, RBAC, Stock, Payments, Approvals & Processing).
- Wired `frontend/src/api/victoriaApi.ts`, `LiveLoginModal.tsx`, and dual Demo/Live session support in `VictoriaStore.tsx` and `AppShell.tsx`, hiding the Demo Role Switcher when signed into a live PostgreSQL session.

## [0.3.0-phase2] - 2026-12-07
### Added
- Scaffolded `backend/` with **Node.js + Express + TypeScript + Prisma + PostgreSQL + Zod + Vitest + Supertest**.
- Designed relational PostgreSQL schema (`backend/prisma/schema.prisma`) and initial SQL migration (`20261207000000_init/migration.sql`) featuring `DECIMAL(14,2)` KES currency, `DECIMAL(12,3)` kg weights, 4-tier pricing, append-only `FinancialLedgerEntry`, KRA eTIMS-ready `etimsMetadata` columns, dormant `gpsPluginSlot` column on dispatches, and immutable `AuditLog`.
- Implemented Zod environment validation (`src/config/env.ts`), `bcryptjs` password hashing (`src/lib/password.ts`), `httpOnly` cookie + JWT session handling (`src/lib/jwt.ts`), typed error middleware, and strict server-side RBAC (`src/lib/rbac.ts`, `src/middleware/auth.ts`).
- Built `/api/health`, `/api/auth` (`login`, `logout`, `me`), `/api/users` (Admin-only provisioning/suspension + audit logs), `/api/catalog` (`overview`, Finance/Admin-gated `profit-summary`), idempotent `prisma/seed.ts`, and `backend/docker-compose.yml`.
- Added 7 automated Vitest + Supertest integration tests (`tests/auth.rbac.test.ts`) verifying password hashing, JWT login, malformed input validation, and role permission barriers.

## [0.2.1-preview-fix] - 2026-12-07
### Fixed & Improved
- Diagnosed and cleared stale `.vite/lock` conflict under OneDrive and added `--bypass-lock` to `dev` and `preview` scripts in `frontend/package.json`.
- Set `base: './'` in `frontend/vite.config.ts` and updated `./images/*.jpg` paths across `seedData.ts`, `RoleDashboard.tsx`, and `StockColdRoomsModule.tsx`, plus embedded an inline SVG crest favicon in `frontend/index.html` so both `http://localhost:5173/` and VS Code Live Server (`frontend/dist/index.html`) render assets cleanly.
- Fixed `VICTORIA BUTCHERY` brand title sizing in `AppShell.tsx` (eliminating ellipsis truncation) and singular/plural stage labels in `SupplyChainPulse.tsx`.

## [0.2.0-phase1b] - 2026-12-07
### Added
- Completed **Phase 1B** interactive commercial, cashier, governance, and branded document modules:
  - **Deliveries (`DeliveriesModule`)**: manual Nakuru-to-region reefer dispatch board, temperature logging, delivery sign-off confirmation, and extensible `gpsPluginSlot` architecture ready for a future GPS add-on.
  - **Customers & Credit (`CustomersCreditModule`)**: 4-tier contract price list viewer, aging & credit utilization monitors, >30-day overdue hard lock enforcement, customer onboarding, and Finance/Admin credit limit adjustments.
  - **Payments & Cashier (`PaymentsCashierModule`)**: pre-release customer balance clearance checker, M-Pesa/Cash/Bank payment receipts (updating balances & overdue status in real time), Quick Counter Sale POS with locked catalog pricing, and immutable records policy.
  - **Accounts & Reports (`AccountsReportsModule`)**: live P&L breakdown per Product, Customer, Route, and Branch, Operating Expenses ledger, Excel-ready UTF-8 BOM CSV exports (Sales, Credit Aging, Cold-Room Stock), and print-ready Daily Summary Report.
  - **Users & Roles (`UsersRolesModule`)** and **Audit Trail (`AuditTrailModule`)**: staff provisioning/suspension, RBAC permission matrix, approval threshold governance, and searchable/exportable audit history.
  - **Branded Printable Document Suite (`BrandedDocumentModal`)**: A4 print-styled Victoria Butchery Tax Invoices (with KRA eTIMS-ready item codes & QR placeholder slot), Official Receipts, Purchase Orders, Delivery Notes, and Daily Summary Reports.
- Added route-level `React.lazy` code-splitting in `App.tsx` and print-isolation CSS (`@media print`).

## [0.1.0-phase1a] - 2026-12-07
### Added
- Initialized project structure, `README.md`, `CHANGELOG.md`, and `TODO.md`.
- Scaffolded `frontend/` with React, TypeScript, Vite, Tailwind CSS, Framer Motion, and Lucide icons.
- Designed Victoria Butchery Dark Merlot (`#1a0d12`, `#26141b`, `#d4a95a`) and Cream-Burgundy Light themes with `Playfair Display` + `Inter` typography, bespoke SVG crest, and 4 studio images.
- Built responsive Desktop Sidebar + Mobile Bottom Tab Bar shell with gated Demo Role Switcher across Admin, Operations Manager, Finance Manager, Procurement Officer, and Cashier.
- Built role-specific Dashboards, supply-chain live tracker, and interactive Phase 1A modules: **Orders**, **Stock & Cold Rooms**, **Processing & Packaging**, and **Purchases & Suppliers**.
