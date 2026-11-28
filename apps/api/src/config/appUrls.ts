/**
 * Public URLs the API advertises to third parties.
 *
 * The payment gateway must be able to reach our callback and IPN endpoints, so
 * these cannot be derived from the request: a gateway call arrives from
 * SSLCommerz's servers, not the customer's browser, and a proxied deployment
 * would otherwise see an internal hostname. They are configured explicitly and
 * fall back to the local development addresses.
 */

const DEFAULT_API_URL = 'http://localhost:5051';
const DEFAULT_WEB_URL = 'http://localhost:3000';

/** Base URL of this API, without a trailing slash. */
export function publicApiUrl(): string {
  return (process.env.API_PUBLIC_URL?.trim() || DEFAULT_API_URL).replace(/\/+$/, '');
}

/** Base URL of the tourist web app, without a trailing slash. */
export function publicWebUrl(): string {
  return (process.env.FRONTEND_URL?.trim() || DEFAULT_WEB_URL).replace(/\/+$/, '');
}

/** An absolute URL on this API, for gateway callback registration. */
export function apiUrl(path: string): string {
  return `${publicApiUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}

/** An absolute URL on the web app, for redirecting the customer back. */
export function webUrl(path: string): string {
  return `${publicWebUrl()}${path.startsWith('/') ? path : `/${path}`}`;
}
