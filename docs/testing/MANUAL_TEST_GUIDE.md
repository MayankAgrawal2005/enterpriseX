# EnterpriseX — Manual Testing Guide

This guide matches the exact UI labels, sidebar routes, demo accounts, and seeded master data in EnterpriseX.

## Seeded Baseline (Clean State)
- **Organization:** EnterpriseX Demo Company (`EX-DEMO`), Indore, Madhya Pradesh, INR
- **Main Warehouse (`WH-001`):** Office Chair (10 @ ₹2,000), Office Table (5 @ ₹4,000), USB Keyboard (20 @ ₹500), Wireless Mouse (20 @ ₹400), A4 Notebook (50 @ ₹50) = **₹60,500**
- **Opening Bank Balance:** **₹5,00,000**
- **Procurement Annual Budget:** **₹10,00,000**

---

## TEST 01 — Admin Login and Staff Management
1. Sign in at `/login` with `admin@enterprisex.com` / `12345678`.
2. Sidebar: **Staff Management** (`/admin/staff`) → Click **Add Staff**.
3. Fill: Full Name `Anil Kumar`, Email `anil@example.com`, Employee Code `EMP-0007`, Role `Procurement Officer`, Branch `Head Office, Indore`, Department `Procurement`.
4. Submit. Verify `Anil Kumar` appears immediately. Retry same email → verify duplicate email error. Deactivate → verify login is blocked.

## TEST 02 — Product CRUD
1. As Admin, open **Products** (`/inventory/products`) → Click **Add Product**.
2. Fill: Name `File Folder`, SKU `PRD-006`, Category `Stationery`, Unit `Pieces (PCS)`, Purchase Price `30`, Selling Price `50`, Tax `GST 18%`, Reorder Level `10`.
3. Verify creation, edit selling price to `60`, Archive, Restore, and Delete (allowed because no dependent transactions exist).

## TEST 03 — Complete Purchase-to-Pay
1. **Create PR:** Login as `procurement@enterprisex.com` → **Purchase Requisitions** → **Create Purchase Requisition** → Head Office, Procurement, Purpose `Replenish office furniture stock`, `Office Chair`, Qty `10`, Price `2000` → **Submit for Approval** (`PENDING_APPROVAL`).
2. **Approve PR:** Login as `manager@enterprisex.com` → **Pending Approvals** (`/approvals`) → **Approve** (`APPROVED`).
3. **Create & Submit PO:** Login as `procurement@enterprisex.com` → **Purchase Requisitions** → **Convert to PO** → Vendor `ABC Suppliers`, Warehouse `Main Warehouse, Indore`, `Office Chair`, Qty `10`, Price `2000` (Taxable ₹20,000, CGST ₹1,800, SGST ₹1,800, Grand Total ₹23,600) → **Submit for Approval**.
4. **Approve & Issue PO:** Manager approves → Procurement Officer opens **Purchase Orders** → Click **Issue Purchase Order** (`ISSUED`). Download PDF.
5. **Receive Goods:** Login as `warehouse@enterprisex.com` → **Incoming Purchase Orders** (`/inventory/incoming`) → **Receive Goods** → Delivery Note `DN-1001`, Received `10`, Accepted `10`, Rejected `0` → **Post Goods Receipt**.
   - Expected: Office Chair On-Hand `20`, Available `20`, Avg Cost `₹2,000`, GRN `POSTED`, PO `RECEIVED`. Journal: Debit Inventory ₹20,000 / Credit GRNI ₹20,000.
6. **Vendor Invoice & 3-Way Match:** Login as `finance@enterprisex.com` → **Vendor Invoices** (`/finance/vendor-invoices`) → **Create Vendor Invoice** → `ABC-INV-001`, linked PO & GRN → **Run Matching** (`MATCHED`) → **Post Matched Invoice**.
   - Expected Journal: Debit GRNI ₹20,000, Debit Input CGST ₹1,800, Debit Input SGST ₹1,800 / Credit Accounts Payable ₹23,600.
7. **Vendor Payment:** **Vendor Payments** (`/finance/vendor-payments`) → **Record Vendor Payment** → `ABC-INV-001`, Bank, ₹23,600, Ref `VENDOR-PAY-001` → **Submit for Approval** → Manager approves → Finance clicks **Post Payment**.
   - Expected: Invoice `PAID`, Bank Balance `₹4,76,400`, GRNI `₹0`.

## TEST 04 — Complete Order-to-Cash
1. **Sales Order:** Login as `sales@enterprisex.com` → **Sales Orders** → **Create Sales Order** → `Sharma Enterprises`, `Main Warehouse, Indore`, `Office Chair`, Qty `5`, Price `3000` (Grand Total ₹17,700) → **Submit for Approval**.
2. **Approve & Confirm:** Manager approves → Sales User clicks **Confirm Order** (`CONFIRMED`, On-Hand `20`, Reserved `5`, Available `15`).
3. **Fulfill & Dispatch:** Login as `warehouse@enterprisex.com` → **Sales Fulfillment** → **Complete Picking** → **Pack Items** → **Create Shipment** → Go to **Shipments** → **Dispatch Shipment** (On-Hand `15`, Reserved `0`, COGS ₹10,000) → **Mark Delivered**.
4. **Sales Invoice & Payment:** Login as `finance@enterprisex.com` → **Sales Invoices** → **Generate Sales Invoice** (₹17,700) → **Customer Payments** → **Record Payment** (`CUSTOMER-PAY-001`, ₹17,700).
5. **Final Verification:** Open **Financial Reports** (`/reports/finance`):
   - Bank Balance: `₹4,94,100`
   - Sales Revenue: `₹15,000`, COGS: `₹10,000`, Gross Profit: `₹5,000`
   - Trial Balance & Balance Sheet: **Balanced**.

## TEST 05–12
- **TEST 05 (Partial PO Receipt):** Receive 4 of 10 USB Keyboards (`PARTIALLY_RECEIVED`), then 6 (`RECEIVED`).
- **TEST 06 (Partial Customer Payment):** Pay partial amount (`PARTIALLY_PAID`), verify overpayment is rejected.
- **TEST 07 (Stock Transfer):** Transfer 3 USB Keyboards from WH-001 to WH-002; dispatch and receive.
- **TEST 08 (Approved Stock Adjustment):** Decrease 2 A4 Notebooks (`Damaged`) → Manager approves → Warehouse posts.
- **TEST 09 (Razorpay Test):** Create Payment Link on Sales Invoice → Open `/pay/[token]`.
- **TEST 10 (AI Replenishment Agent):** Open `/assistant` → Click **Analyze Low Stock & Prepare Purchase Requisition** → **Approve Draft Creation**.
- **TEST 11 (Permissions):** Verify Sales User cannot post journals, Warehouse cannot record vendor payments, creators cannot self-approve.
- **TEST 12 (Downloads):** Download PO PDF, GRN PDF, SO PDF, Delivery Note PDF, Payment Voucher PDF, Sales Invoice PDF, Trial Balance CSV, P&L PDF, Stock Ledger CSV.
