import { prisma } from '../config/prisma';
import { AppError } from '../utils/errors';
import { ERROR_CODES } from '@enterprisex/shared';

export interface MockVendorCatalogItem {
  sku: string;
  name: string;
  unitPricePaise: number;
  availableQuantity: number;
  leadTimeDays: number;
}

const SANDBOX_CATALOG: MockVendorCatalogItem[] = [
  { sku: 'PRD-001', name: 'Office Chair', unitPricePaise: 200000, availableQuantity: 100, leadTimeDays: 3 },
  { sku: 'PRD-002', name: 'Office Table', unitPricePaise: 400000, availableQuantity: 50, leadTimeDays: 5 },
  { sku: 'PRD-003', name: 'USB Keyboard', unitPricePaise: 50000, availableQuantity: 250, leadTimeDays: 2 },
  { sku: 'PRD-004', name: 'Wireless Mouse', unitPricePaise: 40000, availableQuantity: 250, leadTimeDays: 2 },
  { sku: 'PRD-005', name: 'A4 Notebook', unitPricePaise: 5000, availableQuantity: 1000, leadTimeDays: 1 },
];

export async function fetchVendorMockCatalog(simulateFailure?: string) {
  if (simulateFailure === 'timeout') {
    throw new AppError(503, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Vendor API Mock simulated timeout.');
  }
  if (simulateFailure === 'malformed') {
    throw new AppError(502, ERROR_CODES.DEPENDENCY_UNAVAILABLE, 'Vendor API Mock simulated malformed payload.');
  }
  return {
    sandboxMode: true,
    notice: 'Sandbox Vendor API Mock — synthetic data only.',
    items: SANDBOX_CATALOG,
  };
}

export async function fetchVendorMockAvailability(sku: string) {
  const item = SANDBOX_CATALOG.find((i) => i.sku === sku);
  return {
    sandboxMode: true,
    sku,
    available: Boolean(item && item.availableQuantity > 0),
    availableQuantity: item?.availableQuantity ?? 0,
    unitPricePaise: item?.unitPricePaise ?? 0,
  };
}

export async function submitVendorMockPurchaseOrder(params: {
  organizationId: string;
  poNumber: string;
  vendorCode: string;
  requestId: string;
}) {
  const event = await prisma.integrationEvent.create({
    data: {
      organizationId: params.organizationId,
      integration: 'VENDOR_API_MOCK',
      eventType: 'SUBMIT_PURCHASE_ORDER',
      reference: params.poNumber,
      status: 'ACCEPTED_SANDBOX',
      attemptCount: 1,
      requestId: params.requestId,
    },
  });

  return {
    sandboxMode: true,
    mockOrderId: `MOCK-VND-${params.poNumber}`,
    status: 'ACCEPTED_BY_SANDBOX_VENDOR',
    eventId: event.id,
  };
}

export async function getVendorMockOrderStatus(organizationId: string, poNumber: string) {
  const event = await prisma.integrationEvent.findFirst({
    where: {
      organizationId,
      integration: 'VENDOR_API_MOCK',
      reference: poNumber,
    },
    orderBy: { createdAt: 'desc' },
  });

  return {
    sandboxMode: true,
    poNumber,
    status: event ? event.status : 'NOT_SUBMITTED',
    lastUpdatedAt: event?.createdAt ?? null,
  };
}
