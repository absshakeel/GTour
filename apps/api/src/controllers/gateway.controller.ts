import { Response, NextFunction } from 'express';
import Booking from '../models/Booking';
import User from '../models/User';
import Payment from '../models/Payment';
import { createRefundSchema, initiateCheckoutSchema } from '@gtour/validation';
import { AuthRequest } from '../middleware/auth.middleware';
import { ApiError } from '../utils/ApiError';
import { assertObjectId, parseOrThrow } from '../utils/http';
import { isAdmin } from '../services/bookingAccess.service';
import { webUrl } from '../config/appUrls';
import { fromMinor, toMinor } from '../utils/money';
import {
  assertCanRefund,
  canReadRefunds,
  initiateCheckout,
  initiateRefund,
  payableAmount,
  paymentAvailability,
  processGatewayNotification,
  refreshRefund,
  returnPathFor,
} from '../services/payment/paymentLifecycle.service';

function caller(req: AuthRequest) {
  if (!req.user) throw new ApiError('Not authenticated', 401, 'NOT_AUTHENTICATED');
  return req.user;
}

/** Loads a payment the caller is allowed to see, by payment id. */
async function loadPayment(rawId: string | string[] | undefined) {
  const payment = await Payment.findById(assertObjectId(rawId, 'payment id'));
  if (!payment) throw new ApiError('Payment not found', 404, 'PAYMENT_NOT_FOUND');
  return payment;
}

/**
 * Starts (or resumes) a hosted gateway checkout.
 *
 * The amount never comes from the request: the service re-reads the booking's
 * stored price snapshot, so a tampered client cannot lower its own total.
 */
export const startCheckout = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = caller(req);
    const data = parseOrThrow(initiateCheckoutSchema, req.body);

    const session = await initiateCheckout(user, data.booking_id, {
      gateway: data.gateway,
    });

    res.status(201).json({ success: true, checkout: session });
  } catch (error) {
    next(error);
  }
};

/**
 * Reads the amount the caller would be charged, without opening a session.
 * Lets the checkout screen render the total and the consent copy up front.
 */
export const getCheckoutQuote = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = caller(req);
    const bookingId = assertObjectId(req.params.bookingId, 'booking id');
    const booking = await Booking.findById(bookingId);

    if (!booking) throw new ApiError('Booking not found', 404, 'BOOKING_NOT_FOUND');
    if (String(booking.user_id) !== user.userId && !isAdmin(user)) {
      throw new ApiError('You can only pay for your own booking', 403, 'FORBIDDEN');
    }

    const { amount, amountMinor, currency } = payableAmount(booking);
    const existing = await Payment.findOne({ booking_id: booking._id });
    const availability = paymentAvailability(booking);

    res.json({
      success: true,
      quote: {
        booking_id: String(booking._id),
        booking_reference: booking.booking_reference,
        booking_status: booking.status,
        amount,
        amount_minor: amountMinor,
        currency,
        payment_policy: availability.policy,
        payment_allowed: isAdmin(user) || availability.allowed,
        payment_blocked_reason: availability.allowed ? null : availability.reason,
        payment_status: existing?.payment_status ?? null,
        refunded_minor: existing?.refunded_minor ?? 0,
        refundable: existing
          ? fromMinor((existing.amount_minor ?? 0) - (existing.refunded_minor ?? 0), currency)
          : 0,
      },
    });
  } catch (error) {
    next(error);
  }
};

/**
 * The booking a known payment belongs to.
 *
 * Only used to pick the redirect target when the gateway body could not be
 * matched to a transaction, so it is a best-effort read that never throws.
 */
const findBookingIdForPayment = async (paymentId: string): Promise<string | undefined> => {
  try {
    const payment = await Payment.findById(paymentId).select('booking_id').lean();
    return payment?.booking_id ? String(payment.booking_id) : undefined;
  } catch {
    return undefined;
  }
};

/**
 * The customer's browser lands here after the hosted page.
 *
 * The body is the same untrusted form the IPN carries, so it goes through
 * exactly the same verification. Whatever the outcome, the browser is then
 * redirected to the matching web page rather than shown a raw JSON body.
 */
