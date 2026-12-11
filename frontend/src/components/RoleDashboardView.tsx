'use client';

import React from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatINR, UserRole } from '@enterprisex/shared';
import { apiFetch, QUERY_KEYS } from '@/lib/api';
import { StatusPill } from './StatusPill';

interface DashboardData {
  role: UserRole;
  kpis: {
    staffCount: number;
    activeVendors: number;
    activeCustomers: number;
    totalProducts: number;
    pendingApprovals: number;
    activeWarehouses: number;
    totalInventoryValuePaise: number;
    totalOnHand: number;
    totalReserved: number;
    availableStock: number;
    lowStockCount: number;
    cashAndBankPaise: number;
    arPaise: number;
    apPaise: number;
    salesRevenuePaise: number;
    cogsPaise: number;
    grossProfitPaise: number;
    monthlyProcurementPaise: number;
    monthlySalesPaise: number;
    outstandingPayablesPaise: number;
    outstandingReceivablesPaise: number;
    pendingInvoiceMatching: number;
    totalBudgetPaise: number;
    committedBudgetPaise: number;
    actualBudgetPaise: number;
    availableBudgetPaise: number;
  };
  charts: {
    poByStatus: Array<{ status: string; count: number }>;
    soByStatus: Array<{ status: string; count: number }>;
    inventoryByWarehouse: Array<{ warehouse: string; valuePaise: number }>;
  };
  recentPurchaseOrders: Array<{
    id: string;
    poNumber: string;
    status: string;
    grandTotalPaise: number;
    vendor: { name: string };
  }>;
  recentSalesOrders: Array<{
    id: string;
    orderNumber: string;
    status: string;
    grandTotalPaise: number;
    customer: { name: string };
  }>;
  recentPurchaseRequisitions: Array<{
    id: string;
    requisitionNumber: string;
    requestDate: string;
    estimatedTotalPaise: number;
    status: string;
    priority: string;
  }>;
  recentAudit: Array<{
    id: string;
    action: string;
    module: string;
    entityReference: string | null;
    createdAt: string;
  }>;
}

function KpiCard({ label, value, href }: { label: string; value: string | number; href: string }) {
  return (
    <Link href={href} className="ex-card p-4 hover:shadow-md transition-shadow block">
      <div className="text-xs font-medium text-[#64748B]">{label}</div>
      <div className="text-2xl font-bold text-[#202C36] mt-1">{value}</div>
    </Link>
  );
}

