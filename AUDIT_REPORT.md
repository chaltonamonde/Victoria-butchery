# Victoria Butchery Management System — Pre-Launch Full-Stack Audit & Fix Report

**Audit Date:** 2026-12-30 (EAT / Africa/Nairobi)  
**Branch:** `launch-fixes` (branched from `main` snapshot commit `2f6a6c5`; current `HEAD` prior to Item 4 commit: `cb8cedb`)  
**Scope:** Complete codebase (`196` non-generated repo files across root, `backend/`, and `frontend/`), isolated PostgreSQL 18 schema/migrations/seeds (`127.0.0.1:5439/victoria_test`), Daraja sandbox/simulator, security, performance, deployment readiness, and prioritized launch fixes (`1e9bbc0`, `d7f2382`, `442d183`, `df689a2`, `18e3e43`, `cb8cedb` + Item 4 `zod@^4.6.7`).  
**Rule:** Zero edits to `main`, zero pushes/deploys, zero writes to Neon production database or live M-Pesa, and zero secrets/passwords/connection strings printed.

---

## Executive Verdict & Readiness Score

> **PRE-FIX VERDICT (Baseline at Commit `2f6a6c5`): `NO-GO`**  
> **POST-FIX VERDICT (Branch `launch-fixes`): `NO-GO` (Engineering & runtime security fixes completed and verified offline/PG18; blocked on live `NOT TESTED` cutover gates + Vercel Pro commercial upgrade)**

### Why `NO-GO` for Going Live Today (Strict Blocking Rules Applied)
Under the audit's strict rule (*"`NOT TESTED` counts as not ready; any open Critical issue or critical untested launch gate means `NO-GO`"*), `launch-fixes` **must remain `NO-GO`** until the following remaining launch gates are closed:
1. **Live Interactive Browser & Mobile (`390x844`) QA is `NOT TESTED`** (`Buttons & Forms`): `browser` subagent could not attach to local Chrome (`chrome_devtools` timed out on `DevToolsActivePort`).
2. **Live Safaricom Daraja Production Cutover is `NOT TESTED`** (`Payments`): real `MPESA_ENV=production` STK Push & C2B validation/confirmation callbacks were not executed live, and the **4 public webhook paths still contain `"mpesa"`** (`/api/payments/mpesa/callback`, `/c2b-validation`, `/c2b-confirmation`, `/api/butchery/mpesa/callback`), which Safaricom's production portal may reject unless changed in lockstep with Daraja registration.
3. **Production Neon DB Migration & PITR Restore Drill are `NOT TESTED`** (`Database`): all `18` migrations passed on isolated PG18 (`victoria_test`), but live Neon production `prisma migrate deploy` and a timestamped PITR restore drill remain unexecuted.
4. **Dev-Only CLI Transitive Advisories (`OPEN — Deferred Post-Launch`)** (`Security`): `zod@^4.6.7` runtime upgrade eliminated the production runtime High vulnerability (`GHSA-mrhx-c7xc-m3w5`); `npm audit --omit=dev` now reports `4` High advisories strictly in dev-only CLI `prisma@6.19.3` -> `@prisma/config` (`effect`, `deepmerge-ts`, neither imported in `backend/src/`), because `@prisma/client@8.0.1` does not exist on npm (`404`) and `prisma@8.0.1` is an incompatible ORM CLI rewrite.
5. **Owner Business Confirmations & Telemetry (`OPEN` / `NOT TESTED`)**: `Q1–Q4` business rules, Vercel Pro commercial upgrade, external error monitoring (`Sentry` / Log Drain), and clean Git clone outside OneDrive (an earlier `pack-*.pack` sync warning appeared on commit `df689a2`, though `git fsck --no-dangling` subsequently returned `0`).

### Readiness Score Breakdown (`NOT TESTED` counts as not ready; custom domain & paid subscriptions excluded)

