# EnterpriseX — Manual Testing Fixes & Readiness Tracker

This file records the consolidated bug fixes, functional completions, and verification results for `EX-001` through `EX-052` while preserving both the seeded demonstration organization (`EX-DEMO`) and the manually created `Style Shirts` (`ORG-0002`) organization in Supabase PostgreSQL.

## Summary of Implemented Fixes

| Issue IDs | Area | Root Cause | Implemented Fix | Status |
| :--- | :--- | :--- | :--- | :--- |
| `EX-001` | Company Approval | Previously resolved P2028 timeout (`maxWait: 10000`, `timeout: 60000`, bulk `createMany`) | Preserved atomic, idempotent provisioning; verified via `saas-multitenant.test.ts` and `acceptance-workflow.test.ts` | Fixed & Verified |
| `EX-002`, `EX-019` | Global Loading, Empty States, Toasts | Pages rendered empty tables before fetch completion, lacked mutation loading states, or showed blank charts | Added loading rows/skeletons, button loading indicators, `No data available` chart & table empty states across upgraded pages | Fixed & Verified |
| `EX-003`–`EX-007`, `EX-014` | Branches, Departments, Warehouses, Categories | Missing Edit/Activate/Deactivate/Safe Delete UI and `PATCH /departments/:id` omitted `code`, `branchId`, `managerUserId` | Added full CRUD + safe delete endpoints in `admin.routes.ts` and full management UIs (`branches`, `departments`, `warehouses`, `categories`) | Fixed & Verified |
| `EX-008`–`EX-011` | Staff Management | Incomplete staff creation/editing form; missing multi-branch/department/warehouse scope and approval limit controls | Added full Create/Edit modal, multi-select Authorized Branches, Authorized Departments, Assigned Warehouses, Approval Limit, Resend/Revoke Invitation, Activate/Deactivate/Safe Delete, and session revocation on role/scope change | Fixed & Verified |
| `EX-012` | Roles & Permissions | Generic `Full` / `Scoped` labels did not match operation-level permissions | Rewrote `admin/permissions/page.tsx` with accurate operation-level matrix (`View`, `Create`, `Edit`, `Delete`, `Archive`, `Submit`, `Approve`, `Reject`, `Post`, `Export`) matching backend `requireRoles` and scope guards | Fixed & Verified |
| `EX-013` | Approval Rules | Read-only UI and silent fallback in `approval.service.ts` when no active rule matched | Removed silent fallback (throws `422` `"No active approval rule is configured for this transaction. Please contact your ERP Administrator."`); added full Add/Edit/Activate/Deactivate/Delete UI + eligible approver & limit validation | Fixed & Verified |
| `EX-015`–`EX-018`, `EX-020` | Products, Variants, Images, Supplier Pricing | Product image upload UI missing, purchase price was required/misleadingly labeled, PO/PR forms defaulted unit price to `2000` | Relabeled `Reference Purchase Price` (optional, default `0`), wired Supabase Storage upload (`product-images` bucket via `/api/v1/documents/upload`), and updated PR/PO forms to auto-fill from reference price when `> 0` and accept negotiated supplier unit price | Fixed & Verified |
| `EX-021`–`EX-027` | Procurement, Inventory & Sales Workflows | Fractional quantity check missing on GRN for integer-only units (`PCS`) | Enforced `allowsFractionalQuantity` in `POST /api/v1/inventory/goods-receipts` (`422` on fractional `PCS`); verified full P2P & O2C with variants in `acceptance-workflow.test.ts` | Fixed & Verified |
| `EX-028`–`EX-036` | Vendors & Customers | Missing View/Edit/Archive/Restore/Safe Delete actions and incomplete form fields | Rewrote `procurement/vendors/page.tsx` and `sales/customers/page.tsx` with full View, Edit, Archive/Restore, Safe Delete, Payment Terms (`Immediate`..`Net 60`), Credit Limit, and Same-as-Billing support | Fixed & Verified |
| `EX-037`, `EX-038` | Tax Rates & Units of Measure | Read-only tables without Create/Edit/Activate/Deactivate/Delete UI | Upgraded `admin/tax-rates/page.tsx` and `admin/units/page.tsx` with full Create, Edit, Activate/Deactivate, and Delete (units) UI | Fixed & Verified |
| `EX-039` | Budget Management | Needed full Create/View/Utilization UI and branch/dept org checks | Added `PATCH /finance/budgets/:id` + branch/dept org validation and rewrote `management/budgets/page.tsx` with Create Budget & utilization table | Fixed & Verified |
| `EX-040`, `EX-041` | Role Dashboards & Charts | Empty charts rendered blank axes instead of `No data available` | Verified `GET /reports/dashboard` uses real DB queries only; added `No data available` empty chart states in `RoleDashboardView.tsx` | Fixed & Verified |
| `EX-042` | Chart of Accounts | Read-only table without custom account management or system protection badge | Added `PATCH/DELETE /finance/accounts/:id` (protecting system accounts) and rewrote `finance/accounts/page.tsx` with System/Custom badges and custom account CRUD | Fixed & Verified |
| `EX-043` | Manual Journal Entry | Missing Create Journal Entry UI and missing control-account guard on `POST /journals` | Added control/non-manual-posting rejection (`403`), `referenceNumber`, `POST /journals/:id/submit`, `DELETE /journals/:id` (draft), and full dynamic-line Create/Submit/Approve/Post/Reverse UI | Fixed & Verified |
| `EX-044` | General Ledger | Missing account/search filters, loading/empty states, and CSV export | Upgraded `finance/ledger/page.tsx` with account filter, search, loading/empty states, and CSV export | Fixed & Verified |
| `EX-045`–`EX-047`, `EX-052` | Vendor Invoices, 3-Way Match, Payments, Sales Invoices | Missing loading/empty states and payment method/date/summary details | Upgraded `vendor-payments/page.tsx`, `customer-payments/page.tsx`, `vendor-invoices/page.tsx`, `invoice-matching/page.tsx`, `sales-invoices/page.tsx`, `credit-notes/page.tsx` | Fixed & Verified |
| `EX-048` | Bank Reconciliation | Hardcoded sample rows (`ABC Suppliers`) in UI | Removed hardcoded sample rows; added `Download Sample CSV Template`, CSV upload preview, and empty/loading states | Fixed & Verified |
| `EX-049` | Financial Periods | Missing Create Period UI, date-order/overlap validation, and close confirmation | Added overlap/date validation & org-scoped close in `finance.routes.ts`; upgraded `finance/periods/page.tsx` with Create Period, UTC date display, and close confirmation | Fixed & Verified |
| `EX-050`, `EX-051` | Financial Reports | Missing Balance Sheet PDF export and zero-balance toggle | Added `?format=pdf` on `/reports/balance-sheet` and upgraded `reports/finance/page.tsx` with PDF export, zero-balance toggle, and `₹0.00` zero-data display | Fixed & Verified |

