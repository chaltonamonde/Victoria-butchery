# Victoria Butchery Management System — Pre-Launch Full-Stack Audit & Fix Report

**Audit Date:** 2026-12-30 (EAT / Africa/Nairobi)  
**Branch:** `launch-fixes` (branched from `main` snapshot commit `2f6a6c5`)  
**Scope:** Complete codebase (`196` non-generated repo files across root, `backend/`, and `frontend/`), isolated PostgreSQL 18 schema/migrations/seeds (`127.0.0.1:5439/victoria_test`), Daraja sandbox/simulator, security, performance, deployment readiness, and prioritized launch fixes.  
**Rule:** Zero edits to `main`, zero pushes/deploys, zero writes to Neon production database or live M-Pesa, and zero secrets/passwords/connection strings printed.

---

## Executive Verdict & Readiness Score

> **PRE-FIX VERDICT (Baseline at Commit `2f6a6c5`): `NO-GO`**  
> **Post-Fix Verdict:** *Pending execution of Fix Plan Batches 1–5 on `launch-fixes`.*

### Readiness Score Breakdown (`NOT TESTED` counts as not ready; custom domain & paid subscriptions excluded)

| Dimension | Weight | Pre-Fix Points | Pre-Fix % of Category | Status Summary (Pre-Fix) |
|---|---:|---:|---:|---|
| **Business Logic** | 25 | 11.0 | 44.0% | Critical bugs: cross-order `reservedKg` theft, `PRODUCTION_TO_ORDER` downgrading `DISPATCHED` orders (double-billing), missing `lockBatchesForUpdate` in Butchery POS, carcass phantom stock, unpaid GRN omitted from `committedPendingKes`, `notifyStoreIfLowStock` permanently stuck unread, UTC vs EAT `FinancialPeriod` & P&L/date bugs. |
| **Security** | 20 | 11.0 | 55.0% | Strong core (`bcryptjs`, HttpOnly/SameSite cookies, Helmet/CSP/HSTS/X-Robots-Tag, parameterized Prisma). Critical/High gaps: spoofable `X-Forwarded-For` rate limits, non-atomic 2FA/PIN counters & unlimited challenge minting, COGS/processing/cash/PII leaks, missing self-approval guards, `FINANCE` 403 on `butchery/orders-debts`, `store/reject` missing branch guard, `zod` `high` vuln, 401 vs 404 prefix leak. |
| **Buttons & Forms** | 15 | 3.0 | 20.0% | Live browser interaction **`NOT TESTED`** (Chrome `chrome_devtools` `DevToolsActivePort` unavailable). Static audit found `FINANCE` crash in `ButcheryHubModule`, blank POS thermal print (`vb-no-print`), missing React `ErrorBoundary`, undefined CSS tokens (`--vb-surface`, `--vb-task-green-*`), missing busy/double-click guards, stale GRN selector in Add Supplier, `window.prompt`, mobile overflows. |
| **Payments (M-Pesa / Cash)** | 15 | 5.0 | 33.3% | Idempotent STK/C2B base & `MPESA_CALLBACK_TOKEN` gate present. Critical gaps: missing `amountKes` match & `NaN` guard, `butchery/mpesa/simulate` missing `MPESA_SIMULATOR_ENABLED` check, `butchery/mpesa/callback` non-transactional, fake `QRY`/`UBK` receipts blocking genuine callbacks, zero Daraja `fetch` timeouts, `queryDarajaStkPushStatus` ignoring per-branch sandbox mode, 4 public callback URLs contain `"mpesa"`, live Daraja prod `NOT TESTED`. |
| **Database** | 10 | 4.5 | 45.0% | 16/16 SQL migrations apply cleanly on clean PG18; `seed.ts` + butchery seeds pass; `StockBatch` CHECK constraints exist. Failures: `fp-2026-12` & `fp-2026` seeded in UTC instead of EAT, missing `FOR UPDATE` row locks (`CashAccount`, `ClientDebt`, `ButcheryDailySale`, POS stock, `StoreMovement`), missing hot-query indexes, 20+ relations without FKs, `SupplierInvoice` `CASCADE` delete, `P2004` unmapped; Neon PITR restore `NOT TESTED`. |
| **Deployment** | 10 | 6.5 | 65.0% | Single-project `vercel.json`, `.vercelignore`/`.gitignore`, clean Git history secret scan, non-identifying `/api/health`, `robots.txt` + `404.html` + `noindex`. Gaps: missing external error monitoring (Sentry/log drain), no restore drill runbook, live Vercel/Daraja deployment checks `NOT TESTED`. *(Commercial Vercel Pro upgrade tracked under Subscriptions.)* |
| **Code Quality & Performance** | 5 | 3.0 | 60.0% | `oxlint` 0 errors/0 warnings, FE+BE `tsc` 0 errors, Vite build passes, 13/13 Vitest suites pass with mocks. Gaps: 0 real-DB integration tests, unbounded `findMany()` on `/bootstrap`, `/pnl`, `/revenue-analysis`, C2B customer load inside webhook tx, up to 5 MB base64 files in PG, dead `App.css`/assets/orphaned demo IDs. |
| **TOTAL** | **100** | **44.0** | **44.0%** | **44.0% Ready / 56.0% Remaining (Pre-Fix) — `NO-GO`** |

---

## Step 1: Complete System Map

### 1.1 Codebase File Coverage (`196` Non-Generated Files Verified)

