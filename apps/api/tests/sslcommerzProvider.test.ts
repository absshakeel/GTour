import { SslcommerzProvider } from '../src/services/payment/sslcommerz.provider';
import { initSslcommerz } from '../src/config/sslcommerz';
import { ApiError } from '../src/utils/ApiError';
import type { CreateCheckoutInput } from '../src/services/payment/provider';

const provider = new SslcommerzProvider();

function checkoutInput(overrides: Partial<CreateCheckoutInput> = {}): CreateCheckoutInput {
  return {
    tranId: 'GTOUR-1-ABC',
    amountMinor: 640_000,
    currency: 'BDT',
    customerName: 'Test Tourist',
    customerEmail: 'tourist@example.com',
    productName: 'Coxs Bazar stay',
    productCategory: 'travel',
    successUrl: 'http://localhost:5051/api/v1/payments/return/64b7f0c2e1a4d3b8f9c0a123?outcome=success',
    failUrl: 'http://localhost:5051/api/v1/payments/return/64b7f0c2e1a4d3b8f9c0a123?outcome=fail',
    cancelUrl: 'http://localhost:5051/api/v1/payments/return/64b7f0c2e1a4d3b8f9c0a123?outcome=cancel',
    ipnUrl: 'http://localhost:5051/api/v1/payments/ipn',
    travel: { hotelName: 'Ocean Paradise', nights: 3, rooms: 2, city: 'Cox’s Bazar' },
    ...overrides,
  };
}

/** Captures the request so a test can assert what was sent to the gateway. */
interface Captured {
  url: string;
  body: string;
}

function mockFetch(
  payload: unknown,
  init: { ok?: boolean; status?: number; body?: string } = {},
): Captured[] {
  const captured: Captured[] = [];

  global.fetch = jest.fn(async (url: unknown, options: RequestInit = {}) => {
    captured.push({ url: String(url), body: String(options.body ?? '') });
    const text = init.body ?? JSON.stringify(payload);
    return {
      ok: init.ok ?? true,
      status: init.status ?? 200,
      text: async () => text,
    } as unknown as Response;
  }) as unknown as typeof fetch;

  return captured;
}

