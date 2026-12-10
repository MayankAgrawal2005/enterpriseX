# EnterpriseX — Integrated Finance, Procurement, Inventory & Sales ERP

**Tagline:** *Manage Every Operation. Connect Every Decision.*

EnterpriseX is a full-stack, multi-tenant-ready Enterprise Resource Planning (ERP) application with genuine double-entry accounting, perpetual weighted-average inventory valuation, maker-checker approval workflows, atomic stock reservations, three-way invoice matching, deterministic Python financial processing, and a permission-aware AI Assistant with a human-approved Procurement Replenishment Agent.

---

## Architecture

```mermaid
flowchart LR
  User["Browser (Next.js App Router)"] -->|"Same-Origin Proxy /api/v1/*"| Express["Express.js REST API (TypeScript + Prisma)"]
  Express -->|"ACID Transactions & Outbox"| Postgres["PostgreSQL (Supabase / Test PG)"]
  Express -->|"Cache & Queues"| Redis["Redis"]
  Express -->|"Internal Auth /internal/v1/*"| Python["Python FastAPI (Decimal Finance, CSV & AI)"]
  Express -->|"HTTPS API"| Brevo["Brevo Email"]
  Express -->|"Private Buckets"| Storage["Supabase Storage"]
  Express -->|"Test Checkout & Webhooks"| Razorpay["Razorpay Test Mode"]
```

## Technology Stack

- **Frontend:** Next.js 15 App Router, React 19, TypeScript, Tailwind CSS, TanStack Query, Recharts, Lucide Icons, Sonner
- **Backend:** Node.js, Express.js, TypeScript, Prisma ORM, PostgreSQL, Zod, JWT + Refresh Token Rotation, Pino, Helmet, PDFKit, Swagger/OpenAPI
- **Python Service:** Python 3.11, FastAPI, Pydantic, `Decimal` precision, `pytest`, `httpx`
- **Shared Contract:** `@enterprisex/shared` (`packages/shared`)
- **Infrastructure:** Docker, Docker Compose, GitHub Actions CI, Render (`render.yaml`), Vercel-compatible frontend

## Exact User Roles

| Role | Display Name | Primary Scope |
|---|---|---|
| `PLATFORM_SUPER_ADMIN` | Platform Super Administrator | SaaS Platform, Company Registrations, Companies, Plans, Billing, Platform Audit |
| `ERP_ADMIN` | ERP Administrator | Organization, Staff, Master Data, System, Audit, AI Management |
| `PROCUREMENT_OFFICER` | Procurement Officer | Vendors, Purchase Requisitions, Purchase Orders, Purchase Returns |
| `WAREHOUSE_OPERATOR` | Warehouse Operator | Incoming POs, Goods Receipts, Stock Transfers, Adjustments, Fulfillment, Shipments |
| `SALES_USER` | Sales User | Customers, Product Catalog, Quotations, Sales Orders, Sales Returns |
| `FINANCE_OFFICER` | Finance Officer | Chart of Accounts, Journals, GL, 3-Way Matching, Invoices, Payments, Reconciliation |
| `DEPARTMENT_MANAGER` | Department Manager | Pending Approvals, Approval History, Department Budgets, Executive Reports |

## Demo Accounts (Demo-Enabled Environments Only)

Password for all 7 demo accounts: `12345678` (configured via `DEMO_SEED_PASSWORD` when `ENABLE_DEMO_SEED=true`).

- `superadmin@enterprisex.com` (`PLAT-0001` — Platform Super Administrator)
- `admin@enterprisex.com` (`EMP-0001` — ERP Administrator)
- `procurement@enterprisex.com` (`EMP-0002` — Procurement Officer)
- `warehouse@enterprisex.com` (`EMP-0003` — Warehouse Operator)
- `sales@enterprisex.com` (`EMP-0004` — Sales User)
- `finance@enterprisex.com` (`EMP-0005` — Finance Officer)
- `manager@enterprisex.com` (`EMP-0006` — Department Manager)

## Local Development & Commands

```powershell
# 1. Install all workspace dependencies
npm install

# 2. Build shared types & generate Prisma client
npm run build:shared
npm run prisma:generate

# 3. Configure environment files (.env in backend/, frontend/, python-service/)
# 4. Run database migrations & deterministic demo seed (isolated dev/test DB)
npm run prisma:migrate:deploy
npm run prisma:seed

# 5. Start Express + Next.js
npm run dev

# 6. Start Python FastAPI service (in python-service/)
uvicorn app.main:app --reload --port 8000
```

## Docker Startup

```powershell
docker compose up --build -d
```

For isolated local test PostgreSQL + Redis:

```powershell
docker compose --profile local-test up -d
```

## Automated Testing

```powershell
npm run typecheck
npm run test
cd python-service; pytest -v
```

## Documentation Index

- [Manual Testing Guide](docs/testing/MANUAL_TEST_GUIDE.md)
- [Architecture, Accounting & State Transitions](docs/architecture/ARCHITECTURE_AND_RULES.md)
- [Deployment & Backup Guide](docs/deployment/DEPLOYMENT_AND_BACKUP.md)
- [Incident Simulations](docs/incidents/INCIDENT_SIMULATIONS.md)
- [Assessments 01–15 & Traceability Matrix](docs/evidence/ASSESSMENT_TRACEABILITY_MATRIX.md)