| Group | Files Count | Read Coverage & Method | Files Skipped / Not Read (with Reason) |
|---|---:|---|---|
| Root Config & Docs | 13 | Read: `.gitignore`, `.vercelignore`, `README.md`, `TODO.md`, `CHANGELOG.md`, `vercel.json` (6) | Binary PDFs (`5`: `Victoria_Butchery_*.pdf`), local secret files (`.env.local`, `env.txt`) |
| `backend/` root & scripts | 11 | Read: `package.json`, `tsconfig.json`, `vitest.config.ts`, `docker-compose.yml`, `Dockerfile`, `railway.toml`, `render.yaml`, `.env.example`, `scripts/*` (3) | `.gitignore`, generated `package-lock.json`, local secret files (`.env`, `.env.live.local`) |
| `backend/prisma/` | 19 | Read in full (Audit Subagent 1 + Parent verification): `schema.prisma` (1,549 lines), `seed.ts` (824), `migrations/migration_lock.toml` + all `16` SQL migrations | None |
| `backend/src/` | 42 | Read 100% in full (Audit Subagents 1 & 2 + Parent spot-reads): `server.ts`, `app.ts`, `config/env.ts`, `lib/*` (`15`), `middleware/*` (`3`), `routes/*` (`22`) | None |
| `backend/tests/` | 13 | Read 100% in full (Audit Subagent 1): all `13` Vitest suites (`10,697` total lines across test files) | None |
| `frontend/` root & `public/` | 25 | Read: `package.json`, `.oxlintrc.json`, `vite.config.ts`, `.env.example`, `README.md`, `index.html`, `public/robots.txt`, `public/404.html`, `public/site.webmanifest` | Binary images/icons (`12` PNG/JPG/SVG/icons), generated `package-lock.json`, `tsconfig*.json` (`3`), `.gitignore` |
| `frontend/src/` | 67 | Read 100% of all `64` code/CSS files in full (Audit Subagents 3 & 4: `36` core/shell/auth/guided/store/api/data/lib + `28` module/butchery/finance/document/production/store files) | Binary/starter assets (`3`: `hero.png`, `react.svg`, `vite.svg`) |
| **Total Accounted** | **190+** (`196` excl. `node_modules`/`dist`/`.git`/`.vercel`/`.prisma`) | **100% of backend source, migrations, tests, and 100% of frontend source files read** | Only binary assets/PDFs, generated lockfiles, and `.env*` secret files |

---

### 1.2 User Roles & Server Capabilities (`backend/prisma/schema.prisma`, `backend/src/lib/rbac.ts`, `frontend/src/data/seedData.ts`)

| Role (`Role` enum) | Label | Seeded Local QA Account | Allowed Frontend Modules | Server Special Access / Restrictions |
|---|---|---|---|---|
| `ADMIN` | Director / CEO | `david.kamau@...` | All 13 modules | Full access + period reopen + user/2FA management + audit log (`GET /api/reports/audit`) |
| `OPS` | Operations Manager | `samuel.kiprop@...` | `dashboard`, `orders`, `stock`, `processing`, `deliveries`, `purchases`, `butchery_hub`, (`butchery_demo`) | LPO Stage 2 approval; wastage `<=15 kg`; `canManageButcherySetup` (currently exposes wholesale/butchery COGS in `orders`, `processing`, `butchery*`, `cashSummary` — **flagged security leak**) |
| `FINANCE` | Finance & Accounts | `grace.wanjiku@...` | `dashboard`, `orders`, `stock`, `purchases`, `customers`, `payments`, `butchery_hub`, `reports`, (`butchery_demo`) | `canViewCompanyProfit`, `canEditFinance`, `canApprovePOOver250k`, Stage 1 & 3 LPO, Release LPO, Invoice Approve/Pay, Periods; currently **blocked** from `POST/PATCH /butchery/products` and `GET /butchery/orders-debts` (403 crash bug) |
| `PROCUREMENT` | Procurement Officer | `brian.ochieng@...` | `dashboard`, `purchases`, `stock` | Supplier onboarding, Requisition decisions, Create/Submit/Send LPO, Upload/Submit Invoices |
| `STORE` | Store Officer | `store.nakuru@...` | `dashboard`, `stock` | Create/Submit Store Requisitions, Issue to Production, Dispatch to Butchery/Orders, GRN intake, Receive/Reject Production Returns, Wastage & Reconcile |
| `PRODUCTION` | Production Supervisor | `production.nakuru@...` | `dashboard`, `processing` | Production Stock Requests, Processing Runs (carcass/primal -> cuts), Dispatch from Production to Butchery/Orders/Store |
| `CASHIER` | Cashier | `mercy.chebet@...` | `dashboard`, `payments`, `orders`, `customers`, `butchery_hub`, (`butchery_demo`) | Record Payments, Quick Counter Sale, M-Pesa STK/C2B, Submit Daily Sales / Cash Tx, Create Wholesale Orders, Operate Butchery POS |
| `BUTCHERY_SALESPERSON` | Butchery Salesperson | `sales.gilgil@...` | `butchery_hub` only | Scoped to assigned active branch (`branchId`); operates Fast POS, Stock/Losses/EOD, Carcass Orders & Debts, BuyGoods STK |

---

### 1.3 Frontend Pages, Modals, Auth Gates, Buttons & Forms

#### Routing & Global Gates (`frontend/src/App.tsx`)
- Root path `/` or `/index.html` mounts `<VictoriaProvider><VictoriaRoot /></VictoriaProvider>`; any other path renders `<PlainNotFound />`.
- Auth gate sequence (`App.tsx:166-220`):
  1. `isAuthChecking` -> `"Verifying staff session..."`
  2. `isSessionLocked` (5-min idle lock or manual lock) -> `<LockScreenGate />` (Quick PIN if same-Nairobi-day trusted browser with `<5` PIN failures, or Password + Logout)
  3. `liveUser?.usingDefaultPassword` -> `<ForcePasswordGate />` (forces changing default seed password)
  4. Unauthenticated (when `!IS_DEMO_MODE_ALLOWED`) -> `<StaffLoginGate />` (`LiveLoginModal.tsx`, email/password + optional TOTP 6-digit / 8-code recovery / QR enroll)
- Overlays (`AppShell.tsx`, `App.tsx`, `MyWorkTodayPanel.tsx`): `FirstLoginWorkOverlay`, `FinishMyDayModal`, `NotificationBell`, `ChangePasswordModal` (+ `QuickPinModal`), `RecoveryCodesModal`, `LiveLoginModal`, `BrandedDocumentModal` (`14` document kinds rendered; `haccp_cold_chain` has title label only and no body).

