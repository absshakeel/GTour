// Shared types for Global Tourism Platform

export enum UserRole {
  TOURIST = 'tourist',
  HOTEL_OWNER = 'hotel_owner',
  PHOTOGRAPHER = 'photographer',
  VEHICLE_PROVIDER = 'vehicle_provider',
  ADMIN = 'admin',
}

export enum BookingStatus {
  PENDING = 'pending',
  CONFIRMED = 'confirmed',
  COMPLETED = 'completed',
  CANCELLED = 'cancelled',
  NO_SHOW = 'no_show',
}

/**
 * Payment lifecycle. Deliberately independent of `BookingStatus`: a booking can
 * be confirmed while its payment is still pending, and a successful payment must
 * never silently move the booking to another state.
 *
 * Only trusted server-side gateway verification may set `SUCCESSFUL`. Admin
 * reconciliation is the single exception, used for offline/manual settlements.
 */
export enum PaymentStatus {
  /** Created, no checkout session started yet. */
  PENDING = 'pending',
  /** A gateway checkout session is open; the outcome is not yet known. */
  PROCESSING = 'processing',
  /** Gateway-verified success. */
  SUCCESSFUL = 'successful',
  /** Gateway reported a decline. */
  FAILED = 'failed',
  /** Customer abandoned the hosted checkout, or we cancelled the attempt. */
  CANCELLED = 'cancelled',
  /** Gateway checkout session timed out. */
  EXPIRED = 'expired',
  /** Some, but not all, of the captured amount was refunded. */
  PARTIALLY_REFUNDED = 'partially_refunded',
  /** Fully refunded. */
  REFUNDED = 'refunded',
  /**
   * @deprecated Legacy value kept only so rows written before the gateway
   * integration still parse. New code uses `SUCCESSFUL`. Treat both as captured
   * money via `isCapturedPayment()`.
   */
  COMPLETED = 'completed',
}

/** Payment methods that record money outside a payment gateway. */
export const MANUAL_PAYMENT_METHODS = ['cash', 'bank_transfer', 'manual'] as const;

/**
 * Captured money, whether it came from the gateway (`SUCCESSFUL`) or from a row
 * written before the gateway existed (`COMPLETED`).
 */
export function isCapturedPayment(status: PaymentStatus | string | undefined): boolean {
  return status === PaymentStatus.SUCCESSFUL || status === PaymentStatus.COMPLETED;
}

/** Supported payment gateway providers. `manual` covers offline settlement. */
export enum GatewayProvider {
  SSLCOMMERZ = 'sslcommerz',
  MANUAL = 'manual',
  STRIPE = 'stripe',
  PAYPAL = 'paypal',
}

