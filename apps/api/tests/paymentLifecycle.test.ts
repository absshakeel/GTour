import mongoose from 'mongoose';
import Booking from '../src/models/Booking';
import Payment from '../src/models/Payment';
import Destination from '../src/models/Destination';
import {
  BookingStatus,
  GatewayProvider,
  PaymentStatus,
  RefundStatus,
  UserRole,
} from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import { dateOffset, seedHotelWithRoom } from './helpers/fixtures';
import { initSslcommerz } from '../src/config/sslcommerz';
import {
  initiateCheckout,
  initiateRefund,
  payableAmount,
  processGatewayNotification,
  refreshRefund,
} from '../src/services/payment/paymentLifecycle.service';

const OWNER = '64b000000000000000000041';
const GUEST = '64b000000000000000000042';
const OTHER = '64b000000000000000000043';

const STORE_ID = 'teststore';
const STORE_PASSWORD = 'testpass';

/** Builds the `verify_key` CSV the gateway would send for a given body. */
const VERIFY_KEY =
  'amount,bank_tran_id,card_brand,card_no,currency,risk_level,risk_title,status,' +
  'store_amount,store_id,tran_date,tran_id,val_id,value_a,value_b';

interface MockGateway {
  captured: { url: string; body: string }[];
  /** Queue the response for the next gateway call. */
  queue: (payload: unknown) => void;
}

/** Replaces global fetch with a scripted gateway. */
function mockGateway(): MockGateway {
  const queue: unknown[] = [];
  const captured: { url: string; body: string }[] = [];

  global.fetch = jest.fn(async (url: unknown, options: RequestInit = {}) => {
    captured.push({ url: String(url), body: String(options.body ?? '') });
    const payload = queue.length ? queue.shift() : { status: 'VALID' };
    return {
      ok: true,
      status: 200,
      text: async () => JSON.stringify(payload),
    } as unknown as Response;
  }) as unknown as typeof fetch;

  return { captured, queue: (payload) => queue.push(payload) };
}

/** Builds a signed IPN body the way SSLCommerz does. */
function signedNotification(fields: Record<string, string>): Record<string, unknown> {
  const crypto = require('crypto') as typeof import('crypto');
  const body: Record<string, string> = { ...fields, store_id: STORE_ID };

  // Mirrors the gateway: every field named in verify_key, plus the md5 store
  // password, sorted by key and joined as key=value pairs.
  const storePasswd = crypto.createHash('md5').update(STORE_PASSWORD).digest('hex');
  const sorted = [...VERIFY_KEY.split(','), 'store_passwd']
    .sort()
    .map((key) => `${key}=${key === 'store_passwd' ? storePasswd : body[key] ?? ''}`)
    .join('&');

  return {
    ...body,
    verify_key: VERIFY_KEY,
    verify_sign: crypto.createHash('md5').update(sorted).digest('hex'),
  };
}

async function seedBooking(pricePerNight = 2400, nights = 2) {
  const destination = await Destination.create({
    name: 'Cox\u2019s Bazar',
    description: 'The longest natural sea beach in the world.',
    category_id: '507f1f77bcf86cd799439011',
    location_id: '507f1f77bcf86cd799439012',
  });
  const seeded = await seedHotelWithRoom({
    ownerId: OWNER,
    pricePerNight,
    destinationId: String(destination._id),
  });

  const booking = await Booking.create({
    booking_reference: `BTG-${new mongoose.Types.ObjectId().toHexString().slice(-8)}`,
    booking_type: 'hotel',
    hotel_id: seeded.hotel._id,
    hotel_room_id: seeded.room._id,
    start_date: new Date(`${dateOffset(40)}T00:00:00.000Z`),
    end_date: new Date(`${dateOffset(40 + nights)}T00:00:00.000Z`),
    guest_count: 2,
    room_count: 1,
    total_amount: pricePerNight * nights,
    price_snapshot: {
      currency: 'BDT',
      nights,
      rooms: 1,
      price_per_night: pricePerNight,
      subtotal: pricePerNight * nights,
      total: pricePerNight * nights,
    },
    status: BookingStatus.CONFIRMED,
    user_id: GUEST,
  });

  return { seeded, booking };
}

