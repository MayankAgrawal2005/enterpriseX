import { ApiErrorResponse, ApiSuccessResponse } from '@enterprisex/shared';

export class ApiClientError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly fieldErrors?: Record<string, string>;

  constructor(statusCode: number, code: string, message: string, fieldErrors?: Record<string, string>) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit = {}
): Promise<T> {
  const url = path.startsWith('/api/') ? path : `/api/v1${path}`;
  const res = await fetch(url, {
    ...options,
    credentials: 'include',
    headers: {
      ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
      ...options.headers,
    },
  });

  if (res.status === 401 && !path.includes('/auth/login') && !path.includes('/auth/refresh')) {
    const refreshed = await fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    });
    if (refreshed.ok) {
      return apiFetch<T>(path, options);
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      throw new ApiClientError(res.status, 'HTTP_ERROR', `Request failed with status ${res.status}`);
    }
    return (await res.text()) as unknown as T;
  }

  const json = (await res.json()) as ApiSuccessResponse<T> | ApiErrorResponse;
  if (!res.ok || !json.success) {
    const err = json as ApiErrorResponse;
    throw new ApiClientError(
      res.status,
      err.error?.code || 'INTERNAL_ERROR',
      err.error?.message || 'An unexpected error occurred.',
      err.error?.fieldErrors
    );
  }

  return json.data;
}

export const QUERY_KEYS = {
  me: ['auth', 'me'] as const,
  dashboard: ['reports', 'dashboard'] as const,
  notifications: ['notifications'] as const,
  staff: ['admin', 'staff'] as const,
  branches: ['admin', 'branches'] as const,
  departments: ['admin', 'departments'] as const,
  warehouses: ['admin', 'warehouses'] as const,
  categories: ['admin', 'categories'] as const,
  units: ['admin', 'units'] as const,
  taxRates: ['admin', 'tax-rates'] as const,
  approvalRules: ['admin', 'approval-rules'] as const,
  vendors: ['master', 'vendors'] as const,
  customers: ['master', 'customers'] as const,
  products: ['master', 'products'] as const,
  requisitions: ['procurement', 'requisitions'] as const,
  purchaseOrders: ['procurement', 'purchase-orders'] as const,
  incomingOrders: ['inventory', 'incoming-orders'] as const,
  goodsReceipts: ['inventory', 'goods-receipts'] as const,
  stock: ['inventory', 'stock'] as const,
  stockLedger: ['inventory', 'ledger'] as const,
  transfers: ['inventory', 'transfers'] as const,
  adjustments: ['inventory', 'adjustments'] as const,
  quotations: ['sales', 'quotations'] as const,
  salesOrders: ['sales', 'orders'] as const,
  fulfillments: ['sales', 'fulfillments'] as const,
  shipments: ['sales', 'shipments'] as const,
  approvals: ['approvals'] as const,
  accounts: ['finance', 'accounts'] as const,
  journals: ['finance', 'journals'] as const,
  gl: ['finance', 'ledger'] as const,
  vendorInvoices: ['finance', 'vendor-invoices'] as const,
  salesInvoices: ['finance', 'sales-invoices'] as const,
  payments: ['finance', 'payments'] as const,
  periods: ['finance', 'periods'] as const,
  budgets: ['finance', 'budgets'] as const,
  aiConversations: ['ai', 'conversations'] as const,
  agentRuns: ['ai', 'agent-runs'] as const,
};