## Automated Verification Evidence (Isolated Test DB `localhost:5433/enterprisex_test`)

- **Database safety:** All destructive resets and automated tests ran strictly against isolated Docker PostgreSQL `localhost:5433/enterprisex_test`. Cloud Supabase (`EX-DEMO` and `Style Shirts` `ORG-0002`) was never reset or mutated.
- **Section 39 Acceptance Workflow (`backend/tests/acceptance-workflow.test.ts`):** Verifies fresh company registration/approval -> Branch/Warehouse/5 Departments -> 5 Staff with multi-dept Manager scope -> Variable Product (`SHIRT-BASE-M-WHI`) -> Inactive rule block (`422`) -> Rule activation -> Control account rejection (`403`) -> Opening Capital Journal (`₹2,00,000`) -> Budget (`₹1,00,000`) -> PR & PO (`100 PCS @ ₹400 + 5% GST = ₹42,000`) -> Fractional `PCS` GRN rejection (`422`) -> Valid GRN -> 3-Way Match (`PRICE_MISMATCH` vs `MATCHED`) -> Overpayment rejection (`422`) -> Vendor Payment (`₹42,000`) -> SO (`30 PCS @ ₹800 + 5% GST = ₹25,200`) -> Dispatch (`COGS ₹12,000`) -> Sales Invoice & Customer Payment (`₹25,200`) -> Final Bank `₹1,83,200`, Inventory `70 PCS / ₹28,000`, Revenue `₹24,000`, COGS `₹12,000`, Gross Profit `₹12,000`, balanced Trial Balance & Balance Sheet, and closed-period posting rejection (`400`).

## EX-053–EX-070 Implementation Status

| Issue IDs | Area | Implementation | Status |
| :--- | :--- | :--- | :--- |
| `EX-053` | Product editing & images | Full product/variant editing, safe identity protections, private product image upload/validation and image references | Implemented; manual Supabase upload/replace verification pending |
| `EX-054` | Sidebar organization | Role-based grouped navigation, active state, responsive/collapsible layout, search and logout placement | Implemented; manual role-by-role UI verification pending |
| `EX-055` | Approval details | Transaction detail view and action flow with backend authorization and approval history | Implemented; database-backed approval workflow verification pending |
| `EX-056` | Procurement dashboard | Procurement-focused requisition and purchase-order summaries | Implemented; database-backed metric verification pending |
| `EX-057`–`EX-060` | Purchase requisitions | Multiple stockable lines, cancellation, live estimates, labels and server-side validation | Implemented; database-backed and manual form verification pending |
| `EX-061` | Variant selection | Shared stockable SKU selector and variant identity persistence across procurement, sales, returns and inventory | Implemented; database-backed regression verification pending |
| `EX-062`–`EX-063` | Async loading states | Action-specific pending states and mutation feedback in the updated workflows | Implemented; manual application-wide interaction audit pending |
| `EX-064`–`EX-069` | Purchase orders | Multiple lines, totals/tax, terms/reference, cancel action, linked requisition visibility and variant preservation | Implemented; database-backed workflow verification pending |
| `EX-070` | PO email | Confirmed send/resend flow with queued outbox delivery, idempotency metadata and delivery history | Implemented; provider delivery was not tested and no vendor email was sent |

### Current Verification (EX-053–EX-070)

- `npm run typecheck` — passed.
- `npm run build` — passed for shared, backend and frontend.
- Backend unit tests — passed (10 tests, including outbox retry/claim and ambiguous email outcome coverage).
- `npm run test:frontend` — passed (3 tests).
- `npm run prisma:generate --workspace=backend` and Prisma schema validation — passed.
- `npm audit` — passed (0 vulnerabilities).
- Isolated PostgreSQL integration tests — passed (6 tests) against a fresh local test database after applying all six Prisma migrations.
- Production `prisma migrate deploy` — applied the three pending additive migrations; follow-up migration status reported the schema up to date. The application schema was backed up and restored locally for validation, and the production preservation checks remained unchanged.
- Manual testing, the demonstration video and real provider email delivery remain pending; no vendor email was sent. Production data was not reset or seeded.