describe('Payment lifecycle — checkout', () => {
  let gateway: MockGateway;
  const originalFetch = global.fetch;

  beforeAll(async () => {
    await startTestDatabase();
    process.env.SSLCOMMERZ_STORE_ID = STORE_ID;
    process.env.SSLCOMMERZ_STORE_PASSWD = STORE_PASSWORD;
    process.env.SSLCOMMERZ_SANDBOX = 'true';
    initSslcommerz();
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    gateway = mockGateway();
  });

  it('reads the payable amount from the booking price snapshot', () => {
    expect(payableAmount({ total_amount: 9999, price_snapshot: { total: 4800, currency: 'BDT' } }))
      .toEqual({ amountMinor: 480000, amount: 4800, currency: 'BDT' });
  });

  it('falls back to total_amount when no snapshot exists', () => {
    expect(payableAmount({ total_amount: 1500 }).amountMinor).toBe(150000);
  });

  it('refuses a booking with no payable amount', () => {
    expect(() => payableAmount({ total_amount: 0 })).toThrow(/no payable amount/i);
  });

  it('opens a checkout and returns the hosted page URL', async () => {
    const { booking } = await seedBooking();
    gateway.queue({
      status: 'SUCCESS',
      sessionkey: 'SESSION-ABC',
      GatewayPageURL: 'https://sandbox.sslcommerz.com/EasyCheckOut/abc',
      desc: [{ name: 'bKash', type: 'mfs', logo: 'https://example.com/bkash.png' }],
    });

    const session = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    expect(session.gatewayPageUrl).toBe('https://sandbox.sslcommerz.com/EasyCheckOut/abc');
    expect(session.gateway).toBe(GatewayProvider.SSLCOMMERZ);
    expect(session.amountMinor).toBe(480000);
    expect(session.channels).toEqual([
      { name: 'bKash', type: 'mfs', logoUrl: 'https://example.com/bkash.png' },
    ]);
    expect(session.tranId.length).toBeLessThanOrEqual(30);
  });

  it('records the attempt on the payment row and moves it to processing', async () => {
    const { booking } = await seedBooking();
    gateway.queue({ status: 'SUCCESS', sessionkey: 'S1', GatewayPageURL: 'https://gw/1', desc: [] });

    const session = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    const payment = await Payment.findById(session.paymentId);
    expect(payment?.payment_status).toBe(PaymentStatus.PROCESSING);
    expect(payment?.amount_minor).toBe(480000);
    expect(payment?.transactions).toHaveLength(1);
    expect(payment?.transactions[0].tran_id).toBe(session.tranId);
    expect(payment?.transactions[0].sessionkey).toBe('S1');
    expect(payment?.events.map((event) => event.type)).toContain('checkout_initiated');
  });

  it('sends the echoed identifiers and the stay facts the gateway validates', async () => {
    const { booking } = await seedBooking();
    gateway.queue({ status: 'SUCCESS', sessionkey: 'S1', GatewayPageURL: 'https://gw/1', desc: [] });

    const session = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    const body = new URLSearchParams(gateway.captured[0].body);
    expect(body.get('value_a')).toBe(session.paymentId);
    expect(body.get('value_b')).toBe(String(booking._id));
    expect(body.get('value_c')).toBe(booking.booking_reference);
    expect(body.get('total_amount')).toBe('4800.00');

    // The `travel-vertical` profile refuses the session unless all four are sent.
    expect(body.get('hotel_name')).toBe('Test Harbour Hotel');
    expect(body.get('length_of_stay')).toBe('2 days');
    expect(body.get('check_in_time')).toBe('24 hrs');
    expect(body.get('hotel_city')).toBe('Cox\u2019s Bazar');
  });

  it('reuses the payment row on retry instead of breaking the unique index', async () => {
    const { booking } = await seedBooking();

    gateway.queue({ status: 'SUCCESS', sessionkey: 'S1', GatewayPageURL: 'https://gw/1', desc: [] });
    const first = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    gateway.queue({ status: 'SUCCESS', sessionkey: 'S2', GatewayPageURL: 'https://gw/2', desc: [] });
    const second = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    expect(second.paymentId).toBe(first.paymentId);
    expect(second.tranId).not.toBe(first.tranId);

    const payment = await Payment.findById(first.paymentId);
    expect(payment?.transactions).toHaveLength(2);
    expect(await Payment.countDocuments({ booking_id: booking._id })).toBe(1);
  });

  it('marks the attempt failed and rethrows when the gateway refuses', async () => {
    const { booking } = await seedBooking();
    gateway.queue({ status: 'FAILED', failedreason: 'Invalid store' });

    await expect(
      initiateCheckout({ userId: GUEST, role: UserRole.TOURIST }, String(booking._id), {
        customerEmail: 'guest@example.com',
        customerName: 'Test Guest',
      }),
    ).rejects.toThrow(/Invalid store/);

    const payment = await Payment.findOne({ booking_id: booking._id });
    expect(payment?.payment_status).toBe(PaymentStatus.FAILED);
    expect(payment?.transactions[0].status).toBe(PaymentStatus.FAILED);
  });

  it('refuses to pay the same booking twice', async () => {
    const { booking } = await seedBooking();
    await Payment.create({
      booking_id: booking._id,
      amount: 4800,
      amount_minor: 480000,
      currency: 'BDT',
      payment_method: 'sslcommerz',
      payment_status: PaymentStatus.SUCCESSFUL,
      gateway: GatewayProvider.SSLCOMMERZ,
    });

    await expect(
      initiateCheckout({ userId: GUEST, role: UserRole.TOURIST }, String(booking._id), {
        customerEmail: 'guest@example.com',
        customerName: 'Test Guest',
      }),
    ).rejects.toThrow(/already paid/i);
  });

  it('refuses a booking with a cancelled status', async () => {
    const { booking } = await seedBooking();
    await Booking.updateOne({ _id: booking._id }, { status: BookingStatus.CANCELLED });

    await expect(
      initiateCheckout({ userId: GUEST, role: UserRole.TOURIST }, String(booking._id), {
        customerEmail: 'guest@example.com',
        customerName: 'Test Guest',
      }),
    ).rejects.toThrow(/cancelled booking/i);
  });

  it('refuses a tourist paying for someone else\'s booking', async () => {
    const { booking } = await seedBooking();

    await expect(
      initiateCheckout({ userId: OTHER, role: UserRole.TOURIST }, String(booking._id), {
        customerEmail: 'other@example.com',
        customerName: 'Other Guest',
      }),
    ).rejects.toThrow(/your own booking/i);
  });
});