#### Module & Form Inventory (`13` Modules)
1. **Dashboard (`RoleDashboard.tsx`)**: Role KPI cards, `<SupplyChainPulse />`, `<MyWorkTodayPanel />`, `<PurchasingProgressTracker />`, `<HandoverTracker />`, and Approvals Inbox (`Approve` / `Reject` buttons).
2. **Orders (`OrdersModule.tsx`)**: Status/search filters, inline Credit Override Approve/Reject, Status advance buttons (`Mark Ready`, `Send Order & Make Invoice`, `Confirm Delivered`), **New Customer Order** form (`Load Usual Cuts`, `Std Wholesale Mix`, multi-line cut/kg), **Enter Actual Scale Weight** modal, Tax Invoice PDF print.
3. **Stock & Cold Rooms (`StockColdRoomsModule.tsx` + `StoreDistributionHub.tsx`)**: Cold room cards, expiry/category filters, GRN delivery receipts, Production return accept/reject, Store Requisition tabs + **Ask to Buy Stock** / Fix modal, **Give Meat to Production**, **Count & Fix Stock (Reconcile)**, **Record Spoilt/Lost Meat**, plus **`StoreDistributionHub`** (`Send to Butchery`, `Send to Production`, `Send for Customer Order`, Review Request, Inspect/Reject Return).
4. **Processing & Packaging (`ProcessingPackagingModule.tsx` + `ProductionStoreOrdersPanel.tsx`)**: Incoming Store deliveries Accept/Reject, Floor batches list, **Record Supplies Used & Products Produced** multi-output modal, **Send Products** (`BUTCHERY`, `ORDER`, `STORE`), plus **`ProductionStoreOrdersPanel`** (`Ask Store for Meat`, `Return Meat to Store`).
5. **Purchases & Suppliers (`PurchasesSuppliersModule.tsx`)**: Store Requests approval workflow, LPO lifecycle (`Draft -> Finance -> Manager -> Director -> Release -> Print Official LPO -> Send to Supplier -> Upload Bill -> GRN`), Supplier Bills (`Upload Bill`, `Send to Finance`, `Approve Payment`, `Pay Supplier`), **Onboard Supplier** modal, **Create/Edit LPO** modal, **Record GRN** modal.
6. **Deliveries (`DeliveriesModule.tsx`)**: Reefer dispatch board (`staged`, `in_transit`, `delivered`, `issue`), **Assign Dispatch** modal, **Mark Departed**, **Confirm Delivery** modal, **Delivery Note** print.
7. **Customers & Credit (`CustomersCreditModule.tsx` + `CatalogProductModal.tsx`)**: 4-tier price matrix, **Add/Edit Cut** (`CatalogProductModal`), **Onboard Customer**, **Adjust Credit Limit**, **Saved Usual Cuts (Order Guide)**, **Record Client Debt**, **Settle Debt**, WhatsApp & PDF Statements/Reminders.
8. **Payments & Cashier (`PaymentsCashierModule.tsx`)**: **Record Payment**, **Quick Counter Sale (POS)**, **Send M-Pesa STK Push**, STK polling/simulator (`Verify M-Pesa Status`, `Simulate PIN Paid`, `Simulate Cancel`), C2B Inbox (`Simulate Test C2B Slip`, `Match Slip`), **Daily Sale Sheet** & **Money In/Out** approval flows.
9. **Gilgil Butchery Hub (`ButcheryHubModule.tsx` + Live Panels)**:
   - `Fast POS Counter` (`ButcheryLivePosPanel.tsx` + `ButcheryScaleBar.tsx`): WebSerial scale connect/sim, barcode scan, preset/custom kg cart, blank-price protection, `CASH`/`MPESA`/`CREDIT`/`SPLIT`, Till STK prompt/poll/simulate, IndexedDB offline outbox sync, thermal Receipt modal.
   - `Stock, Losses & EOD` (`ButcheryLiveStockPanel.tsx`): Receive Stock, Incoming Central Plant transfers Confirm/Reject, Record Loss, EOD Physical Count.
   - `Carcass Orders & Debts` (`ButcheryLiveOrdersDebtsPanel.tsx`): `HOTEL_CLIENT` / `GILGIL_MAIN_BUTCHERY` Carcass Orders (`Approve`, `Weigh & Dispatch`, `Confirm Delivered`, `Cancel`), `Client Credit Debts` (`Collect Debt`).
   - `P&L & Analytics` (`ButcheryLiveAnalyticsPanel.tsx`): Daily/Monthly sales mix, slow/best sellers, Carcass Cost Calculator.
   - `Retail Catalog & Prices`, `Retail Branches` (Gilgil active, other branches COMING_SOON/PLANT_ONLY), `Butchery Salespersons` (create + password reset).
10. **Butchery Demo Preview (`ButcheryDemoModule.tsx` + Views)**: Interactive sandbox preview (`butchery_demo`) currently visible in Live Mode too.
11. **Accounts & Reports (`AccountsReportsModule.tsx` + `Finance*` Panels)**: 10 tabs (`Sales & P&L`, `Revenue Analysis`, `Petty Cash`, `Financial Periods`, `Stock Control`, `Items & Prices`, `Employee Accounts`, `Cash Flow`, `Money In & Out`, `Expenses`) + PDF/CSV exports & modals.
12. **Users & Roles (`UsersRolesModule.tsx`)**: Staff table, **Add Staff User**, **Reset Password**, **Clear PIN**, **Reset 2FA**, **Suspend/Reactivate**.
13. **Audit Trail (`AuditTrailModule.tsx`)**: Filterable audit feed + **Export CSV**.

---

### 1.4 Database Schema (`backend/prisma/schema.prisma`: 53 Models, 36 Enums, 16 Migrations)

