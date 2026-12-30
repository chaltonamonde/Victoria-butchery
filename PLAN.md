# Finance, Pricing, Ordering, Invoicing & Approval Controls — Implementation Plan

Branch: `finance-features` (branched from `main` @ `062668f`)
Test database policy: All schema migrations and E2E verification run exclusively against the isolated local PostgreSQL 18 instance (`victoria_test`) and mocked Vitest suites. Production Neon DB is never modified without explicit approval.

---

## Existing Foundations Reused
- **Pricing & Products**: `Product`, `ProductTierPrice`, `PriceHistory`, `ButcheryProductSetting`, `backend/src/routes/catalog.routes.ts`, `frontend/src/components/modules/CatalogProductModal.tsx`, `FinanceItemsPricesPanel`.
- **Customers & Orders**: `Customer`, `Order`, `OrderItem`, `backend/src/routes/customers.routes.ts`, `orders.routes.ts`, `frontend/src/components/modules/OrdersModule.tsx`, `CustomersCreditModule.tsx`, `BrandedDocumentModal.tsx`.
- **Treasury & LPOs**: `CashAccount`, `CashTransaction`, `SupplierInvoice`, `PurchaseOrder`, `FinancialLedgerEntry`, `AuditLog`, `ApprovalRequest`, `backend/src/lib/cashAccounts.ts`, `purchasingWorkflow.ts`, `etims.ts`, `routes/purchases.routes.ts`, `routes/finance.routes.ts`, `PurchasesSuppliersModule.tsx`.

---

## Database Schema Changes (`backend/prisma/schema.prisma`)

Additive, reversible migrations (`20261230_finance_features_enums`, `20261230_finance_features_tables`):
1. **Enums**:
   - Extend `Role` with `CLIENT`.
   - Extend `SellingUnit` with `PACK`.
   - Extend `PriceChangeType` with `CUSTOMER_SPECIAL_PRICE`, `ITEM_METADATA`.
   - Add `InvoiceStatus` (`ISSUED`, `PARTIALLY_PAID`, `PAID`, `CANCELLED`), `MoneyRequestType` (`SUPPLIER_PAYMENT`, `DEBT_PAYOUT`, `WAGES`, `ACCOUNT_TRANSFER`, `LPO_TOPUP`, `PETTY_CASH_TOPUP`, `EXPENSE_PAYOUT`, `REVERSAL`), `MoneyRequestStatus` (`PENDING_DIRECTOR_APPROVAL`, `APPROVED`, `REJECTED`, `EXECUTED`).
   - Add `CashAccountType` `LPO_BUDGET` support via `accountType` string `'LPO_BUDGET'` on seeded/upserted account `LPO-BUDGET` (`LPO Budget Float`).
2. **Existing Model Extensions**:
   - `StaffUser`: add nullable `customerId String?` + relation to `Customer` (for `CLIENT` portal isolation).
   - `Customer`: add `paymentTermsDays Int @default(30)`, `email String?`.
   - `OrderItem`: add `unit SellingUnit @default(KG)`, `isAddition Boolean @default(false)`, `addedAt DateTime @default(now())`, `addedById String?`, `addedByName String?`, `addedByRole Role?`.
   - `PriceHistory`: add nullable `customerId String?`, `customerName String?` to record per-client special price audit history alongside global tier/cost history.
3. **New Models**:
   - `CustomerProductPrice`: `(id, customerId, productId, unitPriceKes, active, updatedById, updatedByName, updatedAt)` unique on `(customerId, productId)`.
   - `Invoice`: `(id, invoiceNumber @unique, orderId, customerId, branchId, isSupplementary, parentInvoiceId?, status, issueDate, dueDate, paymentTermsDays, subtotalKes, vatKes, totalKes, paidKes, creditedKes, issuedById, issuedByName, cancelledAt?, cancelledById?, cancelledByName?, cancellationReason?, etimsStatus?, etimsReceiptNo?, etimsQrUrl?, etimsSubmittedAt?, notes?)`.
   - `InvoiceLine`: `(id, invoiceId, orderItemId? @unique, productId, productName, sku, unit, quantity, weightKg, unitPriceKes, taxCategory, vatKes, lineTotalKes)` — immutable snapshot captured when invoice is issued.
   - `CreditNote`: `(id, creditNoteNumber @unique, invoiceId, customerId, amountKes, vatKes, totalKes, reason, issuedById, issuedByName, issuedAt)`.
   - `PaymentAllocation`: `(id, paymentId, invoiceId, amountKes, allocatedAt, allocatedById, allocatedByName)` — tracks FIFO or manual partial settlements across invoices.
   - `MoneyRequest`: `(id, requestNumber @unique, requestType, status, sourceAccountId?, targetAccountId?, amountKes, reason, payeeName?, supplierInvoiceId?, purchaseOrderId?, clientDebtId?, expenseCategory?, reversalOfRequestId?, reversalOfLedgerId?, requestedById, requestedByName, requestedAt, directorDecisionById?, directorDecisionByName?, directorDecisionAt?, rejectionReason?, executedById?, executedByName?, executedAt?, resultingCashTxId?, resultingLedgerId?)`.
