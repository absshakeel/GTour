'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import AuthGuard from '@gtour/ui';
import { Badge, Button, EmptyState, ErrorState, LiveStatus, Select, Skeleton } from '@gtour/ui';
import AdminShell from '@/components/admin/AdminShell';
import { apiClient, getApiErrorMessage } from '@gtour/utils';
import type { PaginatedResponse, ProviderBookingDto } from '@gtour/utils';
import { formatCurrency } from '@gtour/utils';

const STATUS_TONES: Record<string, 'neutral' | 'sea' | 'terracotta' | 'gold' | 'ink'> = {
  pending: 'gold',
  confirmed: 'sea',
  completed: 'neutral',
  cancelled: 'terracotta',
  no_show: 'ink',
};

const STATUS_FILTERS = [
  'all',
  'pending',
  'confirmed',
  'completed',
  'cancelled',
  'no_show',
] as const;

const TYPE_FILTERS = ['all', 'hotel', 'photography', 'vehicle'] as const;

const PAGE_SIZE = 20;

function personName(value: { name?: string; email?: string } | string | undefined): string {
  if (!value) return '—';
  if (typeof value === 'string') return value;
  return value.name ?? value.email ?? '—';
}

function personEmail(value: { name?: string; email?: string } | string | undefined): string {
  if (!value || typeof value === 'string') return '';
  return value.email ?? '';
}

function resourceName(booking: ProviderBookingDto): string {
  const candidates = [booking.hotel_id, booking.photography_service_id, booking.vehicle_id];

  for (const candidate of candidates) {
    if (!candidate) continue;
    if (typeof candidate === 'string') return candidate;
    if ('name' in candidate && candidate.name) return candidate.name;
  }

  return '—';
}

function destinationName(booking: ProviderBookingDto): string {
  const hotel = booking.hotel_id;
  if (!hotel || typeof hotel === 'string') return '—';
  const destination = (hotel as { destination_id?: { name?: string } | string }).destination_id;
  if (!destination) return '—';
  return typeof destination === 'string' ? destination : (destination.name ?? '—');
}

function formatDate(value?: string): string {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(value));
}

/**
 * Platform-wide booking ledger. `GET /bookings` is admin-only and paginated
 * server-side, so filtering happens on the API rather than in the browser.
 */
export default function AdminBookingsPage() {
  const [bookings, setBookings] = useState<ProviderBookingDto[]>([]);
  const [pagination, setPagination] = useState({ page: 1, limit: PAGE_SIZE, total: 0, pages: 0 });
  const [status, setStatus] = useState<string>('all');
  const [type, setType] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const { data } = await apiClient.get<PaginatedResponse<ProviderBookingDto>>('/bookings', {
        params: {
          page,
          limit: PAGE_SIZE,
          ...(status !== 'all' ? { status } : {}),
          ...(type !== 'all' ? { booking_type: type } : {}),
          ...(appliedSearch ? { search: appliedSearch } : {}),
        },
      });

      setBookings(data.bookings ?? []);
      setPagination(data.pagination ?? { page, limit: PAGE_SIZE, total: 0, pages: 0 });
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [page, status, type, appliedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const revenue = bookings
      .filter((booking) => booking.status !== 'cancelled')
      .reduce((sum, booking) => sum + (booking.total_amount ?? 0), 0);

    return { total: pagination.total, onPage: bookings.length, revenue };
  }, [bookings, pagination.total]);

  return (
    <AuthGuard requireAdmin>
      <AdminShell
        title="Bookings"
        subtitle="Every booking across hotels, photography and vehicles, newest stay first."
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
          <div className="grid gap-4 sm:grid-cols-3">
            {[
              { label: 'Matching', value: String(stats.total), hint: 'Bookings after filters' },
              { label: 'On this page', value: String(stats.onPage), hint: 'Rows in view' },
              {
                label: 'Page value',
                value: formatCurrency(stats.revenue) ?? '—',
                hint: 'Excludes cancelled',
              },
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
                <h2 className="font-display text-lg font-semibold text-ink-900">Booking ledger</h2>
                <p className="text-sm text-ink-500">
                  Read-only. Guests cancel their own stays and providers action their own queue.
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
                  placeholder="Booking reference..."
                  aria-label="Search by booking reference"
                  className="w-full rounded-xl border border-sand-300 bg-white px-3 py-2.5 text-sm text-ink-900 outline-none transition focus:border-sea-500 sm:max-w-xs"
                />
                <label className="sr-only" htmlFor="booking-status-filter">
                  Filter by status
                </label>
                <Select
                  id="booking-status-filter"
                  value={status}
                  onChange={(event) => {
                    setStatus(event.target.value);
                    setPage(1);
                  }}
                  className="w-full sm:w-44"
                >
                  {STATUS_FILTERS.map((value) => (
                    <option key={value} value={value}>
                      {value === 'all' ? 'All statuses' : value.replace('_', ' ')}
                    </option>
                  ))}
                </Select>
                <label className="sr-only" htmlFor="booking-type-filter">
                  Filter by type
                </label>
                <Select
                  id="booking-type-filter"
                  value={type}
                  onChange={(event) => {
                    setType(event.target.value);
                    setPage(1);
                  }}
                  className="w-full sm:w-40"
                >
                  {TYPE_FILTERS.map((value) => (
                    <option key={value} value={value}>
                      {value === 'all' ? 'All types' : value}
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
                ? 'Loading bookings...'
                : `${pagination.total} booking(s) · page ${pagination.page} of ${pagination.pages || 1}`}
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
            ) : bookings.length === 0 ? (
              <div className="p-4 sm:p-5">
                <EmptyState
                  title="No bookings match these filters"
                  description="Clear the status, type or reference filter to see the whole ledger."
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
                          Reference
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Guest
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Resource
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Stay
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold">
                          Total
                        </th>
                        <th scope="col" className="px-4 py-3 font-semibold sm:px-5">
                          Status
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-sand-200">
                      {bookings.map((booking) => (
                        <tr key={booking._id} className="align-top hover:bg-sand-50/60">
                          <td className="px-4 py-3 sm:px-5">
                            <p className="font-mono text-xs font-semibold text-ink-900">
                              {booking.booking_reference}
                            </p>
                            <p className="mt-1 text-[11px] uppercase tracking-[0.12em] text-ink-400">
                              {booking.booking_type}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-ink-800">
                              {personName(booking.user_id)}
                            </p>
                            <p className="text-xs text-ink-500">{personEmail(booking.user_id)}</p>
                          </td>
                          <td className="px-4 py-3">
                            <p className="font-medium text-ink-800">{resourceName(booking)}</p>
                            <p className="text-xs text-ink-500">{destinationName(booking)}</p>
                          </td>
                          <td className="px-4 py-3 text-ink-700">
                            <p>{formatDate(booking.start_date)}</p>
                            <p className="text-xs text-ink-500">
                              to {formatDate(booking.end_date)}
                            </p>
                          </td>
                          <td className="px-4 py-3 font-medium text-ink-900">
                            {formatCurrency(booking.total_amount) ?? '—'}
                          </td>
                          <td className="px-4 py-3 sm:px-5">
                            <Badge tone={STATUS_TONES[booking.status] ?? 'neutral'}>
                              {booking.status.replace('_', ' ')}
                            </Badge>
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
      </AdminShell>
    </AuthGuard>
  );
}
