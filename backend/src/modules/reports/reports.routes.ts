import { Router } from 'express';
import { AccountType, JournalStatus, RecordStatus, UserRole } from '@prisma/client';
import { formatINR } from '@enterprisex/shared';
import { prisma } from '../../config/prisma';
import { authenticate } from '../../middleware/auth';
import { sendSuccess } from '../../utils/errors';
import { generateErpPdfBuffer } from '../../utils/pdf';

export const reportsRouter = Router();
reportsRouter.use(authenticate);

function getCurrentBusinessMonthRange(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === 'year')?.value);
  const month = Number(parts.find((part) => part.type === 'month')?.value);
  const offsetMs = 330 * 60 * 1000;
  return {
    start: new Date(Date.UTC(year, month - 1, 1) - offsetMs),
    end: new Date(Date.UTC(year, month, 1) - offsetMs),
  };
}

function csvSafeCell(val: string | number): string {
  const s = String(val ?? '');
  const escaped = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return `"${escaped.replace(/"/g, '""')}"`;
}

// ============================================================================
// ROLE-BASED DASHBOARD SUMMARY
// ============================================================================
reportsRouter.get('/dashboard', async (req, res, next) => {
  try {
    const orgId = req.auth!.organizationId;
    const role = req.auth!.role;

    const [
      staffCount,
      activeVendors,
      activeCustomers,
      totalProducts,
      pendingApprovals,
      activeWarehouses,
      inventoryBalances,
      purchaseOrders,
      salesOrders,
      vendorInvoices,
      salesInvoices,
      budgets,
      journalLines,
      recentAudit,
      recentPurchaseRequisitions,
    ] = await Promise.all([
      prisma.user.count({ where: { organizationId: orgId, accountStatus: 'ACTIVE' } }),
      prisma.vendor.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.customer.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.product.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.approvalRequest.count({ where: { organizationId: orgId, status: 'PENDING' } }),
      prisma.warehouse.count({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.inventoryBalance.findMany({
        where: { organizationId: orgId },
        include: {
          product: { select: { sku: true, name: true, reorderLevel: true } },
          variant: { select: { sku: true, variantName: true, reorderLevel: true } },
          warehouse: { select: { name: true } },
        },
      }),
      prisma.purchaseOrder.findMany({
        where: { organizationId: orgId },
        select: { id: true, poNumber: true, status: true, grandTotalPaise: true, orderDate: true, vendor: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.salesOrder.findMany({
        where: { organizationId: orgId },
        select: { id: true, orderNumber: true, status: true, grandTotalPaise: true, orderDate: true, customer: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.vendorInvoice.findMany({
        where: { organizationId: orgId },
        select: { status: true, matchingStatus: true, outstandingPaise: true, grandTotalPaise: true },
      }),
      prisma.salesInvoice.findMany({
        where: { organizationId: orgId },
        select: { status: true, outstandingPaise: true, grandTotalPaise: true },
      }),
      prisma.departmentBudget.findMany({ where: { organizationId: orgId, status: RecordStatus.ACTIVE } }),
      prisma.journalLine.findMany({
        where: { journalEntry: { organizationId: orgId, status: JournalStatus.POSTED } },
        include: { account: { select: { code: true, name: true, accountType: true } } },
      }),
      prisma.auditEvent.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.purchaseRequisition.findMany({
        where: { organizationId: orgId },
        select: {
          id: true,
          requisitionNumber: true,
          requestDate: true,
          estimatedTotalPaise: true,
          status: true,
          priority: true,
        },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    const totalInventoryValuePaise = inventoryBalances.reduce((s, b) => s + b.carryingValuePaise, 0);
    const totalOnHand = inventoryBalances.reduce((s, b) => s + Number(b.onHandQuantity), 0);
    const totalReserved = inventoryBalances.reduce((s, b) => s + Number(b.reservedQuantity), 0);
    const lowStockCount = inventoryBalances.filter(
      (b) => Number(b.onHandQuantity) - Number(b.reservedQuantity) <= Number(b.variant?.reorderLevel ?? b.product.reorderLevel)
    ).length;

    const getAccountBalance = (code: string) => {
      const lines = journalLines.filter((l) => l.account.code === code);
      const deb = lines.reduce((s, l) => s + l.debitPaise, 0);
      const cred = lines.reduce((s, l) => s + l.creditPaise, 0);
      const type = lines[0]?.account.accountType;
      return type === AccountType.LIABILITY || type === AccountType.EQUITY || type === AccountType.REVENUE
        ? cred - deb
        : deb - cred;
    };

    const cashAndBankPaise = getAccountBalance('1000') + getAccountBalance('1010');
    const arPaise = getAccountBalance('1100');
    const apPaise = getAccountBalance('2000');
    const salesRevenuePaise = getAccountBalance('4000');
    const cogsPaise = getAccountBalance('5000');
    const grossProfitPaise = salesRevenuePaise - cogsPaise;

    const totalBudgetPaise = budgets.reduce((s, b) => s + b.allocatedPaise, 0);
    const committedBudgetPaise = budgets.reduce((s, b) => s + b.committedPaise, 0);
    const actualBudgetPaise = budgets.reduce((s, b) => s + b.actualPaise, 0);
    const businessMonth = getCurrentBusinessMonthRange(new Date());
    const monthlyProcurementPaise = purchaseOrders
      .filter((order) =>
        order.orderDate >= businessMonth.start &&
        order.orderDate < businessMonth.end &&
        ['APPROVED', 'ISSUED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED'].includes(order.status)
      )
      .reduce((sum, order) => sum + order.grandTotalPaise, 0);
    const monthlySalesPaise = salesOrders
      .filter((order) =>
        order.orderDate >= businessMonth.start &&
        order.orderDate < businessMonth.end &&
        !['DRAFT', 'PENDING_APPROVAL', 'REJECTED', 'CANCELLED'].includes(order.status)
      )
      .reduce((sum, order) => sum + order.grandTotalPaise, 0);

    return sendSuccess(res, {
      role,
      kpis: {
        staffCount,
        activeVendors,
        activeCustomers,
        totalProducts,
        pendingApprovals,
        activeWarehouses,
        totalInventoryValuePaise,
        totalOnHand,
        totalReserved,
        availableStock: totalOnHand - totalReserved,
        lowStockCount,
        cashAndBankPaise,
        arPaise,
        apPaise,
        salesRevenuePaise,
        cogsPaise,
        grossProfitPaise,
        monthlyProcurementPaise,
        monthlySalesPaise,
        outstandingPayablesPaise: vendorInvoices.reduce((s, v) => s + v.outstandingPaise, 0),
        outstandingReceivablesPaise: salesInvoices.reduce((s, v) => s + v.outstandingPaise, 0),
        pendingInvoiceMatching: vendorInvoices.filter((v) => v.matchingStatus !== 'MATCHED').length,
        totalBudgetPaise,
        committedBudgetPaise,
        actualBudgetPaise,
        availableBudgetPaise: totalBudgetPaise - actualBudgetPaise - committedBudgetPaise,
      },
      charts: {
        poByStatus: Object.entries(
          purchaseOrders.reduce<Record<string, number>>((acc, p) => {
            acc[p.status] = (acc[p.status] || 0) + 1;
            return acc;
          }, {})
        ).map(([status, count]) => ({ status, count })),
        soByStatus: Object.entries(
          salesOrders.reduce<Record<string, number>>((acc, o) => {
            acc[o.status] = (acc[o.status] || 0) + 1;
            return acc;
          }, {})
        ).map(([status, count]) => ({ status, count })),
        inventoryByWarehouse: Object.entries(
          inventoryBalances.reduce<Record<string, number>>((acc, b) => {
            acc[b.warehouse.name] = (acc[b.warehouse.name] || 0) + b.carryingValuePaise;
            return acc;
          }, {})
        ).map(([warehouse, valuePaise]) => ({ warehouse, valuePaise })),
      },
      recentPurchaseOrders: purchaseOrders.slice(0, 5),
      recentPurchaseRequisitions,
      recentSalesOrders: salesOrders.slice(0, 5),
      recentAudit,
    });
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// TRIAL BALANCE
// ============================================================================
async function computeTrialBalance(organizationId: string) {
  const accounts = await prisma.account.findMany({
    where: { organizationId },
    orderBy: { code: 'asc' },
    include: {
      journalLines: {
        where: { journalEntry: { status: JournalStatus.POSTED } },
        select: { debitPaise: true, creditPaise: true },
      },
    },
  });

  const rows = accounts.map((a) => {
    const periodDebit = a.journalLines.reduce((s, l) => s + l.debitPaise, 0);
    const periodCredit = a.journalLines.reduce((s, l) => s + l.creditPaise, 0);
    const net = periodDebit - periodCredit;
    return {
      accountId: a.id,
      code: a.code,
      name: a.name,
      accountType: a.accountType,
      periodDebitPaise: periodDebit,
      periodCreditPaise: periodCredit,
      closingDebitPaise: net > 0 ? net : 0,
      closingCreditPaise: net < 0 ? Math.abs(net) : 0,
    };
  });

  const totalPeriodDebitPaise = rows.reduce((s, r) => s + r.periodDebitPaise, 0);
  const totalPeriodCreditPaise = rows.reduce((s, r) => s + r.periodCreditPaise, 0);
  const totalClosingDebitPaise = rows.reduce((s, r) => s + r.closingDebitPaise, 0);
  const totalClosingCreditPaise = rows.reduce((s, r) => s + r.closingCreditPaise, 0);

  return {
    rows,
    totals: {
      totalPeriodDebitPaise,
      totalPeriodCreditPaise,
      totalClosingDebitPaise,
      totalClosingCreditPaise,
      isBalanced:
        totalPeriodDebitPaise === totalPeriodCreditPaise &&
        totalClosingDebitPaise === totalClosingCreditPaise,
    },
  };
}

reportsRouter.get('/trial-balance', async (req, res, next) => {
  try {
    const tb = await computeTrialBalance(req.auth!.organizationId);
    if (req.query.format === 'csv') {
      const header = ['Account Code', 'Account Name', 'Type', 'Period Debit', 'Period Credit', 'Closing Debit', 'Closing Credit']
        .map(csvSafeCell)
        .join(',');
      const lines = tb.rows.map((r) =>
        [
          r.code,
          r.name,
          r.accountType,
          (r.periodDebitPaise / 100).toFixed(2),
          (r.periodCreditPaise / 100).toFixed(2),
          (r.closingDebitPaise / 100).toFixed(2),
          (r.closingCreditPaise / 100).toFixed(2),
        ]
          .map(csvSafeCell)
          .join(',')
      );
      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', 'attachment; filename="trial-balance.csv"');
      return res.send([header, ...lines].join('\n'));
    }
    return sendSuccess(res, tb);
  } catch (err) {
    next(err);
  }
});

// ============================================================================
// PROFIT & LOSS AND BALANCE SHEET
// ============================================================================
reportsRouter.get('/profit-and-loss', async (req, res, next) => {
  try {
    const tb = await computeTrialBalance(req.auth!.organizationId);
    const getNet = (code: string) => {
      const row = tb.rows.find((r) => r.code === code);
      if (!row) return 0;
      return row.periodCreditPaise - row.periodDebitPaise;
    };

    const salesRevenuePaise = getNet('4000');
    const salesReturnsPaise = Math.abs(getNet('4100'));
    const netRevenuePaise = salesRevenuePaise - salesReturnsPaise;
    const cogsPaise = Math.abs(getNet('5000'));
    const grossProfitPaise = netRevenuePaise - cogsPaise;
    const operatingExpensesPaise = tb.rows
      .filter((r) => r.accountType === AccountType.EXPENSE && r.code !== '5000')
      .reduce((s, r) => s + (r.periodDebitPaise - r.periodCreditPaise), 0);
    const netProfitPaise = grossProfitPaise - operatingExpensesPaise;

    const pnl = {
      salesRevenuePaise,
      salesReturnsPaise,
      netRevenuePaise,
      cogsPaise,
      grossProfitPaise,
      operatingExpensesPaise,
      netProfitPaise,
    };

    if (req.query.format === 'pdf') {
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: req.auth!.organizationId } });
      const pdf = await generateErpPdfBuffer({
        organizationName: org.name,
        title: 'PROFIT & LOSS STATEMENT',
        documentNumber: 'FIN-PNL',
        dateLabel: new Date().toISOString().slice(0, 10),
        metadata: [{ label: 'Currency', value: 'INR' }],
        columns: [
          { header: 'Line Item', width: 350 },
          { header: 'Amount', width: 165, align: 'right' },
        ],
        rows: [
          ['Sales Revenue', formatINR(salesRevenuePaise)],
          ['Sales Returns', formatINR(salesReturnsPaise)],
          ['Net Revenue', formatINR(netRevenuePaise)],
          ['Cost of Goods Sold', formatINR(cogsPaise)],
          ['Gross Profit', formatINR(grossProfitPaise)],
          ['Operating Expenses', formatINR(operatingExpensesPaise)],
          ['Net Profit / (Loss)', formatINR(netProfitPaise)],
        ],
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="profit-and-loss.pdf"');
      return res.send(pdf);
    }

    return sendSuccess(res, pnl);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/balance-sheet', async (req, res, next) => {
  try {
    const tb = await computeTrialBalance(req.auth!.organizationId);
    const assets = tb.rows.filter((r) => r.accountType === AccountType.ASSET);
    const liabilities = tb.rows.filter((r) => r.accountType === AccountType.LIABILITY);
    const equity = tb.rows.filter((r) => r.accountType === AccountType.EQUITY);

    const totalAssetsPaise = assets.reduce((s, r) => s + (r.periodDebitPaise - r.periodCreditPaise), 0);
    const totalLiabilitiesPaise = liabilities.reduce((s, r) => s + (r.periodCreditPaise - r.periodDebitPaise), 0);
    const baseEquityPaise = equity.reduce((s, r) => s + (r.periodCreditPaise - r.periodDebitPaise), 0);

    const currentEarningsPaise = tb.rows
      .filter((r) => r.accountType === AccountType.REVENUE || r.accountType === AccountType.EXPENSE)
      .reduce((s, r) => s + (r.periodCreditPaise - r.periodDebitPaise), 0);

    const totalEquityPaise = baseEquityPaise + currentEarningsPaise;

    const payload = {
      assets: assets.map((a) => ({ code: a.code, name: a.name, balancePaise: a.periodDebitPaise - a.periodCreditPaise })),
      liabilities: liabilities.map((l) => ({ code: l.code, name: l.name, balancePaise: l.periodCreditPaise - l.periodDebitPaise })),
      equity: equity.map((e) => ({ code: e.code, name: e.name, balancePaise: e.periodCreditPaise - e.periodDebitPaise })),
      currentEarningsPaise,
      totalAssetsPaise,
      totalLiabilitiesPaise,
      totalEquityPaise,
      totalLiabilitiesAndEquityPaise: totalLiabilitiesPaise + totalEquityPaise,
      isBalanced: totalAssetsPaise === totalLiabilitiesPaise + totalEquityPaise,
    };

    if (req.query.format === 'pdf') {
      const org = await prisma.organization.findUniqueOrThrow({ where: { id: req.auth!.organizationId } });
      const pdf = await generateErpPdfBuffer({
        organizationName: org.name,
        title: 'BALANCE SHEET',
        documentNumber: 'FIN-BS',
        dateLabel: new Date().toISOString().slice(0, 10),
        metadata: [{ label: 'Currency', value: 'INR' }],
        columns: [
          { header: 'Section / Account', width: 350 },
          { header: 'Amount', width: 165, align: 'right' },
        ],
        rows: [
          ...payload.assets.map((a) => [`Asset: ${a.code} — ${a.name}`, formatINR(a.balancePaise)]),
          ['Total Assets', formatINR(totalAssetsPaise)],
          ...payload.liabilities.map((l) => [`Liability: ${l.code} — ${l.name}`, formatINR(l.balancePaise)]),
          ['Total Liabilities', formatINR(totalLiabilitiesPaise)],
          ...payload.equity.map((e) => [`Equity: ${e.code} — ${e.name}`, formatINR(e.balancePaise)]),
          ['Current Period Earnings', formatINR(currentEarningsPaise)],
          ['Total Equity', formatINR(totalEquityPaise)],
          ['Total Liabilities & Equity', formatINR(totalLiabilitiesPaise + totalEquityPaise)],
        ],
      });
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', 'attachment; filename="balance-sheet.pdf"');
      return res.send(pdf);
    }

    return sendSuccess(res, payload);
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/stock-ledger/csv', async (req, res, next) => {
  try {
    const movements = await prisma.stockMovement.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: {
        product: { select: { sku: true, name: true } },
        variant: { select: { sku: true, variantName: true } },
        warehouse: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 1000,
    });
    const header = ['Movement Number', 'Date', 'SKU', 'Product', 'Warehouse', 'Type', 'Reference', 'Qty In', 'Qty Out', 'Unit Cost', 'Value', 'Running Balance']
      .map(csvSafeCell)
      .join(',');
    const rows = movements.map((m) =>
      [
        m.movementNumber,
        m.createdAt.toISOString(),
        m.variant?.sku ?? m.product.sku,
        m.variant ? `${m.product.name} (${m.variant.variantName})` : m.product.name,
        m.warehouse.name,
        m.movementType,
        m.referenceNumber,
        Number(m.quantityIn),
        Number(m.quantityOut),
        (Number(m.unitCostPaise) / 100).toFixed(2),
        (m.movementValuePaise / 100).toFixed(2),
        Number(m.runningBalance),
      ]
        .map(csvSafeCell)
        .join(',')
    );
    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="stock-ledger.csv"');
    return res.send([header, ...rows].join('\n'));
  } catch (err) {
    next(err);
  }
});

reportsRouter.get('/sales', async (req, res, next) => {
  try {
    const orders = await prisma.salesOrder.findMany({
      where: { organizationId: req.auth!.organizationId },
      include: { customer: { select: { name: true } } },
    });
    const totalSalesPaise = orders.reduce((s, o) => s + o.grandTotalPaise, 0);
    return sendSuccess(res, {
      totalOrders: orders.length,
      totalSalesPaise,
      hideMargin: req.auth!.role === UserRole.SALES_USER,
      orders,
    });
  } catch (err) {
    next(err);
  }
});
