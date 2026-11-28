import { apiClient } from '@gtour/utils';
import type { BookingStatusValue, PaymentDto } from '@gtour/utils';

export type { PaymentDto };

/** Nightly price row captured by the server when the booking was created. */
export interface PriceSnapshotDto {
  currency: string;
  nights: number;
  rooms: number;
  price_per_night: number;
  subtotal: number;
  total: number;
  captured_at: string;
}

/** Booking row returned by `GET /bookings/user`, with hotel and room populated. */
export interface TouristBookingDto {
  _id: string;
  booking_reference: string;
  booking_type: 'hotel' | 'photography' | 'vehicle';
  status: BookingStatusValue;
  start_date: string;
  end_date: string;
  guest_count: number;
  room_count: number;
  total_amount: number;
  price_snapshot?: PriceSnapshotDto;
  special_requests?: string;
  cancellation_reason?: string;
  hotel_id?:
    | {
        _id: string;
        name: string;
        address?: string;
        images?: string[];
        destination_id?: { _id: string; name: string } | string;
      }
    | string;
  hotel_room_id?:
    | {
        _id: string;
        room_type: string;
        bed_type?: string;
        price_per_night?: number;
      }
    | string;
  // The API populates these for photography and vehicle bookings; without them
  // a traveller sees an unnamed shoot or rental in their history.
  photography_service_id?:
    | {
        _id: string;
        name: string;
        images?: string[];
        price_per_session?: number;
        duration_hours?: number;
        destination_id?: { _id: string; name: string } | string;
      }
    | string;
  vehicle_id?:
    | {
        _id: string;
        name: string;
        images?: string[];
        type?: string;
        capacity?: number;
        price_per_day?: number;
        destination_id?: { _id: string; name: string } | string;
      }
    | string;
  created_at: string;
  updated_at: string;
}

/** Lines of a captured payment, as returned by the invoice endpoint. */
export interface InvoiceDto {
  invoice_number: string;
  issued_at?: string | null;
  currency: string;
  booking_reference?: string;
  guest_name?: string;
  hotel_name?: string;
  destination?: string;
  stay?: { start_date?: string; end_date?: string; nights?: number; rooms?: number };
  lines: { label: string; amount: number }[];
  total: number;
  refunded: number;
  amount_due: number;
  payment_status: string;
}

/** What the server would charge right now, and whether it is willing to. */
export interface CheckoutQuoteDto {
  booking_id: string;
  booking_reference: string;
  booking_status: string;
  amount: number;
  amount_minor: number;
  currency: string;
  payment_policy: string;
  payment_allowed: boolean;
  payment_blocked_reason: string | null;
  payment_status: string | null;
  refunded_minor: number;
  refundable: number;
}

/** A hosted gateway session the browser has to be redirected to. */
export interface CheckoutSessionDto {
  paymentId: string;
  tranId: string;
  amountMinor: number;
  currency: string;
  gatewayPageUrl: string;
  gateway: string;
}

export async function fetchMyBookings(): Promise<TouristBookingDto[]> {
  const { data } = await apiClient.get<{ success: boolean; bookings: TouristBookingDto[] }>(
    '/bookings/user',
  );
  return data.bookings ?? [];
}

/**
 * Payment rows are not scoped by owner on the server, so only call this for a
 * booking the caller already knows belongs to them.
 */
export async function fetchBookingPayment(bookingId: string): Promise<PaymentDto | null> {
  try {
    const { data } = await apiClient.get<{ success: boolean; payment: PaymentDto }>(
      `/payments/booking/${encodeURIComponent(bookingId)}`,
    );
    return data.payment ?? null;
  } catch {
    // A booking with no payment row yet answers 404; that is not an error here.
    return null;
  }
}

/** Reads the charge for a booking without opening a gateway session. */
export async function fetchCheckoutQuote(bookingId: string): Promise<CheckoutQuoteDto> {
  const { data } = await apiClient.get<{ success: boolean; quote: CheckoutQuoteDto }>(
    `/payments/checkout/quote/${encodeURIComponent(bookingId)}`,
  );
  return data.quote;
}

/**
 * Opens a hosted checkout. The response carries a `gatewayPageUrl` the caller
 * must send the browser to — card data is only ever entered on the gateway.
 *
 * `accept_terms` is the customer's recorded consent to the payment terms; the
 * API rejects a checkout without it, so the dialog refuses to call this until
 * the box is ticked.
 */
export async function startCheckout(bookingId: string): Promise<CheckoutSessionDto> {
  const { data } = await apiClient.post<{ success: boolean; checkout: CheckoutSessionDto }>(
    '/payments/checkout',
    { booking_id: bookingId, accept_terms: true },
  );
  return data.checkout;
}

export async function fetchInvoice(paymentId: string): Promise<InvoiceDto> {
  const { data } = await apiClient.get<{ success: boolean; invoice: InvoiceDto }>(
    `/payments/${encodeURIComponent(paymentId)}/invoice`,
  );
  return data.invoice;
}

/**
 * Downloads the rendered invoice. The endpoint is authenticated by bearer token
 * rather than a cookie, so the file is fetched and handed to the browser as a
 * blob instead of being linked to directly.
 */
export async function downloadInvoice(paymentId: string): Promise<void> {
  const { data } = await apiClient.get<Blob>(
    `/payments/${encodeURIComponent(paymentId)}/invoice.pdf`,
    { responseType: 'blob' },
  );

  const url = URL.createObjectURL(data);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `invoice-${paymentId}.pdf`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
