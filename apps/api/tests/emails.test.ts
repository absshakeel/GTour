import User from '../src/models/User';
import Booking from '../src/models/Booking';
import Payment from '../src/models/Payment';
import Notification from '../src/models/Notification';
import AuthToken from '../src/models/AuthToken';
import { initMailer, setTransporter } from '../src/config/mailer';
import { notify } from '../src/services/notification/notify.service';
import {
  sendPasswordResetEmail,
  sendVerificationEmail,
} from '../src/services/notification/accountEmail.service';
import { sendPaymentNotice } from '../src/services/payment/notification.service';
import {
  bookingCreatedGuest,
  bookingCreatedProvider,
  bookingStatusGuest,
  bookingStatusProvider,
} from '../src/services/notification/bookingTemplates.service';
import type { BookingNotificationContext } from '../src/services/notification/bookingContext.service';
import { renderEmailText } from '../src/templates/emailLayout';
import { BookingStatus, PaymentStatus, UserRole } from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import { seedHotelWithRoom, TEST_DESTINATION_ID } from './helpers/fixtures';

const GUEST_ID = '64c000000000000000000081';
const PROVIDER_ID = '64c000000000000000000091';

/**
 * Locks down "every lifecycle change sends mail".
 *
 * The delivery plumbing is covered elsewhere; these assert that each composer
 * actually produces a sendable message with a working link. A template that
 * silently loses its `email` block looks identical to a working one from the
 * outside — the bell still rings while no mail leaves the server.
 */

let sendMail: jest.Mock;
let deliveries: Array<{ to: string; subject: string; text: string; html: string }>;

function configureSmtp() {
  process.env.SMTP_HOST = 'smtp.test';
  process.env.SMTP_PORT = '587';
  process.env.SMTP_USER = 'noreply@gtour.test';
  process.env.SMTP_PASS = 'secret';
  process.env.MAIL_FROM = 'GTour <no-reply@gtour.test>';
  // `webUrl()` reads FRONTEND_URL, which is what absolute links are built from.
  process.env.FRONTEND_URL = 'https://gtour.test';
  initMailer();
}

function baseContext(
  overrides: Partial<BookingNotificationContext> = {},
): BookingNotificationContext {
  return {
    bookingId: '64c000000000000000000090',
    reference: 'BTG-TEST-0001',
    bookingType: 'hotel',
    resourceName: "Ocean Pearl Cox's Bazar",
    resourceNoun: 'stay',
    guestId: GUEST_ID,
    guestName: 'Rafiul Islam',
    guestEmail: 'rafiul@gtour.test',
    providerUserId: PROVIDER_ID,
    providerName: 'Test Harbour Hotel',
    startDate: new Date('2026-12-20T00:00:00.000Z'),
    endDate: new Date('2026-12-22T00:00:00.000Z'),
    guestCount: 2,
    unitCount: 1,
    totalAmount: 12400,
    currency: 'BDT',
    status: BookingStatus.PENDING,
    destinationId: TEST_DESTINATION_ID,
    destinationName: "Cox's Bazar Beach",
    ...overrides,
  };
}

/** A hotel booking whose guest and owner accounts both exist. */
async function seedBooking() {
  const { hotel, room } = await seedHotelWithRoom({ ownerId: PROVIDER_ID });

  const booking = await Booking.create({
    booking_reference: 'BTG-TEST-0001',
    booking_type: 'hotel',
    start_date: new Date('2026-12-20T00:00:00.000Z'),
    end_date: new Date('2026-12-22T00:00:00.000Z'),
    guest_count: 2,
    room_count: 1,
    total_amount: 12400,
    status: BookingStatus.CONFIRMED,
    user_id: GUEST_ID,
    hotel_id: hotel._id,
    hotel_room_id: room._id,
  });

  return { hotel, room, booking };
}

beforeAll(async () => {
  await startTestDatabase();
});

afterAll(async () => {
  await stopTestDatabase();
});

beforeEach(async () => {
  await clearTestDatabase();
  configureSmtp();

  deliveries = [];
  sendMail = jest.fn(
    async (message: { to: string; subject: string; text: string; html: string }) => {
      deliveries.push(message);
      return { messageId: 'stub' };
    },
  );
  setTransporter({ sendMail } as never);

  await User.create([
    {
      _id: GUEST_ID,
      name: 'Rafiul Islam',
      email: 'rafiul@gtour.test',
      password_hash: 'hashed-password',
      role: UserRole.TOURIST,
      account_status: 'active',
    },
    {
      _id: PROVIDER_ID,
      name: 'Farhana Rahman',
      email: 'farhana@gtour.test',
      password_hash: 'hashed-password',
      role: UserRole.HOTEL_OWNER,
      account_status: 'active',
    },
  ]);
});

