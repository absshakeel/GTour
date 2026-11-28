import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  handleIpn,
  handleReturn,
  validateTransaction,
} from '../controllers/gateway.controller';

/**
 * Public gateway callbacks.
 *
 * These are mounted ahead of the global `/api/` limiter and given their own
 * budget, because they are called server-to-server by SSLCommerz rather than by
 * a browsing user: a shared-NAT burst from real customers must not lock the
 * gateway out, and the gateway retries until it gets a 200.
 *
 * Nothing here is authenticated — the gateway cannot hold a session — so both
 * routes are guarded by the IPN signature check plus order validation inside
 * `processGatewayNotification`, which is what actually proves money moved.
 */
const router: Router = Router();

const gatewayLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 120,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many gateway callbacks.' },
});

/**
 * @openapi
 * /payments/ipn:
 *   post:
 *     tags: [Payments]
 *     summary: SSLCommerz instant payment notification (IPN)
 *     description: |
 *       Called by SSLCommerz server-to-server when a transaction's state
 *       changes. The body is `application/x-www-form-urlencoded` and is
 *       completely untrusted.
 *
 *       Two independent checks decide the outcome:
 *
 *       1. The `verify_sign` signature is recomputed from `verify_key` and the
 *          md5 of the store password.
 *       2. Order validation (`val_id`) is replayed against SSLCommerz, and the
 *          returned amount and currency must match the amount stored on the
 *          booking's price snapshot.
 *
 *       A body that fails either check is recorded and ignored. A body that is
 *       a duplicate of an already-applied transition is a no-op, so retries are
 *       safe. This endpoint always answers `200` — a non-2xx answer makes the
 *       gateway retry indefinitely.
 *     requestBody:
 *       required: true
 *       content:
 *         application/x-www-form-urlencoded:
 *           schema:
 *             type: object
 *             properties:
 *               status: { type: string, example: VALID, description: "VALID, FAILED, CANCELLED or EXPIRED" }
 *               tran_id: { type: string, example: TRX-7f3a91c2 }
 *               val_id: { type: string, example: '2401052258219.3I8T1P4F7D2Xm5' }
 *               amount: { type: string, example: '4800.00' }
 *               currency: { type: string, example: BDT }
 *               bank_tran_id: { type: string, example: '2401052258219B2Dc0F1X' }
 *               card_no: { type: string, example: 411111XXXXXX1111 }
 *               verify_sign: { type: string, example: d42fab70ae0bcbda5280e7baffef60b0 }
 *               verify_key: { type: string, example: 'amount,bank_tran_id,card_no,currency,status,tran_id,val_id,value_a,value_b' }
 *               value_a: { type: string, description: Internal payment id echo }
 *               value_b: { type: string, description: Booking id echo }
 *     responses:
 *       200:
 *         description: Always returned, whether or not the notification changed anything.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 result:
 *                   type: string
 *                   enum: [applied, noop, failed, cancelled, expired, ignored, error]
 *                   example: applied
 */
router.post('/ipn', gatewayLimiter, handleIpn);

/**
 * @openapi
 * /payments/validate:
 *   post:
 *     tags: [Payments]
 *     summary: Re-validate a transaction id by hand
 *     description: |
 *       Replays order validation for a `val_id`. Useful when an IPN was missed —
 *       a customer paid but the booking was never marked paid — or when an
 *       operator needs to confirm a transaction against the gateway.
 *
 *       The amount is still cross-checked against the stored booking snapshot,
 *       so this cannot be used to settle a booking at the wrong price.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [val_id]
 *             properties:
 *               val_id: { type: string, example: '2401052258219.3I8T1P4F7D2Xm5' }
 *               status: { type: string, example: VALID, description: "Gateway status; defaults to VALID" }
 *     responses:
 *       200:
 *         description: Validation outcome.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 success: { type: boolean, example: true }
 *                 outcome: { $ref: '#/components/schemas/NotificationOutcome' }
 *       400:
 *         $ref: '#/components/responses/ValidationError'
 */
router.post('/validate', gatewayLimiter, validateTransaction);

/**
 * @openapi
 * /payments/return/{paymentId}:
 *   get:
 *     tags: [Payments]
 *     summary: Browser return from the hosted payment page
 *     description: |
 *       The customer's browser is redirected here by SSLCommerz after the hosted
 *       page. The query string carries the same untrusted fields as the IPN, so
 *       it is processed identically — a customer who returns before the IPN
 *       arrives still gets their booking settled.
 *
 *       The response is always a `302` to the web app: either the success page,
 *       the failure page or the cancellation page. The browser is never shown a
 *       raw JSON body.
 *     parameters:
 *       - in: path
 *         name: paymentId
 *         required: true
 *         schema: { type: string }
 *         description: Internal payment id, echoed by the gateway in `value_a`.
 *       - in: query
 *         name: outcome
 *         schema: { type: string, enum: [success, fail, cancel] }
 *         description: Where the customer should land if the body yields no outcome.
 *     responses:
 *       302:
 *         description: Redirect to the matching web page.
 *         headers:
 *           Location:
 *             schema: { type: string }
 *             example: http://localhost:3000/payments/success?booking=65f0...
 *   post:
 *     tags: [Payments]
 *     summary: Browser return (form-post variant)
 *     description: Same behaviour as the `GET` form; SSLCommerz can post the body back instead.
 *     parameters:
 *       - in: path
 *         name: paymentId
 *         required: true
 *         schema: { type: string }
 *     responses:
 *       302:
 *         description: Redirect to the matching web page.
 */
router.get('/return/:paymentId', gatewayLimiter, handleReturn);
router.post('/return/:paymentId', gatewayLimiter, handleReturn);

export default router;
