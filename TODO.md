# TODO — Victoria Butchery Management System

## Phase 1A — Frontend Shell, Design System & Operational Flow
- [x] Project scaffolding (`frontend/`, `README.md`, `CHANGELOG.md`, `TODO.md`)
- [x] Custom culinary & Nakuru plant imagery + bespoke Victoria Butchery SVG crest
- [x] Dark Merlot & Cream-Burgundy Light theme system + `Playfair Display` / `Inter` fonts
- [x] Connected Nakuru-hub demo store (branches, cuts, cold rooms, batches, processing yields, orders, POs, approvals, audit log)
- [x] Responsive Desktop Sidebar + Mobile Bottom Tab Bar + Demo Role Switcher
- [x] Role-specific Dashboards (Admin, Ops Manager, Finance Manager, Procurement Officer, Cashier)
- [x] Interactive **Orders** module (credit check + stock check + tier pricing)
- [x] Interactive **Stock & Cold Rooms** module (batch tracking, expiry alerts, cold room temps, >15 kg wastage approval)
- [x] Interactive **Processing & Packaging** module (carcass/primal -> cuts yield %, shrinkage/loss, cost-per-cut)
- [x] Interactive **Purchases & Suppliers** module (PO > KSh 250,000 Finance approval trigger, GRN intake)

## Phase 1B — Commercial, Cashier, Governance & Branded Documents
- [x] **Deliveries** module (manual dispatch board designed for future GPS plug-in)
- [x] **Customers & Credit** module (4 tiers, soft-block + >30-day overdue hard lock, Finance override queue)
- [x] **Payments & Cashier** module (M-Pesa/Cash/Bank recording, quick sales, balance check)
- [x] **Accounts & Reports** module (P&L per product/customer/route/branch, Excel/CSV & print PDF)
- [x] **Users & Roles** and **Audit Trail** modules
- [x] Branded printable **Invoices** (eTIMS-ready placeholders), **Receipts**, **Purchase Orders**, **Delivery Notes**, and **Daily Summary Reports**

## Phase 2 — Backend, PostgreSQL, Migrations & Auth/RBAC
- [x] Initialize `backend/` (Express + TypeScript + Prisma + PostgreSQL + Zod)
- [x] Schema with `NUMERIC` currency/weights, append-only ledger, eTIMS invoice columns, audit log
- [x] Hashed-password auth (`bcrypt`), `httpOnly` cookie/JWT sessions, server-side RBAC
- [x] Initial SQL migration & Kenyan seed script (`prisma/seed.ts` — ready to apply once `DATABASE_URL` points to running Postgres/Neon)

## Phase 3 — Live Connected APIs & Automated Tests
- [x] Replace demo store with live API integration & optimistic/loading states (dual Demo/Live server mode + `LiveLoginModal`)
- [x] Transactional stock reservation, yield calculation, and approval workflows
- [x] Automated test suite (orders reduce stock, payments reduce balance, credit blocks, RBAC — 13/13 passing)

## Phase 4 — M-Pesa Daraja, eTIMS Check & Production Deployment
- [x] Discuss KRA eTIMS & Daraja requirements with user before coding
- [x] M-Pesa Daraja STK Push + idempotent callback reconciliation + sandbox simulator
- [x] KRA eTIMS payload adapter & Tax Invoice payload preview
- [x] Vite chunk splitting, Vercel + EU-Frankfurt Docker/Railway/Render deployment configs & Bearer fallback
- [x] Unified root `vercel.json` (Vercel Services) combining `frontend` + `backend` as one project

## Post-Launch / Optional Next Milestones
- [x] Run `npx prisma migrate deploy && npm run prisma:seed` against live PostgreSQL/Neon EU instance (applied to Neon `neondb`; `/api/health`, `/api/auth/login`, `/api/bootstrap` verified `200 OK`)
- [x] Production Auth Gate (`VITE_DEMO_MODE=false`), session restore (`/api/auth/me`), self-service & Admin password rotation (`PATCH /api/auth/password`, `PATCH /api/users/:id/password`), and unified Vercel deployment (`https://victoria-butchery.vercel.app`)
- [x] Catalog Cut Creation, 4-Tier Price Editing & Supplier Onboarding (`POST /api/catalog/products`, `PATCH /api/catalog/products/:id/prices`, `POST /api/purchases/suppliers`, `CatalogProductModal.tsx`, and Purchase supplier modal)
- [x] Cold Room Telemetry Editing, Batch Stock-Take/Transfers & Supplier Payable Settlement (`PATCH /api/stock/cold-rooms/:id`, `POST /api/stock/batches/:id/reconcile`, `POST /api/purchases/suppliers/:id/pay`)
- [x] Duplicate Vercel Project Removal & Security Hardening (`victoria-butchery-ac2c` deleted, login rate limit, `no-store` auth headers, `X-Frame-Options: DENY`, default-password rotation prompt, `/api/bootstrap` cost sanitization)
- [x] Safaricom Daraja Sandbox OAuth/STK Push & Webhook Token Configured (verified `200 OK` against `sandbox.safaricom.co.ke`, `MPESA_TRANSACTION_TYPE` / `MPESA_PARTY_B` flexibility, live STK callback polling)
- [ ] Replace Daraja Sandbox credentials with Go-Live Production Shortcode/Paybill/Till + Passkey (`MPESA_ENV=production`, `MPESA_SIMULATOR_ENABLED=false`) & plug in KRA eTIMS OSCU/VSCU credentials (`KRA_ETIMS_ENABLED=true`)
- [ ] Optional future add-on: plug GPS telemetry feed into `DeliveryDispatch.gpsPluginSlot`

