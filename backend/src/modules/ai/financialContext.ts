import { AccountType, UserRole } from '@prisma/client';
import { formatINR } from '@enterprisex/shared';

export interface FinancialAccount {
  id: string;
  code: string;
  name: string;
  accountType: AccountType;
}

export interface PostedAccountTotals {
  accountId: string;
  debitPaise: number | null;
  creditPaise: number | null;
}

export interface FinancialSnapshot {
  cashAndBankPaise: number;
  receivablesPaise: number;
  payablesPaise: number;
  totalAssetsPaise: number;
  totalLiabilitiesPaise: number;
  totalEquityPaise: number;
  salesRevenuePaise: number;
  salesReturnsPaise: number;
  netRevenuePaise: number;
  cogsPaise: number;
  grossProfitPaise: number;
  operatingExpensesPaise: number;
  netProfitPaise: number;
  totalDebitPaise: number;
  totalCreditPaise: number;
  isTrialBalanceBalanced: boolean;
  isBalanceSheetBalanced: boolean;
}

export const FINANCIAL_CONTEXT_ROLES: readonly UserRole[] = [
  UserRole.ERP_ADMIN,
  UserRole.FINANCE_OFFICER,
  UserRole.DEPARTMENT_MANAGER,
];

export function canViewCompanyFinancialContext(role: UserRole): boolean {
  return FINANCIAL_CONTEXT_ROLES.includes(role);
}

export function isFinancialContextQuestion(question: string): boolean {
  return /\b(bank|cash|receivable|payable|revenue|profit|loss|trial balance|balance sheet|financial position|financial summary|p&l)\b/i.test(
    question
  );
}

export function calculateFinancialSnapshot(
  accounts: FinancialAccount[],
  totals: PostedAccountTotals[],
  receivablesPaise: number,
  payablesPaise: number
): FinancialSnapshot {
  const accountById = new Map(accounts.map((account) => [account.id, account]));
  const totalsByCode = new Map<string, { debit: number; credit: number }>();
  let totalDebitPaise = 0;
  let totalCreditPaise = 0;

  for (const total of totals) {
    const debit = total.debitPaise ?? 0;
    const credit = total.creditPaise ?? 0;
    totalDebitPaise += debit;
    totalCreditPaise += credit;
    const account = accountById.get(total.accountId);
    if (!account) continue;
    const current = totalsByCode.get(account.code) ?? { debit: 0, credit: 0 };
    current.debit += debit;
    current.credit += credit;
    totalsByCode.set(account.code, current);
  }

  const netBalance = (code: string, type: AccountType): number => {
    const totalsForAccount = totalsByCode.get(code) ?? { debit: 0, credit: 0 };
    const creditNormal =
      type === AccountType.LIABILITY ||
      type === AccountType.EQUITY ||
      type === AccountType.REVENUE;
    return creditNormal
      ? totalsForAccount.credit - totalsForAccount.debit
      : totalsForAccount.debit - totalsForAccount.credit;
  };
  const accountTypeFor = (code: string, fallback: AccountType): AccountType =>
    accounts.find((account) => account.code === code)?.accountType ?? fallback;

  const salesRevenuePaise = netBalance('4000', AccountType.REVENUE);
  const salesReturnsPaise = Math.abs(
    netBalance('4100', accountTypeFor('4100', AccountType.REVENUE))
  );
  const netRevenuePaise = salesRevenuePaise - salesReturnsPaise;
  const cogsPaise = Math.abs(netBalance('5000', AccountType.EXPENSE));
  const grossProfitPaise = netRevenuePaise - cogsPaise;
  const totalAssetsPaise = accounts
    .filter((account) => account.accountType === AccountType.ASSET)
    .reduce((sum, account) => sum + netBalance(account.code, account.accountType), 0);
  const totalLiabilitiesPaise = accounts
    .filter((account) => account.accountType === AccountType.LIABILITY)
    .reduce((sum, account) => sum + netBalance(account.code, account.accountType), 0);
  const totalEquityPaise = accounts
    .filter((account) => account.accountType === AccountType.EQUITY)
    .reduce((sum, account) => sum + netBalance(account.code, account.accountType), 0);
  const totalRevenuePaise = accounts
    .filter((account) => account.accountType === AccountType.REVENUE)
    .reduce((sum, account) => sum + netBalance(account.code, account.accountType), 0);
  const totalExpensesPaise = accounts
    .filter((account) => account.accountType === AccountType.EXPENSE)
    .reduce((sum, account) => sum + netBalance(account.code, account.accountType), 0);
  const operatingExpensesPaise = totalExpensesPaise - cogsPaise;
  const netProfitPaise = totalRevenuePaise - totalExpensesPaise;

  return {
    cashAndBankPaise:
      netBalance('1000', accountTypeFor('1000', AccountType.ASSET)) +
      netBalance('1010', accountTypeFor('1010', AccountType.ASSET)),
    receivablesPaise,
    payablesPaise,
    totalAssetsPaise,
    totalLiabilitiesPaise,
    totalEquityPaise,
    salesRevenuePaise,
    salesReturnsPaise,
    netRevenuePaise,
    cogsPaise,
    grossProfitPaise,
    operatingExpensesPaise,
    netProfitPaise,
    totalDebitPaise,
    totalCreditPaise,
    isTrialBalanceBalanced: totalDebitPaise === totalCreditPaise,
    isBalanceSheetBalanced:
      totalAssetsPaise === totalLiabilitiesPaise + totalEquityPaise + netProfitPaise,
  };
}

export function formatFinancialSnapshot(snapshot: FinancialSnapshot): string {
  return [
    `Cash and bank (posted ledger): ${formatINR(snapshot.cashAndBankPaise)}`,
    `Open accounts receivable: ${formatINR(snapshot.receivablesPaise)}`,
    `Open accounts payable: ${formatINR(snapshot.payablesPaise)}`,
    `Posted assets: ${formatINR(snapshot.totalAssetsPaise)}`,
    `Posted liabilities: ${formatINR(snapshot.totalLiabilitiesPaise)}`,
    `Posted equity including current earnings: ${formatINR(snapshot.totalEquityPaise + snapshot.netProfitPaise)}`,
    `Net sales revenue to date: ${formatINR(snapshot.netRevenuePaise)}`,
    `Cost of goods sold to date: ${formatINR(snapshot.cogsPaise)}`,
    `Gross profit to date: ${formatINR(snapshot.grossProfitPaise)}`,
    `Operating expenses to date: ${formatINR(snapshot.operatingExpensesPaise)}`,
    `Net profit to date: ${formatINR(snapshot.netProfitPaise)}`,
    `Posted balance sheet: ${snapshot.isBalanceSheetBalanced ? 'balanced' : 'out of balance'}`,
    `Posted trial balance: ${snapshot.isTrialBalanceBalanced ? 'balanced' : 'out of balance'}`,
  ].join('\n');
}
