import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { authenticate } from '../src/middleware/auth.middleware';
import { registerSchema, SELF_REGISTERABLE_ROLES } from '@gtour/validation';
import { UserRole } from '@gtour/shared-types';

describe('auth validation and middleware', () => {
  it('rejects weak registration payloads', () => {
    expect(() =>
      registerSchema.parse({
        email: 'user@example.com',
        password: 'short',
        name: 'A',
      }),
    ).toThrow();
  });

  it('never lets a public signup grant the admin role', () => {
    expect(() =>
      registerSchema.parse({
        email: 'attacker@example.com',
        password: 'longenough123',
        name: 'Attacker',
        role: UserRole.ADMIN,
      }),
    ).toThrow();

    expect(SELF_REGISTERABLE_ROLES).not.toContain(UserRole.ADMIN);
  });

  it('ignores a client-supplied account_status', () => {
    const parsed = registerSchema.parse({
      email: 'newuser@example.com',
      password: 'longenough123',
      name: 'New User',
      account_status: 'suspended',
    });

    expect(parsed).not.toHaveProperty('account_status');
  });

  it('accepts each provider role a visitor may self-select', () => {
    for (const role of SELF_REGISTERABLE_ROLES) {
      expect(() =>
        registerSchema.parse({
          email: `${role}@example.com`,
          password: 'longenough123',
          name: 'Provider',
          role,
        }),
      ).not.toThrow();
    }
  });

  it('accepts a valid token for protected routes', async () => {
    process.env.JWT_SECRET = 'test-secret';

    const app = express();
    app.use(express.json());
    app.get('/profile', authenticate, (_req, res) => {
      res.status(200).json({ ok: true });
    });

    const token = jwt.sign({ userId: 'user-123', role: 'tourist' }, process.env.JWT_SECRET!);

    const response = await request(app).get('/profile').set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(200);
    expect(response.body.ok).toBe(true);
  });
});