4. **PostgreSQL Sequences**:
   - `seq_sales_invoice` (`INV-YYYY-XXXX`), `seq_credit_note` (`CN-YYYY-XXXX`), `seq_money_request` (`MREQ-YYYY-XXXX`).

---

## Execution Order & Feature Commits

1. **Feature Foundation (Schema & Migrations)**
   - Update `prisma/schema.prisma`, create additive migrations, seed `LPO-BUDGET` & `CLIENT` permissions, run `prisma validate` & deploy to isolated local PG18.
2. **Feature 1: Item Price List & Customer Special Prices**
   - `backend/src/lib/rbac.ts`, `catalog.routes.ts`, `finance.routes.ts`, `customers.routes.ts`, `orders.routes.ts`:
     - Support `KG`, `PIECE`, `PACK` (and `TRAY`, `CARTON`) on items, allow editing item name/unit/prices restricted strictly to `FINANCE` & `ADMIN`.
     - CRUD for `CustomerProductPrice` (`FINANCE`/`ADMIN` only) logging `PriceHistory`.
     - Lookup customer special price -> fallback to tier price -> snapshot `unitPriceKes` & `unit` onto `OrderItem` at order time.
3. **Feature 2: Client Portal Isolation & Open-Order Additions**
   - `backend/src/lib/sessions.ts`, `middleware/auth.ts`, `auth.routes.ts`, `users.routes.ts`, `bootstrap.routes.ts`, `orders.routes.ts`:
     - Add `CLIENT` role scoped to `req.user.customerId` across `/orders`, `/invoices`, `/customers/:id/statement`, `/payments`, `/bootstrap`.
     - Add `POST /api/orders/:id/items` allowing `CLIENT` (own orders only) or wholesale staff to append items to an existing open order (`addedAt`, `addedByName`, `isAddition`), updating FEFO reservations & triggering immediate visibility to Finance.
4. **Feature 3: Invoices, 30-Day Credit, Partial Payments, Credit Notes, Statements & KRA eTIMS Hook**
   - New `backend/src/routes/invoices.routes.ts` mounted in `app.ts` + extensions to `payments.routes.ts`, `finance.routes.ts`, `lib/etims.ts`:
     - `POST /api/invoices/from-order/:orderId` generates sequential immutable `Invoice` (`dueDate = issueDate + customer.paymentTermsDays`), only billing unbilled `OrderItem`s; if order already had an invoice, automatically marks `isSupplementary: true`.
     - `POST /api/invoices/:id/credit-notes` & `POST /api/invoices/:id/cancel` require mandatory reason; issued invoices cannot be edited.
     - `POST /api/payments` applies partial payments **oldest unpaid invoice first** (`dueDate ASC, issueDate ASC`) or uses explicit `allocations` override.
     - `GET /api/customers/:id/statement` returns orders, invoices (`issueDate`, `dueDate`, due-soon within 7d, overdue buckets), credit notes, payments, and net balance.
     - `POST /api/invoices/:id/etims-submit` integrates invoice-level KRA eTIMS OSCU/VSCU submission adapter.
5. **Feature 4 & 5: LPO Budget Account, Outflow Approvals (`Finance -> Director -> Finance`), Pending Approvals & Reversals**
   - `backend/src/lib/cashAccounts.ts`, `routes/purchases.routes.ts`, `routes/finance.routes.ts`, `routes/reports.routes.ts`, `routes/bootstrap.routes.ts`:
     - `LPO-BUDGET` account balance & live shortfall calculation (`checkLpoFundsAvailability` uses `LPO-BUDGET` when active).
     - `MoneyRequest` routes (`GET /`, `POST /`, `POST /:id/decision`, `POST /:id/execute`): strict `PENDING_DIRECTOR_APPROVAL -> APPROVED/REJECTED (reason required) -> EXECUTED` lifecycle; zero balance mutation before `EXECUTED`; no self-approval; atomic single-execution guard; immutable post-approval state; approval-gated `REVERSAL` entries (`FinancialLedgerEntry` + `AuditLog`), zero deletes.
     - Enforce Director approval gate on legacy payout/transfer routes (`/purchases/invoices/:id/pay`, `/finance/petty-cash/topup`, `/finance/cash-transactions` OUT, `/reports/expenses` with cash deduction).
6. **Frontend Implementation (Features 1–5)**
   - Update types, API client, StoreContext, `AppShell` (Director `Pending Approvals` badge & `CLIENT` navigation), `CatalogProductModal`, `FinanceControlsPanel`, `CustomersCreditModule` (terms, special prices, partial payment allocator, consolidated statement), `OrdersModule` (`Add to existing order` vs `New order`, addition badges, invoice actions), `PurchasesSuppliersModule` (`LPO Budget` + inline shortfall `Add funds` returning to LPO), `BrandedDocumentModal` (immutable Invoice, Supplementary badge, Credit Note, Consolidated Statement PDF, eTIMS block), and `DirectorPendingApprovalsPanel`.
7. **Verification & Scenario Testing**
   - Vitest unit & RBAC/flow suites (`backend/tests/*`, including new `financeFeatures.e2e.test.ts`), live isolated PG18 E2E covering every Step 6 scenario, backend `tsc` build, frontend `oxlint` & `vite build`.
