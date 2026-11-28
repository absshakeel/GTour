import express from 'express';
import request from 'supertest';
import { z } from 'zod';
import { errorHandler } from '../src/middleware/errorHandler';

/**
 * A controller that parses directly and forwards the failure, which is how
 * every controller in this app is written. The request is malformed, so the
 * client must be told 400 rather than being blamed for a server fault.
 */
function appWithForwardedZodError() {
  const app = express();
  app.use(express.json());
  app.post('/thing', (_req, _res, next) => {
    next(z.object({ name: z.string().min(2) }).parse({ name: 'x' }));
  });
  app.use(errorHandler);
  return app;
}

describe('errorHandler', () => {
  it('reports a forwarded schema failure as a 400, not a 500', async () => {
    const response = await request(appWithForwardedZodError())
      .post('/thing')
      .send({ name: 'x' });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(response.body.error.details.fieldErrors.name).toBeDefined();
  });
});
