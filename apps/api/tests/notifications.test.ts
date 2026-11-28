import request from 'supertest';
import app from '../src/server';
import Notification from '../src/models/Notification';
import User from '../src/models/User';
import { initMailer, setTransporter } from '../src/config/mailer';
import { notify } from '../src/services/notification/notify.service';
import { GUEST_BOOKING_PATH } from '../src/services/notification/bookingTemplates.service';
import {
  resetSubscribers,
  subscriberCount,
} from '../src/services/notification/notificationHub.service';
import { NotificationType, UserRole } from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import { tokenFor } from './helpers/fixtures';

const GUEST = '64c000000000000000000071';
const OTHER = '64c000000000000000000072';

function auth(userId: string, role: UserRole = UserRole.TOURIST) {
  return `Bearer ${tokenFor(userId, role)}`;
}

/** Creates the account a notification points at, so email lookup has a target. */
async function seedUser(id: string, options: { email?: string } = {}) {
  return User.create({
    _id: id,
    name: 'Test Traveller',
    email: options.email ?? `user-${id.slice(-4)}@gtour.test`,
    password_hash: 'hashed-password',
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
  process.env.WEB_URL = 'https://gtour.test';
  initMailer();
}

/** Replaces the transport used by every send, bypassing environment lookup. */
function stubTransport(sendMail: jest.Mock) {
  setTransporter({ sendMail } as never);
}

async function seedNotifications(userId: string, count: number) {
  const created = [];
  const base = Date.parse('2026-01-01T00:00:00.000Z');

  for (let index = 0; index < count; index += 1) {
    const row = await Notification.create({
      user_id: userId,
      type: NotificationType.BOOKING_CREATED,
      title: `Request ${index}`,
      body: `Booking request number ${index}`,
      link: GUEST_BOOKING_PATH,
      actionable: index === 0,
    });

    // `timestamps` stamps every row in the same millisecond, which leaves the
    // "newest first" ordering ambiguous for the sort to resolve. Back-dating the
    // rows by a second each makes the expected order deterministic.
    row.created_at = new Date(base + index * 1000);
    await row.save();
    created.push(row);
  }

  return created;
}

describe('Notifications', () => {
  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
    resetSubscribers();
    await seedUser(GUEST);
    await seedUser(OTHER);
    delete process.env.SMTP_HOST;
    initMailer();
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('notify()', () => {
    it('persists a row and reports the email as skipped when SMTP is off', async () => {
      const outcome = await notify({
        user_id: GUEST,
        type: NotificationType.BOOKING_CONFIRMED,
        title: 'Booking confirmed',
        body: 'Your stay is confirmed.',
        email: {
          preheader: 'Confirmed',
          heading: 'Your stay is confirmed',
          sections: [{ paragraphs: ['See you soon.'] }],
        },
      });

      const stored = await Notification.findById(outcome.id);

      expect(stored?.title).toBe('Booking confirmed');
      expect(outcome.email.status).toBe('skipped');
      expect(stored?.email_status).toBe('skipped');
    });

    it('keeps the notification when the transport fails', async () => {
      configureSmtp();
      stubTransport(jest.fn().mockRejectedValue(new Error('connection refused')));

      const outcome = await notify({
        user_id: GUEST,
        type: NotificationType.PAYMENT_RECEIVED,
        title: 'Payment received',
        body: 'We received BDT 4800.',
        email: {
          preheader: 'Paid',
          heading: 'Payment received',
          sections: [{ paragraphs: ['Thanks.'] }],
        },
      });

      const stored = await Notification.findById(outcome.id);

      expect(outcome.email.status).toBe('failed');
      expect(stored).not.toBeNull();
      expect(stored?.email_status).toBe('failed');
      expect(stored?.email_reason).toContain('connection refused');
    });

    it('marks the email sent and addresses the recipient account', async () => {
      configureSmtp();
      const sendMail = jest.fn().mockResolvedValue({ messageId: '1' });
      stubTransport(sendMail);

      const outcome = await notify({
        user_id: GUEST,
        type: NotificationType.WELCOME,
        title: 'Welcome to GTour',
        body: 'Your account is ready.',
        email: {
          preheader: 'Welcome',
          heading: 'Welcome to GTour',
          sections: [{ paragraphs: ['Start exploring.'] }],
        },
      });

      expect(outcome.email.status).toBe('sent');
      expect(sendMail).toHaveBeenCalledTimes(1);
      expect(sendMail.mock.calls[0][0]).toMatchObject({
        to: 'user-0071@gtour.test',
        subject: 'Welcome to GTour',
      });
    });

    it('never throws when the recipient account has no email', async () => {
      configureSmtp();
      const sendMail = jest.fn();
      stubTransport(sendMail);

      const outcome = await notify({
        user_id: '64c000000000000000000099',
        type: NotificationType.WELCOME,
        title: 'Welcome',
        body: 'Hello.',
        email: {
          preheader: 'Welcome',
          heading: 'Welcome',
          sections: [{ paragraphs: ['Hello.'] }],
        },
      });

      expect(outcome.email.status).toBe('skipped');
      expect(sendMail).not.toHaveBeenCalled();
    });
  });

  describe('GET /api/v1/notifications', () => {
    it('rejects an anonymous caller', async () => {
      const response = await request(app).get('/api/v1/notifications');

      expect(response.status).toBe(401);
    });

    it('returns only the caller rows, newest first', async () => {
      await seedNotifications(GUEST, 3);
      await seedNotifications(OTHER, 2);

      const response = await request(app).get('/api/v1/notifications').set('Authorization', auth(GUEST));

      expect(response.status).toBe(200);
      expect(response.body.notifications).toHaveLength(3);
      expect(response.body.pagination.total).toBe(3);
      // Newest first: the titles were written in ascending order, so the feed
      // must hand them back reversed.
      expect(response.body.notifications.map((row: { title: string }) => row.title)).toEqual([
        'Request 2',
        'Request 1',
        'Request 0',
      ]);
    });

    it('filters to unread rows and reports the unread count', async () => {
      const [first] = await seedNotifications(GUEST, 3);
      await Notification.findByIdAndUpdate(first._id, { read_at: new Date() });

      const response = await request(app)
        .get('/api/v1/notifications')
        .query({ unread: 'true' })
        .set('Authorization', auth(GUEST));

      expect(response.status).toBe(200);
      expect(response.body.notifications).toHaveLength(2);
      expect(response.body.unread).toBe(2);
    });

    it('paginates', async () => {
      await seedNotifications(GUEST, 5);

      const response = await request(app)
        .get('/api/v1/notifications')
        .query({ page: 2, limit: 2 })
        .set('Authorization', auth(GUEST));

      expect(response.body.notifications).toHaveLength(2);
      expect(response.body.pagination).toMatchObject({ page: 2, limit: 2, total: 5, pages: 3 });
    });

    it('rejects an unknown type rather than ignoring the filter', async () => {
      const response = await request(app)
        .get('/api/v1/notifications')
        .query({ type: 'not_a_real_type' })
        .set('Authorization', auth(GUEST));

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/v1/notifications/summary', () => {
    it('caps the preview list and counts every unread row', async () => {
      await seedNotifications(GUEST, 12);

      const response = await request(app)
        .get('/api/v1/notifications/summary')
        .set('Authorization', auth(GUEST));

      expect(response.status).toBe(200);
      expect(response.body.unread).toBe(12);
      expect(response.body.items.length).toBeLessThanOrEqual(8);
    });
  });

  describe('PATCH /api/v1/notifications/:id/read', () => {
    it('stamps read_at and drops the unread count', async () => {
      const [first] = await seedNotifications(GUEST, 2);

      const response = await request(app)
        .patch(`/api/v1/notifications/${first._id}/read`)
        .set('Authorization', auth(GUEST));

      expect(response.status).toBe(200);
      expect(response.body.notification.read_at).toBeTruthy();

      const list = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', auth(GUEST));
      expect(list.body.unread).toBe(1);
    });

    it('is idempotent', async () => {
      const [first] = await seedNotifications(GUEST, 1);

      await request(app)
        .patch(`/api/v1/notifications/${first._id}/read`)
        .set('Authorization', auth(GUEST));
      const second = await request(app)
        .patch(`/api/v1/notifications/${first._id}/read`)
        .set('Authorization', auth(GUEST));

      expect(second.status).toBe(200);
    });

    it('refuses to touch somebody else row', async () => {
      const [first] = await seedNotifications(GUEST, 1);

      const response = await request(app)
        .patch(`/api/v1/notifications/${first._id}/read`)
        .set('Authorization', auth(OTHER));

      expect(response.status).toBe(404);
      const stored = await Notification.findById(first._id);
      expect(stored?.read_at).toBeUndefined();
    });
  });

  describe('POST /api/v1/notifications/read-all', () => {
    it('marks every unread row for the caller only', async () => {
      await seedNotifications(GUEST, 3);
      await seedNotifications(OTHER, 2);

      const response = await request(app)
        .post('/api/v1/notifications/read-all')
        .set('Authorization', auth(GUEST));

      expect(response.status).toBe(200);
      expect(response.body.updated).toBe(3);
      expect(response.body.unread).toBe(0);
      expect(await Notification.countDocuments({ user_id: OTHER, read_at: { $exists: false } })).toBe(
        2,
      );
    });
  });

  describe('GET /api/v1/notifications/stream', () => {
    it('answers a JSON subscriber count when asked not to stream', async () => {
      const response = await request(app)
        .get('/api/v1/notifications/stream')
        .query({ count: '1' })
        .set('Authorization', auth(GUEST));

      expect(response.status).toBe(200);
      expect(response.body).toEqual({ success: true, subscribers: 0 });
    });

    it('accepts the token in the query string for EventSource', async () => {
      const response = await request(app)
        .get('/api/v1/notifications/stream')
        .query({ count: '1', token: tokenFor(GUEST) })
        .set('Accept', 'text/event-stream');

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
    });

    it('refuses a query-string token on a normal endpoint', async () => {
      const response = await request(app)
        .get('/api/v1/notifications')
        .query({ token: tokenFor(GUEST) });

      expect(response.status).toBe(401);
    });

    it('delivers a live event to an open stream', async () => {
      const open = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
        const server = app.listen(0, () => resolve(server));
      });
      const address = open.address();
      const port = typeof address === 'object' && address ? address.port : 0;

      const frames: string[] = [];
      const controller = new AbortController();
      // Mirrors EventSource: `Accept: text/event-stream` plus the token in the
      // query string, because EventSource cannot send an Authorization header.
      const response = await fetch(
        `http://127.0.0.1:${port}/api/v1/notifications/stream?token=${tokenFor(GUEST)}`,
        { signal: controller.signal, headers: { accept: 'text/event-stream' } },
      );

      expect(response.headers.get('content-type')).toContain('text/event-stream');

      const reader = response.body?.getReader();
      const decoder = new TextDecoder();
      const reading = (async () => {
        while (frames.length < 2) {
          const chunk = await reader?.read();
          if (!chunk || chunk.done) break;
          frames.push(decoder.decode(chunk.value));
        }
      })();

      try {
        await new Promise((resolve) => setTimeout(resolve, 60));
        expect(subscriberCount(GUEST)).toBe(1);

        await notify({
          user_id: GUEST,
          type: NotificationType.PAYMENT_RECEIVED,
          title: 'Payment received',
          body: 'BDT 4800 captured.',
          actionable: false,
        });

        await reading;
      } finally {
        controller.abort();
        open.close();
      }

      const payload = frames.join('');
      expect(payload).toContain('event: ready');
      expect(payload).toContain('event: notification');
      expect(payload).toContain('Payment received');
    });
  });
});