export const handleReturn = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const paymentId = assertObjectId(req.params.paymentId, 'payment id');
    const body = { ...(req.query as Record<string, unknown>), ...(req.body ?? {}) };
    const outcome = await processGatewayNotification(body, 'gateway');

    const redirectKey =
      outcome.result === 'applied' || outcome.result === 'noop'
        ? 'success'
        : outcome.result === 'cancelled'
          ? 'cancel'
          : 'fail';

    // The web page we send the customer to reads booking-scoped endpoints, so
    // it needs the booking id. An unrecognised transaction is the one case
    // where no booking exists to look up; landing on the payment id then still
    // shows the page's own "we could not find this payment" state rather than a
    // broken redirect.
    const bookingId = outcome.bookingId ?? (await findBookingIdForPayment(paymentId));
    res.redirect(302, webUrl(returnPathFor(bookingId ?? paymentId, redirectKey)));
  } catch (error) {
    next(error);
  }
};

/**
 * The gateway's server-to-server listener. It must always answer 200 with a
 * small body: anything else makes SSLCommerz retry, and a retry is harmless
 * because the transition is idempotent.
 */
export const handleIpn = async (
  req: AuthRequest,
  res: Response,
): Promise<void> => {
  try {
    const outcome = await processGatewayNotification(req.body ?? {}, 'gateway');
    res.status(200).json({ success: true, result: outcome.result });
  } catch {
    // Never leak internals to the gateway, but do not claim success either.
    res.status(200).json({ success: false, result: 'error' });
  }
};

/**
 * Explicit re-validation of a `val_id`, used when the IPN was missed and an
 * operator wants to settle a booking by hand.
 */
export const validateTransaction = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const valId = String(req.body?.val_id ?? '').trim();
    if (!valId) throw new ApiError('val_id is required', 400, 'VALIDATION_ERROR');

    const outcome = await processGatewayNotification(
      { ...(req.body ?? {}), val_id: valId, status: req.body?.status ?? 'VALID' },
      'system',
    );

    res.json({ success: true, outcome });
  } catch (error) {
    next(error);
  }
};

/**
 * Lists the refunds recorded against one payment.
 *
 * Readable by the guest who paid, the owning provider, and admins; issuing a
 * refund stays restricted to the provider and admins.
 */
export const listRefunds = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = caller(req);
    const payment = await loadPayment(req.params.paymentId);

    if (!(await canReadRefunds(user, payment))) {
      throw new ApiError('Not authorized to view this payment', 403, 'FORBIDDEN');
    }

    res.json({ success: true, refunds: payment.refunds });
  } catch (error) {
    next(error);
  }
};

/**
 * Starts a refund. Both admins and the provider who owns the booked resource
 * may refund their own bookings, but nobody may refund more than was captured.
 */
export const startRefund = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = caller(req);
    const data = parseOrThrow(createRefundSchema, req.body);
    const payment = await loadPayment(req.params.paymentId);

    await assertCanRefund(user, payment);

    // The stored minor units are authoritative: `data.amount` is a decimal the
    // client typed, and currencies with 0 or 3 decimals must not be rounded to 2.
    const amountMinor =
      data.amount === undefined ? undefined : toMinor(data.amount, payment.currency);

    const result = await initiateRefund(payment, {
      amountMinor,
      reason: data.reason,
      actorId: user.userId,
    });

    const updated = await Payment.findById(payment._id);

    res.status(201).json({
      success: true,
      refund: result,
      payment: updated,
    });
  } catch (error) {
    next(error);
  }
};

/** Polls the gateway for an in-flight refund and settles it if confirmed. */
export const refreshRefundStatus = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const user = caller(req);
    const payment = await loadPayment(req.params.paymentId);
    await assertCanRefund(user, payment);

    const result = await refreshRefund(payment, String(req.params.reference ?? '').trim());
    const updated = await Payment.findById(payment._id);

    res.json({ success: true, refund: result, payment: updated });
  } catch (error) {
    next(error);
  }
};
