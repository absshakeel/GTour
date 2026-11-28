import { GatewayProvider } from '@gtour/shared-types';

export interface SslcommerzConfig {
  storeId: string;
  storePassword: string;
  sandbox: boolean;
  /** Base URL for hosted checkout + `gwprocess/v4/api.php`. */
  baseUrl: string;
  /** Base URL for the validator endpoints (order validation, refund, query). */
  validatorUrl: string;
}

const SANDBOX_BASE = 'https://sandbox.sslcommerz.com';
const LIVE_BASE = 'https://securepay.sslcommerz.com';

let active: SslcommerzConfig | null = null;

function readBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return !['false', '0', 'no', 'off'].includes(value.trim().toLowerCase());
}

/**
 * Reads the SSLCommerz credentials once at startup.
 *
 * The store credentials are never logged, and the module reports `enabled:
 * false` when they are absent so the app still boots for anyone who has not set
 * up a gateway account — the manual/offline payment rail keeps working.
 */
export function initSslcommerz(): void {
  const storeId = (process.env.SSLCOMMERZ_STORE_ID || '').trim();
  const storePassword = (process.env.SSLCOMMERZ_STORE_PASSWD || '').trim();
  const sandbox = readBoolean(process.env.SSLCOMMERZ_SANDBOX, true);
  const defaultBase = sandbox ? SANDBOX_BASE : LIVE_BASE;

  active = {
    storeId,
    storePassword,
    sandbox,
    baseUrl: (process.env.SSLCOMMERZ_BASE_URL || defaultBase).replace(/\/+$/, ''),
    validatorUrl: (process.env.SSLCOMMERZ_VALIDATOR_URL || defaultBase).replace(/\/+$/, ''),
  };
}

/** Whether gateway credentials are configured. */
export function isSslcommerzEnabled(): boolean {
  return Boolean(active?.storeId && active?.storePassword);
}

/**
 * The active config. Throws when the gateway is unconfigured so a missing
 * credential surfaces as a clear server error instead of a confusing rejection
 * from SSLCommerz.
 */
export function getSslcommerz(): SslcommerzConfig {
  if (!active) {
    throw new Error('SSLCommerz config accessed before initSslcommerz()');
  }
  if (!isSslcommerzEnabled()) {
    throw new Error(
      'SSLCommerz is not configured. Set SSLCOMMERZ_STORE_ID and SSLCOMMERZ_STORE_PASSWD.',
    );
  }
  return active;
}

/** The provider backing the active rail. */
export function activeProvider(): GatewayProvider {
  return isSslcommerzEnabled() ? GatewayProvider.SSLCOMMERZ : GatewayProvider.MANUAL;
}
