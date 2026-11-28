'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AuthGuard from '@gtour/ui';
import {
  Badge,
  Button,
  EmptyState,
  ErrorState,
  LiveStatus,
  PaymentDetailDialog,
  Select,
  Skeleton,
} from '@gtour/ui';
import AdminShell from '@/components/admin/AdminShell';
import {
  apiClient,
  formatCurrency,
  formatMinor,
  formatNumber,
  getApiErrorMessage,
  humanizeStatus,
  PAYMENT_STATUS_FILTERS,
  paymentStatusLabel,
  paymentStatusTone,
  summarizePayments,
} from '@gtour/utils';
import type { PaginatedResponse, PaymentDto, PaymentLedgerSummary } from '@gtour/utils';

const STATUS_FILTERS = ['all', ...PAYMENT_STATUS_FILTERS] as const;

const PAGE_SIZE = 20;

function formatDate(value?: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));
}

function bookingReference(payment: PaymentDto): string {
  if (typeof payment.booking_id === 'string') return payment.booking_id;
  return payment.booking_id?.booking_reference ?? '—';
}

/**
 * Platform-wide payment ledger. `GET /payments` is admin-only; providers read
 * payments per booking from their own queue.
 */
export default function AdminPaymentsPage() {
  const [payments, setPayments] = useState<PaymentDto[]>([]);
  const [summary, setSummary] = useState<PaymentLedgerSummary | null>(null);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, pages: 0 });
  const [status, setStatus] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<PaymentDto | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await apiClient.get<PaginatedResponse<PaymentDto>>('/payments', {
        params: {
          page,
          limit: PAGE_SIZE,
          ...(status !== 'all' ? { payment_status: status } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
        },
      });

      setPayments(data.payments ?? []);
      setSummary(data.summary ?? null);
      setPagination(data.pagination ?? { page, limit: PAGE_SIZE, total: 0, pages: 0 });
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, status, appliedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => summary ?? summarizePayments(payments), [summary, payments]);

  return (
    <AuthGuard requireAdmin>
      <AdminShell
        title="Payments"
        subtitle="Collected, pending and refunded payments across the whole platform."
        actions={
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => void load()}
            disabled={loading}
          >
            {loading ? 'Refreshing...' : 'Refresh'}
          </Button>
        }
      >
        <div className="space-y-5">
          <div className="grid gap-4 sm:grid-cols-4">
            {[
              {
                label: 'Captured',
                value: formatMinor(stats.captured_minor) ?? '—',
                hint: `${formatNumber(stats.captured_count)} settled`,
              },
              {
                label: 'Refunded',
                value: formatMinor(stats.refunded_minor) ?? '—',
                hint: `${formatNumber(stats.refunded_count)} refunded`,
              },
              {
                label: 'Outstanding',
                value: formatMinor(stats.outstanding_minor) ?? '—',
                hint: `${formatNumber(stats.pending_count)} pending · ${formatNumber(stats.failed_count)} failed`,
              },
              { label: 'Payments', value: formatNumber(pagination.total), hint: 'Matching the filters' },
            ].map((card) => (
              <div
                key={card.label}
                className="rounded-panel border border-sand-200/90 bg-white p-5 shadow-[0_10px_30px_-24px_rgba(12,28,44,0.35)]"
              >
                <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-ink-400">
                  {card.label}
                </p>
                <p className="mt-2 font-display text-2xl font-semibold text-ink-900">
                  {card.value}
                </p>
                <p className="mt-1 text-xs text-ink-500">{card.hint}</p>
              </div>
            ))}
          </div>

          <div className="rounded-panel border border-sand-200/90 bg-white shadow-[0_10px_30px_-24px_rgba(12,28,44,0.35)]">
            <div className="flex flex-col gap-3 border-b border-sand-200 px-4 py-4 sm:px-5">
              <div>
                <h2 className="font-display text-lg font-semibold text-ink-900">Payment ledger</h2>
                <p className="text-sm text-ink-500">
                  Open a row to read the receipt, see its refund trail, or refund the guest.
                </p>
              </div>

              <form
                className="flex flex-wrap items-end gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  setAppliedSearch(search.trim());
                  setPage(1);
                }}
              >
                <input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Reference or invoice number..."
                  aria-label="Search by transaction reference or invoice number"
                  className="w-full rounded-xl border border-sand-300 bg-white px-3 py-2.5 text-sm text-ink-900 outline-none transition focus:border-sea-500 sm:max-w-xs"
                />
                <label className="sr-only" htmlFor="payment-status-filter">
                  Filter by payment status
                </label>
                <Select
                  id="payment-status-filter"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value);
                    setPage(1);
                  }}
                  className="w-full sm:w-44"
                >
                  {STATUS_FILTERS.map((value) => (
                    <option key={value} value={value}>
                      {value === 'all' ? 'All statuses' : humanizeStatus(value)}
                    </option>
                  ))}
                </Select>
                <Button type="submit" size="sm" variant="outline">
                  Apply
                </Button>
              </form>
            </div>

            <LiveStatus>
              {loading
                ? 'Loading payments...'
                : `${pagination.total} payment(s) · page ${pagination.page} of ${pagination.pages || 1}`}
            </LiveStatus>

            {loading ? (
              <div className="space-y-2 p-4 sm:p-5">
                <Skeleton className="h-14 w-full rounded-xl" />
                <Skeleton className="h-14 w-full rounded-xl" />
                <Skeleton className="h-14 w-full rounded-xl" />
              </div>
            ) : error ? (
              <div className="p-4 sm:p-5">
                <ErrorState description={error} onRetry={() => void load()} compact />
              </div>
            ) : payments.length === 0 ? (
              <div className="p-4 sm:p-5">
                <EmptyState
                  title="No payments match these filters"
                  description="Payments appear here as soon as a guest settles a confirmed booking."
                  compact
                />
              </div>
            ) : (
              <>
                <div className="overflow-x-auto">
                  <table className="min-w-full divide-y divide-sand-200 text-sm">
                    <thead className="bg-sand-50/80">
                      <tr className="text-left text-[0.68rem] uppercase tracking-[0.14em] text-ink-400">
                        <th scope="col" className="px-4 py-3 font-semibold sm:px-5">
                          Booking
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Method
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Reference
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Amount
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Status
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold sm:px-5">
                          Created
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold sm:px-5">
                          <span className="sr-only">Actions</span>
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand-200">
                      {payments.map((payment) => (
                        <tr key={payment._id} className="align-top hover:bg-sand-50/60">
                          <td className="px-4 py-3 sm:px-5">
                            <p className="font-mono text-xs font-semibold text-ink-900">
                              {bookingReference(payment)}
                            </p>
                            {typeof payment.booking_id !== 'string' && payment.booking_id ? (
                              <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-ink-400">
                                {payment.booking_id.booking_type}
                              </p>
                            ) : null}
                          </td>
                          <td className="px-4 py-3 text-ink-700">{payment.payment_method}</td>
                          <td className="px-4 py-3 font-mono text-xs text-ink-600">
                            {payment.transaction_reference ?? '—'}
                          </td>
                          <td className="px-4 py-3 font-medium text-ink-900">
                            {formatCurrency(payment.amount, payment.currency) ?? '—'}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={paymentStatusTone(payment.payment_status)}>
                              {paymentStatusLabel(payment.payment_status)}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-ink-600 sm:px-5">
                            {formatDate(payment.payment_date ?? payment.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right sm:px-5">
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setSelected(payment)}
                            >
                              Open
                            </Button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {pagination.pages > 1 ? (
                  <div className="flex items-center justify-between border-t border-sand-200 px-4 py-3 sm:px-5">
                    <p className="text-xs text-ink-500">
                      Showing {(pagination.page - 1) * pagination.limit + 1}–
                      {Math.min(pagination.page * pagination.limit, pagination.total)} of{' '}
                      {pagination.total}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setPage((current) => Math.max(1, current - 1))}
                        disabled={pagination.page <= 1}
                      >
                        Previous
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() =>
                          setPage((current) => Math.min(pagination.pages, current + 1))
                        }
                        disabled={pagination.page >= pagination.pages}
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>

        {selected ? (
          <PaymentDetailDialog
            payment={selected}
            onClose={() => setSelected(null)}
            onChanged={() => void load()}
          />
        ) : null}
      </AdminShell>
    </AuthGuard>
  );
}
