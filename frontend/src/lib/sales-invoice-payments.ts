export interface PaymentLinkSummary {
  id: string;
  status: string;
  amountPaise: number;
  expiresAt: string;
  createdAt: string;
}

export function getCurrentPaymentLink<T extends PaymentLinkSummary>(
  links: T[],
  outstandingPaise: number,
  now: Date = new Date()
): T | undefined {
  return [...links]
    .sort((left, right) => Date.parse(right.createdAt) - Date.parse(left.createdAt))
    .find(
      (link) =>
        link.status === 'ACTIVE' &&
        Date.parse(link.expiresAt) > now.getTime() &&
        link.amountPaise <= outstandingPaise
    );
}
