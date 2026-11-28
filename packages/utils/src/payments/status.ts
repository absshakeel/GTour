import type { PaymentStatusValue, RefundStatusValue } from '../types';

/**
 * Display copy for the payment lifecycle, shared by the traveller web app and
 * the admin console so the badge wording never drifts. The maps are keyed by
 * string so a value from a newer API renders as plain text instead of throwing.
 */

export type StatusTone = 'neutral' | 'sea' | 'terracotta' | 'gold' | 'ink';

const PAYMENT_TONES: Record<string, StatusTone> = {
  pending: 'gold',
  processing: 'sea',
  successful: 'sea',
  completed: 'sea',
  failed: 'terracotta',
  cancelled: 'ink',
  expired: 'ink',
  partially_refunded: 'gold',
  refunded: 'neutral',
};

const PAYMENT_LABELS: Record<string, string> = {
  pending: 'Payment due',
  processing: 'Payment processing',
  successful: 'Paid',
  completed: 'Paid',
  failed: 'Payment failed',
  cancelled: 'Payment cancelled',
  expired: 'Payment expired',
  partially_refunded: 'Partly refunded',
  refunded: 'Refunded',
};

const REFUND_TONES: Record<string, StatusTone> = {
  pending: 'gold',
  processing: 'sea',
  succeeded: 'sea',
  failed: 'terracotta',
  cancelled: 'ink',
};

const REFUND_LABELS: Record<string, string> = {
  pending: 'Refund requested',
  processing: 'Refund processing',
  succeeded: 'Refunded',
  failed: 'Refund failed',
  cancelled: 'Refund cancelled',
};

export function paymentStatusTone(status?: string | null): StatusTone {
  return (status && PAYMENT_TONES[status]) || 'neutral';
}

export function paymentStatusLabel(status?: string | null): string {
  if (!status) return 'Not started';
  return PAYMENT_LABELS[status] ?? status.replace(/_/g, ' ');
}

/** Money the gateway has actually captured, including the legacy `completed`. */
export function isPaid(status?: string | null): boolean {
  return status === 'successful' || status === 'completed';
}

/** Money that went out again, in full or in part. */
export function isRefunded(status?: string | null): boolean {
  return status === 'refunded' || status === 'partially_refunded';
}

/** A payment that can still be retried online — a terminal failure is over. */
export function canRetryPayment(status?: string | null): boolean {
  return (
    !status ||
    status === 'pending' ||
    status === 'failed' ||
    status === 'cancelled' ||
    status === 'expired'
  );
}

export function refundStatusTone(status?: string | null): StatusTone {
  return (status && REFUND_TONES[status]) || 'neutral';
}

export function refundStatusLabel(status?: string | null): string {
  if (!status) return 'Not refunded';
  return REFUND_LABELS[status] ?? status.replace(/_/g, ' ');
}

/** A refund the gateway is still working on, so polling it again is worthwhile. */
export function isRefundInFlight(status?: string | null): boolean {
  return status === 'pending' || status === 'processing';
}

/**
 * Totals for a screen that only has the raw rows — used where the API has no
 * aggregation endpoint (the traveller's own receipts).
 */
export function summarizePaymentRows(
  rows: { payment_status?: PaymentStatusValue | string | null; amount?: number | null }[],
) {
  let paid = 0;
  let refunded = 0;
  let due = 0;

  for (const row of rows) {
    const amount = row.amount ?? 0;
    if (isPaid(row.payment_status)) paid += amount;
    else if (isRefunded(row.payment_status)) refunded += amount;
    else due += amount;
  }

  return { paid, refunded, due };
}

/** Everything the gateway may still settle; anything else is terminal. */
export const PAYMENT_STATUS_FILTERS: PaymentStatusValue[] = [
  'pending',
  'processing',
  'successful',
  'failed',
  'cancelled',
  'expired',
  'partially_refunded',
  'refunded',
];

/** `pending` → `Pending` for a filter dropdown that has no label map. */
export function humanizeStatus(status: string): string {
  return status.replace(/_/g, ' ').replace(/^./, (char) => char.toUpperCase());
}
