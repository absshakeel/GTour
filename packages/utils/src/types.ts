import type { ApiResponse } from '@gtour/shared-types';

export type { ApiResponse };

// Notification wire shapes live in `@gtour/shared-types` so the API can use them
// too; re-exported here for the existing `@gtour/utils` type imports in the web app.
export type {
  NotificationDto,
  NotificationType,
  NotificationsResponse,
  NotificationSummaryResponse,
} from '@gtour/shared-types';

export interface PopulatedCategory {
  _id: string;
  name: string;
  icon?: string;
}

export interface PopulatedLocation {
  _id: string;
  name: string;
  country: string;
  region?: string;
}

export interface DestinationDto {
  _id: string;
  name: string;
  description: string;
  images: string[];
  estimated_budget?: number;
  best_visit_season?: string;
  average_rating?: number;
  views: number;
  category_id: PopulatedCategory | string;
  location_id: PopulatedLocation | string;
  created_at: string;
  updated_at: string;
}

export interface DestinationsResponse {
  success: boolean;
  destinations: DestinationDto[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface DestinationFiltersResponse {
  success: boolean;
  categories: PopulatedCategory[];
  locations: PopulatedLocation[];
}

export interface DestinationResponse {
  success: boolean;
  destination: DestinationDto;
}

export interface HotelDto {
  _id: string;
  name: string;
  description: string;
  address: string;
  phone?: string;
  email?: string;
  images: string[];
  rating?: number;
  owner_id?: string;
  destination_id: { _id: string; name: string } | string;
  /** Cheapest nightly rate across this hotel's rooms, derived by the API. */
  price_from?: number | null;
  /** Highest nightly rate across this hotel's rooms, derived by the API. */
  price_to?: number | null;
  /** When the property expects a guest to pay; see `PaymentPolicy`. */
  payment_policy?: PaymentPolicyValue;
  created_at: string;
  updated_at: string;
}

export interface HotelsResponse {
  success: boolean;
  hotels: HotelDto[];
  pagination?: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface RoomDto {
  _id: string;
  hotel_id: string;
  room_type: string;
  bed_type: string;
  capacity: number;
  price_per_night: number;
  total_rooms: number;
  amenities?: string[];
  images?: string[];
  created_at: string;
  updated_at: string;
}

export interface RoomsResponse {
  success: boolean;
  rooms: RoomDto[];
}

/** One night of a stay as priced by the server. */
export interface NightlyRateDto {
  date: string;
  available_rooms: number;
  price_per_night: number;
  status: 'available' | 'partial' | 'unavailable';
}

/** Authoritative quote returned by `GET /rooms/:id/quote`. */
export interface RoomQuoteDto {
  currency: string;
  check_in: string;
  check_out: string;
  nights: number;
  rooms: number;
  nightly: NightlyRateDto[];
  price_per_night: number;
  subtotal: number;
  total: number;
  available: boolean;
  /** Most rooms the server can still hold for every night of this stay. */
  max_rooms: number;
}

export interface RoomQuoteResponse {
  success: boolean;
  quote: RoomQuoteDto;
}

export interface RoomAvailabilityResponse {
  success: boolean;
  room_id: string;
  from: string;
  to: string;
  nights: NightlyRateDto[];
}

/** One booking row as seen by a hotel owner in the provider queue. */
export interface ProviderBookingDto {
  _id: string;
  booking_reference: string;
  booking_type: 'hotel' | 'photography' | 'vehicle';
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  start_date: string;
  end_date: string;
  guest_count: number;
  room_count: number;
  total_amount: number;
  special_requests?: string;
  cancellation_reason?: string;
  user_id: { _id: string; name?: string; email?: string } | string;
  hotel_id?: { _id: string; name: string; address?: string; destination_id?: { _id: string; name: string } | string } | string;
  hotel_room_id?:
    { _id: string; room_type: string; bed_type?: string; price_per_night?: number } | string;
  photography_service_id?:
    {
      _id: string;
      name?: string;
      price_per_session?: number;
      duration_hours?: number;
      destination_id?: { _id: string; name: string } | string;
    }
    | string;
  vehicle_id?:
    | {
        _id: string;
        name?: string;
        type?: string;
        capacity?: number;
        price_per_day?: number;
        destination_id?: { _id: string; name: string } | string;
      }
    | string;
  /** Mongoose emits camelCase timestamps because the schema uses `timestamps: true`. */
  createdAt: string;
  updatedAt: string;
  /**
   * Payment recorded against this booking, or `null` while none exists.
   * `GET /bookings/provider` attaches it so the queue can show settlement state.
   */
  payment?: ProviderBookingPaymentDto | null;
}

/** The subset of a payment the provider booking queue needs. */
export interface ProviderBookingPaymentDto {
  _id: string;
  amount: number;
  amount_minor?: number;
  currency: string;
  payment_method?: string;
  payment_status: PaymentStatusValue;
}

export interface ProviderBookingsResponse {
  success: boolean;
  bookings: ProviderBookingDto[];
}

export interface HotelResponse {
  success: boolean;
  hotel: HotelDto;
}

export interface RoomResponse {
  success: boolean;
  room: RoomDto;
}

export interface PhotographerDto {
  _id: string;
  name: string;
  bio?: string;
  email?: string;
  phone?: string;
  profile_image?: string;
  rating?: number;
  destination_id?: { _id: string; name: string } | string;
  created_at: string;
  updated_at: string;
}

export interface PhotographersResponse {
  success: boolean;
  photographers: PhotographerDto[];
}

/** Photography service as returned by the public catalogue. */
export interface PhotographyServiceDto {
  _id: string;
  photographer_id: string | { _id: string; name?: string; profile_image?: string };
  name: string;
  description?: string;
  price_per_session: number;
  duration_hours: number;
  /** The destination this package is sold under. */
  destination_id?: { _id: string; name: string } | string;
  photo_count?: number;
  delivery_days?: number;
  is_active?: boolean;
  images?: string[];
  created_at?: string;
  updated_at?: string;
}

export interface PhotographyServicesResponse {
  success: boolean;
  services: PhotographyServiceDto[];
}

export interface PortfolioDto {
  _id: string;
  photographer_id: string;
  service_id: string;
  images: string[];
  description?: string;
  created_at?: string;
  updated_at?: string;
}

/** Detail payload for one photographer: profile, bookable services and gallery. */
export interface PhotographerDetailResponse {
  success: boolean;
  photographer: PhotographerDto;
  services: PhotographyServiceDto[];
  portfolio: PortfolioDto[];
}

export interface VehicleDto {
  _id: string;
  name: string;
  type: string;
  capacity: number;
  price_per_day: number;
  /** How many identical units the provider runs. */
  default_units?: number;
  features?: string[];
  images?: string[];
  provider_id: { _id: string; name: string; description?: string } | string;
  /** The destination this vehicle is listed under. */
  destination_id?: { _id: string; name: string } | string;
  created_at: string;
  updated_at: string;
}

/** Detail payload for one vehicle: the record plus the coming month of days. */
export interface VehicleDetailResponse {
  success: boolean;
  vehicle: VehicleDto;
  availability: VehicleAvailabilityDto[];
}

/** Server-authoritative rental price for a date range. */
export interface VehicleQuoteResponse {
  success: boolean;
  quote: {
    currency: string;
    start_date: string;
    end_date: string;
    days: number;
    units: number;
    nightly: { date: string; available_units: number; price_per_day: number; status: string }[];
    price_per_day: number;
    subtotal: number;
    total: number;
    available: boolean;
    max_units: number;
  };
}

export interface VehiclesResponse {
  success: boolean;
  vehicles: VehicleDto[];
}

export interface AuthUserDto {
  id: string;
  email: string;
  name: string;
  role: string;
  account_status: string;
}

/** Booking lifecycle values, mirrored from the server state machine. */
export type BookingStatusValue = 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';

export interface LoginResponse {
  success: boolean;
  data: {
    user: AuthUserDto;
    token: string;
  };
}

/** Narrow a possibly-populated reference to its display name. */
export function refName(value: { name?: string } | string | null | undefined): string | undefined {
  if (!value || typeof value === 'string') return undefined;
  return value.name;
}

/** Region + country label for a possibly-populated location reference. */
export function locationLabel(
  value: PopulatedLocation | string | null | undefined,
): string | undefined {
  if (!value || typeof value === 'string') return undefined;
  return [value.region, value.country].filter(Boolean).join(', ') || value.name;
}

/** Photography service as returned by the provider workspace endpoint. */
export interface MyPhotographyServiceDto {
  _id: string;
  photographer_id: string;
  name: string;
  description: string;
  price_per_session: number;
  duration_hours: number;
  /** The destination this package is sold under; defaults to the photographer's base. */
  destination_id?: { _id: string; name: string } | string;
  photo_count?: number;
  delivery_days?: number;
  is_active?: boolean;
  images?: string[];
  created_at: string;
  updated_at: string;
}

/** Portfolio entry attached to the signed-in photographer. */
export interface MyPortfolioDto {
  _id: string;
  photographer_id: string;
  service_id: string;
  images: string[];
  description?: string;
  created_at: string;
  updated_at: string;
}

export interface MyPhotographerResponse {
  success: boolean;
  photographer: PhotographerDto | null;
  services: MyPhotographyServiceDto[];
  portfolio: MyPortfolioDto[];
  bookings: ProviderBookingDto[];
}

export interface VehicleProviderDto {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
  description?: string;
  rating?: number;
  /** The provider's base destination; vehicles default to it. */
  destination_id?: { _id: string; name: string } | string;
  created_at: string;
  updated_at: string;
}

export interface VehicleAvailabilityDto {
  _id: string;
  vehicle_id: string;
  date: string;
  available_units: number;
  status: 'available' | 'unavailable' | 'partial';
}

export interface MyVehicleProviderResponse {
  success: boolean;
  provider: VehicleProviderDto | null;
  vehicles: VehicleDto[];
  availability: VehicleAvailabilityDto[];
  bookings: ProviderBookingDto[];
}

/** Mirrors the server's `PaymentStatus`; unknown values fall back to plain text in the UI. */
export type PaymentStatusValue =
  | 'pending'
  | 'processing'
  | 'successful'
  | 'failed'
  | 'cancelled'
  | 'expired'
  | 'partially_refunded'
  | 'refunded'
  /** @deprecated Pre-gateway rows only; treat as captured. */
  | 'completed';

export type RefundStatusValue = 'pending' | 'processing' | 'succeeded' | 'failed' | 'cancelled';

/** Mirrors the server's `PaymentPolicy`: when a property expects to be paid. */
export type PaymentPolicyValue = 'pay_on_request' | 'pay_on_confirmation' | 'pay_on_arrival';

export const PAYMENT_POLICY_OPTIONS: { value: PaymentPolicyValue; label: string; hint: string }[] =
  [
    {
      value: 'pay_on_request',
      label: 'Pay when requested',
      hint: 'Guests can settle as soon as they ask to book.',
    },
    {
      value: 'pay_on_confirmation',
      label: 'Pay once accepted',
      hint: 'Guests pay after you accept their request. Recommended.',
    },
    {
      value: 'pay_on_arrival',
      label: 'Pay on arrival',
      hint: 'Nothing is collected online; you take payment at the property.',
    },
  ];

export interface BookingSummaryDto {
  _id: string;
  booking_reference: string;
  booking_type: string;
  status: string;
  total_amount?: number;
  start_date?: string;
  hotel_id?: { _id: string; name: string } | string;
  user_id?: { _id: string; name: string; email?: string } | string;
}

/** One payment row as returned by the payment ledgers. */
export interface PaymentDto {
  _id: string;
  amount: number;
  amount_minor?: number;
  currency: string;
  payment_method: string;
  payment_status: PaymentStatusValue;
  transaction_reference?: string;
  invoice_number?: string;
  payment_date?: string;
  refunded_minor?: number;
  refundable_minor?: number;
  refund_status?: RefundStatusValue;
  gateway?: string;
  booking_id: BookingSummaryDto | string;
  createdAt: string;
  updatedAt: string;
}

/** Totals across every row matching a ledger filter, not just the loaded page. */
export interface PaymentLedgerSummary {
  captured_minor: number;
  refunded_minor: number;
  outstanding_minor: number;
  captured_count: number;
  refunded_count: number;
  failed_count: number;
  pending_count: number;
}

/** Response of `GET /payments/provider`. */
export interface ProviderPaymentsResponse {
  success: boolean;
  payments: PaymentDto[];
  summary: PaymentLedgerSummary;
  pagination: { page: number; limit: number; total: number; pages: number };
}

export interface RefundDto {
  _id: string;
  refund_reference: string;
  amount: number;
  currency: string;
  reason: string;
  status: RefundStatusValue;
  failure_reason?: string;
  created_at?: string;
}

export interface RefundsResponse {
  success: boolean;
  refunds: RefundDto[];
}

/** Generic paginated listing shared by the admin queues. */
export interface PaginatedResponse<T> {
  success: boolean;
  pagination: { page: number; limit: number; total: number; pages: number };
  bookings?: T[];
  payments?: T[];
  summary?: PaymentLedgerSummary;
}
