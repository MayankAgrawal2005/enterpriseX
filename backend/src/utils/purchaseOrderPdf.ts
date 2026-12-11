import { Prisma } from '@prisma/client';
import { formatINR } from '@enterprisex/shared';
import { generateErpPdfBuffer } from './pdf';

export type PurchaseOrderForPdf = Prisma.PurchaseOrderGetPayload<{
  include: {
    organization: true;
    vendor: true;
    warehouse: true;
    requisition: { select: { requisitionNumber: true } };
    lines: { include: { product: true; variant: true } };
  };
}>;

export function generatePurchaseOrderPdf(po: PurchaseOrderForPdf): Promise<Buffer> {
  const dateLabel = new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    timeZone: 'Asia/Kolkata',
  }).format(po.orderDate);

  return generateErpPdfBuffer({
    organizationName: po.organization.name,
    title: po.status === 'DRAFT' || po.status === 'PENDING_APPROVAL' ? 'DRAFT PURCHASE ORDER' : 'PURCHASE ORDER',
    documentNumber: po.poNumber,
    dateLabel,
    metadata: [
      { label: 'Vendor', value: `${po.vendor.name} (${po.vendor.code})` },
      { label: 'Delivery Warehouse', value: po.warehouse.name },
      { label: 'Expected Delivery', value: new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeZone: 'Asia/Kolkata' }).format(po.expectedDeliveryDate) },
      { label: 'Payment Terms', value: po.paymentTerms.replace(/_/g, ' ') },
      ...(po.referenceNumber ? [{ label: 'Supplier Quotation Reference', value: po.referenceNumber }] : []),
      ...(po.requisition ? [{ label: 'Linked Purchase Requisition', value: po.requisition.requisitionNumber }] : []),
      { label: 'Status', value: po.status },
    ],
    columns: [
      { header: 'SKU', width: 75 },
      { header: 'Product / Variant', width: 170 },
      { header: 'Qty', width: 55, align: 'right' },
      { header: 'Unit Price', width: 75, align: 'right' },
      { header: 'Tax', width: 65, align: 'right' },
      { header: 'Line Total', width: 75, align: 'right' },
    ],
    rows: po.lines.map((line) => [
      line.variant?.sku ?? line.skuSnapshot,
      line.description,
      `${Number(line.orderedQuantity)} ${line.unitSymbolSnapshot}`,
      formatINR(line.unitPricePaise),
      formatINR(line.taxPaise),
      formatINR(line.lineTotalPaise),
    ]),
    totals: [
      { label: 'Subtotal', value: formatINR(po.subtotalPaise) },
      { label: 'Discount', value: formatINR(po.discountPaise) },
      { label: 'Taxable Amount', value: formatINR(po.taxablePaise) },
      { label: 'CGST', value: formatINR(po.cgstPaise) },
      { label: 'SGST', value: formatINR(po.sgstPaise) },
      { label: 'IGST', value: formatINR(po.igstPaise) },
      { label: 'Grand Total', value: formatINR(po.grandTotalPaise), bold: true },
    ],
    footerNote: 'This purchase order is subject to the stated terms and conditions.',
  });
}
