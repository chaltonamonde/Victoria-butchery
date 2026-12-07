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

## Production Deployment (Vercel + EU-Frankfurt + Neon/Supabase)
1. **PostgreSQL (Neon or Supabase EU-Frankfurt):** Create a database and copy the pooled connection string to `DATABASE_URL`.
2. **Backend (Railway EU or Render Frankfurt via [Dockerfile](backend/Dockerfile) / [railway.toml](backend/railway.toml) / [render.yaml](backend/render.yaml)):**
   - Set `NODE_ENV=production`, `DATABASE_URL`, `JWT_SECRET`, `CORS_ORIGIN=https://app.victoriabutchery.co.ke` (your Vercel URL), `MPESA_SIMULATOR_ENABLED=false`, and Daraja / KRA eTIMS environment secrets (`backend/.env.example`).
   - Attach a custom subdomain (`api.victoriabutchery.co.ke`) so `httpOnly` cookies work first-party alongside the Bearer token fallback.
3. **Frontend (Vercel via [vercel.json](frontend/vercel.json)):**
   - Set Root Directory to `frontend`, add `VITE_API_URL=https://api.victoriabutchery.co.ke/api` and `VITE_DEMO_MODE=false`.