describe('Booking lifecycle emails', () => {
  it.each([
    ['guest request', () => bookingCreatedGuest(baseContext())],
    ['provider request', () => bookingCreatedProvider(baseContext())],
    ['guest confirmed', () => bookingStatusGuest(baseContext(), 'confirmed')],
    ['guest completed', () => bookingStatusGuest(baseContext(), 'completed')],
    ['guest cancelled', () => bookingStatusGuest(baseContext(), 'cancelled')],
    ['guest no-show', () => bookingStatusGuest(baseContext(), 'no_show')],
    ['provider cancelled', () => bookingStatusProvider(baseContext(), 'cancelled')],
  ])('delivers a %s email with an absolute call to action', async (_label, build) => {
    const payload = build();
    expect(payload).not.toBeNull();

    const outcome = await notify(payload!);

    expect(outcome.email.status).toBe('sent');
    expect(deliveries).toHaveLength(1);

    const message = deliveries[0];
    expect(message.subject).toBe(payload!.email!.heading);
    // A relative link in an inbox resolves against the mail client, not the app.
    expect(message.html).toContain(`href="${payload!.email!.action!.url}"`);
    expect(payload!.email!.action!.url.startsWith('https://gtour.test/')).toBe(true);
    expect(message.text).toContain(payload!.email!.action!.url);
  });

  it('points a provider at the workspace matching what they sell', () => {
    const cases = [
      ['hotel', '/dashboard/owner/bookings'],
      ['photography', '/dashboard/photographer#shoots'],
      ['vehicle', '/dashboard/vehicles#rentals'],
    ] as const;

    for (const [bookingType, expected] of cases) {
      expect(bookingCreatedProvider(baseContext({ bookingType }))!.link).toBe(expected);
    }
  });

  it('carries the reference, the property and the guest name into the message', () => {
    const payload = bookingCreatedGuest(baseContext());

    // The HTML renderer escapes `'` to `&#39;`, so user-facing copy is asserted
    // against the text part and the HTML only for the parts that survive escaping.
    expect(renderEmailText(payload.email!)).toContain("Ocean Pearl Cox's Bazar");
    expect(renderEmailText(payload.email!)).toContain('BTG-TEST-0001');
    expect(renderEmailText(payload.email!)).toContain('Rafiul Islam');
  });

  it('addresses the guest account when the payload names no recipient', async () => {
    await notify(bookingCreatedGuest(baseContext()));

    expect(deliveries[0].to).toBe('rafiul@gtour.test');
  });

  it('addresses a provider notice to the provider, not the guest', async () => {
    await notify(bookingCreatedProvider(baseContext())!);

    expect(deliveries[0].to).toBe('farhana@gtour.test');
  });

  it('records a skip instead of throwing when a template carries no email', async () => {
    const payload = bookingStatusProvider(baseContext(), 'completed');

    expect(payload!.email).toBeUndefined();

    const outcome = await notify(payload!);
    expect(outcome.email.status).toBe('skipped');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('keeps the provider no-show notice bell-only', async () => {
    // The provider is the one who records the no-show, so mailing them their own
    // action would be noise; the guest gets the email for this transition.
    const payload = bookingStatusProvider(baseContext(), 'no_show');

    expect(payload!.email).toBeUndefined();
    expect(payload!.actionable).toBe(false);
    expect(deliveries).toHaveLength(0);
  });

  it('stores the delivery outcome on the row', async () => {
    const { id } = await notify(bookingCreatedGuest(baseContext()));

    const row = await Notification.findById(id).lean();
    expect(row?.email_status).toBe('sent');
  });

  it('marks the row failed when the transport refuses', async () => {
    setTransporter({
      sendMail: jest.fn(async () => {
        throw new Error('550 mailbox unavailable');
      }),
    } as never);

    const outcome = await notify(bookingCreatedGuest(baseContext()));

    expect(outcome.email.status).toBe('failed');
    const row = await Notification.findById(outcome.id).lean();
    expect(row?.email_status).toBe('failed');
    expect(row?.email_reason).toContain('550');
  });

  it('skips email and keeps the bell working when SMTP is unconfigured', async () => {
    process.env.SMTP_HOST = '';
    initMailer();

    const outcome = await notify(bookingCreatedGuest(baseContext()));

    expect(outcome.email.status).toBe('skipped');
    expect(await Notification.countDocuments({ user_id: GUEST_ID })).toBe(1);
  });

  it('never lets a mail outage surface as a failure to the caller', async () => {
    setTransporter({
      sendMail: jest.fn(async () => {
        throw new Error('connection refused');
      }),
    } as never);

    await expect(notify(bookingCreatedGuest(baseContext()))).resolves.toMatchObject({
      email: { status: 'failed' },
    });
  });
});

describe('Account emails', () => {
  it('delivers a verification link the web app can open, and stores a token', async () => {
    const result = await sendVerificationEmail({
      _id: GUEST_ID,
      email: 'rafiul@gtour.test',
      name: 'Rafiul Islam',
    });

    expect(result.sent).toBe(true);
    expect(deliveries[0].html).toContain(`https://gtour.test/verify-email?token=${result.token}`);
    expect(await AuthToken.countDocuments({ type: 'email_verification' })).toBe(1);
  });

  it('delivers a password reset link', async () => {
    const result = await sendPasswordResetEmail({
      _id: GUEST_ID,
      email: 'rafiul@gtour.test',
      name: 'Rafiul Islam',
    });

    expect(result.sent).toBe(true);
    expect(deliveries[0].html).toContain(`https://gtour.test/reset-password?token=${result.token}`);
  });

  it('stores only a hash of the token, never the raw link', async () => {
    const result = await sendVerificationEmail({
      _id: GUEST_ID,
      email: 'rafiul@gtour.test',
      name: 'Rafiul Islam',
    });

    const stored = await AuthToken.findOne({ type: 'email_verification' }).lean();
    expect(JSON.stringify(stored)).not.toContain(result.token);
    // These senders deliberately bypass `notify`: there is no signed-in account
    // to ring a bell for, so a token email must not leave a notification row.
    expect(await Notification.countDocuments()).toBe(0);
  });

  it('supersedes the previous link when a new one is requested', async () => {
    await sendVerificationEmail({
      _id: GUEST_ID,
      email: 'rafiul@gtour.test',
      name: 'Rafiul',
    });
    await sendVerificationEmail({
      _id: GUEST_ID,
      email: 'rafiul@gtour.test',
      name: 'Rafiul',
    });

    expect(await AuthToken.countDocuments({ type: 'email_verification' })).toBe(1);
  });

  it('reports a failure rather than throwing when the transport is down', async () => {
    setTransporter({
      sendMail: jest.fn(async () => {
        throw new Error('smtp unavailable');
      }),
    } as never);

    await expect(
      sendVerificationEmail({ _id: GUEST_ID, email: 'rafiul@gtour.test', name: 'Rafiul' }),
    ).resolves.toMatchObject({ sent: false });
  });
});

describe('Payment emails', () => {
  async function seedPayment(overrides: Record<string, unknown> = {}) {
    const { booking } = await seedBooking();

    return Payment.create({
      booking_id: booking._id,
      amount: 12400,
      amount_minor: 1_240_000,
      currency: 'BDT',
      payment_method: 'card',
      payment_status: PaymentStatus.SUCCESSFUL,
      gateway: 'sslcommerz',
      invoice_number: 'GT-2026-000123',
      ...overrides,
    });
  }

  it('emails the guest that their payment landed', async () => {
    const payment = await seedPayment();

    const outcome = await sendPaymentNotice(payment, 'payment_received');

    expect(outcome.status).toBe('sent');
    expect(deliveries).toHaveLength(1);
    expect(deliveries[0].to).toBe('rafiul@gtour.test');
    expect(deliveries[0].subject).toContain('Payment received');
    expect(deliveries[0].subject).toContain('BTG-TEST-0001');
  });

  it('renders the amount in major units, with the invoice number', async () => {
    const payment = await seedPayment();

    await sendPaymentNotice(payment, 'payment_received');

    expect(deliveries[0].html).toContain('BDT 12,400.00');
    // Raw minor units must never reach a person.
    expect(deliveries[0].html).not.toContain('1240000');
    expect(deliveries[0].html).toContain('GT-2026-000123');
    expect(deliveries[0].html).toContain('Test Harbour Hotel');
  });

  it('carries the gateway reason on a failed payment', async () => {
    const payment = await seedPayment({ payment_status: PaymentStatus.FAILED });

    await sendPaymentNotice(payment, 'payment_failed', 'Insufficient balance');

    expect(deliveries[0].subject).toContain('could not be completed');
    expect(deliveries[0].html).toContain('Insufficient balance');
  });

  it('names the refund amount on a refund update', async () => {
    const payment = await seedPayment();

    await sendPaymentNotice(
      payment,
      'refund_update',
      'Your booking has been fully refunded: 12,400.00 BDT.',
    );

    expect(deliveries[0].subject).toContain('Refund update');
    expect(deliveries[0].html).toContain('fully refunded');
  });

  it('records the notice instead of sending when SMTP is off', async () => {
    const payment = await seedPayment();
    process.env.SMTP_HOST = '';
    initMailer();

    const outcome = await sendPaymentNotice(payment, 'payment_received');

    expect(outcome.status).toBe('recorded');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('returns a reason rather than throwing when the booking is gone', async () => {
    const payment = await Payment.create({
      booking_id: '64c000000000000000000099',
      amount: 100,
      amount_minor: 10_000,
      currency: 'BDT',
      payment_method: 'card',
      payment_status: PaymentStatus.SUCCESSFUL,
      gateway: 'sslcommerz',
    });

    await expect(sendPaymentNotice(payment, 'payment_received')).resolves.toMatchObject({
      status: 'recorded',
    });
  });
});
