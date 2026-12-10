'use client';

import React from 'react';
import { ORG_ASSIGNABLE_ROLES, ROLE_DISPLAY_NAMES, UserRole } from '@enterprisex/shared';
import { AppShell } from '@/components/AppShell';

const MATRIX_ROWS: Array<{
  module: string;
  scope: string;
  permissions: Record<Exclude<UserRole, 'PLATFORM_SUPER_ADMIN'>, string>;
}> = [
  {
    module: 'Organization, Branches, Depts, Warehouses',
    scope: 'Tenant Organization',
    permissions: {
      ERP_ADMIN: 'View, Create, Edit, Archive, Delete',
      DEPARTMENT_MANAGER: 'View (Assigned Scope)',
      PROCUREMENT_OFFICER: 'View',
      WAREHOUSE_OPERATOR: 'View (Assigned Warehouses)',
      SALES_USER: 'View',
      FINANCE_OFFICER: 'View',
    },
  },
  {
    module: 'Staff & Approval Rules',
    scope: 'Tenant Organization',
    permissions: {
      ERP_ADMIN: 'View, Create, Edit, Activate/Deactivate, Delete',
      DEPARTMENT_MANAGER: 'None',
      PROCUREMENT_OFFICER: 'None',
      WAREHOUSE_OPERATOR: 'None',
      SALES_USER: 'None',
      FINANCE_OFFICER: 'None',
    },
  },
  {
    module: 'Products, Categories, Units, Tax Rates',
    scope: 'Tenant Catalog',
    permissions: {
      ERP_ADMIN: 'View, Create, Edit, Archive, Delete',
      DEPARTMENT_MANAGER: 'View',
      PROCUREMENT_OFFICER: 'View',
      WAREHOUSE_OPERATOR: 'View',
      SALES_USER: 'View (Selling Price Only)',
      FINANCE_OFFICER: 'View',
    },
  },
  {
    module: 'Vendors & Procurement (PR, PO, Returns)',
    scope: 'Branch / Department',
    permissions: {
      ERP_ADMIN: 'View, Create, Edit, Submit',
      DEPARTMENT_MANAGER: 'View, Approve, Reject',
      PROCUREMENT_OFFICER: 'View, Create, Edit, Submit, Export',
      WAREHOUSE_OPERATOR: 'View (Incoming POs)',
      SALES_USER: 'None',
      FINANCE_OFFICER: 'View (POs for 3-Way Match)',
    },
  },
  {
    module: 'Inventory (GRN, Stock, Transfers, Adjustments, Shipments)',
    scope: 'Assigned Warehouses',
    permissions: {
      ERP_ADMIN: 'View, Create, Post, Export',
      DEPARTMENT_MANAGER: 'View, Approve/Reject Adjustments',
      PROCUREMENT_OFFICER: 'View (Goods Receipts)',
      WAREHOUSE_OPERATOR: 'View, Create, Post, Dispatch',
      SALES_USER: 'View (Available Stock & Shipments)',
      FINANCE_OFFICER: 'View (Stock Valuation)',
    },
  },
  {
    module: 'Customers & Sales (Quotations, SO, Returns)',
    scope: 'Branch / Department',
    permissions: {
      ERP_ADMIN: 'View, Create, Edit, Submit',
      DEPARTMENT_MANAGER: 'View, Approve, Reject',
      PROCUREMENT_OFFICER: 'None',
      WAREHOUSE_OPERATOR: 'View (Fulfillment)',
      SALES_USER: 'View, Create, Edit, Submit, Export',
      FINANCE_OFFICER: 'View (SOs for Invoicing)',
    },
  },
  {
    module: 'Finance (COA, Journals, GL, Invoices, Payments, Credit Notes, Reconciliation, Periods)',
    scope: 'Tenant Accounting',
    permissions: {
      ERP_ADMIN: 'View, Create, Post (Subject to Maker-Checker)',
      DEPARTMENT_MANAGER: 'View, Approve/Reject Journals & Vendor Payments',
      PROCUREMENT_OFFICER: 'View (Vendor Invoices)',
      WAREHOUSE_OPERATOR: 'None',
      SALES_USER: 'View (Sales Invoices & Payments)',
      FINANCE_OFFICER: 'View, Create, Edit Draft, Submit, Post, Reverse, Export',
    },
  },
  {
    module: 'Approvals Inbox & Department Budgets',
    scope: 'Assigned Department & Approval Limit',
    permissions: {
      ERP_ADMIN: 'View, Create Budgets, Approve (Non-Self)',
      DEPARTMENT_MANAGER: 'View, Create Budgets, Approve, Reject (Within Limit)',
      PROCUREMENT_OFFICER: 'View Own Submissions',
      WAREHOUSE_OPERATOR: 'View Own Submissions',
      SALES_USER: 'View Own Submissions',
      FINANCE_OFFICER: 'View, Create Budgets',
    },
  },
  {
    module: 'Reports, Audit Trail & AI Assistant',
    scope: 'Role-Authorized Data Only',
    permissions: {
      ERP_ADMIN: 'View, Export, Audit Trail, AI Management',
      DEPARTMENT_MANAGER: 'View Executive Reports, AI Assistant',
      PROCUREMENT_OFFICER: 'View Procurement Reports, AI Assistant',
      WAREHOUSE_OPERATOR: 'View Inventory Reports, AI Assistant',
      SALES_USER: 'View Sales Reports, AI Assistant',
      FINANCE_OFFICER: 'View Financial Reports, Export, AI Assistant',
    },
  },
];

export default function PermissionsPage() {
  return (
    <AppShell title="Roles & Permissions">
      <div className="ex-card p-6 space-y-4 overflow-x-auto">
        <div>
          <h2 className="font-display text-2xl font-bold text-[#202C36]">Roles & Permissions Matrix</h2>
          <p className="text-xs text-[#64748B] mt-1">
            Enforced server-side across all API endpoints. Self-approval, cross-tenant access, and direct control-account posting are strictly blocked for all roles. Platform Super Administrator permissions remain isolated at the platform layer.
          </p>
        </div>
        <table className="w-full text-xs border-collapse">
          <thead className="bg-[#EFEADF] text-left">
            <tr>
              <th className="p-2.5 border border-[#E4E0D6]">Module / Capability</th>
              <th className="p-2.5 border border-[#E4E0D6]">Resource Scope</th>
              {ORG_ASSIGNABLE_ROLES.map((r) => (
                <th key={r} className="p-2.5 border border-[#E4E0D6]">{ROLE_DISPLAY_NAMES[r]}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {MATRIX_ROWS.map((row) => (
              <tr key={row.module} className="hover:bg-[#F7F4EB]">
                <td className="p-2.5 border border-[#E4E0D6] font-semibold text-[#24465F]">{row.module}</td>
                <td className="p-2.5 border border-[#E4E0D6] text-[#64748B]">{row.scope}</td>
                {ORG_ASSIGNABLE_ROLES.map((r) => {
                  const val = row.permissions[r];
                  return (
                    <td
                      key={r}
                      className={`p-2.5 border border-[#E4E0D6] ${
                        val === 'None' ? 'text-[#94A3B8]' : 'text-[#202C36]'
                      }`}
                    >
                      {val}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </AppShell>
  );
}