/** Per-refund lifecycle, tracked separately from the parent payment status. */
export enum RefundStatus {
  PENDING = 'pending',
  PROCESSING = 'processing',
  SUCCEEDED = 'succeeded',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

export interface Refund {
  _id: string;
  refund_reference: string;
  amount: number;
  currency: string;
  reason: string;
  status: RefundStatus;
  gateway_refund_ref_id?: string;
  gateway_bank_tran_id?: string;
  requested_by: string;
  failure_reason?: string;
  created_at: Date;
  updated_at: Date;
}

/** Immutable audit entry for every payment state change. */
export interface PaymentEvent {
  _id: string;
  type: string;
  from_status?: string;
  to_status?: string;
  source: 'gateway' | 'admin' | 'provider' | 'system';
  actor_id?: string;
  message?: string;
  metadata?: Record<string, unknown>;
  created_at: Date;
}

export enum AccountStatus {
  ACTIVE = 'active',
  SUSPENDED = 'suspended',
  PENDING_VERIFICATION = 'pending_verification',
}

export interface User {
  _id: string;
  email: string;
  password_hash: string;
  name: string;
  phone?: string;
  role: UserRole;
  account_status: AccountStatus;
  created_at: Date;
  updated_at: Date;
}

export interface Profile {
  _id: string;
  user_id: string;
  bio?: string;
  preferred_language?: string;
  travel_preferences?: string[];
  profile_image?: string;
  date_of_birth?: Date;
  address?: string;
}

export interface Location {
  _id: string;
  name: string;
  country: string;
  region?: string;
  description?: string;
  coordinates?: {
    latitude: number;
    longitude: number;
  };
}

export interface Category {
  _id: string;
  name: string;
  description?: string;
  icon?: string;
}

export interface Destination {
  _id: string;
  name: string;
  description: string;
  images: string[];
  estimated_budget?: number;
  best_visit_season?: string;
  average_rating?: number;
  views: number;
  category_id: string;
  location_id: string;
  created_at: Date;
  updated_at: Date;
}

/**
 * When a property expects to be paid.
 *
 * Set per hotel by its owner, because the right answer differs by property: a
 * small guesthouse wants the money before holding a room, a large hotel is happy
 * to hold first and settle on arrival.
 */
export enum PaymentPolicy {
  /** The guest must pay when the request is sent, before the owner reviews it. */
  PAY_ON_REQUEST = 'pay_on_request',
  /** The guest pays once the owner has accepted the request. */
  PAY_ON_CONFIRMATION = 'pay_on_confirmation',
  /** No online money is taken; the property settles with the guest directly. */
  PAY_ON_ARRIVAL = 'pay_on_arrival',
}

export interface Hotel {
  _id: string;
  name: string;
  description: string;
  address: string;
  phone?: string;
  email?: string;
  images: string[];
  rating?: number;
  payment_policy: PaymentPolicy;
  destination_id: string;
  owner_id: string;
  created_at: Date;
  updated_at: Date;
}

export interface Room {
  _id: string;
  hotel_id: string;
  room_type: string;
  bed_type: string;
  capacity: number;
  price_per_night: number;
  total_rooms: number;
  amenities: string[];
  images: string[];
  created_at: Date;
  updated_at: Date;
}

export interface RoomAvailability {
  _id: string;
  room_id: string;
  date: Date;
  available_rooms: number;
  price_override?: number;
  status: 'available' | 'unavailable' | 'partial';
  created_at: Date;
  updated_at: Date;
}

export interface PriceSnapshot {
  currency: string;
  nights: number;
  rooms: number;
  price_per_night: number;
  subtotal: number;
  total: number;
  nightly: { date: string; price_per_night: number }[];
  captured_at: Date;
}

export interface Booking {
  _id: string;
  booking_reference: string;
  booking_type: 'hotel' | 'photography' | 'vehicle';
  start_date: Date;
  end_date: Date;
  guest_count: number;
  room_count: number;
  total_amount: number;
  price_snapshot?: PriceSnapshot;
  status: BookingStatus;
  special_requests?: string;
  cancellation_reason?: string;
  cancelled_at?: Date;
  user_id: string;
  hotel_id?: string;
  hotel_room_id?: string;
  photography_service_id?: string;
  vehicle_id?: string;
  created_at: Date;
  updated_at: Date;
}

/** One gateway checkout attempt. A payment can accumulate several. */
export interface PaymentTransaction {
  _id: string;
  tran_id: string;
  session_key?: string;
  provider: GatewayProvider;
  status: PaymentStatus;
  amount: number;
  currency: string;
  gateway_page_url?: string;
  val_id?: string;
  bank_tran_id?: string;
  card_type?: string;
  card_brand?: string;
  card_issuer?: string;
  card_issuer_country?: string;
  /** Already masked by the gateway; never a full PAN. */
  card_mask?: string;
  risk_level?: string;
  risk_title?: string;
  /** Amount the customer was charged when the gateway converted currency. */
  currency_type?: string;
  currency_amount?: number;
  currency_rate?: number;
  failure_reason?: string;
  initiated_at: Date;
  completed_at?: Date;
  created_at: Date;
  updated_at: Date;
}

export interface Payment {
  _id: string;
  booking_id: string;
  amount: number;
  /** Authoritative integer minor units; all arithmetic uses this. */
  amount_minor: number;
  /** Sum of settled refunds in minor units. */
  refunded_minor: number;
  currency: string;
  payment_method: string;
  transaction_reference?: string;
  payment_status: PaymentStatus;
  payment_date?: Date;
  refund_status?: PaymentStatus;
  gateway: GatewayProvider;
  /** Tourist who started the hosted checkout. */
  initiated_by?: string;
  invoice_number?: string;
  invoice_generated_at?: Date;
  transactions?: PaymentTransaction[];
  refunds?: Refund[];
  events?: PaymentEvent[];
  created_at: Date;
  updated_at: Date;
}

export interface Photographer {
  _id: string;
  name: string;
  bio?: string;
  email?: string;
  phone?: string;
  profile_image?: string;
  rating?: number;
  destination_id?: string;
  created_at: Date;
  updated_at: Date;
}

export interface PhotographyService {
  _id: string;
  photographer_id: string;
  name: string;
  description: string;
  price_per_session: number;
  duration_hours: number;
  images: string[];
  created_at: Date;
  updated_at: Date;
}

export interface Portfolio {
  _id: string;
  photographer_id: string;
  service_id: string;
  images: string[];
  description?: string;
  created_at: Date;
  updated_at: Date;
}

export interface Vehicle {
  _id: string;
  name: string;
  type: string;
  capacity: number;
  price_per_day: number;
  features: string[];
  images: string[];
  provider_id: string;
  created_at: Date;
  updated_at: Date;
}

export interface VehicleProvider {
  _id: string;
  name: string;
  email?: string;
  phone?: string;
  description?: string;
  rating?: number;
  created_at: Date;
  updated_at: Date;
}

export interface VehicleAvailability {
  _id: string;
  vehicle_id: string;
  date: Date;
  available_units: number;
  status: 'available' | 'unavailable' | 'partial';
  created_at: Date;
  updated_at: Date;
}

/**
 * Categories of notification. The API stores the type so a client can pick an
 * icon, a grouping and — for the ones that need the recipient to act — a chime.
 */
export enum NotificationType {
  // Account lifecycle
  WELCOME = 'welcome',
  EMAIL_VERIFICATION = 'email_verification',
  PASSWORD_RESET = 'password_reset',
  // Booking lifecycle
  BOOKING_CREATED = 'booking_created',
  BOOKING_CONFIRMED = 'booking_confirmed',
  BOOKING_CANCELLED = 'booking_cancelled',
  BOOKING_COMPLETED = 'booking_completed',
  BOOKING_NO_SHOW = 'booking_no_show',
  // Money
  PAYMENT_RECEIVED = 'payment_received',
  PAYMENT_FAILED = 'payment_failed',
  REFUND_UPDATE = 'refund_update',
}

export enum NotificationChannel {
  IN_APP = 'in_app',
  EMAIL = 'email',
}

/** Outcome of the email half of a notification, for support and audit. */
export type NotificationEmailStatus = 'sent' | 'skipped' | 'failed';

export interface Notification {
  _id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  /** In-app target for the "view" action, e.g. `/dashboard/owner/bookings`. */
  link?: string;
  booking_id?: string;
  payment_id?: string;
  destination_id?: string;
  /** True when the recipient must respond; drives the audible chime. */
  actionable: boolean;
  read_at?: Date;
  email_status?: NotificationEmailStatus;
  created_at: Date;
  updated_at: Date;
}

/** Wire shape of a notification row as the API returns it (dates as ISO strings). */
export interface NotificationDto {
  _id: string;
  user_id: string;
  type: NotificationType;
  title: string;
  body: string;
  link?: string;
  booking_id?: string;
  payment_id?: string;
  destination_id?: string;
  actionable: boolean;
  read_at?: string;
  email_status?: NotificationEmailStatus;
  created_at: string;
  updated_at: string;
}

export interface NotificationsResponse {
  success: boolean;
  notifications: NotificationDto[];
  unread: number;
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

/** Summary the bell polls for without pulling the whole list. */
export interface NotificationSummaryResponse {
  success: boolean;
  unread: number;
  items: NotificationDto[];
}

// API Response types
export interface ApiResponse<T = any> {
  success: boolean;
  data?: T;
  error?: {
    message: string;
    code?: string;
    details?: any;
  };
}

export interface PaginatedResponse<T> {
  items: T[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

// API Client types
export interface ApiClientConfig {
  baseURL: string;
  timeout?: number;
}

export interface ApiClient {
  get<T>(url: string, config?: any): Promise<ApiResponse<T>>;
  post<T>(url: string, data?: any, config?: any): Promise<ApiResponse<T>>;
  put<T>(url: string, data?: any, config?: any): Promise<ApiResponse<T>>;
  delete<T>(url: string, config?: any): Promise<ApiResponse<T>>;
}
