import { describe, expect, it } from 'vitest';
import { AccountType, UserRole } from '@prisma/client';
import {
  calculateFinancialSnapshot,
  canViewCompanyFinancialContext,
  formatFinancialSnapshot,
  isFinancialContextQuestion,
} from '../src/modules/ai/financialContext';

describe('authorized ERP financial context', () => {
  it('computes balances from posted journal totals and open invoices', () => {
    const snapshot = calculateFinancialSnapshot(
      [
        { id: 'cash', code: '1000', name: 'Cash', accountType: AccountType.ASSET },
        { id: 'bank', code: '1010', name: 'Bank', accountType: AccountType.ASSET },
        { id: 'ar', code: '1100', name: 'Receivables', accountType: AccountType.ASSET },
        { id: 'ap', code: '2000', name: 'Payables', accountType: AccountType.LIABILITY },
        { id: 'equity', code: '3000', name: 'Equity', accountType: AccountType.EQUITY },
        { id: 'revenue', code: '4000', name: 'Revenue', accountType: AccountType.REVENUE },
        { id: 'cogs', code: '5000', name: 'COGS', accountType: AccountType.EXPENSE },
      ],
      [
        { accountId: 'cash', debitPaise: 10000, creditPaise: 0 },
        { accountId: 'bank', debitPaise: 25000, creditPaise: 5000 },
        { accountId: 'ar', debitPaise: 12000, creditPaise: 2000 },
        { accountId: 'ap', debitPaise: 3000, creditPaise: 9000 },
        { accountId: 'equity', debitPaise: 0, creditPaise: 18000 },
        { accountId: 'revenue', debitPaise: 0, creditPaise: 24000 },
        { accountId: 'cogs', debitPaise: 8000, creditPaise: 0 },
      ],
      7500,
      6000
    );

    expect(snapshot).toMatchObject({
      cashAndBankPaise: 30000,
      receivablesPaise: 7500,
      payablesPaise: 6000,
      totalAssetsPaise: 40000,
      totalLiabilitiesPaise: 6000,
      totalEquityPaise: 18000,
      netRevenuePaise: 24000,
      cogsPaise: 8000,
      grossProfitPaise: 16000,
      netProfitPaise: 16000,
      isTrialBalanceBalanced: true,
      isBalanceSheetBalanced: true,
    });
    expect(formatFinancialSnapshot(snapshot)).toContain('Open accounts receivable:');
  });

  it('limits company-wide financial context to authorized roles', () => {
    expect(canViewCompanyFinancialContext(UserRole.FINANCE_OFFICER)).toBe(true);
    expect(canViewCompanyFinancialContext(UserRole.ERP_ADMIN)).toBe(true);
    expect(canViewCompanyFinancialContext(UserRole.DEPARTMENT_MANAGER)).toBe(true);
    expect(canViewCompanyFinancialContext(UserRole.SALES_USER)).toBe(false);
    expect(canViewCompanyFinancialContext(UserRole.WAREHOUSE_OPERATOR)).toBe(false);
  });

  it('recognizes requests for financial summaries', () => {
    expect(isFinancialContextQuestion('What is our current bank balance?')).toBe(true);
    expect(isFinancialContextQuestion('Show me the trial balance')).toBe(true);
    expect(isFinancialContextQuestion('Which products are below reorder level?')).toBe(false);
  });
});
