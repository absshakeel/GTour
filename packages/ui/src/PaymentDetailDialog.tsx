'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  fetchRefunds,
  formatCurrency,
  formatCurrencyPrecise,
  getApiErrorMessage,
  isPaid,
  isRefundInFlight,
  paymentStatusLabel,
  paymentStatusTone,
  refreshRefund,
  refundStatusLabel,
  refundStatusTone,
  startRefund,
} from '@gtour/utils';
import type { PaymentDto, RefundDto } from '@gtour/utils';
import { Badge } from './Badge';
import { Button } from './Button';
import { Field, Input } from './Field';
import { LiveStatus } from './Feedback';

export interface PaymentDetailDialogProps {
  payment: PaymentDto;
  /** `false` for guests: only the owning provider or an admin may refund. */
  canRefund?: boolean;
  onClose: () => void;
  /** Fired after a refund changes the parent payment so the caller can reload. */
  onChanged?: () => void;
}

function bookingReference(payment: PaymentDto): string {
  if (typeof payment.booking_id === 'string') return payment.booking_id;
  return payment.booking_id?.booking_reference ?? '—';
}

function settledAt(value?: string): string {
  return value ? new Date(value).toLocaleString('en-GB', { timeZone: 'UTC' }) : '—';
}

/**
 * Receipt for one payment, with the refund trail and a refund form for whoever
 * owns the booking. Shared by the traveller, owner and admin dashboards: every
 * amount is enforced server-side, the form only decides what to ask for.
 */
