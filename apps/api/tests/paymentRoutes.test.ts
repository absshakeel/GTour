import crypto from 'crypto';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/server';
import Booking from '../src/models/Booking';
import Payment from '../src/models/Payment';
import {
  BookingStatus,
  GatewayProvider,
  PaymentStatus,
  RefundStatus,
  UserRole,
} from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import { dateOffset, seedHotelWithRoom, tokenFor } from './helpers/fixtures';
import { initSslcommerz } from '../src/config/sslcommerz';

const OWNER = '64b000000000000000000051';
const GUEST = '64b000000000000000000052';
const OTHER_GUEST = '64b000000000000000000053';
const ADMIN = '64b000000000000000000054';

const STORE_ID = 'routestore';
const STORE_PASSWORD = 'routepass';

const CHECKOUT_URL = '/api/v1/payments/checkout';

/** The CSV of field names SSLCommerz echoes back in `verify_key`. */
const VERIFY_KEY =
  'amount,bank_tran_id,card_no,currency,status,store_amount,store_id,tran_id,val_id,value_a,value_b';

function auth(userId: string, role: UserRole) {
  return `Bearer ${tokenFor(userId, role)}`;
}

interface MockGateway {
  captured: { url: string; body: string }[];
  queue: (payload: unknown) => void;
}

/** Scripted stand-in for the SSLCommerz HTTP API. */
function mockGateway(): MockGateway {
  const queue: unknown[] = [];
  const captured: { url: string; body: string }[] = [];

  global.fetch = jest.fn(async (url: unknown, options: RequestInit = {}) => {
    captured.push({ url: String(url), body: String(options.body ?? '') });
    const payload = queue.length ? queue.shift() : { status: 'VALID' };
    return { ok: true, status: 200, text: async () => JSON.stringify(payload) } as Response;
  }) as unknown as typeof fetch;

  return { captured, queue: (payload) => queue.push(payload) };
}

/** A signed IPN body, computed the way SSLCommerz computes it. */
function signedNotification(fields: Record<string, string>): Record<string, string> {
  const body: Record<string, string> = { ...fields, store_id: STORE_ID };
  const storePasswd = crypto.createHash('md5').update(STORE_PASSWORD).digest('hex');

  const sorted = [...VERIFY_KEY.split(','), 'store_passwd']
    .sort()
    .map((key) => `${key}=${key === 'store_passwd' ? storePasswd : (body[key] ?? '')}`)
    .join('&');

  return {
    ...body,
    verify_key: VERIFY_KEY,
    verify_sign: crypto.createHash('md5').update(sorted).digest('hex'),
  };
}

/** What `/validationserverAPI.php` returns for a captured transaction. */
function validationResponse(overrides: Record<string, unknown> = {}) {
  return {
    status: 'VALID',
    tran_id: 'unused',
    val_id: 'VAL-1',
    amount: '4800.00',
    store_amount: '4656.00',
    currency: 'BDT',
    bank_tran_id: 'BANK-1',
    card_type: 'VISA-BDT',
    card_brand: 'VISA',
    card_no: '411111XXXXXX1111',
    card_issuer: 'BRAC Bank',
    risk_level: '0',
    risk_title: 'Safe',
    tran_date: '2026-01-05 22:58:21',
    ...overrides,
  };
}

async function seedBooking(userId = GUEST, ownerId = OWNER) {
  const seeded = await seedHotelWithRoom({ ownerId, pricePerNight: 2400 });

  return Booking.create({
    booking_reference: `BTG-${new mongoose.Types.ObjectId().toHexString().slice(-8)}`,
    booking_type: 'hotel',
    hotel_id: seeded.hotel._id,
    hotel_room_id: seeded.room._id,
    start_date: new Date(`${dateOffset(40)}T00:00:00.000Z`),
    end_date: new Date(`${dateOffset(42)}T00:00:00.000Z`),
    guest_count: 2,
    room_count: 1,
    total_amount: 4800,
    price_snapshot: {
      currency: 'BDT',
      nights: 2,
      rooms: 1,
      price_per_night: 2400,
      subtotal: 4800,
      total: 4800,
    },
    status: BookingStatus.CONFIRMED,
    user_id: userId,
  });
}

