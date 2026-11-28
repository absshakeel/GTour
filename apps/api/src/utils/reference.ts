import crypto from 'crypto';

/** Random, collision-resistant suffix shared by every generated reference. */
function suffix(length = 8): string {
  return crypto.randomBytes(16).toString('hex').slice(0, length).toUpperCase();
}

/** Timestamp prefix in base 36, shorter than a full ISO string. */
function stamp(now = Date.now()): string {
  return now.toString(36).toUpperCase();
}

/**
 * Gateway transaction id. SSLCommerz caps `tran_id` at 30 characters and
 * requires it to be unique per merchant, so the prefix is kept short.
 */
export function transactionReference(now = Date.now()): string {
  return `GT${stamp(now)}${suffix(8)}`.slice(0, 30);
}

/** Our own reference for a refund attempt, echoed to the gateway. */
export function refundReference(now = Date.now()): string {
  return `GTR${stamp(now)}${suffix(6)}`;
}

/**
 * Human-facing invoice number, e.g. `INV-2026-000123`. Sequence is derived from
 * the payment's creation time and its own id, so it stays stable even if
 * generation is retried, and `invoice_number` is uniquely indexed to catch the
 * rare collision.
 */
export function invoiceNumber(sequence: number, now = new Date()): string {
  return `INV-${now.getUTCFullYear()}-${String(sequence).padStart(6, '0')}`;
}
