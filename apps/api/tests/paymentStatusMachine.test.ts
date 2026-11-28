import { PaymentStatus, RefundStatus } from '@gtour/shared-types';
import {
  canTransition,
  canTransitionRefund,
  assertTransition,
  PaymentStateError,
} from '../src/services/payment/statusMachine';

describe('payment status machine', () => {
  it('allows the normal forward path', () => {
    expect(canTransition(PaymentStatus.PENDING, PaymentStatus.PROCESSING)).toBe(true);
    expect(canTransition(PaymentStatus.PROCESSING, PaymentStatus.SUCCESSFUL)).toBe(true);
    expect(canTransition(PaymentStatus.PENDING, PaymentStatus.SUCCESSFUL)).toBe(true);
  });

  it('treats a no-op transition as legal so replays are idempotent', () => {
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.SUCCESSFUL)).toBe(true);
  });

  it('never reopens a captured payment', () => {
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.PENDING)).toBe(false);
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.PROCESSING)).toBe(false);
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.FAILED)).toBe(false);
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.EXPIRED)).toBe(false);
  });

  it('lets a captured payment move only into a refunded state', () => {
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.PARTIALLY_REFUNDED)).toBe(true);
    expect(canTransition(PaymentStatus.SUCCESSFUL, PaymentStatus.REFUNDED)).toBe(true);
  });

  it('keeps a fully refunded payment terminal', () => {
    expect(canTransition(PaymentStatus.REFUNDED, PaymentStatus.PARTIALLY_REFUNDED)).toBe(false);
    expect(canTransition(PaymentStatus.REFUNDED, PaymentStatus.SUCCESSFUL)).toBe(false);
  });

  it('lets a failed, cancelled or expired attempt be retried', () => {
    expect(canTransition(PaymentStatus.FAILED, PaymentStatus.PROCESSING)).toBe(true);
    expect(canTransition(PaymentStatus.CANCELLED, PaymentStatus.PROCESSING)).toBe(true);
    expect(canTransition(PaymentStatus.EXPIRED, PaymentStatus.PROCESSING)).toBe(true);
  });

  it('handles a legacy completed row like a captured payment', () => {
    expect(canTransition(PaymentStatus.COMPLETED, PaymentStatus.REFUNDED)).toBe(true);
    expect(canTransition(PaymentStatus.COMPLETED, PaymentStatus.PENDING)).toBe(false);
  });

  it('throws a descriptive error for an illegal move', () => {
    expect(() => assertTransition(PaymentStatus.REFUNDED, PaymentStatus.PENDING)).toThrow(
      PaymentStateError,
    );
    expect(() => assertTransition(PaymentStatus.REFUNDED, PaymentStatus.PENDING)).toThrow(
      /cannot move from refunded to pending/,
    );
  });
});

describe('refund status machine', () => {
  it('allows pending to settle', () => {
    expect(canTransitionRefund(RefundStatus.PENDING, RefundStatus.PROCESSING)).toBe(true);
    expect(canTransitionRefund(RefundStatus.PROCESSING, RefundStatus.SUCCEEDED)).toBe(true);
    expect(canTransitionRefund(RefundStatus.PENDING, RefundStatus.SUCCEEDED)).toBe(true);
  });

  it('keeps a settled refund terminal', () => {
    expect(canTransitionRefund(RefundStatus.SUCCEEDED, RefundStatus.FAILED)).toBe(false);
    expect(canTransitionRefund(RefundStatus.SUCCEEDED, RefundStatus.PROCESSING)).toBe(false);
  });

  it('lets a failed or cancelled refund be reconsidered', () => {
    expect(canTransitionRefund(RefundStatus.FAILED, RefundStatus.PROCESSING)).toBe(true);
    expect(canTransitionRefund(RefundStatus.CANCELLED, RefundStatus.PENDING)).toBe(false);
  });
});