describe('Payment gateway routes', () => {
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

  describe('POST /payments/checkout', () => {
    it('requires authentication', async () => {
      const booking = await seedBooking();

      const response = await request(app)
        .post(CHECKOUT_URL)
        .send({ booking_id: String(booking._id), accept_terms: true });

      expect(response.status).toBe(401);
    });

    it('requires the terms to be accepted', async () => {
      const booking = await seedBooking();

      const response = await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id) });

      expect(response.status).toBe(400);
    });

    it('opens a hosted session for a guest’s own booking', async () => {
      const booking = await seedBooking();
      gateway.queue({
        status: 'SUCCESS',
        sessionkey: 'SESSION-1',
        GatewayPageURL: 'https://sandbox.sslcommerz.com/gw/1',
        desc: [{ name: 'bKash', type: 'mfs', logo: 'https://cdn/bkash.png' }],
      });

      const response = await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), accept_terms: true });

      expect(response.status).toBe(201);
      expect(response.body.checkout.gatewayPageUrl).toBe('https://sandbox.sslcommerz.com/gw/1');
      expect(response.body.checkout.amountMinor).toBe(480000);
      expect(response.body.checkout.gateway).toBe(GatewayProvider.SSLCOMMERZ);
    });

    it('never takes the amount from the request body', async () => {
      const booking = await seedBooking();
      gateway.queue({
        status: 'SUCCESS',
        sessionkey: 'S',
        GatewayPageURL: 'https://gw/2',
        desc: [],
      });

      const response = await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), accept_terms: true, amount: 1 });

      expect(response.status).toBe(201);
      expect(response.body.checkout.amountMinor).toBe(480000);

      const sent = new URLSearchParams(gateway.captured[0].body);
      expect(sent.get('total_amount')).toBe('4800.00');
    });

    it('hands the gateway return URLs that resolve to a real route', async () => {
      const booking = await seedBooking();
      gateway.queue({
        status: 'SUCCESS',
        sessionkey: 'S',
        GatewayPageURL: 'https://gw/3',
        desc: [],
      });

      await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), accept_terms: true });

      const sent = new URLSearchParams(gateway.captured[0].body);
      const paymentId = String((await Payment.findOne({ booking_id: booking._id }))?._id);

      // These are what SSLCommerz navigates the customer to. They must carry
      // the `/api/v1` mount prefix, or the gateway lands the browser on an
      // unregistered path and the payment is never settled.
      for (const [field, outcome] of [
        ['success_url', 'success'],
        ['fail_url', 'fail'],
        ['cancel_url', 'cancel'],
      ] as const) {
        expect(sent.get(field)).toMatch(
          new RegExp(`^https?://[^/]+/api/v1/payments/return/${paymentId}\\?outcome=${outcome}$`),
        );
      }
    });

    it('refuses a checkout for another guest’s booking', async () => {
      const booking = await seedBooking();

      const response = await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(OTHER_GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), accept_terms: true });

      expect(response.status).toBe(403);
    });

    it('refuses to charge a booking that is already paid', async () => {
      const booking = await seedBooking();
      await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.SUCCESSFUL,
      });

      const response = await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), accept_terms: true });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('ALREADY_PAID');
    });
  });

  describe('GET /payments/checkout/quote', () => {
    it('returns the server-calculated total', async () => {
      const booking = await seedBooking();

      const response = await request(app)
        .get(`${CHECKOUT_URL}/quote/${String(booking._id)}`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(200);
      expect(response.body.quote.amount).toBe(4800);
      expect(response.body.quote.currency).toBe('BDT');
      expect(response.body.quote.payment_status).toBeNull();
      expect(response.body.quote.refundable).toBe(0);
    });

    it('reports the refundable balance of a refunded payment', async () => {
      const booking = await seedBooking();
      await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.PARTIALLY_REFUNDED,
        refunded_minor: 120000,
      });

      const response = await request(app)
        .get(`${CHECKOUT_URL}/quote/${String(booking._id)}`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(200);
      expect(response.body.quote.refundable).toBe(3600);
    });

    it('hides another guest’s booking', async () => {
      const booking = await seedBooking();

      const response = await request(app)
        .get(`${CHECKOUT_URL}/quote/${String(booking._id)}`)
        .set('Authorization', auth(OTHER_GUEST, UserRole.TOURIST));

      expect(response.status).toBe(403);
    });

    it('rejects a malformed booking id', async () => {
      const response = await request(app)
        .get(`${CHECKOUT_URL}/quote/not-an-id`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(400);
    });
  });

  describe('POST /payments/ipn', () => {
    async function startedPayment() {
      const booking = await seedBooking();
      gateway.queue({
        status: 'SUCCESS',
        sessionkey: 'SESSION-IPN',
        GatewayPageURL: 'https://gw/ipn',
        desc: [],
      });

      const response = await request(app)
        .post(CHECKOUT_URL)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), accept_terms: true });

      const payment = await Payment.findById(response.body.checkout.paymentId);
      const tranId = String(payment?.transactions[0].tran_id);

      return { booking, paymentId: String(payment?._id), tranId };
    }

    /** A signed notification for a real transaction. */
    function validPayload(tranId: string, paymentId: string, bookingId: string) {
      return signedNotification({
        status: 'VALID',
        tran_id: tranId,
        val_id: 'VAL-1',
        amount: '4800.00',
        store_amount: '4656.00',
        currency: 'BDT',
        bank_tran_id: 'BANK-1',
        card_no: '411111XXXXXX1111',
        value_a: paymentId,
        value_b: bookingId,
      });
    }

    it('is public — the gateway holds no session', async () => {
      const booking = await seedBooking();
      expect(booking).toBeDefined();

      const response = await request(app).post('/api/v1/payments/ipn').send({});

      expect(response.status).toBe(200);
      expect(response.body.result).toBe('ignored');
    });

    it('settles the booking on a signed, validated notification', async () => {
      const { booking, paymentId, tranId } = await startedPayment();
      const payload = validPayload(tranId, paymentId, String(booking._id));
      gateway.queue(validationResponse({ tran_id: tranId, val_id: 'VAL-1' }));

      const response = await request(app).post('/api/v1/payments/ipn').send(payload);

      expect(response.status).toBe(200);
      expect(response.body.result).toBe('applied');

      const payment = await Payment.findById(paymentId);
      expect(payment?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
      expect(payment?.transactions[0].bank_tran_id).toBe('BANK-1');
    });

    it('ignores a notification whose signature does not match', async () => {
      const { booking, paymentId, tranId } = await startedPayment();
      gateway.queue(validationResponse({ tran_id: tranId }));

      const response = await request(app)
        .post('/api/v1/payments/ipn')
        .send({ ...validPayload(tranId, paymentId, String(booking._id)), verify_sign: 'deadbeef' });

      expect(response.status).toBe(200);
      expect(response.body.result).toBe('ignored');

      const payment = await Payment.findById(paymentId);
      expect(payment?.payment_status).toBe(PaymentStatus.PROCESSING);
    });

    it('refuses to settle at an amount that does not match the snapshot', async () => {
      const { booking, paymentId, tranId } = await startedPayment();
      gateway.queue(validationResponse({ tran_id: tranId, amount: '1.00' }));

      const response = await request(app)
        .post('/api/v1/payments/ipn')
        .send(
          signedNotification({
            status: 'VALID',
            tran_id: tranId,
            val_id: 'VAL-1',
            amount: '1.00',
            currency: 'BDT',
            value_a: paymentId,
            value_b: String(booking._id),
          }),
        );

      expect(response.status).toBe(200);
      expect(response.body.result).toBe('ignored');

      const payment = await Payment.findById(paymentId);
      expect(payment?.payment_status).toBe(PaymentStatus.PROCESSING);
    });

    it('is idempotent when the gateway retries', async () => {
      const { booking, paymentId, tranId } = await startedPayment();
      const payload = validPayload(tranId, paymentId, String(booking._id));

      gateway.queue(validationResponse({ tran_id: tranId, val_id: 'VAL-1' }));
      const first = await request(app).post('/api/v1/payments/ipn').send(payload);

      gateway.queue(validationResponse({ tran_id: tranId, val_id: 'VAL-1' }));
      const second = await request(app).post('/api/v1/payments/ipn').send(payload);

      expect(first.body.result).toBe('applied');
      expect(second.body.result).toBe('noop');

      const payment = await Payment.findById(paymentId);
      expect(payment?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
    });

    it('marks the payment failed on a FAILED status', async () => {
      const { booking, paymentId, tranId } = await startedPayment();

      const response = await request(app)
        .post('/api/v1/payments/ipn')
        .send(
          signedNotification({
            status: 'FAILED',
            tran_id: tranId,
            val_id: '',
            amount: '4800.00',
            currency: 'BDT',
            value_a: paymentId,
            value_b: String(booking._id),
          }),
        );

      expect(response.status).toBe(200);
      expect(response.body.result).toBe('failed');

      const payment = await Payment.findById(paymentId);
      expect(payment?.payment_status).toBe(PaymentStatus.FAILED);
    });
  });

  describe('GET|POST /payments/return/:paymentId', () => {
    it('redirects to the failure page for an unreadable body', async () => {
      const booking = await seedBooking();
      const payment = await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.PROCESSING,
      });

      const response = await request(app).get(
        `/api/v1/payments/return/${String(payment._id)}?status=FAILED`,
      );

      expect(response.status).toBe(302);
      expect(response.headers.location).toContain('/payments/');
    });

    it('redirects the browser rather than returning JSON', async () => {
      const booking = await seedBooking();
      const payment = await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.PROCESSING,
      });

      const response = await request(app).post(`/api/v1/payments/return/${String(payment._id)}`);

      expect(response.status).toBe(302);
    });

    it('answers a browser navigation from the gateway even though its origin is unknown', async () => {
      // A cross-site navigation back from the hosted page sends `Origin: null`
      // or the gateway's own origin; neither is a configured CORS origin. The
      // route sits above the CORS gate precisely so this still redirects.
      const booking = await seedBooking();
      const payment = await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.PROCESSING,
      });
      const url = `/api/v1/payments/return/${String(payment._id)}?outcome=success`;

      for (const origin of ['null', 'https://sandbox.sslcommerz.com']) {
        const response = await request(app).get(url).set('Origin', origin);

        expect(response.status).toBe(302);
        expect(response.headers.location).toContain('/payments/return/');
      }
    });

    it('redirects with the booking id the web page can actually read', async () => {
      const booking = await seedBooking();
      const payment = await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.PROCESSING,
      });

      const response = await request(app).get(
        `/api/v1/payments/return/${String(payment._id)}?outcome=success`,
      );

      // The landing page reads booking-scoped endpoints, so a payment id here
      // would resolve to nothing and render an error to a paid customer.
      expect(response.headers.location).toContain(`/payments/return/${String(booking._id)}`);
      expect(response.headers.location).not.toContain(String(payment._id));
    });
  });

  describe('refunds', () => {
    async function capturedPayment(bookingUserId = GUEST) {
      const booking = await seedBooking(bookingUserId);

      return Payment.create({
        booking_id: booking._id,
        amount: 4800,
        amount_minor: 480000,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.SUCCESSFUL,
        gateway: GatewayProvider.SSLCOMMERZ,
        transactions: [
          {
            tran_id: 'TRX-1',
            provider: GatewayProvider.SSLCOMMERZ,
            amount_minor: 480000,
            currency: 'BDT',
            status: PaymentStatus.SUCCESSFUL,
            val_id: 'VAL-1',
            bank_tran_id: 'BANK-1',
            initiated_at: new Date(),
            completed_at: new Date(),
          },
        ],
      });
    }

    it('refunds through the gateway for the owning provider', async () => {
      const payment = await capturedPayment();
      gateway.queue({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER))
        .send({ reason: 'Room unavailable on arrival' });

      expect(response.status).toBe(201);
      expect(response.body.refund.status).toBe(RefundStatus.PROCESSING);

      const updated = await Payment.findById(payment._id);
      expect(updated?.refunds[0].gateway_refund_ref_id).toBe('REF-1');
    });

    it('refuses a refund from an unrelated guest', async () => {
      const payment = await capturedPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(OTHER_GUEST, UserRole.TOURIST))
        .send({ reason: 'I want my money back' });

      expect(response.status).toBe(403);
    });

    it('rejects a refund reason that is too short', async () => {
      const payment = await capturedPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ reason: 'no' });

      expect(response.status).toBe(400);
    });

    it('refuses to refund more than was captured', async () => {
      const payment = await capturedPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ amount: 9999, reason: 'Full refund requested by guest' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('REFUND_EXCEEDS_CAPTURED');
    });

    it('lists the refunds on a payment', async () => {
      const payment = await capturedPayment();
      gateway.queue({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

      await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ reason: 'Goodwill refund for the guest' });

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.refunds).toHaveLength(1);
    });

    it('lets the guest read their own refund trail', async () => {
      const payment = await capturedPayment();
      gateway.queue({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

      await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ reason: 'Goodwill refund for the guest' });

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(200);
      expect(response.body.refunds).toHaveLength(1);
    });

    it('hides the refund trail from an unrelated guest', async () => {
      const payment = await capturedPayment();

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(OTHER_GUEST, UserRole.TOURIST));

      expect(response.status).toBe(403);
    });

    it('refuses to let the paying guest issue a refund', async () => {
      const payment = await capturedPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ reason: 'I want my money back' });

      expect(response.status).toBe(403);
    });

    it('settles a processing refund when it is polled', async () => {
      const payment = await capturedPayment();
      gateway.queue({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

      const started = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ reason: 'Refund requested by the guest' });

      const reference = String(started.body.refund.refundReference);
      gateway.queue({ APIConnect: 'DONE', status: 'refunded', refund_ref_id: 'REF-1' });

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds/${reference}/refresh`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.payment.payment_status).toBe(PaymentStatus.REFUNDED);
    });

    it('404s on an unknown refund reference', async () => {
      const payment = await capturedPayment();

      const response = await request(app)
        .post(`/api/v1/payments/${String(payment._id)}/refunds/GTR-nope/refresh`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(404);
    });
  });

  describe('GET /payments', () => {
    /** A captured settlement against a booking owned by `ownerId`. */
    async function captured(
      ownerId: string,
      guestId = GUEST,
      amountMinor = 480000,
      extra: Record<string, unknown> = {},
    ) {
      const booking = await seedBooking(guestId, ownerId);

      return Payment.create({
        booking_id: booking._id,
        amount: amountMinor / 100,
        amount_minor: amountMinor,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.SUCCESSFUL,
        gateway: GatewayProvider.SSLCOMMERZ,
        ...extra,
      });
    }

    it('gives an admin every settlement on the platform', async () => {
      await captured(OWNER);
      await captured('64b000000000000000000055', OTHER_GUEST);

      const response = await request(app)
        .get('/api/v1/payments')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(2);
    });

    it('refuses a provider that is not an admin', async () => {
      const response = await request(app)
        .get('/api/v1/payments')
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER));

      expect(response.status).toBe(403);
    });

    it('narrows the ledger by payment status', async () => {
      await captured(OWNER);
      await Payment.create({
        booking_id: (await seedBooking(OTHER_GUEST, OWNER))._id,
        amount: 1000,
        amount_minor: 100000,
        currency: 'BDT',
        payment_method: 'manual',
        payment_status: PaymentStatus.PENDING,
      });

      const response = await request(app)
        .get('/api/v1/payments?payment_status=pending')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.payments[0].payment_status).toBe(PaymentStatus.PENDING);
    });

    it('finds a row by its invoice number as well as its reference', async () => {
      await captured(OWNER, GUEST, 480000, { invoice_number: 'GT-2026-000123' });

      const response = await request(app)
        .get('/api/v1/payments?search=000123')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.payments[0].invoice_number).toBe('GT-2026-000123');
    });

    it('paginates while reporting the total across every page', async () => {
      await captured(OWNER);
      await captured(OWNER, OTHER_GUEST);

      const response = await request(app)
        .get('/api/v1/payments?limit=1')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.pagination).toMatchObject({ page: 1, limit: 1, total: 2, pages: 2 });
    });

    it('returns the newest settlement first', async () => {
      await captured(OWNER, GUEST, 100000, { transaction_reference: 'OLDER' });
      await captured(OWNER, OTHER_GUEST, 200000, { transaction_reference: 'NEWER' });

      // `createdAt` is managed by Mongoose, so the fixture dates are written
      // straight to the collection to pin a deterministic order.
      const raw = Payment.collection;
      await raw.updateOne(
        { transaction_reference: 'OLDER' },
        { $set: { createdAt: new Date('2026-01-01T00:00:00.000Z') } },
      );
      await raw.updateOne(
        { transaction_reference: 'NEWER' },
        { $set: { createdAt: new Date('2026-02-01T00:00:00.000Z') } },
      );

      const response = await request(app)
        .get('/api/v1/payments')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(
        response.body.payments.map(
          (row: { transaction_reference: string }) => row.transaction_reference,
        ),
      ).toEqual(['NEWER', 'OLDER']);
    });
  });

  describe('GET /payments/provider', () => {
    /** A captured settlement against a booking owned by `ownerId`. */
    async function capturedFor(ownerId: string, guestId = GUEST, amountMinor = 480000) {
      const booking = await seedBooking(guestId, ownerId);

      return Payment.create({
        booking_id: booking._id,
        amount: amountMinor / 100,
        amount_minor: amountMinor,
        currency: 'BDT',
        payment_method: GatewayProvider.SSLCOMMERZ,
        payment_status: PaymentStatus.SUCCESSFUL,
        gateway: GatewayProvider.SSLCOMMERZ,
      });
    }

    it('lists the settlements for the resources the caller owns', async () => {
      await capturedFor(OWNER);

      const response = await request(app)
        .get('/api/v1/payments/provider')
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.summary.captured_minor).toBe(480000);
    });

    it('never leaks another provider’s settlements', async () => {
      const stranger = '64b000000000000000000055';
      await capturedFor(stranger, OTHER_GUEST);

      const response = await request(app)
        .get('/api/v1/payments/provider')
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(0);
      expect(response.body.summary.captured_minor).toBe(0);
    });

    it('returns an empty ledger for a provider that owns nothing', async () => {
      const response = await request(app)
        .get('/api/v1/payments/provider')
        .set('Authorization', auth('64b000000000000000000056', UserRole.HOTEL_OWNER));

      expect(response.status).toBe(200);
      expect(response.body.pagination.total).toBe(0);
    });

    it('gives an admin the global ledger', async () => {
      await capturedFor(OWNER);
      await capturedFor('64b000000000000000000055', OTHER_GUEST);

      const response = await request(app)
        .get('/api/v1/payments/provider')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.pagination.total).toBe(2);
    });

    it('refuses a guest with no provider role', async () => {
      const response = await request(app)
        .get('/api/v1/payments/provider')
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(403);
    });

    it('totals every matching row rather than the current page', async () => {
      await capturedFor(OWNER, GUEST, 480000);
      await capturedFor(OWNER, OTHER_GUEST, 120000);

      const response = await request(app)
        .get('/api/v1/payments/provider?limit=1')
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.summary.captured_minor).toBe(600000);
    });
  });
});
