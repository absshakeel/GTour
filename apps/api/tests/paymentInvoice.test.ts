import crypto from 'crypto';
import fs from 'fs';
import mongoose from 'mongoose';
import request from 'supertest';
import app from '../src/server';
import Booking from '../src/models/Booking';
import Payment from '../src/models/Payment';
import User from '../src/models/User';
import { initMailer, setTransporter } from '../src/config/mailer';
import { initSslcommerz } from '../src/config/sslcommerz';
import { ensureInvoice, ensureInvoiceNumber } from '../src/services/payment/invoice.service';
import { sendPaymentNotice } from '../src/services/payment/notification.service';
import { processGatewayNotification } from '../src/services/payment/paymentLifecycle.service';
import {
  BookingStatus,
  GatewayProvider,
  PaymentStatus,
  UserRole,
} from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import { dateOffset, seedHotelWithRoom, tokenFor } from './helpers/fixtures';

const OWNER = '64b000000000000000000061';
const GUEST = '64b000000000000000000062';
const ADMIN = '64b000000000000000000063';
const STRANGER = '64b000000000000000000064';

const STORE_ID = 'invstore';
const STORE_PASSWORD = 'invpass';
const INVOICE_DIR = 'tmp/test-invoices';

const VERIFY_KEY =
  'amount,bank_tran_id,card_no,currency,status,store_amount,store_id,tran_id,val_id,value_a,value_b';

function auth(userId: string, role: UserRole) {
  return `Bearer ${tokenFor(userId, role)}`;
}

