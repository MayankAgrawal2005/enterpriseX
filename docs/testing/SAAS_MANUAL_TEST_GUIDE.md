# EnterpriseX — Multi-Tenant SaaS Manual Testing Guide

## 1. Accounts & URLs

- **Landing Page:** `http://localhost:3000`
- **Public Registration:** `http://localhost:3000/register-company`
- **Sign In:** `http://localhost:3000/login`
- **Platform Super Admin:** `superadmin@enterprisex.com` / `12345678` (redirects to `/platform/dashboard`)
- **Demo Organization Accounts (Password: `12345678`):**
  - `admin@enterprisex.com` (ERP Administrator)
  - `procurement@enterprisex.com` (Procurement Officer)
  - `warehouse@enterprisex.com` (Warehouse Operator)
  - `sales@enterprisex.com` (Sales User)
  - `finance@enterprisex.com` (Finance Officer)
  - `manager@enterprisex.com` (Department Manager)

---

## 2. End-to-End New Company Workflow (`Style Shirts`)

> Note: `Style Shirts` is intentionally **not** pre-seeded in Supabase so you can test the entire onboarding journey from scratch.

### Step 1: Register Company (`/register-company`)
1. Open `http://localhost:3000` and click **Register Company**.
2. Fill **Section A — Company Information**:
   - **Company Name:** `Style Shirts`
   - **Industry:** `Clothing & Apparel`
   - **Company Email:** `info@styleshirts.example.com` (or your own controlled test email)
   - **Company Phone Number:** `9876543210`
3. Fill **Section B — Company Address** (e.g., `12 MG Road`, `Bengaluru`, `Karnataka`, `560001`, `India`).
4. Fill **Section C — Company Administrator Information**:
   - **Full Name:** `Aarav Mehta`
   - **Email Address:** `<your-test-email>`
   - **Phone Number:** `9876543211`
5. In **Section D — Business Configuration**, select **Free Demo** (`FREE-DEMO`).
6. Accept Terms and Privacy Policy in **Section E** and click **Register Company**.
7. Verify the reference number (`REG-XXXX`) is displayed.

### Step 2: Platform Super Admin Approval (`/platform/registrations`)
1. Sign in as `superadmin@enterprisex.com` / `12345678`.
2. Navigate to **Registration Requests** (`/platform/registrations`).
3. Click **Approve** on `Style Shirts` and confirm.
4. Verify `Style Shirts` appears under **Companies** (`/platform/companies`) with `ORG-XXXX` and `PENDING_ACTIVATION` status.

### Step 3: Activate Company ERP Administrator (`/activate-account`)
1. Open the activation link from Brevo email (or resend from `/platform/companies` if needed).
2. Confirm **Company Name** (`Style Shirts`), **Full Name**, and **Email Address** are shown read-only.
3. Set a new password and click **Activate Account**.
4. Sign in at `/login` using the new ERP Administrator credentials.
5. Verify `/dashboard` displays the **Organization Setup Checklist** with real completion progress.

### Step 4: Configure Organization & Master Data
1. Create a Branch (`/admin/branches`), Department (`/admin/departments`), and Warehouse (`/admin/warehouses`).
2. Invite Staff (`/admin/staff`): Department Manager, Procurement Officer, Warehouse Operator, Sales User, and Finance Officer (`EMP-0002`+ auto-generated).
3. Configure Approval Rules (`/admin/approval-rules`) with the Department Manager role.
4. Create Product Category `Men's Clothing` (`/admin/categories`).
5. Create a **Variable Product** (`/inventory/products`):
   - **Product Name:** `Formal Shirt`
   - **Base SKU:** `SHIRT`
   - **Product Type:** `Variable Product`
   - **Attributes:** `Size` (`M, L`), `Colour` (`White, Blue`)
   - Click **Generate Variants** and ensure `SHIRT-WHT-M` is configured with Purchase Price `₹800` and Selling Price `₹1,499`.
6. Create Vendor, Customer, Department Budget, and Opening Bank Balance Journal as needed.

### Step 5: Variant Purchase-to-Pay & Order-to-Cash
1. As Procurement Officer, create a Purchase Order for `Formal Shirt` -> select variant `SHIRT-WHT-M` (`/procurement/purchase-orders/new`), submit, approve as Department Manager, and issue.
2. Receive goods as Warehouse Operator (`/inventory/goods-receipts`) and verify stock balance increases specifically for `SHIRT-WHT-M`.
3. Create Sales Order as Sales User (`/sales/orders/new`) for `SHIRT-WHT-M`, approve, confirm (atomic variant reservation), pick/pack/dispatch, and invoice/collect payment.