export function RoleDashboardView({ forcedScope }: { forcedScope?: 'PROCUREMENT' | 'INVENTORY' | 'SALES' | 'FINANCE' }) {
  const { data, isLoading } = useQuery({
    queryKey: QUERY_KEYS.dashboard,
    queryFn: () => apiFetch<DashboardData>('/reports/dashboard'),
    refetchInterval: 30_000,
  });

  if (isLoading || !data) {
    return (
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {Array.from({ length: 8 }).map((_, i) => (
          <div key={i} className="ex-card p-4 h-24 animate-pulse bg-[#EFEADF]/60" />
        ))}
      </div>
    );
  }

  const k = data.kpis;
  const effectiveView = forcedScope || data.role;
  const isProcurementView = effectiveView === 'PROCUREMENT' || effectiveView === 'PROCUREMENT_OFFICER';

  const kpiCards = (() => {
    if (effectiveView === 'PROCUREMENT' || effectiveView === 'PROCUREMENT_OFFICER') {
      return [
        { label: 'Active Vendors', value: k.activeVendors, href: '/procurement/vendors' },
        { label: 'Monthly Purchase Value', value: formatINR(k.monthlyProcurementPaise), href: '/procurement/purchase-orders' },
        { label: 'Pending Approvals', value: k.pendingApprovals, href: '/approvals' },
        { label: 'Outstanding Payables', value: formatINR(k.outstandingPayablesPaise), href: '/finance/vendor-invoices' },
        { label: 'Inventory Value', value: formatINR(k.totalInventoryValuePaise), href: '/inventory/stock' },
      ];
    }
    if (effectiveView === 'INVENTORY' || effectiveView === 'WAREHOUSE_OPERATOR') {
      return [
        { label: 'Total SKUs', value: k.totalProducts, href: '/inventory/products' },
        { label: 'Available Stock', value: k.availableStock, href: '/inventory/stock' },
        { label: 'Reserved Stock', value: k.totalReserved, href: '/inventory/stock' },
        { label: 'Low Stock Products', value: k.lowStockCount, href: '/inventory/stock' },
        { label: 'Total Inventory Value', value: formatINR(k.totalInventoryValuePaise), href: '/inventory/stock' },
      ];
    }
    if (effectiveView === 'SALES' || effectiveView === 'SALES_USER') {
      return [
        { label: 'Active Customers', value: k.activeCustomers, href: '/sales/customers' },
        { label: 'Monthly Sales Orders', value: formatINR(k.monthlySalesPaise), href: '/sales/orders' },
        { label: 'Sales Revenue', value: formatINR(k.salesRevenuePaise), href: '/finance/sales-invoices' },
        { label: 'Outstanding Receivables', value: formatINR(k.outstandingReceivablesPaise), href: '/finance/customer-payments' },
      ];
    }
    if (effectiveView === 'FINANCE' || effectiveView === 'FINANCE_OFFICER') {
      return [
        { label: 'Cash & Bank Balance', value: formatINR(k.cashAndBankPaise), href: '/finance/ledger' },
        { label: 'Accounts Receivable', value: formatINR(k.arPaise), href: '/finance/sales-invoices' },
        { label: 'Accounts Payable', value: formatINR(k.apPaise), href: '/finance/vendor-invoices' },
        { label: 'Sales Revenue', value: formatINR(k.salesRevenuePaise), href: '/reports/finance' },
        { label: 'Gross Profit', value: formatINR(k.grossProfitPaise), href: '/reports/finance' },
        { label: 'Pending Invoice Matching', value: k.pendingInvoiceMatching, href: '/finance/invoice-matching' },
      ];
    }
    if (effectiveView === 'DEPARTMENT_MANAGER') {
      return [
        { label: 'Pending Approvals', value: k.pendingApprovals, href: '/approvals' },
        { label: 'Allocated Budget', value: formatINR(k.totalBudgetPaise), href: '/management/budgets' },
        { label: 'Committed Budget', value: formatINR(k.committedBudgetPaise), href: '/management/budgets' },
        { label: 'Available Budget', value: formatINR(k.availableBudgetPaise), href: '/management/budgets' },
      ];
    }
    return [
      { label: 'Total Staff', value: k.staffCount, href: '/admin/staff' },
      { label: 'Active Vendors', value: k.activeVendors, href: '/procurement/vendors' },
      { label: 'Active Customers', value: k.activeCustomers, href: '/sales/customers' },
      { label: 'Total Products', value: k.totalProducts, href: '/inventory/products' },
      { label: 'Pending Approvals', value: k.pendingApprovals, href: '/approvals' },
      { label: 'Active Warehouses', value: k.activeWarehouses, href: '/admin/warehouses' },
      { label: 'Monthly Revenue', value: formatINR(k.salesRevenuePaise), href: '/reports/finance' },
      { label: 'Inventory Value', value: formatINR(k.totalInventoryValuePaise), href: '/inventory/stock' },
    ];
  })();

  const warehouseChartData = data.charts.inventoryByWarehouse.map((w) => ({
    warehouse: w.warehouse,
    valueINR: Math.round(w.valuePaise / 100),
  }));

  return (
    <div className="space-y-6">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((c) => (
          <KpiCard key={c.label} label={c.label} value={c.value} href={c.href} />
        ))}
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="ex-card p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#202C36]">Inventory Value by Warehouse (INR)</h3>
          <div className="h-64">
            {warehouseChartData.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-[#64748B]">No data available</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={warehouseChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E0D6" />
                  <XAxis dataKey="warehouse" tick={{ fontSize: 11 }} />
                  <YAxis tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="valueINR" fill="#24465F" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        <div className="ex-card p-5 space-y-3">
          <h3 className="text-sm font-semibold text-[#202C36]">Purchase Orders by Status</h3>
          <div className="h-64">
            {data.charts.poByStatus.length === 0 ? (
              <div className="h-full flex items-center justify-center text-sm text-[#64748B]">No data available</div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.charts.poByStatus}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#E4E0D6" />
                  <XAxis dataKey="status" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" fill="#287D64" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <div className="ex-card p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold">Recent Purchase Orders</h3>
            <Link href="/procurement/purchase-orders" className="text-xs text-[#24465F] hover:underline">View all</Link>
          </div>
          {data.recentPurchaseOrders.length === 0 ? (
            <p className="text-xs text-[#64748B] py-4">No purchase orders created yet.</p>
          ) : (
            <div className="divide-y divide-[#E4E0D6]">
              {data.recentPurchaseOrders.map((po) => (
                <div key={po.id} className="py-2.5 flex items-center justify-between text-xs">
                  <div>
                    <Link href={`/procurement/purchase-orders/${po.id}`} className="font-semibold text-[#24465F] hover:underline">
                      {po.poNumber}
                    </Link>
                    <div className="text-[#64748B]">{po.vendor.name}</div>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-medium">{formatINR(po.grandTotalPaise)}</span>
                    <StatusPill status={po.status} />
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {isProcurementView ? (
          <div className="ex-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Recent Purchase Requisitions</h3>
              <Link href="/procurement/requisitions" className="text-xs text-[#24465F] hover:underline">View all</Link>
            </div>
            {data.recentPurchaseRequisitions.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4">No purchase requisitions created yet.</p>
            ) : (
              <div className="divide-y divide-[#E4E0D6]">
                {data.recentPurchaseRequisitions.map((requisition) => (
                  <div key={requisition.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <Link href={`/procurement/requisitions?requisitionId=${requisition.id}`} className="font-semibold text-[#24465F] hover:underline">
                        {requisition.requisitionNumber}
                      </Link>
                      <div className="text-[#64748B]">
                        Requested {new Date(requisition.requestDate).toLocaleDateString('en-IN', { timeZone: 'Asia/Kolkata' })}
                        {' · '}Priority: {requisition.priority}
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-medium">{formatINR(requisition.estimatedTotalPaise)}</span>
                      <StatusPill status={requisition.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="ex-card p-5 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold">Recent Sales Orders</h3>
              <Link href="/sales/orders" className="text-xs text-[#24465F] hover:underline">View all</Link>
            </div>
            {data.recentSalesOrders.length === 0 ? (
              <p className="text-xs text-[#64748B] py-4">No sales orders created yet.</p>
            ) : (
              <div className="divide-y divide-[#E4E0D6]">
                {data.recentSalesOrders.map((so) => (
                  <div key={so.id} className="py-2.5 flex items-center justify-between text-xs">
                    <div>
                      <Link href={`/sales/orders/${so.id}`} className="font-semibold text-[#24465F] hover:underline">
                        {so.orderNumber}
                      </Link>
                      <div className="text-[#64748B]">{so.customer.name}</div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-medium">{formatINR(so.grandTotalPaise)}</span>
                      <StatusPill status={so.status} />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