async function seedBooking(userId = GUEST) {
  const seeded = await seedHotelWithRoom({ ownerId: OWNER, pricePerNight: 2400 });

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

/** A payment with a booking attached, in whichever state the test needs. */
async function seedPayment(status: PaymentStatus = PaymentStatus.SUCCESSFUL) {
  const booking = await seedBooking();

  const payment = await Payment.create({
    booking_id: booking._id,
    amount: 4800,
    amount_minor: 480000,
    currency: 'BDT',
    payment_method: GatewayProvider.SSLCOMMERZ,
    payment_status: status,
    gateway: GatewayProvider.SSLCOMMERZ,
  });

  return { booking, payment };
}

/** Scripted stand-in for the SSLCommerz HTTP API. */
function mockGateway(): { captured: string[] } {
  const captured: string[] = [];

  global.fetch = jest.fn(async (url: unknown) => {
    captured.push(String(url));
    return {
      ok: true,
      status: 200,
      text: async () =>
        JSON.stringify({
          status: 'VALID',
          tran_id: 'unused',
          val_id: 'VAL-1',
          amount: '4800.00',
          store_amount: '4656.00',
          currency: 'BDT',
          bank_tran_id: 'BANK-9',
          card_type: 'VISA-BDT',
          card_brand: 'VISA',
          card_no: '411111XXXXXX1111',
          risk_level: '0',
          risk_title: 'Safe',
          tran_date: '2026-01-05 22:58:21',
        }),
    } as Response;
  }) as unknown as typeof fetch;

  return { captured };
}

/** An IPN body signed with this suite's store credentials. */
function ipnBody(bookingId: string, overrides: Record<string, string> = {}) {
  const body: Record<string, string> = {
    status: 'VALID',
    tran_id: '',
    val_id: 'VAL-1',
    amount: '4800.00',
    store_amount: '4656.00',
    currency: 'BDT',
    bank_tran_id: 'BANK-9',
    card_no: '411111XXXXXX1111',
    store_id: STORE_ID,
    value_a: '',
    value_b: bookingId,
    ...overrides,
  };

  const storePasswd = crypto.createHash('md5').update(STORE_PASSWORD).digest('hex');
  const signed = [...VERIFY_KEY.split(','), 'store_passwd']
    .sort()
    .map((key) => `${key}=${key === 'store_passwd' ? storePasswd : body[key] ?? ''}`)
    .join('&');

  return {
    ...body,
    verify_key: VERIFY_KEY,
    verify_sign: crypto.createHash('md5').update(signed).digest('hex'),
  };
}

/** Gives the guest a real account so notifications have somewhere to go. */
async function seedGuestAccount() {
  return User.create({
    _id: GUEST,
    email: 'guest@gtour.test',
    password_hash: 'hashed',
    name: 'Guest Traveller',
    role: UserRole.TOURIST,
  });
}

/** Points the mailer at a host without opening a connection. */
function configureSmtp() {
  process.env.SMTP_HOST = 'smtp.test';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'noreply@gtour.test';
  process.env.SMTP_PASS = 'secret';
  process.env.MAIL_FROM = 'GTour <no-reply@gtour.test>';
  initMailer();
}

/** Replaces the transport used by every send, bypassing environment lookup. */
function stubTransport(sendMail: jest.Mock) {
  setTransporter({ sendMail } as never);
}

describe('Invoices and payment notifications', () => {
  const originalFetch = global.fetch;

  beforeAll(async () => {
    await startTestDatabase();
    process.env.SSLCOMMERZ_STORE_ID = STORE_ID;
    process.env.SSLCOMMERZ_STORE_PASSWD = STORE_PASSWORD;
    process.env.SSLCOMMERZ_SANDBOX = 'true';
    initSslcommerz();
  });

  afterAll(async () => {
    fs.rmSync(INVOICE_DIR, { recursive: true, force: true });
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    fs.rmSync(INVOICE_DIR, { recursive: true, force: true });
    process.env.INVOICE_DIR = INVOICE_DIR;
    process.env.SSLCOMMERZ_STORE_ID = STORE_ID;
    process.env.SSLCOMMERZ_STORE_PASSWD = STORE_PASSWORD;
    process.env.SSLCOMMERZ_SANDBOX = 'true';
    initSslcommerz();
    delete process.env.SMTP_HOST;
    initMailer();
    mockGateway();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('invoice numbering', () => {
    it('allocates a formatted number and stamps the time', async () => {
      const { payment } = await seedPayment();

      const number = await ensureInvoiceNumber(payment);

      expect(number).toMatch(/^INV-\d{4}-\d{6}$/);
      expect(payment.invoice_number).toBe(number);
      expect(payment.invoice_generated_at).toBeInstanceOf(Date);
    });

    it('is a no-op when the payment already has a number', async () => {
      const { payment } = await seedPayment();

      const first = await ensureInvoiceNumber(payment);
      const second = await ensureInvoiceNumber(payment);

      expect(second).toBe(first);
      expect(await Payment.countDocuments({ invoice_number: first })).toBe(1);
    });

    it('gives two payments different numbers', async () => {
      const one = await seedPayment();
      const two = await seedPayment();

      expect(await ensureInvoice(one.payment)).not.toBe(await ensureInvoice(two.payment));
    });
  });

  describe('rendering', () => {
    it('writes a real PDF and reuses the file afterwards', async () => {
      const { payment } = await seedPayment();

      const number = await ensureInvoice(payment);
      const path = `${INVOICE_DIR}/${number}.pdf`;

      const rendered = fs.readFileSync(path);
      expect(rendered.subarray(0, 5).toString()).toBe('%PDF-');
      expect(rendered.length).toBeGreaterThan(1000);

      const stamp = fs.statSync(path).mtimeMs;
      await ensureInvoice(payment);
      expect(fs.statSync(path).mtimeMs).toBe(stamp);
    });
  });

  describe('GET /payments/:paymentId/invoice', () => {
    it('requires authentication', async () => {
      const { payment } = await seedPayment();

      const response = await request(app).get(`/api/v1/payments/${String(payment._id)}/invoice`);

      expect(response.status).toBe(401);
    });

    it('returns the line items to the guest who booked', async () => {
      const { payment } = await seedPayment();

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/invoice`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(200);
      expect(response.body.invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);
      expect(response.body.invoice.total).toBe('BDT 4,800.00');
      expect(response.body.invoice.lines[0].amount).toBe('BDT 4,800.00');
      expect(response.body.invoice.downloadAvailable).toBe(true);
    });

    it('is readable by an admin', async () => {
      const { payment } = await seedPayment();

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/invoice`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
    });

    it('refuses a stranger', async () => {
      const { payment } = await seedPayment();

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/invoice`)
        .set('Authorization', auth(STRANGER, UserRole.TOURIST));

      expect(response.status).toBe(403);
    });

    it('conflicts before the money is captured', async () => {
      const { payment } = await seedPayment(PaymentStatus.PENDING);

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/invoice`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('INVOICE_NOT_AVAILABLE');
    });

    it('reports a partial refund on the invoice', async () => {
      const { payment } = await seedPayment();
      payment.refunded_minor = 120000;
      payment.payment_status = PaymentStatus.PARTIALLY_REFUNDED;
      await payment.save();

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/invoice`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.body.invoice.refunded).toBe('BDT 1,200.00');
    });
  });

  describe('GET /payments/:paymentId/invoice.pdf', () => {
    it('streams a PDF to the guest', async () => {
      const { payment } = await seedPayment();

      const response = await request(app)
        .get(`/api/v1/payments/${String(payment._id)}/invoice.pdf`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .buffer(true)
        .parse((res, callback) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        });

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('application/pdf');
      expect((response.body as Buffer).subarray(0, 5).toString()).toBe('%PDF-');
    });
  });

  describe('notification delivery', () => {
    it('records but never sends when SMTP is unconfigured', async () => {
      const { payment } = await seedPayment();

      const outcome = await sendPaymentNotice(payment, 'payment_received');

      expect(outcome.status).toBe('recorded');
      expect(outcome.reason).toBe('SMTP is not configured');
    });

    it('records when the guest has no account to email', async () => {
      configureSmtp();
      const sendMail = jest.fn();
      stubTransport(sendMail);
      const { payment } = await seedPayment();

      const outcome = await sendPaymentNotice(payment, 'payment_received');

      expect(outcome.status).toBe('recorded');
      expect(outcome.reason).toBe('guest has no email address');
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('emails the guest when SMTP is configured', async () => {
      configureSmtp();
      const sendMail = jest.fn().mockResolvedValue({ messageId: 'M1' });
      stubTransport(sendMail);
      await seedGuestAccount();
      const { payment } = await seedPayment();

      const outcome = await sendPaymentNotice(payment, 'payment_received');

      expect(outcome).toEqual({ status: 'sent', to: 'guest@gtour.test' });
      expect(sendMail).toHaveBeenCalledTimes(1);

      const message = sendMail.mock.calls[0][0] as { subject: string; html: string; text: string };
      expect(message.subject).toContain('Payment received');
      expect(message.text).toContain('BDT 4,800.00');
      expect(message.text).toContain('Stay:');
      expect(message.html).toContain('Test Harbour Hotel');
    });

    it('names the gateway reason when a payment fails', async () => {
      configureSmtp();
      const sendMail = jest.fn().mockResolvedValue({ messageId: 'M2' });
      stubTransport(sendMail);
      await seedGuestAccount();
      const { payment } = await seedPayment(PaymentStatus.FAILED);

      await sendPaymentNotice(payment, 'payment_failed', 'Insufficient balance');

      const message = sendMail.mock.calls[0][0] as { text: string };
      expect(message.text).toContain('Insufficient balance');
    });

    it('reports failed instead of throwing when the transport breaks', async () => {
      configureSmtp();
      stubTransport(jest.fn().mockRejectedValue(new Error('connection refused')));
      await seedGuestAccount();
      const { payment } = await seedPayment();

      const outcome = await sendPaymentNotice(payment, 'payment_received');

      expect(outcome.status).toBe('failed');
      expect(outcome.reason).toBe('connection refused');
    });
  });

  describe('capture side effects', () => {
    it('raises the invoice when a capture is applied', async () => {
      const { booking } = await seedPayment(PaymentStatus.PENDING);

      const outcome = await processGatewayNotification(ipnBody(String(booking._id)), 'system');
      expect(outcome.result).toBe('applied');

      const stored = await Payment.findOne({ booking_id: booking._id });
      expect(stored?.invoice_number).toMatch(/^INV-\d{4}-\d{6}$/);
      expect(fs.existsSync(`${INVOICE_DIR}/${stored?.invoice_number}.pdf`)).toBe(true);
    });

    it('records a skipped notification when SMTP is off', async () => {
      const { booking } = await seedPayment(PaymentStatus.PENDING);

      await processGatewayNotification(ipnBody(String(booking._id)), 'system');

      const stored = await Payment.findOne({ booking_id: booking._id });
      const skipped = stored?.events.find((event) => event.type === 'notification_skipped');
      expect(skipped?.message).toContain('SMTP is not configured');
    });

    it('records a skipped notification when the guest has no account', async () => {
      configureSmtp();
      const sendMail = jest.fn();
      stubTransport(sendMail);
      const { booking } = await seedPayment(PaymentStatus.PENDING);

      await processGatewayNotification(ipnBody(String(booking._id)), 'system');

      const stored = await Payment.findOne({ booking_id: booking._id });
      const skipped = stored?.events.find((event) => event.type === 'notification_skipped');
      expect(skipped?.message).toContain('guest has no email address');
      expect(sendMail).not.toHaveBeenCalled();
    });

    it('records a delivery failure without failing the capture', async () => {
      configureSmtp();
      stubTransport(jest.fn().mockRejectedValue(new Error('smtp down')));
      await seedGuestAccount();
      const { booking } = await seedPayment(PaymentStatus.PENDING);

      const outcome = await processGatewayNotification(ipnBody(String(booking._id)), 'system');
      expect(outcome.result).toBe('applied');

      const stored = await Payment.findOne({ booking_id: booking._id });
      expect(stored?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
      const failed = stored?.events.find((event) => event.type === 'notification_failed');
      expect(failed?.message).toBe('smtp down');
    });

    it('answers the gateway with 200 even when SMTP is broken', async () => {
      configureSmtp();
      stubTransport(jest.fn().mockRejectedValue(new Error('smtp down')));
      await seedGuestAccount();
      const { booking } = await seedPayment(PaymentStatus.PENDING);

      const response = await request(app)
        .post('/api/v1/payments/ipn')
        .send(ipnBody(String(booking._id)));

      expect(response.status).toBe(200);

      const stored = await Payment.findOne({ booking_id: booking._id });
      expect(stored?.payment_status).toBe(PaymentStatus.SUCCESSFUL);
    });
  });
});
