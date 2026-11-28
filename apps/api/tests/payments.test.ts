import request from 'supertest';
import app from '../src/server';
import Booking from '../src/models/Booking';
import Payment from '../src/models/Payment';
import { BookingStatus, PaymentStatus, UserRole } from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import { dateOffset, seedHotelWithRoom, tokenFor } from './helpers/fixtures';

const OWNER = '64b000000000000000000031';
const GUEST = '64b000000000000000000032';
const OTHER_GUEST = '64b000000000000000000033';
const ADMIN = '64b000000000000000000034';

const CHECK_IN = dateOffset(40);
const CHECK_OUT = dateOffset(42);

type Seeded = Awaited<ReturnType<typeof seedHotelWithRoom>>;

function auth(userId: string, role: UserRole) {
  return `Bearer ${tokenFor(userId, role)}`;
}

/** Creates a confirmed hotel booking directly so payment rules can be exercised. */
async function seedConfirmedBooking(seeded: Seeded, userId = GUEST) {
  const booking = await Booking.create({
    booking_reference: `BTG-${Math.random().toString(36).slice(2, 10)}`,
    booking_type: 'hotel',
    hotel_id: seeded.hotel._id,
    hotel_room_id: seeded.room._id,
    start_date: new Date(`${CHECK_IN}T00:00:00.000Z`),
    end_date: new Date(`${CHECK_OUT}T00:00:00.000Z`),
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

  return booking;
}

describe('Payment records — authorization and integrity', () => {
  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  describe('POST /payments', () => {
    it('requires authentication', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);

      const response = await request(app)
        .post('/api/v1/payments')
        .send({ booking_id: String(booking._id), payment_method: 'bKash' });

      expect(response.status).toBe(401);
    });

    it('derives the amount and currency from the booking snapshot', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), payment_method: 'bKash' });

      expect(response.status).toBe(201);
      expect(response.body.payment.amount).toBe(4800);
      expect(response.body.payment.currency).toBe('BDT');
    });

    it('ignores a client-supplied amount', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), payment_method: 'bKash', amount: 1 });

      expect(response.status).toBe(201);
      expect(response.body.payment.amount).toBe(4800);
    });

    it('always starts a new payment as pending', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({
          booking_id: String(booking._id),
          payment_method: 'bKash',
          payment_status: PaymentStatus.COMPLETED,
        });

      expect(response.status).toBe(201);
      expect(response.body.payment.payment_status).toBe(PaymentStatus.PENDING);
    });

    it('rejects a payment for another guest’s booking', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', auth(OTHER_GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), payment_method: 'bKash' });

      expect(response.status).toBe(403);
      expect(await Payment.countDocuments()).toBe(0);
    });

    it('rejects a duplicate payment for the same booking', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);

      await request(app)
        .post('/api/v1/payments')
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), payment_method: 'bKash' });

      const response = await request(app)
        .post('/api/v1/payments')
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ booking_id: String(booking._id), payment_method: 'bKash' });

      expect(response.status).toBe(409);
      expect(await Payment.countDocuments()).toBe(1);
    });
  });

  describe('GET /payments/booking/:bookingId', () => {
    it('lets the guest read their own payment', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .get(`/api/v1/payments/booking/${booking._id}`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(200);
      expect(String(response.body.payment.booking_id)).toBe(String(booking._id));
    });

    it('lets the owning provider read the payment', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .get(`/api/v1/payments/booking/${booking._id}`)
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER));

      expect(response.status).toBe(200);
    });

    it('hides a payment from an unrelated guest', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .get(`/api/v1/payments/booking/${booking._id}`)
        .set('Authorization', auth(OTHER_GUEST, UserRole.TOURIST));

      expect(response.status).toBe(403);
    });
  });

  describe('PUT /payments/booking/:bookingId', () => {
    it('refuses to let a guest confirm their own payment', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .put(`/api/v1/payments/booking/${booking._id}`)
        .set('Authorization', auth(GUEST, UserRole.TOURIST))
        .send({ payment_status: PaymentStatus.COMPLETED });

      expect(response.status).toBe(403);

      const stored = await Payment.findOne({ booking_id: booking._id });
      expect(stored?.payment_status).toBe(PaymentStatus.PENDING);
    });

    it('lets the owning provider confirm a payment and stamps the date', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .put(`/api/v1/payments/booking/${booking._id}`)
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER))
        .send({ payment_status: PaymentStatus.COMPLETED, transaction_reference: 'BKASH-99112233' });

      expect(response.status).toBe(200);
      expect(response.body.payment.payment_status).toBe(PaymentStatus.COMPLETED);
      expect(response.body.payment.payment_date).toBeTruthy();
      expect(response.body.payment.transaction_reference).toBe('BKASH-99112233');
    });

    it('lets an admin confirm a payment', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .put(`/api/v1/payments/booking/${booking._id}`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ payment_status: PaymentStatus.COMPLETED });

      expect(response.status).toBe(200);
    });
  });

  describe('GET /payments (admin ledger)', () => {
    it('rejects a guest', async () => {
      const response = await request(app)
        .get('/api/v1/payments')
        .set('Authorization', auth(GUEST, UserRole.TOURIST));

      expect(response.status).toBe(403);
    });

    it('rejects the hotel owner whose booking the payment belongs to', async () => {
      const response = await request(app)
        .get('/api/v1/payments')
        .set('Authorization', auth(OWNER, UserRole.HOTEL_OWNER));

      expect(response.status).toBe(403);
    });

    it('lists payments with the booking and guest populated', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({ booking_id: booking._id, amount: 4800, payment_method: 'bKash' });

      const response = await request(app)
        .get('/api/v1/payments')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(200);
      expect(response.body.payments).toHaveLength(1);
      expect(response.body.pagination).toMatchObject({ page: 1, total: 1, pages: 1 });
      expect(String(response.body.payments[0].booking_id._id)).toBe(String(booking._id));
    });

    it('filters by payment status', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        payment_method: 'bKash',
        payment_status: PaymentStatus.COMPLETED,
      });

      const completed = await request(app)
        .get('/api/v1/payments?payment_status=completed')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(completed.body.payments).toHaveLength(1);

      const pending = await request(app)
        .get('/api/v1/payments?payment_status=pending')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(pending.body.payments).toEqual([]);
    });

    it('matches the transaction reference case-insensitively', async () => {
      const seeded = await seedHotelWithRoom({ ownerId: OWNER });
      const booking = await seedConfirmedBooking(seeded);
      await Payment.create({
        booking_id: booking._id,
        amount: 4800,
        payment_method: 'bKash',
        transaction_reference: 'TXN-ABC123',
      });

      const hit = await request(app)
        .get('/api/v1/payments?search=abc123')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(hit.body.payments).toHaveLength(1);

      const miss = await request(app)
        .get('/api/v1/payments?search=NOPE')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(miss.body.payments).toEqual([]);
    });

    it('rejects an unknown payment status with a 400', async () => {
      const response = await request(app)
        .get('/api/v1/payments?payment_status=void')
        .set('Authorization', auth(ADMIN, UserRole.ADMIN));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
