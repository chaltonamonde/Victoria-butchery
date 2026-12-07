# Victoria Butchery — Enterprise Meat Operations & Finance Management System

Production-grade management platform for **Victoria Butchery** (Nakuru HQ Processing Plant & Cold Rooms supplying Nairobi, Nakuru, Kisumu, Eldoret, and Mombasa).

Tracks end-to-end meat supply chain and financial flows:
`Sourced -> Received -> Cold Storage -> Processed -> Packed -> Ordered -> Dispatched -> Delivered -> Paid`

## Architecture & Tech Stack
- **Frontend (`frontend/`):** React 19, Vite, TypeScript, Tailwind CSS, Framer Motion, Lucide React (Vercel target)
- **Backend (`backend/` — Phase 2+):** Node.js, Express, TypeScript, PostgreSQL, Prisma, Zod (EU-Frankfurt / Neon/Supabase target)
- **Payments & Compliance (Phase 4):** M-Pesa Daraja (STK Push + Callbacks), KRA eTIMS-ready invoice schema

## Roles (RBAC)
1. **Operations Manager:** Full operational dashboard, orders, stock & cold rooms, processing yields, packing, dispatch, wastage approvals (>15 kg). Cannot view company-wide profit or edit financial records.
2. **Finance Manager:** Invoices, payments, credit limits & overrides (>30-day overdue hard lock), supplier payables, P&L by product/customer/route/branch, PO approvals (> KSh 250,000).
3. **Procurement Officer:** Suppliers, purchase orders, Goods Received Notes (GRN), stock & reorder alerts.
4. **Cashier:** Front-line M-Pesa/cash/bank payments, quick sales, receipt issuance, customer balance verification before release.
5. **Admin / Owner:** Full cross-module access, user/role administration, and immutable audit trail.

## Running Locally (Phase 1 Complete Client Demo)
```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite. Use the **Demo Role Switcher** in the top bar to preview all 5 role views across all 11 interactive modules (**Dashboard**, **Orders**, **Stock & Cold Rooms**, **Processing & Packaging**, **Purchases & Suppliers**, **Deliveries**, **Customers & Credit**, **Payments & Cashier**, **Accounts & Reports**, **Users & Roles**, **Audit Trail**), print branded **Tax Invoices (eTIMS-ready)**, **Receipts**, **Purchase Orders**, **Delivery Notes**, and **Daily Summary Reports**, export Excel-ready CSVs, and toggle between **Dark Merlot** and **Cream & Burgundy** themes.

## Backend & PostgreSQL Setup (`backend/` — Phase 2)
```bash
cd backend
npm install
cp .env.example .env
# Start isolated PostgreSQL 16 container (port 5433) or point DATABASE_URL in .env to local Postgres / Neon
docker compose up -d
npx prisma generate
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

Run backend Auth & RBAC automated tests:
```bash
cd backend
npm test
```

Seeded development accounts (default dev password in `SEED_STAFF_PASSWORD` or `Victoria#2026!`):
- **Admin:** `david.kamau@victoriabutchery.co.ke`
- **Operations Manager:** `samuel.kiprop@victoriabutchery.co.ke`
- **Finance Manager:** `grace.wanjiku@victoriabutchery.co.ke`
- **Procurement Officer:** `brian.ochieng@victoriabutchery.co.ke`
- **Cashier:** `mercy.chebet@victoriabutchery.co.ke`

## Production Deployment (Single Vercel Services Project + Neon PostgreSQL)
1. **PostgreSQL (Neon EU-Frankfurt):** Create a Neon database and copy the pooled connection string to `DATABASE_URL` (and direct string to `DIRECT_URL` when running `npx prisma migrate deploy && npm run prisma:seed`).
2. **Single Vercel Project (Root [vercel.json](vercel.json)):**
   - Import the repository root (`.`) as **one Vercel project** — Vercel Services detects `frontend` (`framework: "vite"`, `outputDirectory: "dist"`) and `backend` (`framework: "express"`, `entrypoint: "src/server.ts"`), exposing `/api/*` via `backend` and `/*` via `frontend` on one domain.
   - Add Project Environment Variables in Vercel: `DATABASE_URL`, `JWT_SECRET`, `MPESA_ENV`, `MPESA_SIMULATOR_ENABLED`, `KRA_ETIMS_ENABLED`, plus optional Daraja/eTIMS credentials (`backend/.env.example`) and optional `VITE_DEMO_MODE=false`.
   - Local full-stack testing with Vercel routing: run `vercel dev` from the repo root.
3. **Alternative Split Hosting (Optional):** `backend/` also ships with [Dockerfile](backend/Dockerfile), [railway.toml](backend/railway.toml), and [render.yaml](backend/render.yaml) for standalone EU-Frankfurt container hosting (`CORS_ORIGIN`, `VITE_API_URL`).

