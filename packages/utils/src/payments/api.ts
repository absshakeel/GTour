import { apiClient } from '../api';
import type {
  PaymentDto,
  PaymentLedgerSummary,
  ProviderPaymentsResponse,
  RefundDto,
  RefundsResponse,
} from '../types';

/**
 * Payment-ledger calls shared by every dashboard.
 *
 * The server derives the scope from the resources the caller owns, so nothing
 * here sends an owner or booking id — a filter can only ever narrow the rows the
 * caller is already allowed to see.
 */

export interface LedgerFilters {
  page?: number;
  limit?: number;
  payment_status?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
}

export interface LedgerPage {
  payments: PaymentDto[];
  summary: PaymentLedgerSummary;
  pagination: { page: number; limit: number; total: number; pages: number };
}

function stripEmpty(filters: LedgerFilters): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(filters).filter(([, value]) => value !== undefined && value !== ''),
  );
}

/** `GET /payments` — the platform-wide ledger. Admin only. */
export async function fetchAllPayments(filters: LedgerFilters = {}): Promise<LedgerPage> {
  const { data } = await apiClient.get<{
    success: boolean;
    payments: PaymentDto[];
    pagination: LedgerPage['pagination'];
  }>('/payments', { params: stripEmpty(filters) });

  return {
    payments: data.payments ?? [],
    summary: summarizePayments(data.payments ?? []),
    pagination: data.pagination,
  };
}

/** `GET /payments/provider` — settlements for the caller's own properties. */
export async function fetchProviderPayments(filters: LedgerFilters = {}): Promise<LedgerPage> {
  const { data } = await apiClient.get<ProviderPaymentsResponse>('/payments/provider', {
    params: stripEmpty(filters),
  });

  return {
    payments: data.payments ?? [],
    summary: data.summary,
    pagination: data.pagination,
  };
}

export async function fetchRefunds(paymentId: string): Promise<RefundDto[]> {
  const { data } = await apiClient.get<RefundsResponse>(
    `/payments/${encodeURIComponent(paymentId)}/refunds`,
  );
  return data.refunds ?? [];
}

/** Opens a refund on a captured payment. Omitting `amountMinor` refunds the balance. */
export async function startRefund(
  paymentId: string,
  reason: string,
  amountMinor?: number,
): Promise<RefundDto> {
  const { data } = await apiClient.post<{ success: boolean; refund: RefundDto }>(
    `/payments/${encodeURIComponent(paymentId)}/refunds`,
    amountMinor ? { reason, amount_minor: amountMinor } : { reason },
  );
  return data.refund;
}

/** Asks the gateway whether a submitted refund has settled. */
export async function refreshRefund(paymentId: string, reference: string): Promise<PaymentDto> {
  const { data } = await apiClient.post<{ success: boolean; payment: PaymentDto }>(
    `/payments/${encodeURIComponent(paymentId)}/refunds/${encodeURIComponent(reference)}/refresh`,
  );
  return data.payment;
}

export function emptySummary(): PaymentLedgerSummary {
  return {
    captured_minor: 0,
    refunded_minor: 0,
    outstanding_minor: 0,
    captured_count: 0,
    refunded_count: 0,
    failed_count: 0,
    pending_count: 0,
  };
}

/** Client-side totals for a list endpoint that has no aggregation of its own. */
export function summarizePayments(payments: PaymentDto[]): PaymentLedgerSummary {
  return payments.reduce((acc, payment) => {
    const minor = payment.amount_minor ?? Math.round((payment.amount ?? 0) * 100);

    if (payment.payment_status === 'successful' || payment.payment_status === 'completed') {
      acc.captured_minor += minor;
      acc.captured_count += 1;
    } else if (payment.payment_status === 'refunded') {
      acc.refunded_minor += minor;
      acc.refunded_count += 1;
    } else if (payment.payment_status === 'failed') {
      acc.failed_count += 1;
    } else {
      acc.outstanding_minor += minor;
      acc.pending_count += 1;
    }

    return acc;
  }, emptySummary());
}