describe('Payment lifecycle — gateway notifications', () => {
  let gateway: MockGateway;
  const originalFetch = global.fetch;

  beforeAll(async () => {
    await startTestDatabase();
    process.env.SSLCOMMERZ_STORE_ID = STORE_ID;
    process.env.SSLCOMMERZ_STORE_PASSWD = STORE_PASSWORD;
    initSslcommerz();
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    gateway = mockGateway();
  });

  /** Drives a booking to `PROCESSING` so a notification has somewhere to land. */
  async function startedPayment() {
    const { booking } = await seedBooking();
    gateway.queue({ status: 'SUCCESS', sessionkey: 'S1', GatewayPageURL: 'https://gw/1', desc: [] });

    const session = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    return { booking, session };
  }

  function validPayload(tranId: string, paymentId: string, bookingId: string, amount = '4800.00') {
    return signedNotification({
      tran_id: tranId,
      val_id: 'VAL-1',
      amount,
      store_amount: '4656.00',
      currency: 'BDT',
      status: 'VALID',
      bank_tran_id: 'BANK-TRAN-1',
      card_brand: 'VISA',
      card_no: '411111XXXXXX1111',
      risk_level: '0',
      risk_title: 'Safe',
      tran_date: '2026-01-05 22:58:21',
      value_a: paymentId,
      value_b: bookingId,
    });
  }

  /**
   * What `/validationserverAPI.php` returns for a captured transaction. The
   * card and bank facts come from here, not from the IPN body.
   */
  function validationResponse(overrides: Record<string, unknown> = {}) {
    return {
      status: 'VALID',
      tran_id: 'unset',
      val_id: 'VAL-1',
      amount: '4800.00',
      store_amount: '4656.00',
      currency: 'BDT',
      bank_tran_id: 'BANK-TRAN-1',
      card_brand: 'VISA',
      card_type: 'VISA-Dutch Bangla',
      card_issuer: 'BRAC Bank',
      card_issuer_country: 'Bangladesh',
      card_no: '411111XXXXXX1111',
      risk_level: '0',
      risk_title: 'Safe',
      tran_date: '2026-01-05 22:58:21',
      ...overrides,
    };
  }

  it('confirms the payment on a valid, signed notification', async () => {
    const { session, booking } = await startedPayment();
    gateway.queue(validationResponse());

    const outcome = await processGatewayNotification(
      validPayload(session.tranId, session.paymentId, String(booking._id)),
    );

    expect(outcome.result).toBe('applied');
    expect(outcome.status).toBe(PaymentStatus.SUCCESSFUL);

    const payment = await Payment.findById(session.paymentId);
    expect(payment?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
    expect(payment?.payment_date).toBeInstanceOf(Date);
    expect(payment?.transaction_reference).toBe(session.tranId);
    expect(payment?.transactions[0].val_id).toBe('VAL-1');
    expect(payment?.transactions[0].bank_tran_id).toBe('BANK-TRAN-1');
    expect(payment?.transactions[0].card_mask).toBe('411111XXXXXX1111');
    expect(payment?.payment_method).toBe(GatewayProvider.SSLCOMMERZ);
  });

  it('treats a replayed notification as a no-op rather than a failure', async () => {
    const { session, booking } = await startedPayment();
    const payload = validPayload(session.tranId, session.paymentId, String(booking._id));

    gateway.queue({ status: 'VALID', amount: '4800.00', currency: 'BDT' });
    await processGatewayNotification(payload);

    gateway.queue({ status: 'VALID', amount: '4800.00', currency: 'BDT' });
    const replay = await processGatewayNotification(payload);

    expect(replay.result).toBe('noop');
    expect(replay.status).toBe(PaymentStatus.SUCCESSFUL);

    const payment = await Payment.findById(session.paymentId);
    expect(payment?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
    expect(payment?.events.filter((event) => event.type === 'duplicate_notification')).toHaveLength(1);
  });

  it('still confirms when the gateway reports an already-validated transaction', async () => {
    const { session, booking } = await startedPayment();
    gateway.queue({ status: 'VALIDATED', amount: '4800.00', currency: 'BDT' });

    const outcome = await processGatewayNotification(
      validPayload(session.tranId, session.paymentId, String(booking._id)),
    );

    expect(outcome.result).toBe('applied');
    expect(outcome.status).toBe(PaymentStatus.SUCCESSFUL);
  });

  it('rejects a notification whose amount does not match the booking', async () => {
    const { session, booking } = await startedPayment();
    gateway.queue({ status: 'VALID', amount: '10.00', currency: 'BDT' });

    const outcome = await processGatewayNotification(
      validPayload(session.tranId, session.paymentId, String(booking._id), '10.00'),
    );

    expect(outcome.result).toBe('ignored');
    expect(outcome.reason).toMatch(/does not match/i);

    const payment = await Payment.findById(session.paymentId);
    expect(payment?.payment_status).toBe(PaymentStatus.PROCESSING);
    expect(payment?.events.some((event) => event.type === 'amount_mismatch')).toBe(true);
  });

  it('rejects a forged signature without touching the payment', async () => {
    const { session, booking } = await startedPayment();
    const payload = validPayload(session.tranId, session.paymentId, String(booking._id));
    payload.verify_sign = '0'.repeat(32);

    const outcome = await processGatewayNotification(payload);

    expect(outcome.result).toBe('ignored');
    expect(outcome.reason).toBe('signature rejected');

    const payment = await Payment.findById(session.paymentId);
    expect(payment?.payment_status).toBe(PaymentStatus.PROCESSING);
    expect(payment?.events.some((event) => event.type === 'signature_rejected')).toBe(true);
  });

  it('rejects a tampered amount that no longer matches its signature', async () => {
    const { session, booking } = await startedPayment();
    const payload = validPayload(session.tranId, session.paymentId, String(booking._id));
    payload.amount = '1.00';

    const outcome = await processGatewayNotification(payload);
    expect(outcome.reason).toBe('signature rejected');
  });

  // A failed, cancelled or expired attempt is reported before any money moves,
  // so the gateway sends no `val_id` and no order validation is attempted. The
  // body is still signed, which is what makes it trustworthy.
  function terminalPayload(
    status: string,
    tranId: string,
    paymentId: string,
    bookingId: string,
  ) {
    return signedNotification({
      tran_id: tranId,
      val_id: '',
      amount: '4800.00',
      store_amount: '0.00',
      currency: 'BDT',
      status,
      bank_tran_id: '',
      card_brand: '',
      card_no: '',
      risk_level: '',
      risk_title: '',
      tran_date: '2026-01-05 22:58:21',
      value_a: paymentId,
      value_b: bookingId,
    });
  }

  it('marks the payment failed when the gateway reports a failure', async () => {
    const { session, booking } = await startedPayment();

    const outcome = await processGatewayNotification(
      terminalPayload('FAILED', session.tranId, session.paymentId, String(booking._id)),
    );

    expect(outcome.result).toBe('failed');
    const payment = await Payment.findById(session.paymentId);
    expect(payment?.payment_status).toBe(PaymentStatus.FAILED);
  });

  it('records a cancelled checkout as cancelled', async () => {
    const { session, booking } = await startedPayment();

    const outcome = await processGatewayNotification(
      terminalPayload('CANCELLED', session.tranId, session.paymentId, String(booking._id)),
    );

    expect(outcome.result).toBe('cancelled');
    expect((await Payment.findById(session.paymentId))?.payment_status).toBe(PaymentStatus.CANCELLED);
  });

  it('records an expired session as expired', async () => {
    const { session, booking } = await startedPayment();

    const outcome = await processGatewayNotification(
      terminalPayload('EXPIRED', session.tranId, session.paymentId, String(booking._id)),
    );

    expect(outcome.result).toBe('expired');
    expect((await Payment.findById(session.paymentId))?.payment_status).toBe(PaymentStatus.EXPIRED);
  });

  it('ignores a notification for a transaction we never opened', async () => {
    const outcome = await processGatewayNotification(
      signedNotification({ tran_id: 'NOPE-1', val_id: 'V', amount: '1.00', status: 'VALID' }),
    );

    expect(outcome.result).toBe('ignored');
    expect(outcome.reason).toBe('unknown transaction');
  });

  it('fails the payment when the gateway deems the transaction invalid', async () => {
    const { session, booking } = await startedPayment();
    gateway.queue({ status: 'INVALID_TRANSACTION' });

    const outcome = await processGatewayNotification(
      validPayload(session.tranId, session.paymentId, String(booking._id)),
    );

    expect(outcome.result).toBe('failed');
    expect((await Payment.findById(session.paymentId))?.payment_status).toBe(PaymentStatus.FAILED);
  });

  it('allows a retry after a failed attempt', async () => {
    const { session, booking } = await startedPayment();

    const failed = validPayload(session.tranId, session.paymentId, String(booking._id));
    failed.status = 'FAILED';
    failed.val_id = '';
    await processGatewayNotification(failed);

    gateway.queue({ status: 'SUCCESS', sessionkey: 'S2', GatewayPageURL: 'https://gw/2', desc: [] });
    const retry = await initiateCheckout(
      { userId: GUEST, role: UserRole.TOURIST },
      String(booking._id),
      { customerEmail: 'guest@example.com', customerName: 'Test Guest' },
    );

    expect(retry.paymentId).toBe(session.paymentId);
    expect((await Payment.findById(session.paymentId))?.payment_status).toBe(PaymentStatus.PROCESSING);
  });
});

describe('Payment lifecycle — refunds', () => {
  let gateway: MockGateway;
  const originalFetch = global.fetch;

  beforeAll(async () => {
    await startTestDatabase();
    process.env.SSLCOMMERZ_STORE_ID = STORE_ID;
    process.env.SSLCOMMERZ_STORE_PASSWD = STORE_PASSWORD;
    initSslcommerz();
  });

  afterAll(async () => {
    global.fetch = originalFetch;
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    gateway = mockGateway();
  });

  /** A payment already captured through the gateway. */
  async function capturedPayment() {
    const { booking } = await seedBooking();

    const payment = await Payment.create({
      booking_id: booking._id,
      amount: 4800,
      amount_minor: 480000,
      currency: 'BDT',
      payment_method: 'sslcommerz',
      payment_status: PaymentStatus.SUCCESSFUL,
      payment_date: new Date(),
      gateway: GatewayProvider.SSLCOMMERZ,
      transactions: [
        {
          tran_id: 'TRAN-1',
          provider: GatewayProvider.SSLCOMMERZ,
          amount_minor: 480000,
          currency: 'BDT',
          status: PaymentStatus.SUCCESSFUL,
          bank_tran_id: 'BANK-1',
          val_id: 'VAL-1',
          initiated_at: new Date(),
        },
      ],
    });

    return { booking, payment };
  }

  it('issues a full refund when no amount is given', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

    const result = await initiateRefund(payment, {
      reason: 'Guest cancelled the stay',
      actorId: OWNER,
    });

    expect(result.amountMinor).toBe(480000);
    expect(result.status).toBe(RefundStatus.PROCESSING);

    const reloaded = await Payment.findById(payment._id);
    expect(reloaded?.refunds).toHaveLength(1);
    expect(reloaded?.refunds[0].gateway_refund_ref_id).toBe('REF-1');
  });

  it('sends the gateway reference and the refund reference to the gateway', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

    const result = await initiateRefund(payment, { reason: 'Guest cancelled the stay', actorId: OWNER });

    const query = new URLSearchParams(gateway.captured[0].url.split('?')[1]);
    expect(query.get('bank_tran_id')).toBe('BANK-1');
    expect(query.get('refund_trans_id')).toBe(result.refundReference);
    expect(query.get('refund_amount')).toBe('4800.00');
  });

  it('accumulates partial refunds and marks the payment partially refunded', async () => {
    const { payment } = await capturedPayment();

    gateway.queue({ APIConnect: 'DONE', status: 'refunded', refund_ref_id: 'REF-1' });
    await initiateRefund(payment, { amountMinor: 100000, reason: 'One night refunded', actorId: OWNER });

    const afterFirst = await Payment.findById(payment._id);
    expect(afterFirst?.refunded_minor).toBe(100000);
    expect(afterFirst?.payment_status).toBe(PaymentStatus.PARTIALLY_REFUNDED);

    gateway.queue({ APIConnect: 'DONE', status: 'refunded', refund_ref_id: 'REF-2' });
    await initiateRefund(afterFirst!, { amountMinor: 380000, reason: 'Remainder refunded', actorId: OWNER });

    const afterSecond = await Payment.findById(payment._id);
    expect(afterSecond?.refunded_minor).toBe(480000);
    expect(afterSecond?.payment_status).toBe(PaymentStatus.REFUNDED);
  });

  it('refuses a refund larger than the refundable balance', async () => {
    const { payment } = await capturedPayment();

    await expect(
      initiateRefund(payment, { amountMinor: 480001, reason: 'Too much', actorId: OWNER }),
    ).rejects.toThrow(/cannot exceed/i);
  });

  it('refuses a second refund once the payment is fully refunded', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'DONE', status: 'refunded', refund_ref_id: 'REF-1' });
    const first = await initiateRefund(payment, {
      amountMinor: 480000,
      reason: 'Full refund',
      actorId: OWNER,
    });
    expect(first.status).toBe(RefundStatus.SUCCEEDED);

    const reloaded = await Payment.findById(payment._id);
    await expect(
      initiateRefund(reloaded!, { reason: 'Again', actorId: OWNER }),
    ).rejects.toThrow(/fully refunded/i);
  });

  it('refuses to refund money that was never captured', async () => {
    const { booking } = await seedBooking();
    const pending = await Payment.create({
      booking_id: booking._id,
      amount: 4800,
      amount_minor: 480000,
      currency: 'BDT',
      payment_method: 'sslcommerz',
      payment_status: PaymentStatus.PROCESSING,
      gateway: GatewayProvider.SSLCOMMERZ,
    });

    await expect(
      initiateRefund(pending, { reason: 'Refund please', actorId: OWNER }),
    ).rejects.toThrow(/captured money/i);
  });

  it('refuses a refund when the gateway never gave a bank transaction id', async () => {
    const { booking } = await seedBooking();
    const manual = await Payment.create({
      booking_id: booking._id,
      amount: 4800,
      amount_minor: 480000,
      currency: 'BDT',
      payment_method: 'sslcommerz',
      payment_status: PaymentStatus.SUCCESSFUL,
      gateway: GatewayProvider.SSLCOMMERZ,
    });

    await expect(
      initiateRefund(manual, { reason: 'Refund please', actorId: OWNER }),
    ).rejects.toThrow(/no gateway reference/i);
  });

  it('marks the refund failed when the gateway rejects it', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'FAILED', status: 'failed', errorReason: 'Insufficient balance' });

    const result = await initiateRefund(payment, { reason: 'Guest cancelled', actorId: OWNER });

    expect(result.status).toBe(RefundStatus.FAILED);
    const reloaded = await Payment.findById(payment._id);
    expect(reloaded?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
    expect(reloaded?.refunded_minor).toBe(0);
    expect(reloaded?.refunds[0].failure_reason).toBe('Insufficient balance');
  });

  it('settles a pending refund when the gateway later reports it refunded', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'DONE', status: 'processing', refund_ref_id: 'REF-9' });

    const started = await initiateRefund(payment, {
      amountMinor: 200000,
      reason: 'Partial refund',
      actorId: OWNER,
    });
    expect(started.status).toBe(RefundStatus.PROCESSING);

    gateway.queue({ APIConnect: 'DONE', status: 'refunded', refund_ref_id: 'REF-9' });
    const refreshed = await refreshRefund(
      (await Payment.findById(payment._id))!,
      started.refundReference,
    );

    expect(refreshed.status).toBe(RefundStatus.SUCCEEDED);
    const reloaded = await Payment.findById(payment._id);
    expect(reloaded?.refunded_minor).toBe(200000);
    expect(reloaded?.payment_status).toBe(PaymentStatus.PARTIALLY_REFUNDED);
  });

  it('cancels a refund the gateway reports as cancelled', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'DONE', status: 'processing', refund_ref_id: 'REF-8' });
    const started = await initiateRefund(payment, { reason: 'Partial refund', actorId: OWNER });

    gateway.queue({ APIConnect: 'DONE', status: 'cancelled', refund_ref_id: 'REF-8' });
    const refreshed = await refreshRefund(
      (await Payment.findById(payment._id))!,
      started.refundReference,
    );

    expect(refreshed.status).toBe(RefundStatus.CANCELLED);
    expect((await Payment.findById(payment._id))?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
  });

  it('refuses to poll a refund the gateway never accepted', async () => {
    const { payment } = await capturedPayment();
    gateway.queue({ APIConnect: 'FAILED', status: 'failed', errorReason: 'Rejected' });
    const failed = await initiateRefund(payment, { reason: 'Guest cancelled', actorId: OWNER });

    await expect(
      refreshRefund((await Payment.findById(payment._id))!, failed.refundReference),
    ).rejects.toThrow(/nothing to poll/i);
  });
});