- **Core Org & Auth (8):** `Branch`, `StaffUser`, `AuthSession`, `AuthMfaChallenge`, `DeviceUserTrust`, `RateLimitBucket`, `RoleNotification`, `NotificationRead`.
- **Catalog, Inventory & Processing (10):** `ColdRoom`, `ColdRoomReading`, `Product`, `ProductTierPrice`, `PriceHistory`, `StockBatch`, `ProcessingRun`, `ProcessingOutput`, `WastageAdjustment`, `StoreMovement`.
- **Procurement & Supplier Payables (7):** `Supplier`, `StockRequisition`, `StockRequisitionItem`, `PurchaseOrder`, `PurchaseOrderItem`, `GoodsReceivedNote`, `SupplierInvoice`.
- **Wholesale Sales, Logistics & AR (7):** `Customer`, `CustomerOrderGuideItem`, `Order`, `OrderItem`, `DeliveryDispatch`, `PaymentRecord`, `ApprovalRequest`.
- **Finance, Cash, Periods & Compliance (9):** `CashAccount`, `CashTransaction`, `ClientDebt`, `FinancialLedgerEntry`, `ExpenseRecord`, `FinancialPeriod`, `FinancialPeriodEvent`, `MpesaStkRequest`, `MpesaC2bTransaction`.
- **Retail Butchery Subsystem (11):** `ButcheryBranchConfig`, `ButcheryProductSetting`, `ButcheryDailySale`, `ButcherySale`, `ButcherySaleItem`, `ButcheryLossRecord`, `ButcheryEndOfDayCount`, `ButcheryEndOfDayCountLine`, `ButcheryCarcassOrder`, `ButcheryMpesaPrompt`, `ProductionStockRequest` (+ `AuditLog` = **53 models total**).

---

### 1.5 Backend API Endpoints (`140` Routes Across `22` Route Files) & Flagged `mpesa`/`safaricom` URLs

> **Global Middleware Stack (`backend/src/app.ts` + `backend/src/middleware/auth.ts`):** `trust proxy = 1`, `helmet` (CSP + frameguard deny), `X-Robots-Tag: noindex, nofollow, noarchive`, `Permissions-Policy`, `X-Frame-Options: DENY`, CORS allowlist, `cookieParser`, `express.json({ limit: '10mb' })`, `createCsrfMiddleware` (exempting only the 4 webhook callbacks), and `mountSecuredRouter` (`requireAuth` by default except `PUBLIC_API_ROUTES`).

#### Flagged URLs & Endpoints Containing `mpesa` or `safaricom`
- **External Safaricom URLs (`backend/src/lib/daraja.ts`):**
  - `https://sandbox.safaricom.co.ke` (`daraja.ts:96, 99`)
  - `https://api.safaricom.co.ke` (`daraja.ts:98`)
  - `${baseUrl}/oauth/v1/generate?grant_type=client_credentials` (`daraja.ts:169, 322`)
  - `${baseUrl}/mpesa/stkpush/v1/processrequest` (`daraja.ts:191`)
  - `${baseUrl}/mpesa/stkpushquery/v1/query` (`daraja.ts:335`)
- **Callback Config Defaults / URLs (`backend/src/config/env.ts`, `daraja.ts`, `butcheryMpesa.routes.ts`):**
  - `https://${vercelPublicHost}/api/payments/mpesa/callback` (`env.ts:12`)
  - `http://localhost:4000/api/payments/mpesa/callback` (`env.ts:13`)
  - `${rawCallbackUrl}?token=...` (`daraja.ts:188`)
  - `env.MPESA_CALLBACK_URL.replace(/\/api\/payments\/mpesa\/callback.*$/i, '/api/butchery/mpesa/callback')` (`butcheryMpesa.routes.ts:188`)
- **Public Unauthenticated Webhook Endpoints (contain `mpesa` — flagged for review / Safaricom URL policy compliance):**
  - `POST /api/payments/mpesa/callback` (`mpesa.routes.ts:307`, `auth.ts:40, 302`)
  - `POST /api/payments/mpesa/c2b-validation` (`mpesa.routes.ts:414`, `auth.ts:41, 303`)
  - `POST /api/payments/mpesa/c2b-confirmation` (`mpesa.routes.ts:425`, `auth.ts:42, 304`)
  - `POST /api/butchery/mpesa/callback` (`butcheryMpesa.routes.ts:107`, `auth.ts:43, 305`)
- **Authenticated Internal M-Pesa Endpoints (contain `mpesa`):**
  - `GET /api/payments/mpesa/requests`, `POST /api/payments/mpesa/stk-push`, `POST /api/payments/mpesa/simulate-callback`, `POST /api/payments/mpesa/stk-push/:id/query`, `GET /api/payments/mpesa/c2b-inbox`, `POST /api/payments/mpesa/c2b-inbox/:id/match`, `POST /api/payments/mpesa/c2b-simulate` (`mpesa.routes.ts`)
  - `GET /api/butchery/mpesa/prompts`, `POST /api/butchery/mpesa/stk-push`, `GET /api/butchery/mpesa/prompts/:checkoutRequestId`, `POST /api/butchery/mpesa/simulate` (`butcheryMpesa.routes.ts`)

#### Complete 140-Endpoint Security & Integrity Summary by Router