| Dimension | Weight | Pre-Fix Pts | Pre-Fix % | Post-Fix Pts | Post-Fix % | Δ Pts | Working & Post-Fix Justification |
|---|---:|---:|---:|---:|---:|---:|---|
| **Business Logic** | 25 | 11.0 | 44.0% | **21.5** | **86.0%** | +10.5 | Fixed cross-order `reservedKg` theft, `DISPATCHED` downgrade, POS `lockBatchesForUpdate` + `400` blank-price rejection, PG sequence receipt/loss/EOD codes, unpaid GRN cash commitment, low-stock daily re-alert, EAT `FinancialPeriod` + P&L/statement/frontend Nairobi dates (`14/14` Vitest `68/68` + PG18 E2E PASS). Deduct `3.5` pts for deferred `Q2`/`Q3` posting choices & live multi-user browser load (`NOT TESTED`). |
| **Security** | 20 | 11.0 | 55.0% | **19.0** | **95.0%** | +8.0 | Fixed `req.ip` rate-limit key, atomic 2FA/PIN + challenge cap, blocked `'Victoria#2026!'`, stripped COGS/processing/`cashSummary`/PII leaks, self-approval blocks, `FINANCE` 403 -> 200 on `/butchery/orders-debts`, `store/reject` branch guard, strict `imageUrl` check, and **upgraded runtime `zod@^4.6.7`** (clearing `GHSA-mrhx-c7xc-m3w5`). Deduct `1.0` pt for deferred pre-auth CSRF / 401-404 tightening & dev-only `prisma@6.19.3` CLI advisories. |
| **Buttons & Forms** | 15 | 3.0 | 20.0% | **7.5** | **50.0%** | +4.5 | Fixed `AppErrorBoundary`, blank POS receipt print via `createPortal`, undefined CSS tokens, `FINANCE` `ButcheryHubModule` crash, double-click busy guards, stale GRN select in Add Supplier, 10-char salesperson pwd check, inline reject forms, hiding `butchery_demo`/simulators in prod (`oxlint` 0/0 + `vite build` PASS). Deduct `7.5` pts (`50%`) because **live Chrome click-through & `390x844` mobile QA = `NOT TESTED`**. |
| **Payments** | 15 | 5.0 | 33.3% | **8.5** | **56.7%** | +3.5 | Fixed Daraja 15s timeouts, per-branch `forceSandbox` & Till query, callback `amountKes` & shortcode verification, `NaN` & `assertPeriodOpen`, atomic `butchery/mpesa` webhook claim & `ButcheryMpesaPrompt` verification, removed fake `QRY...` completion, `MPESA_SIMULATOR_ENABLED` gate (`daraja.etims` 7/7 + `butchery.phase6` 4/4 PASS). Deduct `6.5` pts for **live prod Daraja cutover `NOT TESTED`** & **4 `/mpesa/` callback URL paths**. |
| **Database** | 10 | 4.5 | 45.0% | **8.0** | **80.0%** | +3.5 | Applied all **18/18** migrations cleanly on isolated PG18 (`127.0.0.1:5439/victoria_test`), verified EAT period timestamps (`fp-2026-12`/`fp-2026`), verified `4` new PG sequences + `7` hot indexes, added `FOR UPDATE` row/batch locks + `P2004`/`23514` mapping. Deduct `2.0` pts for **Neon prod migrate & PITR restore drill `NOT TESTED`** + deferred `SupplierInvoice` `CASCADE`/FK debt. |
| **Deployment** | 10 | 6.5 | 65.0% | **7.5** | **75.0%** | +1.0 | Added backup/restore/rollback & env-var runbook to [README.md](file:///c:/Users/user/OneDrive/VICTORIA%20BUTCHERY/README.md#L64-L87), verified `git fsck --no-dangling` (`exit 0`), `/api/health` (`200`), security headers. Deduct `2.5` pts for **live Vercel prod deployment `NOT TESTED`**, missing Sentry/Log Drain telemetry, and OneDrive clone warning. |
| **Code Quality & Performance** | 5 | 3.0 | 60.0% | **4.5** | **90.0%** | +1.5 | Verified `oxlint` (`0` warnings/`0` errors across `63` files), FE `tsc -b && vite build` (`2,714` modules), BE `tsc --noEmit`, `14/14` Vitest (`68/68`), real PG18 E2E script PASS (`task-2048`), FE `npm audit --omit=dev` (`0` vulns). Deduct `0.5` pts for unpaginated `/bootstrap`/`/pnl` & unused starter assets (`Later`). |
| **TOTAL** | **100** | **44.0** | **44.0%** | **76.5** | **76.5%** | **+32.5** | **Before:** `44.0%` Ready (`56.0%` Remaining) → **After:** `76.5%` Ready (**`23.5%` Remaining**) — **`NO-GO`** |

**Arithmetic Check:**
- **Pre-Fix:** `11.0 + 11.0 + 3.0 + 5.0 + 4.5 + 6.5 + 3.0 = 44.0 / 100.0` (`44.0%`; Remaining = `56.0%`)
- **Post-Fix:** `21.5 + 19.0 + 7.5 + 8.5 + 8.0 + 7.5 + 4.5 = 76.5 / 100.0` (`76.5%`; Remaining = `100.0% - 76.5% = 23.5%`)

---

## Step 1: Complete System Map

### 1.1 Codebase File Coverage (`196` Non-Generated Files Verified)

| Group | Files Count | Read Coverage & Method | Files Skipped / Not Read (with Reason) |
|---|---:|---|---|
| Root Config & Docs | 13 | Read: `.gitignore`, `.vercelignore`, `README.md`, `TODO.md`, `CHANGELOG.md`, `vercel.json` (6) | Binary PDFs (`5`: `Victoria_Butchery_*.pdf`), local secret files (`.env.local`, `env.txt`) |
| `backend/` root & scripts | 11 | Read: `package.json`, `tsconfig.json`, `vitest.config.ts`, `docker-compose.yml`, `Dockerfile`, `railway.toml`, `render.yaml`, `.env.example`, `scripts/*` (3) | `.gitignore`, generated `package-lock.json`, local secret files (`.env`, `.env.live.local`) |
| `backend/prisma/` | 21 | Read in full: `schema.prisma`, `seed.ts`, `migrations/migration_lock.toml` + all `18` SQL migrations (incl. 2 new migrations added on `launch-fixes`) | None |
| `backend/src/` | 42 | Read 100% in full: `server.ts`, `app.ts`, `config/env.ts`, `lib/*` (`15`), `middleware/*` (`3`), `routes/*` (`22`) | None |
| `backend/tests/` | 14 | Read/written 100% in full: all `14` Vitest suites (incl. new `launch.fix3.test.ts`) | None |
| `frontend/` root & `public/` | 25 | Read: `package.json`, `.oxlintrc.json`, `vite.config.ts`, `.env.example`, `README.md`, `index.html`, `public/robots.txt`, `public/404.html`, `public/site.webmanifest` | Binary images/icons (`12` PNG/JPG/SVG/icons), generated `package-lock.json`, `tsconfig*.json` (`3`), `.gitignore` |
| `frontend/src/` | 67 | Read 100% of all `64` code/CSS files in full: `36` core/shell/auth/guided/store/api/data/lib + `28` module/butchery/finance/document/production/store files | Binary/starter assets (`3`: `hero.png`, `react.svg`, `vite.svg`) |
| **Total Accounted** | **193+** (`196` excl. `node_modules`/`dist`/`.git`/`.vercel`/`.prisma`) | **100% of backend source, migrations, tests, and 100% of frontend source files read** | Only binary assets/PDFs, generated lockfiles, and `.env*` secret files |

---

### 1.2 User Roles & Server Capabilities (`backend/prisma/schema.prisma`, `backend/src/lib/rbac.ts`, `frontend/src/data/seedData.ts`)

| Role (`Role` enum) | Label | Seeded Local QA Account | Allowed Frontend Modules | Server Special Access / Post-Fix Restrictions |
|---|---|---|---|---|
| `ADMIN` | Director / CEO | `david.kamau@...` | All 13 modules (`12` in prod without `butchery_demo`) | Full access + period reopen + user/2FA management + audit log (`GET /api/reports/audit`) |
| `OPS` | Operations Manager | `samuel.kiprop@...` | `dashboard`, `orders`, `stock`, `processing`, `deliveries`, `purchases`, `butchery_hub` | LPO Stage 2 approval; wastage `<=15 kg`; wholesale COGS (`actualCogsKes`, `processing` costs, `cashSummary`) now stripped; self-approval blocked |
| `FINANCE` | Finance & Accounts | `grace.wanjiku@...` | `dashboard`, `orders`, `stock`, `purchases`, `customers`, `payments`, `butchery_hub`, `reports` | `canViewCompanyProfit`, `canEditFinance`, `canApprovePOOver250k`, Stage 1 & 3 LPO, Release LPO, Invoice Approve/Pay, Periods, full read access to `GET /butchery/orders-debts` (fixed 403 -> 200) |
| `PROCUREMENT` | Procurement Officer | `brian.ochieng@...` | `dashboard`, `purchases`, `stock` | Supplier onboarding, Requisition decisions, Create/Submit/Send LPO, Upload/Submit Invoices; `cashSummary` hidden |
| `STORE` | Store Officer | `store.nakuru@...` | `dashboard`, `stock` | Store Requisitions, Issue to Production, Dispatch to Butchery/Orders, GRN intake, Receive/Reject Returns, Wastage & Reconcile; customer PII hidden |
| `PRODUCTION` | Production Supervisor | `production.nakuru@...` | `dashboard`, `processing` | Production Stock Requests, Processing Runs, Dispatch from Production to Butchery/Orders/Store; input/allocated costs & customer PII hidden |
| `CASHIER` | Cashier | `mercy.chebet@...` | `dashboard`, `payments`, `orders`, `customers`, `butchery_hub` | Record Payments, Quick Counter Sale, M-Pesa STK/C2B, Daily Sales / Cash Tx, Create Wholesale Orders, Operate Butchery POS |
| `BUTCHERY_SALESPERSON` | Butchery Salesperson | `sales.gilgil@...` | `butchery_hub` only | Scoped strictly to assigned `ACTIVE` branch (`Gilgil Main Butchery`); Fast POS, Stock/Losses/EOD, Carcass Orders & Debts, BuyGoods STK; branch-checked on `store/reject` |

---

### 1.3 Frontend Pages, Modals, Auth Gates, Buttons & Forms

#### Routing & Global Gates (`frontend/src/App.tsx`)
- Wrapped root tree in **`AppErrorBoundary`** (`getDerivedStateFromError` + reload recovery) to prevent unrecoverable white screens on runtime crashes.
- Root path `/` or `/index.html` mounts `<AppErrorBoundary><VictoriaProvider><VictoriaRoot /></VictoriaProvider></AppErrorBoundary>`; any other path renders `<PlainNotFound />`.
- Auth gate sequence: `isAuthChecking` -> `<LockScreenGate />` (Quick PIN or Password) -> `<ForcePasswordGate />` -> `<StaffLoginGate />` (`LiveLoginModal.tsx`, email/password + TOTP 2FA).
- Overlays: `FirstLoginWorkOverlay`, `FinishMyDayModal`, `NotificationBell`, `ChangePasswordModal` (+ `QuickPinModal`), `RecoveryCodesModal` (print-friendly classes added), `LiveLoginModal`, `BrandedDocumentModal` (`14` document bodies; `haccp_cold_chain` title/placeholder deferred).

#### Module & Form Inventory (`13` Modules — `12` Shown When `!isDemoModeAllowed`)
1. **Dashboard (`RoleDashboard.tsx`)**: Role KPI cards, `<SupplyChainPulse />`, `<MyWorkTodayPanel />`, `<PurchasingProgressTracker />`, `<HandoverTracker />`, Approvals Inbox (with busy disable guards + inline error banner).
2. **Orders (`OrdersModule.tsx`)**: Status/search filters, Credit Override Approve/Reject (busy-guarded + self-approval blocked backend), Status advance buttons (`Mark Ready`, `Send Order & Make Invoice`, `Confirm Delivered`), **New Customer Order**, **Enter Actual Scale Weight**, Tax Invoice PDF print.
3. **Stock & Cold Rooms (`StockColdRoomsModule.tsx` + `StoreDistributionHub.tsx`)**: Cold room cards, GRN delivery receipts, Production return accept/reject (inline reject panel replacing `window.prompt`), Store Requisition workflows, Wastage, Count & Fix Stock (`reconcile`), `Send to Butchery` / `Production` / `Order`.
4. **Processing & Packaging (`ProcessingPackagingModule.tsx` + `ProductionStoreOrdersPanel.tsx`)**: Incoming Store deliveries Accept/Reject, Floor batches, Processing Runs, **Send Products** (`BUTCHERY`, `ORDER`, `STORE`), `Ask Store for Meat`, `Return Meat to Store`.
5. **Purchases & Suppliers (`PurchasesSuppliersModule.tsx`)**: Store Requests approval, Full 8-step LPO lifecycle, Supplier Bills (`Upload`, `Send to Finance`, `Approve`, `Pay`), **Onboard Supplier** (stale GRN selector removed), **Create/Edit LPO** (`standardCostPerKg > 0` check), **Record GRN**.
6. **Deliveries (`DeliveriesModule.tsx`)**: Reefer dispatch board (`staged`, `in_transit`, `delivered`, `issue`), **Assign Dispatch**, **Mark Departed**, **Confirm Delivery** (busy-guarded, terminal `DELIVERED` guarded), **Delivery Note** print.
7. **Customers & Credit (`CustomersCreditModule.tsx` + `CatalogProductModal.tsx`)**: 4-tier price matrix, **Add/Edit Cut**, **Onboard Customer**, **Adjust Credit Limit**, **Order Guide**, **Record/Settle Debt**, PDF/WhatsApp Statements.
8. **Payments & Cashier (`PaymentsCashierModule.tsx`)**: **Record Payment**, **Quick Counter Sale (POS)**, **M-Pesa STK Push**, STK poll/status (simulators hidden when `!isDemoModeAllowed`), C2B Inbox, **Daily Sale Sheet**, **Money In/Out** (blank-price KES 0 blocked).
9. **Gilgil Butchery Hub (`ButcheryHubModule.tsx` + Live Panels)**:
   - `Fast POS Counter` (`ButcheryLivePosPanel.tsx` + `ButcheryScaleBar.tsx`): WebSerial scale, barcode scan, preset/custom kg cart, blank-price KES 0 blocked (`400` backend + UI guard), `CASH`/`MPESA`/`CREDIT`/`SPLIT`, Till STK prompt, IndexedDB offline sync, **thermal Receipt modal via `createPortal(document.body)`** with explicit print override CSS.
   - `Stock, Losses & EOD` (`ButcheryLiveStockPanel.tsx`): Receive Stock, Plant transfers Confirm/Reject (inline reason panel replacing `window.prompt`), Record Loss, EOD Count.
   - `Carcass Orders & Debts` (`ButcheryLiveOrdersDebtsPanel.tsx`): Carcass Orders (`Approve`, `Weigh & Dispatch`, `Confirm Delivered`, `Cancel`), Credit Debts (`Collect Debt`).
   - `P&L & Analytics` (`ButcheryLiveAnalyticsPanel.tsx`), `Retail Catalog & Prices`, `Retail Branches` (`Gilgil Main Butchery` active), `Butchery Salespersons` (enforces >=10 char strong passwords & blocks default seed password).
10. **Butchery Demo Preview (`ButcheryDemoModule.tsx`)**: Hidden in production builds when `!isDemoModeAllowed`.
11. **Accounts & Reports (`AccountsReportsModule.tsx` + `Finance*` Panels)**: 10 tabs, Nairobi date filters, busy-guarded modals, `cashSummary` gracefully shows `—` for `OPS`.
12. **Users & Roles (`UsersRolesModule.tsx`)**: Staff table, Add Staff, Reset Password, Clear PIN, Reset 2FA, Suspend/Reactivate (busy-guarded + inline error notice).
13. **Audit Trail (`AuditTrailModule.tsx`)**: Filterable audit feed + **Export CSV**.

---

### 1.4 Database Schema (`backend/prisma/schema.prisma`: 53 Models, 36 Enums, 18 Migrations)

- **Core Org & Auth (8):** `Branch`, `StaffUser`, `AuthSession`, `AuthMfaChallenge`, `DeviceUserTrust`, `RateLimitBucket`, `RoleNotification`, `NotificationRead`.
- **Catalog, Inventory & Processing (10):** `ColdRoom`, `ColdRoomReading`, `Product`, `ProductTierPrice`, `PriceHistory`, `StockBatch`, `ProcessingRun`, `ProcessingOutput`, `WastageAdjustment`, `StoreMovement`.
- **Procurement & Supplier Payables (7):** `Supplier`, `StockRequisition`, `StockRequisitionItem`, `PurchaseOrder`, `PurchaseOrderItem`, `GoodsReceivedNote`, `SupplierInvoice`.
- **Wholesale Sales, Logistics & AR (7):** `Customer`, `CustomerOrderGuideItem`, `Order`, `OrderItem`, `DeliveryDispatch`, `PaymentRecord`, `ApprovalRequest`.
- **Finance, Cash, Periods & Compliance (9):** `CashAccount`, `CashTransaction`, `ClientDebt`, `FinancialLedgerEntry`, `ExpenseRecord`, `FinancialPeriod`, `FinancialPeriodEvent`, `MpesaStkRequest`, `MpesaC2bTransaction`.
- **Retail Butchery Subsystem (11):** `ButcheryBranchConfig`, `ButcheryProductSetting`, `ButcheryDailySale`, `ButcherySale`, `ButcherySaleItem`, `ButcheryLossRecord`, `ButcheryEndOfDayCount`, `ButcheryEndOfDayCountLine`, `ButcheryCarcassOrder`, `ButcheryMpesaPrompt`, `ProductionStockRequest` (+ `AuditLog` = **53 models total**).
- **Added on `launch-fixes`:** `20261231000000_launch_audit_periods_indexes` + `20261231010000_fix_period_timestamp_tz` (`4` PG sequences: `seq_butchery_pos_receipt`, `seq_butchery_loss`, `seq_butchery_eod`, `seq_carcass_order`; `7` hot-query B-tree indexes synced in `schema.prisma`; `FinancialPeriod` `fp-2026-12` & `fp-2026` fixed to exact `EAT` `TIMESTAMP(3)` bounds `'2026-11-30 21:00:00.000'::timestamp` .. `'2026-12-31 20:59:59.999'::timestamp`).

---

### 1.5 Backend API Endpoints (`140` Routes Across `22` Route Files) & Flagged `mpesa`/`safaricom` URLs

#### Flagged URLs & Endpoints Containing `mpesa` or `safaricom` (Must Coordinate With Daraja Portal Before Renaming)
- **External Safaricom URLs (`backend/src/lib/daraja.ts`):**
  - `https://sandbox.safaricom.co.ke` / `https://api.safaricom.co.ke`
  - `${baseUrl}/oauth/v1/generate?grant_type=client_credentials`
  - `${baseUrl}/mpesa/stkpush/v1/processrequest`
  - `${baseUrl}/mpesa/stkpushquery/v1/query`
- **Callback Config Defaults / Public Unauthenticated Webhooks Containing `mpesa`:**
  - `POST /api/payments/mpesa/callback` (`mpesa.routes.ts`, `auth.ts` `PUBLIC_API_ROUTES`)
  - `POST /api/payments/mpesa/c2b-validation` (`mpesa.routes.ts`, `auth.ts` `PUBLIC_API_ROUTES`)
  - `POST /api/payments/mpesa/c2b-confirmation` (`mpesa.routes.ts`, `auth.ts` `PUBLIC_API_ROUTES`)
  - `POST /api/butchery/mpesa/callback` (`butcheryMpesa.routes.ts`, `auth.ts` `PUBLIC_API_ROUTES`)

#### Intended Flows & Unresolved Business Rules (`Q1–Q4` Open to Owner)
1. **Q1 (`OPS` Cost Visibility vs Gilgil Oversight):** Wholesale COGS (`actualCogsKes`), `processing` costs, and `cashSummary` are now stripped for `OPS`; clarify if `OPS` should also lose Butchery margin visibility on `ButcheryAnalytics` (currently allowed for `ADMIN/FINANCE/OPS`).
2. **Q2 (Gilgil Carcass Order Source Stock):** Clarify if marking a Gilgil/Hotel Carcass Order `DELIVERED` should automatically deduct whole-carcass kg from Nakuru Plant `STORE` stock, or stay supplier-direct.
3. **Q3 (Cash/M-Pesa -> `CashAccount` Live Auto-Posting):** Clarify if Customer Wholesale Payments (`POST /api/payments`, STK/C2B) and POS Sales should credit `CashAccount.balanceKes` immediately or stay posted via End-of-Day/Finance settlement.
4. **Q4 (`REJECTED` CashTx / Daily Sale Resubmission):** Currently `finance.routes.ts` allows Cashiers to resubmit `REJECTED` CashTx / Daily Sales; clarify if `REJECTED` should be terminal like Purchasing/Store.

---

## Step 2 & Step 4: Final Post-Fix Check Results & Commit Trail

### Commits Applied on `launch-fixes` (Off `main` `2f6a6c5` — Unmerged, Unpushed)
| Commit SHA | Summary | Verification Executed |
|---|---|---|
| `2fafb52` | Initial `AUDIT_REPORT.md` baseline & fix plan | Static inspection |
| `1e9bbc0` | Fix 1 — M-Pesa & Daraja callback amounts, 15s timeouts, per-branch query, simulator & POS total guards | `tsc --noEmit` + Vitest (`14/14` in `butchery.phase2`, `daraja.etims`, `butchery.phase6`) |
| `d7f2382` | Fix 2 — Security, `req.ip` rate limit, atomic 2FA/PIN & cap, self-approval & RBAC cost/PII leaks | `tsc --noEmit` + Vitest (`auth.rbac` 7/7, `security.phase2` 7/7, `flows` 20/20, `butchery.phase3` 3/3, `stockFinanceFlow` 3/3) |
| `442d183` | Fix 3 — Row/batch `FOR UPDATE` locks, PG sequences + 7 indexes, EAT periods & P&L/statement/GRN cash fixes | `prisma validate`, `tsc --noEmit`, `14/14` Vitest (`68/68` incl. `launch.fix3.test.ts`) |
| `df689a2` | Fix 4 — React `AppErrorBoundary`, `createPortal` POS thermal print, CSS tokens, busy guards, Nairobi dates, modal cleanups | `oxlint` (`0` warnings/`0` errors across `63` files), `tsc -b && vite build` (`2,714` modules) |
| `18e3e43` | Fix 5 — `FinancialPeriod` `::timestamp` EAT SQL fix + `README.md` backup/PITR/rollback runbook | Isolated PG18 18-migration deploy + PG18 E2E PASS (`task-2048`) |
| `cb8cedb` | Finalize pre-launch `AUDIT_REPORT.md` baseline vs post-fix audit & runbooks | Verified all outputs & read report |
| `zod@^4.6.7` (`Item 4`) | Item 4 (`ISS-18`) — Upgrade runtime `zod` `^3.24.2` -> `^4.6.7` (eliminating `GHSA-mrhx-c7xc-m3w5`); document dev-only `prisma@6.19.3` CLI exclusion | `prisma generate`, `tsc -p tsconfig.json`, `14/14` Vitest (`68/68`), PG18 E2E, `npm audit`, FE `lint` & `build` |

### Latest Observed Verification Matrix (Re-Run After `zod@^4.6.7` Upgrade)

| Area | Check Item | Result | Proof / Observed Output |
|---|---|---|---|
| **Backend Schema** | `prisma generate` & `prisma validate` | **PASS** | `Generated Prisma Client (v6.19.3)` & `The schema at prisma\schema.prisma is valid` (`task-2249`). |
| **Backend Build** | `node node_modules/typescript/bin/tsc -p tsconfig.json` | **PASS** | Exit code `0` under default Node heap (`task-2249`). |
| **Backend Tests** | `vitest run --pool=forks --poolOptions.forks.singleFork` | **PASS (Mocked DB)** | **14 passed (14), 68 passed (68)** in `26.72s` against `zod@4.6.7` (`task-2249`). |
| **Real PG18 E2E** | `D:\DevCache\verify_pg18_e2e.ts` vs `127.0.0.1:5439/victoria_test` | **PASS** | Exit code `0` (`task-2249`): 18/18 migrations applied, `fp-2026-12` & `fp-2026` EAT ISO timestamps verified, 4 PG sequences & 7 new indexes verified in `pg_catalog`/`pg_indexes`, active retail branch = `Gilgil Main Butchery`, `OPS` `cashSummary === null` & COGS stripped, `FINANCE` `orders-debts` = `200`, `reports/pnl` = `200`, unpriced POS sale rejected `400`. |
| **Frontend Lint** | `npm run lint` (`oxlint`) | **PASS** | `Found 0 warnings and 0 errors. Finished in 13.2s on 63 files with 116 rules` (`task-2250`). |
| **Frontend Build** | `npm run build` (`tsc -b && vite build`) | **PASS** | `vite v8.4.1`, `2714 modules transformed`, built in `32.46s` (`task-2250`). |
| **Dependencies** | `npm audit --omit=dev` (FE & BE) | **PASS (Runtime) / 4 Dev-CLI High** | Frontend: `found 0 vulnerabilities` (`exit 0`). Backend runtime: **`0` vulnerabilities (`zod@4.6.7` clears `GHSA-mrhx-c7xc-m3w5`)**; `4` remaining High advisories sit only in dev/peer `prisma@6.19.3` -> `@prisma/config` (`effect <=3.22.0`, `deepmerge-ts <8.0.0`; zero imports in `backend/src/`, `@prisma/client@8.0.1` `E404`) (`task-2249`). |
| **Repo Integrity** | `git fsck --no-dangling` | **PASS (With Note)** | `GIT_FSCK_EXIT=0` (`task-2035`), cleanly no stray test `postgres` processes left (`task-2181` stopped); note an earlier `.git/objects/pack` sync warning appeared on OneDrive during `df689a2`, so clone outside OneDrive for production maintenance. |
| **UI Click-Through** | Live Chrome Desktop (`1440x900`) & Mobile (`390x844`) QA | **NOT TESTED** | `browser` subagent timed out waiting on `chrome_devtools` `DevToolsActivePort` handshake. |
| **Prod Integrations** | Live Daraja Prod + Neon PITR Restore + Live Vercel URL | **NOT TESTED** | Blocked by audit safety rules (`no prod DB / no live M-Pesa / no Vercel prod push without approval`). |

---

## Step 5: Complete Issues Table (`ID`, `Severity`, `Problem`, `File`, `Status`)

| ID | Severity | Problem | File | Status |
|---|---|---|---|---|
| `ISS-01` | **Critical** | Production `butchery/mpesa/simulate` missing `env.MPESA_SIMULATOR_ENABLED` gate | `backend/src/routes/butcheryMpesa.routes.ts` | **FIXED** (`1e9bbc0`) |
| `ISS-02` | **Critical** | `butchery/mpesa/callback` non-transactional, missing `amountKes` match & `mpesa.routes.ts` missing `amountKes`/`NaN` check | `backend/src/routes/butcheryMpesa.routes.ts`, `backend/src/routes/mpesa.routes.ts` | **FIXED** (`1e9bbc0`) |
| `ISS-03` | **Critical** | Synthetic `QRY...` / `UBK...` receipt race blocking genuine Safaricom callbacks + missing `AbortController` timeouts + broken branch query flag | `backend/src/lib/daraja.ts`, `backend/src/routes/mpesa.routes.ts` | **FIXED** (`1e9bbc0`) |
| `ISS-04` | **Critical** | Cross-order `reservedKg` theft (`dispatch-to-order`), `PRODUCTION_TO_ORDER` downgrading `DISPATCHED` orders (double-billing), & missing Store `reservedKg` release | `backend/src/routes/store.routes.ts` | **FIXED** (`442d183`) |
| `ISS-05` | **Critical** | Missing `FOR UPDATE` locks in `deductBranchStockFefo` (Butchery POS) + tiny qty rounding to KES 0 + unverified `SPLIT` & `ButcheryMpesaPrompt` totals | `backend/src/routes/butcheryPos.routes.ts`, `backend/src/lib/sequences.ts` | **FIXED** (`1e9bbc0`, `442d183`) |
| `ISS-06` | **Critical** | `FINANCE` blocked with `403` on `GET /api/butchery/orders-debts` causing UI crash in `ButcheryHubModule` | `backend/src/routes/butcheryOrdersDebts.routes.ts`, `frontend/src/components/butchery/ButcheryHubModule.tsx` | **FIXED** (`d7f2382`, verified PG18 `200`) |
| `ISS-07` | **Critical** | Blank POS thermal receipt print (`.vb-no-print` ancestor hid inside modal shell) & undefined `--vb-surface` / `--vb-task-green-*` tokens | `frontend/src/components/butchery/ButcheryLivePosPanel.tsx`, `frontend/src/index.css` | **FIXED** (`df689a2`) |
| `ISS-08` | **Critical** | `Buttons & Forms` live Chrome interactive DOM click-through & `390x844` mobile layout check not run (`DevToolsActivePort` missing) | All `frontend/src/components/*` | **NOT TESTED** |
| `ISS-09` | **Critical** | Live `MPESA_ENV=production` STK/C2B Daraja callbacks unverified against live Safaricom API; 4 public webhook paths contain `"mpesa"` (`auth.ts`, routes, `daraja.ts`) | `backend/src/middleware/auth.ts`, `backend/src/routes/mpesa.routes.ts`, `backend/src/routes/butcheryMpesa.routes.ts` | **NOT TESTED** (Callback rename **`DEFERRED`** with portal update) |
| `ISS-10` | **Critical** | Live Neon production migration execution & PITR / `pg_dump` restore drill not yet executed | Neon Prod + `backend/prisma/migrations/*` | **NOT TESTED** |
| `ISS-11` | **High** | Spoofable `X-Forwarded-For` rate-limit bypass & premature login rate-limit clear before 2FA + non-atomic 2FA/PIN counters & unlimited challenge minting | `backend/src/lib/sessions.ts`, `backend/src/routes/auth.routes.ts` | **FIXED** (`d7f2382`) |
| `ISS-12` | **High** | Wholesale COGS (`actualCogsKes`), `processing` costs, `cashSummary`, and customer PII leaked to non-finance/non-sales roles | `backend/src/routes/orders.routes.ts`, `processing.routes.ts`, `bootstrap.routes.ts`, `finance.routes.ts` | **FIXED** (`d7f2382`) |
| `ISS-13` | **High** | Self-approval allowed on `/approvals/:id/decision`, cash-tx/daily-sale decisions, & carcass order state/plant authorization gaps | `backend/src/routes/approvals.routes.ts`, `finance.routes.ts`, `butcheryOrdersDebts.routes.ts` | **FIXED** (`d7f2382`) |
| `ISS-14` | **High** | `store/reject` missing `BUTCHERY_SALESPERSON` branch check & leaves `actualCogsKes`/`reservedKg` inconsistent; `'Victoria#2026!'` reuse allowed in `butchery.routes.ts` | `backend/src/routes/store.routes.ts`, `backend/src/routes/butchery.routes.ts` | **FIXED** (`d7f2382`, `442d183`) |
| `ISS-15` | **High** | Unpaid `GOODS_RECEIVED` POs omitted from `committedPendingKes`; single invoice payment closed multi-bill `GOODS_RECEIVED` PO; missing `FOR UPDATE` on `SupplierInvoice`/`CashAccount`/`ClientDebt` | `backend/src/lib/purchasingWorkflow.ts`, `backend/src/routes/purchases.routes.ts`, `finance.routes.ts` | **FIXED** (`442d183`) |
| `ISS-16` | **High** | `FinancialPeriod` `fp-2026-12` & `fp-2026` seeded in UTC (`TIMESTAMP(3)` timezone shift in `EAT`); UTC boundaries on `/pnl`, `/statement`, `/cash-flow` & missing period locks | `backend/prisma/migrations/20261231010000_fix_period_timestamp_tz/migration.sql`, `reports.routes.ts`, `finance.routes.ts`, `orders.routes.ts`, `approvals.routes.ts`, `stock.routes.ts` | **FIXED** (`442d183`, `18e3e43`, verified PG18) |
| `ISS-17` | **High** | `notifyStoreIfLowStock` permanently muted after first unread alert; duplicate open `STOCK_RECONCILE_GAIN` & absolute stock resurrection | `backend/src/lib/stockDistributionWorkflow.ts`, `backend/src/routes/stock.routes.ts`, `approvals.routes.ts` | **FIXED** (`442d183`) |
| `ISS-18` | **High** | `zod < 4.6.6` (`GHSA-mrhx-c7xc-m3w5`) **FIXED (`zod@^4.6.7`)**; 4 dev-only `prisma@6.19.3` CLI transitive High vulns (`effect`, `deepmerge-ts`) remain (`@prisma/client@8.0.1` E404 on npm; incompatible CLI v8 rewrite) | `backend/package.json`, `backend/package-lock.json` | **PARTIAL / RUNTIME FIXED** (Dev CLI **`DEFERRED`**) |
| `ISS-19` | **High** | Vercel Hobby plan prohibits commercial use; external Sentry / Log Drain monitoring & live Vercel URL verification unconfigured | `README.md`, Vercel Dashboard | **NOT TESTED** / **OPEN** |
| `ISS-20` | **Medium** | No React `ErrorBoundary` in `App.tsx`; modal sheet state leak across documents; stale GRN selector in Onboard Supplier modal; 8-char vs 10-char pwd mismatch; `butchery_demo` visible in prod; double-click busy guards missing across modules; `window.prompt` in 2 modals; UTC client dates | `frontend/src/App.tsx`, `BrandedDocumentModal.tsx`, `PurchasesSuppliersModule.tsx`, `ButcheryHubModule.tsx`, `AppShell.tsx`, `RoleDashboard.tsx`, `OrdersModule.tsx`, `DeliveriesModule.tsx`, `UsersRolesModule.tsx`, `AccountsReportsModule.tsx`, `StoreDistributionHub.tsx`, `ButcheryLiveStockPanel.tsx`, `formatters.ts`, `VictoriaStore.tsx` | **FIXED** (`df689a2`) |
| `ISS-21` | **Medium** | PostgreSQL missing sequences (`ButcherySale`/`Loss`/`EOD`/`Carcass`), missing 7 hot indexes, unmapped `P2004`/`23514` constraint error codes | `backend/prisma/schema.prisma`, `20261231000000_launch_audit_periods_indexes`, `backend/src/middleware/errorHandler.ts` | **FIXED** (`442d183`, verified PG18) |
| `ISS-22` | **Medium** | `orders` / `stock` / `deliveries` edge guards (`locationStage: 'STORE'` filter, `DISPATCHED` terminal re-submit block, UTF-8 mojibake cleanup, `null` `cashSummary` UI crash guard) | `backend/src/routes/orders.routes.ts`, `stock.routes.ts`, `deliveries.routes.ts`, `finance.routes.ts`, `frontend/src/components/finance/FinanceControlsPanel.tsx` | **FIXED** (`442d183`, `df689a2`) |
| `ISS-23` | **Medium** | Unresolved owner business rules (`Q1` OPS Butchery analytics margin access, `Q2` Gilgil carcass plant stock deduction, `Q3` `CashAccount` auto-credit on wholesale/POS, `Q4` `REJECTED` CashTx finality) | `backend/src/routes/payments.routes.ts`, `butcheryOrdersDebts.routes.ts`, `butcheryAnalytics.routes.ts`, `finance.routes.ts` | **OPEN** (Needs Owner Confirmation) |
| `ISS-24` | **Medium** | Git repository stored inside OneDrive (`pack-*.pack` sync warning observed during `df689a2`, though `git fsck --no-dangling` exit `0`) | Local working tree path (`OneDrive`) | **OPEN** (Clone outside OneDrive) |
| `ISS-25` | **Medium** | Missing pre-auth CSRF token bootstrap when `vb_csrf` absent; `SupplierInvoice` `CASCADE` delete risk & historical FK omissions; `/api/orders/:id` `401` before `404` | `backend/src/middleware/auth.ts`, `backend/prisma/schema.prisma`, `backend/src/routes/orders.routes.ts` | **DEFERRED** (`Later`) |
| `ISS-26` | **Medium** | Unbounded `findMany()` on `/bootstrap`, `/orders`, `/pnl`; 5 MB base64 uploads stored in PG; C2B customer list scan inside tx | `backend/src/routes/bootstrap.routes.ts`, `orders.routes.ts`, `reports.routes.ts`, `mpesa.routes.ts`, `purchases.routes.ts` | **DEFERRED** (`Later`) |
| `ISS-27` | **Low** | Missing `haccp_cold_chain` body in `BrandedDocumentModal`, unused `App.css`/starter SVGs, orphan IDs in `frontend/src/data/seedData.ts` | `frontend/src/components/documents/BrandedDocumentModal.tsx`, `frontend/src/App.css`, `frontend/src/data/seedData.ts` | **DEFERRED** (`Later`) |

---

## Still Open: Ready-to-Paste Prompts (One Per Open / `NOT TESTED` Item)

### 1. Live Chrome UI Click-Through & Mobile (`390x844`) Verification (`ISS-08` — `NOT TESTED`)
```text
Run a live end-to-end Chrome browser QA pass across the Victoria Butchery frontend and backend running locally (with Chrome DevTools / remote debugging active). Verify at both Desktop (1440x900) and Mobile (390x844):
1. Login, idle lock/PIN unlock, force-password gate, and TOTP 2FA enrollment/recovery codes.
2. Role smoke test across ADMIN, OPS, FINANCE (specifically opening Gilgil Butchery Hub -> Carcass Orders & Debts and Sales & P&L), PROCUREMENT, STORE, PRODUCTION, CASHIER, and BUTCHERY_SALESPERSON.
3. Submit one wholesale order, approve/dispatch/deliver/pay, submit one Gilgil POS sale, verify blank-price cut cannot be sold as KES 0, trigger POS thermal Print Receipt preview (confirming visible black-on-white receipt sheet), test double-click protection on approval/submit buttons, and verify zero console errors, zero 500s, and clean horizontal scrolling on mobile modals.
Report PASS/FAIL per screen with screenshots or DOM proof.
```

### 2. Live Safaricom Daraja Production Onboarding & Webhook Path Alignment (`ISS-09` — `NOT TESTED` / Callback Rename)
```text
Prepare and verify the Safaricom Daraja production cutover for Victoria Butchery:
1. Check whether Safaricom Daraja production portal accepts or rejects callback URLs containing the string "mpesa" (/api/payments/mpesa/callback, /c2b-validation, /c2b-confirmation, /api/butchery/mpesa/callback). If rejected or flagged, rename those 4 callback routes (e.g., to /api/payments/mobile-money/stk-hook, c2b-validate, c2b-confirm, /api/butchery/mobile-money/stk-hook) across backend/src/middleware/auth.ts, mpesa.routes.ts, butcheryMpesa.routes.ts, env.ts, and daraja.ts in lockstep with the portal registration.
2. Verify Daraja production env vars are configured in Vercel Production (MPESA_ENV=production, MPESA_SIMULATOR_ENABLED=false, MPESA_CONSUMER_KEY, MPESA_CONSUMER_SECRET, MPESA_PASSKEY, MPESA_SHORTCODE, MPESA_PARTY_B, MPESA_CALLBACK_URL, MPESA_CALLBACK_TOKEN).
3. Test one KES 1 live STK Push on Gilgil BuyGoods Till and one Paybill C2B confirmation end-to-end against production, then reconcile the KES 1 test record cleanly.
```

### 3. Neon Production Migration, PITR Backup & Restore Drill (`ISS-10` — `NOT TESTED`)
```text
Execute a safe pre-launch database migration and restore drill against a Neon branch of the Victoria Butchery production database:
1. Take a pg_dump custom backup of production using DIRECT_URL before any change, and verify file size > 0.
2. Create an isolated Neon staging/test branch from production, inspect existing FinancialPeriod and Branch rows, and run `cd backend && npx prisma migrate deploy` against that Neon branch first.
3. Perform a Neon Point-in-Time Restore (PITR) drill: create a child branch from timestamp, verify all 18 migrations, fp-2026-12 EAT timestamps, Gilgil ACTIVE branch config, and non-zero production records exist intact, then delete the temporary test branch.
4. Once verified, run `npx prisma migrate deploy` against production DIRECT_URL (never `migrate reset` or seed scripts) and check `GET /api/health`.
```

### 4. Backend Prisma ORM v6 -> v7/v8 Dev-CLI Advisory Cleanup (`ISS-18` — `zod@^4.6.7` Done; Dev CLI `DEFERRED`)
```text
Runtime `zod` is already upgraded cleanly to `^4.6.7` (0 runtime vulnerabilities). Post-launch, when ready to migrate Prisma v6 to the modern Prisma CLI / client architecture cleanly without launch pressure:
1. Check current `@prisma/client` / `prisma` v7 or v8 compatibility and `prisma.config.ts` migration requirements.
2. Migrate `backend/prisma/schema.prisma` datasource config and driver adapter setup cleanly if needed, run `npx prisma generate && npm run build && npm test`, verify PG18 migrations, and confirm `npm audit --omit=dev` reports 0 advisories across Prisma CLI peer deps as well.
```

### 5. Owner Business Rules Implementation (`Q1–Q4`, `ISS-23` — `OPEN`)
```text
Implement the owner's final policy choices for Q1–Q4 once confirmed:
- Q1: Decide whether OPS Manager retains Butchery setup/margin visibility in `butcheryAnalytics.routes.ts` and `butchery.routes.ts` or becomes strictly cost-blind across both Wholesale and Retail.
- Q2: Decide whether marking a Gilgil/Hotel Carcass Order DELIVERED in `butcheryOrdersDebts.routes.ts` should deduct whole-carcass kg from Nakuru Central Plant STORE StockBatch FEFO or remain supplier-direct.
- Q3: Decide whether `POST /api/payments`, M-Pesa STK/C2B callbacks, and POS Sales should immediately increment CashAccount.balanceKes (CASH-MAIN / MPESA-TILL) or stay settled at End-of-Day/Finance verification.
- Q4: Decide whether REJECTED CashTransaction and ButcheryDailySale records in `finance.routes.ts` remain resubmittable by cashiers or become terminal (`REJECTED`).
Add Vitest + PG18 assertions for every changed rule.
```

### 6. External Error Monitoring & Vercel Log Drain Setup (`ISS-19` — `OPEN / NOT TESTED`)
```text
Connect external error monitoring and structured log retention to Victoria Butchery before full traffic cutover:
1. Configure Sentry (`@sentry/node` in backend `src/app.ts` / `errorHandler.ts` with PII/cookie scrubbing and `@sentry/react` wrapping `AppErrorBoundary` in `frontend/src/App.tsx`), gated safely behind optional `SENTRY_DSN` / `VITE_SENTRY_DSN` env vars.
2. Verify `/api/health` (`200 {"status":"ok"}`) is monitored with an uptime alert, and verify simulated 500/unhandled errors appear in Sentry without leaking passwords, tokens, JWTs, or phone numbers.
```

### 7. Clone Repository Outside OneDrive (`ISS-24` — `OPEN`)
```text
Move/clone the clean Git repository to a local non-OneDrive developer path (e.g., C:\Dev\victoria-butchery), verify `git fsck --full --strict` returns 0 with zero pack errors, and copy local untracked `.env` files safely without committing them so OneDrive file locking never corrupts `.git/objects/pack`.
```

### 8. Later Scale, Schema & Hygiene Backlog (`ISS-25`, `ISS-26`, `ISS-27` — `DEFERRED`)
```text
Execute post-launch performance and cleanup improvements:
1. Add server pagination/date-window caps to `/api/bootstrap`, `/api/orders`, `/api/reports/pnl`, `/api/finance/revenue-analysis`, and narrow `MpesaC2bTransaction` customer lookup.
2. Move up to 5 MB `SupplierInvoice` file attachments from Postgres text/base64 columns to object storage (Vercel Blob / S3 / R2), and migrate `SupplierInvoice` foreign keys from `ON DELETE CASCADE` to `ON DELETE RESTRICT` + explicit FKs on historical text-ID links.
3. Implement pre-auth CSRF token bootstrap before `/auth/login`, implement `haccp_cold_chain` print body in `BrandedDocumentModal.tsx`, and remove unused `frontend/src/App.css`, starter SVGs, and orphaned demo IDs in `frontend/src/data/seedData.ts`.
```

---

## Subscriptions & Payments (Official Pricing & Commercial Use)

| Service | Purpose | Required or Optional | Free Tier Limits | Current Official Price (Verified Link) | Free Plan Allows Commercial Use? |
|---|---|---|---|---|---|
| **Vercel** | Hosts React Vite frontend (`/*`) and Express serverless API (`/api/*`) via root `vercel.json` | **Required** (current hosting config) | Hobby (`$0`): 100 GB bandwidth, 1M edge requests, personal/non-commercial projects only | **Pro: `$20/month` per deploying seat** ([vercel.com/pricing](https://vercel.com/pricing)) | **NO** — Hobby Terms strictly forbid commercial business use; **upgrade to Pro before launch** |
| **Neon PostgreSQL** | Managed serverless PostgreSQL 18 database + branching & PITR backups | **Required** | Free (`$0/mo`): 100 CU-hrs/mo, max 2 CU, 1 GB storage, 5 GB egress, auto-suspends after 5 min inactivity, 6-hour restore history | **Launch: `$0` base + usage (`$0.106/CU-hr`, `$0.35/GB-month`, disable sleep, longer PITR)** ([neon.com/pricing](https://neon.com/pricing)) | **YES** (within free limits), **but auto-suspend & 1 GB/6-hr caps aren't suited for live retail POS — recommend Launch** |
| **Safaricom Daraja & M-Pesa Merchant (Till / Paybill)** | Live Lipa na M-Pesa STK Push (Gilgil Till) & Wholesale C2B Paybill validation/confirmation | **Required** for automated M-Pesa | Daraja API Portal & Sandbox: **`$0`** monthly fee | **API = `$0`**; Live Buy Goods Till: `0–KES 500` free, `KES 501–36,363` ~`0.55%`, capped at **`KES 200` max/tx**; Paybill: tiered Customer/Business bouquet ([developer.safaricom.co.ke](https://developer.safaricom.co.ke), [safaricom.co.ke](https://www.safaricom.co.ke)) | **YES** — commercial merchant tariffs apply on live transactions after Go-Live approval |
| **GitHub** | Git source hosting, `main`/`launch-fixes` branch workflow & Vercel auto-deploy trigger | **Required** (for Vercel Git deploys) | Free (`$0`): unlimited public/private repositories & collaborators | **Free: `$0`**; Team: `$4/user/month` ([github.com/pricing](https://github.com/pricing)) | **YES** — Free plan explicitly permits private commercial repositories |
| **Sentry** | Real-time frontend crash & backend exception alerting (`SENTRY_DSN`) | **Optional** (Strongly Recommended) | Developer Free (`$0`): 1 user seat, 5,000 error events/month | **Developer Free: `$0`**; Team: **`$29/month`** (~`$26/mo` billed annually, 50k errors) ([sentry.io/pricing](https://sentry.io/pricing)) | **YES** — Developer Free allows commercial apps within the 1-user / 5k-event cap |

*(Custom Domain registrar/DNS fees are excluded from readiness scoring per launch rules.)*

---

## What You Must Do Yourself (Owner Launch Checklist & Final Deploy Commands)

1. **Upgrade Accounts for Commercial Go-Live:**
   - Upgrade **Vercel** to **Pro (`$20/mo`)** before live commercial traffic (required by Vercel's Terms of Service).
   - Upgrade **Neon** from Free to **Launch** (disables 5-minute sleep latency and increases PITR retention & storage past 1 GB).
   - *(Optional)* Create a free **Sentry** project (`$0`) for `SENTRY_DSN` and enable Vercel log alerts.
2. **Confirm `Q1–Q4` Business Rules** (OPS Butchery analytics visibility, carcass plant stock deduction on delivery, wholesale/POS live `CashAccount` posting, rejected cash-tx finality).
3. **Complete Safaricom Daraja Production Go-Live & Verify Callback URLs:**
   - Ensure your Safaricom Go-Live app approves the public callback URLs (note that the 4 current paths contain `"mpesa"`; rename them with your engineer first if Safaricom's portal flags `"mpesa"` in webhook URLs).
4. **Configure Vercel Production Environment Variables (Names Only — Never Commit Secrets):**
   - Required Database & Core: `NODE_ENV=production`, `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (>=32 random chars), `MFA_ENFORCE_PRIVILEGED_ROLES=true`, `CORS_ORIGIN`, `VITE_DEMO_MODE=false`.
   - Required M-Pesa: `MPESA_ENV=production`, `MPESA_SIMULATOR_ENABLED=false`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_PASSKEY`, `MPESA_SHORTCODE`, `MPESA_TRANSACTION_TYPE`, `MPESA_PARTY_B`, `MPESA_CALLBACK_URL`, `MPESA_CALLBACK_TOKEN` (>=16 random chars).
   - Tax / Optional: `KRA_ETIMS_ENABLED`, `KRA_ETIMS_PIN`, `KRA_ETIMS_BRANCH_ID`, `KRA_ETIMS_API_KEY`, `SENTRY_DSN`.
   - **Action:** Enable 2FA on all `ADMIN`, `FINANCE`, and `OPS` production user accounts and verify zero seed/default passwords (`'Victoria#2026!'`) remain active.
5. **Run Pre-Deploy Checks, Backup Neon Production, Merge `launch-fixes`, Migrate & Deploy:**

```powershell
# Step A (Recommended): Clone outside OneDrive first if moving off OneDrive:
# git clone <your-repo-url> C:\Dev\victoria-butchery && cd C:\Dev\victoria-butchery

# Step B: Back up Neon production DB BEFORE applying migrations (use your production DIRECT_URL):
pg_dump "$env:PROD_DIRECT_URL" --format=custom --no-owner --no-acl -f "victoria-prod-backup-$(Get-Date -Format 'yyyyMMdd-HHmm').dump"

# Step C: Test migrations on a Neon Staging Branch first, then deploy migrations to Neon Production DIRECT_URL:
cd backend
$env:DATABASE_URL = $env:PROD_DIRECT_URL
$env:DIRECT_URL = $env:PROD_DIRECT_URL
npx prisma migrate deploy
cd ..

# Step D: Merge launch-fixes into main and push only when ready to trigger Vercel deployment:
git checkout main
git pull --ff-only
git merge --no-ff launch-fixes
git push origin main
```

6. **Post-Deploy Live Smoke Check (Immediately After Vercel `Ready`):**
   - Check `GET https://<your-domain>/api/health` returns `200 {"status":"ok"}`.
   - Log in as `FINANCE`, verify Gilgil Butchery `Carcass Orders & Debts` loads (`200`), verify a zero-price cut cannot be sold on Gilgil POS, print a test POS receipt preview (black-on-white thermal sheet), run one `KES 1` live STK Push test on Gilgil BuyGoods Till, and clean up the KES 1 test record.
   - If anything fails, open **Vercel Dashboard -> Deployments -> previous healthy release -> `Promote to Production`** (rolls back app in under 60 seconds; all `launch-fixes` SQL migrations are strictly additive).