describe('SslcommerzProvider', () => {
  const originalFetch = global.fetch;

  beforeAll(() => {
    process.env.SSLCOMMERZ_STORE_ID = 'teststore';
    process.env.SSLCOMMERZ_STORE_PASSWD = 'testpass';
    initSslcommerz();
  });

  afterAll(() => {
    global.fetch = originalFetch;
  });

  describe('createCheckout', () => {
    it('returns the redirect URL and the channels the gateway enables', async () => {
      const captured = mockFetch({
        status: 'SUCCESS',
        sessionkey: 'SESSION-1',
        GatewayPageURL: 'https://sandbox.sslcommerz.com/EasyCheckOut/test',
        desc: [
          { name: 'bKash', type: 'mfs', logo: 'https://example.com/bkash.png' },
          { name: 'VISA', type: 'card' },
        ],
      });

      const result = await provider.createCheckout(checkoutInput());

      expect(result.sessionKey).toBe('SESSION-1');
      expect(result.gatewayPageUrl).toContain('/EasyCheckOut/');
      expect(result.channels).toEqual([
        { name: 'bKash', type: 'mfs', logoUrl: 'https://example.com/bkash.png' },
        { name: 'VISA', type: 'card', logoUrl: undefined },
      ]);

      const sent = new URLSearchParams(captured[0].body);
      expect(captured[0].url).toBe('https://sandbox.sslcommerz.com/gwprocess/v4/api.php');
      // 640000 minor units must reach the gateway as a decimal string.
      expect(sent.get('total_amount')).toBe('6400.00');
      expect(sent.get('currency')).toBe('BDT');
      expect(sent.get('tran_id')).toBe('GTOUR-1-ABC');
      expect(sent.get('product_profile')).toBe('travel-vertical');
      expect(sent.get('success_url')).toBe(checkoutInput().successUrl);
      expect(sent.get('store_passwd')).toBe('testpass');
    });

    it('sends every travel-vertical field the gateway validates', async () => {
      const captured = mockFetch({ status: 'SUCCESS', sessionkey: 'S', GatewayPageURL: 'https://x' });

      await provider.createCheckout(checkoutInput());

      const sent = new URLSearchParams(captured[0].body);
      expect(sent.get('hotel_name')).toBe('Ocean Paradise');
      expect(sent.get('length_of_stay')).toBe('3 days');
      expect(sent.get('check_in_time')).toBe('24 hrs');
      expect(sent.get('hotel_city')).toBe('Cox’s Bazar');
      expect(sent.get('num_of_room')).toBe('2');
    });

    it('still sends the mandatory travel fields when the caller has no stay facts', async () => {
      const captured = mockFetch({ status: 'SUCCESS', sessionkey: 'S', GatewayPageURL: 'https://x' });

      await provider.createCheckout(checkoutInput({ travel: undefined }));

      // The profile is fixed at `travel-vertical`, so omitting any of these
      // makes the gateway refuse the session with "Invalid Information!".
      const sent = new URLSearchParams(captured[0].body);
      expect(sent.get('hotel_name')).toBe('Coxs Bazar stay');
      expect(sent.get('length_of_stay')).toBe('1 day');
      expect(sent.get('check_in_time')).toBe('24 hrs');
      expect(sent.get('hotel_city')).toBe('N/A');
    });

    it('echoes booking and payment ids back through value_* so the IPN can be matched', async () => {
      const captured = mockFetch({ status: 'SUCCESS', sessionkey: 'S', GatewayPageURL: 'https://x' });

      await provider.createCheckout(
        checkoutInput({ metadata: { value_a: 'booking-1', value_b: 'payment-1' } }),
      );

      const sent = new URLSearchParams(captured[0].body);
      expect(sent.get('value_a')).toBe('booking-1');
      expect(sent.get('value_b')).toBe('payment-1');
    });

    it('reports the gateway failure reason instead of a generic error', async () => {
      mockFetch({ status: 'FAILED', failedreason: 'Invalid store id' });

      await expect(provider.createCheckout(checkoutInput())).rejects.toThrow('Invalid store id');
    });

    it('rejects a session response missing the redirect URL', async () => {
      mockFetch({ status: 'SUCCESS', sessionkey: 'SESSION-1' });

      await expect(provider.createCheckout(checkoutInput())).rejects.toMatchObject({
        code: 'GATEWAY_BAD_RESPONSE',
      });
    });

    it('surfaces a transport failure as an unreachable gateway', async () => {
      global.fetch = jest.fn(async () => {
        throw new Error('ECONNREFUSED');
      }) as unknown as typeof fetch;

      await expect(provider.createCheckout(checkoutInput())).rejects.toMatchObject({
        code: 'GATEWAY_UNREACHABLE',
      });
    });
  });

  describe('validate', () => {
    it('treats VALID as a confirmed payment and reads the captured amount', async () => {
      mockFetch({
        status: 'VALID',
        tran_id: 'GTOUR-1-ABC',
        amount: '6400.00',
        store_amount: '6272.00',
        currency: 'BDT',
        bank_tran_id: 'BANK-1',
        card_brand: 'VISA',
        risk_level: '0',
        value_b: 'payment-1',
      });

      const result = await provider.validate('VAL-1');

      expect(result.status).toBe('valid');
      expect(result.amountMinor).toBe(640_000);
      expect(result.storeAmountMinor).toBe(627_200);
      expect(result.bankTranId).toBe('BANK-1');
      expect(result.metadata?.value_b).toBe('payment-1');
      expect(result.failureReason).toBeUndefined();
    });

    it('distinguishes VALIDATED (already confirmed) from a failure', async () => {
      mockFetch({ status: 'VALIDATED', amount: '6400.00', currency: 'BDT' });

      const result = await provider.validate('VAL-1');

      // Money moved; the caller uses this to detect a duplicate notification.
      expect(result.status).toBe('already_validated');
      expect(result.amountMinor).toBe(640_000);
    });

    it('maps INVALID_TRANSACTION to invalid', async () => {
      mockFetch({ status: 'INVALID_TRANSACTION' });

      await expect(provider.validate('VAL-1')).resolves.toMatchObject({ status: 'invalid' });
    });

    it('keeps the currency the customer was actually charged in', async () => {
      mockFetch({
        status: 'VALID',
        amount: '6400.00',
        currency: 'BDT',
        currency_type: 'USD',
        currency_amount: '53.33',
        currency_rate: '120.0',
      });

      const result = await provider.validate('VAL-1');

      expect(result.currency).toBe('BDT');
      expect(result.currencyType).toBe('USD');
      // `currency_amount` is denominated in `currency_type`, not `currency`.
      expect(result.currencyAmountMinor).toBe(5_333);
      expect(result.amountMinor).toBe(640_000);
    });

    it('leaves an unparseable amount undefined rather than corrupting it', async () => {
      mockFetch({ status: 'VALID', amount: 'not-a-number' });

      await expect(provider.validate('VAL-1')).resolves.toMatchObject({
        amountMinor: undefined,
      });
    });
  });

  describe('refund', () => {
    it('treats a `success` response as accepted but not yet settled', async () => {
      mockFetch({ APIConnect: 'DONE', status: 'success', refund_ref_id: 'REF-1' });

      await expect(
        provider.refund({
          bankTranId: 'BANK-1',
          refundReference: 'GTOUR-REF-1',
          amountMinor: 320_000,
          currency: 'BDT',
          reason: 'Guest cancelled',
        }),
      ).resolves.toMatchObject({ status: 'processing', gatewayRefundRefId: 'REF-1' });
    });

    it('sends a mandatory refund_trans_id and the decimal amount', async () => {
      const captured = mockFetch({ APIConnect: 'DONE', status: 'success' });

      await provider.refund({
        bankTranId: 'BANK-1',
        refundReference: 'GTOUR-REF-1',
        amountMinor: 320_050,
        currency: 'BDT',
        reason: 'Guest cancelled',
      });

      const sent = new URLSearchParams(captured[0].url.split('?')[1]);
      expect(sent.get('refund_trans_id')).toBe('GTOUR-REF-1');
      expect(sent.get('refund_amount')).toBe('3200.50');
      expect(sent.get('bank_tran_id')).toBe('BANK-1');
    });

    it('treats a non-DONE APIConnect as a failure even when status looks fine', async () => {
      mockFetch({ APIConnect: 'FAILED', status: 'success', errorReason: 'Invalid bank_tran_id' });

      await expect(
        provider.refund({
          bankTranId: 'BANK-1',
          refundReference: 'GTOUR-REF-1',
          amountMinor: 100,
          currency: 'BDT',
          reason: 'x',
        }),
      ).resolves.toMatchObject({ status: 'failed', failureReason: 'Invalid bank_tran_id' });
    });
  });

  describe('queryRefund', () => {
    it.each([
      ['refunded', 'refunded'],
      ['processing', 'processing'],
      ['cancelled', 'cancelled'],
    ])('maps the %s poll status', async (gatewayStatus, expected) => {
      mockFetch({ APIConnect: 'DONE', status: gatewayStatus, refund_ref_id: 'REF-1' });

      await expect(provider.queryRefund('REF-1')).resolves.toMatchObject({ status: expected });
    });
  });

  describe('when the gateway is not configured', () => {
    it('refuses to start a checkout instead of calling out', async () => {
      const previousId = process.env.SSLCOMMERZ_STORE_ID;
      const previousPass = process.env.SSLCOMMERZ_STORE_PASSWD;
      delete process.env.SSLCOMMERZ_STORE_ID;
      delete process.env.SSLCOMMERZ_STORE_PASSWD;
      initSslcommerz();

      global.fetch = jest.fn() as unknown as typeof fetch;

      await expect(provider.createCheckout(checkoutInput())).rejects.toBeInstanceOf(ApiError);
      await expect(provider.createCheckout(checkoutInput())).rejects.toMatchObject({
        statusCode: 503,
        code: 'GATEWAY_NOT_CONFIGURED',
      });
      expect(global.fetch).not.toHaveBeenCalled();

      process.env.SSLCOMMERZ_STORE_ID = previousId;
      process.env.SSLCOMMERZ_STORE_PASSWD = previousPass;
      initSslcommerz();
    });
  });
});