| Router (`backend/src/routes/`) | Count | Auth & Role Enforcement | Key Audit Gaps Identified |
|---|---:|---|---|
| `health.routes.ts` | 1 | `GET /api/health` (`PUBLIC_API_ROUTES`) | No per-IP rate limit on DB ping (`SELECT 1`). |
| `bootstrap.routes.ts` | 2 | `requireAuth`, `requireAuthPassive` (`/notifications/feed`) | Unbounded `findMany` across ~24 tables; exposes `customers`/PII to `STORE`/`PRODUCTION`; exposes `cashSummary` to `OPS`/`PROCUREMENT`; runs bcrypt on every GET bootstrap. |
| `auth.routes.ts` | 11 | `login`/`2fa/*`/`csrf`/`logout` public; `me`/`lock`/`unlock` allowLocked; `activity`/`pin`/`password` `requireAuth` | Spoofable `X-Forwarded-For`; non-atomic `2fa/enroll`, `2fa/verify` & `unlock` counters + challenge mint cap; `GET /csrf` mutates DB; pre-auth CSRF bypassed when `vb_csrf` absent. |
| `users.routes.ts` | 7 | `requireAuth` + `requireRoles(ADMIN)` | Allows assigning `BUTCHERY_SALESPERSON` to inactive/plant branch without active-branch check. |
| `catalog.routes.ts` | 4 | `GET /overview` `requireAuth`; mutations `FINANCE/ADMIN` | `PATCH /products/:id/prices` does not sync `ButcheryProductSetting.retailPriceKes`; `imageUrl` lacks `http(s)`/`/` validation. |
| `orders.routes.ts` | 5 | `requireRoles(ADMIN, OPS, FINANCE, CASHIER)` / `(ADMIN, OPS)` | **`actualCogsKes` leaked** to `OPS`/`CASHIER`; `POST /orders` does not check unbilled `APPROVED`/`PACKING` exposure against credit limit or `FOR UPDATE` on `Customer`; `catch-weight` lacks `locationStage: 'STORE'`; `GET /etims-preview` runs adapter on `GET`. |
| `stock.routes.ts` | 5 | `ADMIN/OPS/FINANCE/PROCUREMENT/STORE/PRODUCTION` (reads); `ADMIN/OPS/STORE` (writes) | `reconcile` missing `assertPeriodOpen`, stores absolute `countedRemainingKg` (resurrects sold stock on delayed approval), allows duplicate open requests, `wastage`/`reconcile` lack `locationStage` check. |
| `store.routes.ts` | 17 | Role & capability per endpoint (`STORE`, `PROCUREMENT`, `PRODUCTION`, `OPS`, `ADMIN`, `BUTCHERY_SALESPERSON`) | `dispatch-to-order` ignores other orders' `reservedKg` & order qty cap; `PRODUCTION_TO_ORDER` downgrades `DISPATCHED` orders to `PACKING` (double-billing) & leaks Store `reservedKg`; `reject` lacks `BUTCHERY_SALESPERSON` branch check & leaves `actualCogsKes`/`reservedKg` corrupt; `receive`/`reject` lack lock on `StoreMovement`; low-stock alert never resets unread status. |
| `processing.routes.ts` | 2 | `ADMIN, OPS, PRODUCTION` | **`inputCostTotalKes`, `allocatedCostPerKg`, `allocatedTotalKes` leaked** to `OPS`/`PRODUCTION`; missing `assertPeriodOpen`; `PRC-xxxx` `.slice(-4)` wrap risk. |
| `purchases.routes.ts` | 15 | Strict stage roles (`PROCUREMENT`, `FINANCE`, `OPS`, `ADMIN`, `STORE`) | `GOODS_RECEIVED` unpaid POs omitted from `committedPendingKes`; `GET /overview` leaks `cashSummary` to `OPS`/`PROCUREMENT`; `pay` lacks `FOR UPDATE` on `SupplierInvoice`/`CashAccount` & `assertPeriodOpen`; single invoice payment flips `GOODS_RECEIVED` PO to `CLOSED_PAID`. |
| `deliveries.routes.ts` | 3 | `ADMIN, OPS` | Allows re-submitting `DELIVERED -> DELIVERED`, mutating timestamps & logs. |
| `customers.routes.ts` | 5 | `ADMIN, OPS, FINANCE, CASHIER` (reads); `FINANCE/ADMIN` (limits) | Zero duplicate phone/KRA checks; `order-guide` GET doesn't check customer existence. |
| `mpesa.routes.ts` | 10 | 3 webhooks public (`assertMpesaWebhookAuthorized`); 7 require `canRecordPayments` | Missing `parsed.amountKes === stkReq.amountKes` & `NaN` protection; `QRY`/`UBK` synthetic receipt race; missing `assertPeriodOpen`; `c2b-confirmation` unbounded `customer.findMany` inside webhook tx & no shortcode check. |
| `payments.routes.ts` | 3 | `canRecordPayments` (`ADMIN, FINANCE, CASHIER`) | Does not update `CashAccount.balanceKes` or settle open `ClientDebt`s; lacks `FOR UPDATE` on `Customer` and `customer.active` check. |
| `finance.routes.ts` | 21 | `FINANCE, ADMIN` (plus `OPS`/`CASHIER` on overview/cash-tx/daily-sales) | Seeded `FinancialPeriod` in UTC (`migration.sql`); `strictIsoDateSchema` + ``T12:00:00`` `Invalid Date` crash; `/statement` & `/cash-flow` parse dates in UTC; missing self-approval checks (`cash-tx` & `butchery-sales` decisions); missing `FOR UPDATE` on `CashAccount`/`ClientDebt`; missing `assertPeriodOpen`; UTF-8 mojibake in strings. |
| `approvals.routes.ts` | 2 | `ADMIN, OPS, FINANCE` | Missing self-approval check; reads request outside tx/lock; checks `canApprovePOOver250k` for `CREDIT_OVERRIDE`; `STOCK_RECONCILE_GAIN` overwrites absolute stock; missing `assertPeriodOpen`. |
| `reports.routes.ts` | 4 | `canViewCompanyProfit` (`ADMIN, FINANCE`); `ADMIN` (`/audit`) | `/pnl` buckets orders/expenses in UTC vs EAT `dailySales`, omits `ButcheryLossRecord`; unbounded queries. |
| `butchery.routes.ts` | 7 | `canViewButcheryAnalytics` / `canManageButcherySetup` / `canManageUsers` | Exposes costs & setup to `OPS` while blocking `FINANCE`; salesperson schemas fail to block `'Victoria#2026!'`. |
| `butcheryPos.routes.ts` | 5 | `canViewButcheryAnalytics` / `canOperateButcheryPos` | `deductBranchStockFefo` lacks `FOR UPDATE` lock; tiny qty rounds to `0` KES; `SPLIT` tolerance `0.05`; missing `assertPeriodOpen`; `201` vs `200` response mismatch; non-sequence receipt/loss/EOD codes; `POST /sales` doesn't verify `ButcheryMpesaPrompt`. |
| `butcheryOrdersDebts.routes.ts` | 4 | `canOperateButcheryPos` | **`FINANCE` blocked with 403**; `order`/`debt` fetched outside `$transaction` (double stock / over-collection); carcass `DELIVERED` creates phantom stock without deducting plant stock; non-office can `DELIVER`/`CANCEL` `HOTEL_CLIENT` orders; missing `assertPeriodOpen`. |
| `butcheryAnalytics.routes.ts` | 2 | `canViewButcheryAnalytics` (`ADMIN, OPS, FINANCE, CASHIER, SALESPERSON`) | Exposes profit/COGS to `OPS` when `canManageButcherySetup` is true. |
| `butcheryMpesa.routes.ts` | 5 | `/callback` public (`assertMpesaWebhookAuthorized`); 4 `canOperateButcheryPos` | **`/simulate` lacks `env.MPESA_SIMULATOR_ENABLED` check**; `/callback` has no `$transaction` or `amountKes` match; GET prompt status polls without `forceSandbox` / per-branch till. |