export function PaymentDetailDialog({
  payment,
  canRefund = true,
  onClose,
  onChanged,
}: PaymentDetailDialogProps) {
  const [refunds, setRefunds] = useState<RefundDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [amount, setAmount] = useState('');
  const [showForm, setShowForm] = useState(false);

  const captured = isPaid(payment.payment_status);
  const refundedMinor = payment.refunded_minor ?? 0;
  const capturedMinor = payment.amount_minor ?? Math.round((payment.amount ?? 0) * 100);
  const refundableMinor = Math.max(0, capturedMinor - refundedMinor);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setRefunds(await fetchRefunds(payment._id));
    } catch (e) {
      // A guest who cannot refund may still read the trail; anything else is a
      // real failure worth showing.
      if (canRefund) setError(getApiErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [payment._id, canRefund]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  async function submitRefund() {
    setBusy('refund');
    setError(null);
    try {
      const minor = amount.trim() ? Math.round(Number(amount) * 100) : undefined;
      await startRefund(payment._id, reason.trim(), minor);
      setReason('');
      setAmount('');
      setShowForm(false);
      await load();
      onChanged?.();
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  async function poll(reference: string) {
    setBusy(reference);
    setError(null);
    try {
      await refreshRefund(payment._id, reference);
      await load();
      onChanged?.();
    } catch (e) {
      setError(getApiErrorMessage(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink-950/50 backdrop-blur-sm sm:items-center sm:p-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="payment-detail-title"
        className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-panel border border-ink-100 bg-white shadow-lift sm:rounded-panel"
      >
        <div className="flex items-start justify-between gap-4 border-b border-ink-100 px-6 py-5">
          <div className="min-w-0">
            <p className="text-[0.68rem] font-semibold uppercase tracking-[0.18em] text-ink-400">
              Payment
            </p>
            <h2
              id="payment-detail-title"
              className="mt-1 truncate font-display text-xl font-semibold text-ink-900"
            >
              {bookingReference(payment)}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close payment details"
            className="shrink-0 rounded-pill border border-ink-200 px-3 py-1.5 text-sm font-semibold text-ink-600 transition-colors hover:border-sea-400 hover:text-ink-900"
          >
            Close
          </button>
        </div>

        <div className="space-y-5 px-6 py-6">
          {error ? (
            <div
              role="alert"
              className="rounded-2xl border border-terracotta-200 bg-terracotta-100/60 px-4 py-3 text-sm text-terracotta-700"
            >
              {error}
            </div>
          ) : null}

          <div className="rounded-2xl border border-ink-100 bg-sand-50 p-5">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-ink-400">
              {captured ? 'Amount captured' : 'Amount'}
            </p>
            <p className="mt-1 font-display text-4xl font-semibold leading-none text-ink-900">
              {formatCurrencyPrecise(payment.amount, payment.currency)}
            </p>
            <div className="mt-3 flex flex-wrap items-center gap-3">
              <Badge tone={paymentStatusTone(payment.payment_status)}>
                {paymentStatusLabel(payment.payment_status)}
              </Badge>
              {refundedMinor > 0 ? (
                <span className="text-xs font-medium text-ink-600">
                  Refunded {formatCurrency(refundedMinor / 100, payment.currency)}
                </span>
              ) : null}
            </div>
          </div>

          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-400">
                Transaction
              </dt>
              <dd className="mt-0.5 break-all text-ink-700">
                {payment.transaction_reference ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-400">
                Invoice
              </dt>
              <dd className="mt-0.5 text-ink-700">{payment.invoice_number ?? 'Not issued'}</dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-400">
                Method
              </dt>
              <dd className="mt-0.5 capitalize text-ink-700">
                {payment.payment_method.replace(/_/g, ' ')}
              </dd>
            </div>
            <div>
              <dt className="text-xs font-semibold uppercase tracking-[0.12em] text-ink-400">
                Settled
              </dt>
              <dd className="mt-0.5 text-ink-700">{settledAt(payment.payment_date)}</dd>
            </div>
          </dl>

          <section className="space-y-3">
            <h3 className="font-display text-base font-semibold text-ink-900">Refund trail</h3>

            {loading ? (
              <LiveStatus>Loading refunds...</LiveStatus>
            ) : refunds.length === 0 ? (
              <p className="rounded-2xl border border-dashed border-ink-200 px-4 py-3 text-sm text-ink-500">
                No refunds have been issued on this payment.
              </p>
            ) : (
              <ul className="space-y-2">
                {refunds.map((refund) => (
                  <li
                    key={refund._id}
                    className="flex flex-wrap items-start justify-between gap-3 rounded-2xl border border-ink-100 px-4 py-3"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink-900">
                        {formatCurrency(refund.amount, refund.currency)} · {refund.reason}
                      </p>
                      <p className="mt-0.5 break-all text-xs text-ink-400">
                        {refund.refund_reference}
                        {refund.failure_reason ? ` · ${refund.failure_reason}` : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={refundStatusTone(refund.status)}>
                        {refundStatusLabel(refund.status)}
                      </Badge>
                      {isRefundInFlight(refund.status) ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={busy === refund.refund_reference}
                          onClick={() => void poll(refund.refund_reference)}
                        >
                          {busy === refund.refund_reference ? 'Checking...' : 'Check status'}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canRefund && captured && refundableMinor > 0 ? (
            showForm ? (
              <div className="space-y-3 rounded-2xl bg-terracotta-50/60 p-4">
                <Field
                  label="Reason"
                  htmlFor="refund-reason"
                  hint="At least 8 characters; recorded on the refund."
                >
                  <Input
                    id="refund-reason"
                    value={reason}
                    onChange={(event) => setReason(event.target.value)}
                  />
                </Field>
                <Field
                  label="Amount"
                  htmlFor="refund-amount"
                  hint={`In ${payment.currency}. Leave blank to refund the remaining ${formatCurrency(refundableMinor / 100, payment.currency)}.`}
                >
                  <Input
                    id="refund-amount"
                    inputMode="decimal"
                    placeholder={(refundableMinor / 100).toFixed(2)}
                    value={amount}
                    onChange={(event) => setAmount(event.target.value)}
                  />
                </Field>
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    disabled={busy === 'refund' || reason.trim().length < 8}
                    onClick={() => void submitRefund()}
                  >
                    {busy === 'refund' ? 'Submitting...' : 'Submit refund'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setShowForm(false)}>
                    Keep payment
                  </Button>
                </div>
              </div>
            ) : (
              <Button size="sm" variant="outline" onClick={() => setShowForm(true)}>
                Issue a refund
              </Button>
            )
          ) : null}

          {canRefund && captured && refundableMinor === 0 ? (
            <p className="text-xs text-ink-500">This payment has been refunded in full.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default PaymentDetailDialog;