---

### 1.6 Intended End-to-End Business Flows & Unclear Business Rules

1. **Procurement & Inbound Plant Stock:** `Store` raises `StockRequisition` -> `Procurement` approves & drafts LPO from requisition -> 3-stage sequential approval (`Finance` cash check -> `OPS Manager` -> `Director` if > KSh 250,000) -> `Finance Release` -> `Procurement` sends LPO -> `Store` logs GRN into Nakuru Central Cold Room (`StockBatch` `STORE`) -> `Procurement` uploads supplier bill -> `Finance` approves & pays supplier (`CashAccount` deducted + Ledger).
2. **Central Processing & Distribution:** `Production` requests carcass/primal (`ProductionStockRequest`) -> `Store` issues (`STORE_TO_PRODUCTION`) -> `Production` accepts & records `ProcessingRun` (cuts + trim/bone yield + 100% cost allocation) -> `Production` dispatches finished cuts (`PRODUCTION_TO_ORDER`, `PRODUCTION_TO_STORE`, `PRODUCTION_TO_BUTCHERY`).
3. **Wholesale B2B Orders, Dispatch, eTIMS & Payments:** `Admin/Ops/Cashier` creates order (FEFO `STORE` reservation; >30-day overdue locked; over-limit routed to `CREDIT_OVERRIDE`) -> optional catch-weight scale update -> dispatch / delivery (`DeliveryDispatch` + receivable posted + KRA eTIMS preview) -> payment via Cash/Bank/M-Pesa STK/C2B -> Customer ledger + `Customer.currentBalanceKes` updated.
4. **Gilgil Retail Butchery POS, Stock, Carcass Orders & Finance Control:** `Store` transfers cuts (`STORE_TO_BUTCHERY`) -> Gilgil confirms receipt -> `Salesperson/Cashier` sells via Fast POS (`CASH`, `MPESA` BuyGoods Till, `CREDIT`, `SPLIT`; offline IndexedDB sync supported) -> daily aggregated `ButcheryDailySale` + EOD physical stock count + carcass orders (`HOTEL_CLIENT` / `GILGIL_MAIN_BUTCHERY`) & debt collection -> Finance Period close (`OPEN -> CLOSED`).

#### Unclear Business Rules (Deferred to Owner Confirmation — Do Not Guess)
- **Q1 (`OPS` Cost Visibility vs Gilgil Oversight):** Should `OPS` Manager be strictly blind to ALL costs/margins (`actualCogsKes`, processing costs, cash balances, butchery margins) or keep Butchery Setup/Analytics margin visibility? *(Fix batch hides wholesale costs/cashSummary cleanly from `OPS` where already intended; `ButcheryHubModule` `FINANCE` 403 crash is fixed cleanly.)*
- **Q2 (Gilgil Carcass Order Source Stock):** When marking a Gilgil/Hotel Carcass Order `DELIVERED`, should it automatically deduct whole-carcass kg from Nakuru Central Plant `STORE` stock, or stay supplier-direct?
- **Q3 (Cash/M-Pesa -> `CashAccount` Live Auto-Posting):** Should Customer Wholesale Payments (`POST /api/payments`, M-Pesa STK/C2B) and POS Sales auto-credit `CashAccount.balanceKes` (`CASH-MAIN` / `MPESA-TILL`) immediately, or remain tracked via `PaymentRecord` + End-of-Day/Finance settlement?
- **Q4 (`OPINION/UX` Rejected CashTx/DailySale Resubmission):** Unlike Purchasing/Store where `REJECTED` is terminal, `finance.routes.ts` currently lets Cashiers resubmit `REJECTED` CashTx / Daily Sales — intentional or should `REJECTED` be terminal?

---

## Step 2: Check Results & Evidence Summary

| Area | Check Item | Result | Proof / File & Line / Command Evidence |
|---|---|---|---|
| **Code & Build** | Frontend lint (`oxlint`) | **PASS** | `0` warnings, `0` errors across `63` files (`116` rules). |
| **Code & Build** | Frontend typecheck & Vite build (`tsc -b && vite build`) | **PASS** | Exit code `0` (`2,714` modules bundled cleanly). |
| **Code & Build** | Backend typecheck (`tsc --noEmit`) | **PASS** | Exit code `0`. |
| **Code & Build** | Backend unit/API suite (`vitest run`) | **PASS (Mocked DB)** | `13/13` files, `61/61` tests passed; **WARNING:** all 13 suites mock Prisma & HTTP — DB constraints/locks/migrations untested in Vitest. |
| **Code & Build** | Vulnerable packages (`npm audit`) | **PASS (FE) / FAIL (BE)** | Frontend: `0` vulns. Backend: `8` vulns (`5 high` incl. `zod < 4.6.6` `GHSA-mrhx-c7xc-m3w5` + Prisma CLI; `2 critical` dev-only Vitest). |
| **Code & Build** | React `ErrorBoundary` & CSS tokens | **FAIL** | Zero `ErrorBoundary` in `frontend/src/App.tsx`; `--vb-surface` and `--vb-task-green-text`/`--vb-task-green-solid` undefined in `frontend/src/index.css`. |
| **Code & Build** | Dead code / seed orphans / print CSS | **FAIL** | `App.css` & 3 starter assets unused; `seedData.ts` orphan IDs (`po-300`, `prd-raw-hindquarter`, `cust-chandarana`); POS thermal receipt hidden by `.vb-no-print` (`AppShell.tsx:557`, `index.css:437`); `BrandedDocumentModal` lacks `haccp_cold_chain` body. |
| **Buttons & Forms** | Live Chrome DOM / mobile click-through (`1440x900`, `390x844`) | **NOT TESTED** | `browser` subagent blocked: Chrome `chrome_devtools` `DevToolsActivePort` ENOENT (`chrome://inspect/#remote-debugging` not running). |
| **Buttons & Forms** | Static double-click, RBAC & validation audit | **FAIL** | `FINANCE` blocked 403 on `GET /api/butchery/orders-debts` (`ButcheryHubModule.tsx:266`); Approvals/Orders/Deliveries/Users/Payments/Finance buttons miss `disabled` busy guards; Onboard Supplier modal renders stale GRN select (`PurchasesSuppliersModule.tsx:2764`); Salesperson password check allows 8 chars vs server 10 (`ButcheryHubModule.tsx:543`); `window.prompt` in 2 panels. |
| **Business Logic** | Stock `reservedKg`, `DISPATCHED` guard & concurrency | **FAIL** | `store.routes.ts:1165, 1378, 1463, 1923`; `orders.routes.ts:513`; `butcheryPos.routes.ts:75`; `butcheryOrdersDebts.routes.ts:492, 789`. |
| **Business Logic** | Financial periods, EAT timezones & purchasing cash | **FAIL** | `migration.sql:215-218` UTC dates; `finance.routes.ts:227, 681, 829, 1560`; `reports.routes.ts:117, 141`; `stockDistributionWorkflow.ts:144`; `purchasingWorkflow.ts:31-39`; frontend UTC `.toISOString().slice(0,10)`. |
| **Security** | Auth, headers, unauth isolation & Git secret scan | **PASS (Core) / FAIL (Gaps)** | Git history clean of prod Neon creds; `/api/health` returned `200`, `X-Robots-Tag: noindex, nofollow, noarchive`, `CSP` + `DENY`; **FAIL:** `/api/orders/nonexistent-id` returned `401` before `404`; spoofable `X-Forwarded-For`; non-atomic 2FA/PIN; leaks (`actualCogsKes`, `processing` costs, `cashSummary`, customer PII); missing self-approval checks; `'Victoria#2026!'` check missing on `butchery.routes.ts`. |
| **Payments (M-Pesa)** | Daraja STK, C2B, simulator & webhook security | **FAIL** | `mpesa.routes.ts` & `butcheryMpesa.routes.ts` miss `amountKes` match & `NaN` check; `/butchery/mpesa/simulate` lacks `MPESA_SIMULATOR_ENABLED` guard; `butcheryMpesa` callback lacks `$transaction`; `QRY`/`UBK` race; 0 `AbortController` timeouts; all 4 webhook paths contain `"mpesa"`; live prod callbacks `NOT TESTED`. |
| **Database** | Isolated PG18 migrations & seed verification | **PASS (Migrate/Seed) / FAIL (Locks/Indexes/Periods)** | 16/16 migrations + 3 seeds passed cleanly on PG18 (`127.0.0.1:5439/victoria_test`); missing `FOR UPDATE` locks, missing hot indexes, `CASCADE` on `SupplierInvoice`, unmapped `P2004`; Neon live PITR restore `NOT TESTED`. |
| **Deployment** | Vercel config, env safety & monitoring | **PASS (Config) / FAIL (Monitoring/Paid Tier)** | `vercel.json` single-project setup + CSP/HSTS; `.env*` ignored; **FAIL:** Hobby plan disallows commercial use (needs Pro); no Sentry/log drain; live Vercel production verification `NOT TESTED`. |

---

## Step 3: Prioritized Launch Fix Plan (To Execute on `launch-fixes`)

Ordered strictly: **Launch Blockers (Critical/High) -> Dependencies -> Quickest Wins**:

| Batch | Focus & Files | Severity Targets | Verification Command(s) | Status |
|---|---|---|---|---|
| **Fix 1** | **M-Pesa & Daraja Payment Safety:** `daraja.ts` (`AbortController` timeouts, `Number.isFinite`, `queryDarajaStkPushStatus` `forceSandbox`/storeNumber fix), `mpesa.routes.ts` (`amountKes`/shortcode match, `NaN`/`assertPeriodOpen`, fix `QRY`/`UBK` race), `butcheryMpesa.routes.ts` (`$transaction` + atomic claim + `amountKes` match + `env.MPESA_SIMULATOR_ENABLED` guard), `butcheryPos.routes.ts` (positive qty KES floor, `SPLIT` <= 0.01 tolerance) | Critical + High (Payments) | Backend `tsc --noEmit` + Vitest (`daraja.etims.test.ts`, `butchery.phase6.test.ts`) + live local API test | **Done** (`1e9bbc0`) |
| **Fix 2** | **Security, RBAC, Privacy & Auth Concurrency:** `sessions.ts`/`daraja.ts` (`req.ip`), `auth.routes.ts` (atomic `updateMany` 2FA/PIN + challenge cap), `orders.routes.ts` (strip `actualCogsKes`), `processing.routes.ts` (strip costs), `bootstrap.routes.ts` & `finance.routes.ts` (hide `cashSummary` from `OPS`/`PROCUREMENT`, hide customer PII from `STORE`/`PRODUCTION`), `approvals.routes.ts`/`finance.routes.ts`/`butcheryOrdersDebts.routes.ts` (block self-approval), `store.routes.ts` (`/reject` branch check), `butchery.routes.ts` (block `'Victoria#2026!'`), `butcheryOrdersDebts.routes.ts` (`FINANCE` analytics read access on `/orders-debts` + `HOTEL_CLIENT` `DELIVERED`/`CANCELLED` plant guard) | Critical + High (Security / RBAC) | Backend `tsc --noEmit` + Vitest (`auth.rbac.test.ts` 7/7, `security.phase2.test.ts` 7/7, `flows.test.ts` 20/20, `butchery.phase3.test.ts` 3/3, `stockFinanceFlow.test.ts` 3/3) | **Done** |
| **Fix 3** | **Stock Concurrency, Purchasing Cash, Low-Stock Alerts, Financial Periods & Timezones:** `20261231000000_launch_audit_periods_indexes` migration (`fp-2026-12` & `fp-2026` EAT bounds + 4 sequences + 7 indexes synced in `schema.prisma`) + `P2004`/`23514` in `errorHandler.ts`, `purchasingWorkflow.ts` (`GOODS_RECEIVED` stays in `committedPendingKes` until full payment; `purchases.routes.ts` locks `SupplierInvoice`/`CashAccount` `FOR UPDATE`), `stockDistributionWorkflow.ts` (Nairobi-day low-stock re-alert), `domainRules.ts` (`parseNairobiDateBoundary`), `finance.routes.ts` (EAT statement/cash-flow boundaries, mojibake cleanup, `FOR UPDATE` on `CashAccount`/`ClientDebt`/`Customer`), `reports.routes.ts` (`EAT` `/pnl` + `ButcheryLossRecord`), `orders.routes.ts`/`approvals.routes.ts`/`payments.routes.ts`/`stock.routes.ts` (`locationStage: 'STORE'`, period locks, row locks, `deltaKg` gain safety), `store.routes.ts` (`dispatch-to-order` reservation cap, `PRODUCTION_TO_ORDER` `DISPATCHED`/item guard, `PRODUCTION_TO_BUTCHERY` `ACTIVE` check, `StoreMovement` row lock), `butcheryPos.routes.ts` & `butcheryOrdersDebts.routes.ts` (`lockBatchesForUpdate`, PG sequence codes, period/credit/TX locks) | Critical + High (Business Logic & DB) | `prisma validate` PASS, `tsc --noEmit` PASS, `14/14` Vitest suites (`68/68` tests incl. `launch.fix3.test.ts`); live PG18 migrate check queued in Step 4 | **Done** (PG18 verify in Batch 5) |
| **Fix 4** | **Frontend Reliability, CSS, Double-Click Guards, Print & Nairobi Dates:** `App.tsx` (React `AppErrorBoundary` + print-ready `RecoveryCodesModal`), `index.css` (`--vb-surface`, `--vb-task-green-text`, `--vb-task-green-solid`, `@media print` `.vb-print-sheet` contrast fix), `formatters.ts`/`VictoriaStore.tsx`/modules (`getNairobiDateKey`/`getNairobiDateOffsetKey` + clear `productionRequests` on logout/reset), `ButcheryHubModule.tsx` (10-char strong password validation), `ButcheryLivePosPanel.tsx` (`createPortal` receipt modal fixing blank print + prod simulator hide), `ButcheryScaleBar.tsx` & `PaymentsCashierModule.tsx` (blank-price KES 0 block + hide simulator buttons when `!isDemoModeAllowed`), `AppShell.tsx` (hide `butchery_demo` in live prod), `RoleDashboard.tsx`/`DeliveriesModule.tsx`/`OrdersModule.tsx`/`UsersRolesModule.tsx`/`AccountsReportsModule.tsx` (double-click busy guards, confirm reject, inline errors), `PurchasesSuppliersModule.tsx` (removed stray GRN select from Onboard Supplier modal + `standardCostPerKg > 0` check + `cashSummary` guard), `ButcheryLiveStockPanel.tsx` & `StoreDistributionHub.tsx` (replaced `window.prompt`), `FinanceControlsPanel.tsx` (`null` -> `'—'` for `OPS`), `BrandedDocumentModal.tsx` (sheet `key` remount reset + mobile `overflow-x-auto`) | Critical + High (Buttons, Forms & UX) | `oxlint` (`0` warnings, `0` errors across `63` files) + `tsc -b && vite build` (`2,714` modules built cleanly); Chrome live click-through remains `NOT TESTED` | **Done** |
| **Fix 5** | **Dependency Security & Pre-Launch Docs:** Check non-breaking `zod` patch (`>=3.25` vs v4 check; `npm audit --omit=dev`), update `README.md` with backup/restore/rollback runbook, add real-Postgres E2E verification script results | Medium / Verification | `npm audit`, `oxlint`, `vite build`, `tsc --noEmit`, `vitest`, isolated PG18 E2E script | **Pending** |

### "Later" List (Safe to Defer Past Today's Launch, Tracked Honestly)
- Rename the 4 public M-Pesa webhook paths away from `"mpesa"` **together with** updating Safaricom Daraja Portal callback URLs (`POST /api/payments/mpesa/callback`, `c2b-validation`, `c2b-confirmation`, `/api/butchery/mpesa/callback`).
- Wire customer `CashAccount` balance auto-crediting and Nakuru plant whole-carcass deduction on Gilgil carcass delivery pending Owner confirmation (Q2 & Q3).
- Paginate `/api/bootstrap`, `/api/reports/pnl`, `/api/orders`, and move `SupplierInvoice` 5 MB uploads from PG byte/base64 text to object storage (e.g., S3/R2/Vercel Blob).
- Pre-auth CSRF strict token bootstrap before login, per-route 404 vs 401 prefix obfuscation refactor, external Sentry/Vercel Log Drain telemetry, optional per-channel notifications (SMS/WhatsApp), and clean up `App.css`, unused Vite starter assets, `seedData.ts` demo orphan IDs (`po-300`, `prd-raw-hindquarter`, `cust-chandarana`), and `haccp_cold_chain` print body.

---

## Live Subscriptions & Costs Reference (Populated in Final Step 5 Report)
*Verified official pricing table and commercial-use rules will be finalized in Step 5.*
