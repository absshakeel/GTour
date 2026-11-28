// Validation schemas for Global Tourism Platform

import { z } from 'zod';
import {
  UserRole,
  BookingStatus,
  PaymentStatus,
  RefundStatus,
  GatewayProvider,
  AccountStatus,
  PaymentPolicy,
} from '@gtour/shared-types';

/**
 * Hotel stays are calendar based, so both an ISO timestamp (`2025-04-01T00:00:00Z`)
 * and a plain date input value (`2025-04-01`) are accepted. The API normalises
 * whichever form it receives to UTC midnight before touching the database.
 */
const dateString = (message: string) =>
  z.string().refine((value) => !Number.isNaN(Date.parse(value)), { message });

/**
 * Query strings always arrive as strings, so numeric query filters need
 * coercion before validation. Blank values are treated as "not provided" so an
 * empty filter input does not fail the request.
 */
const queryNumber = <T extends z.ZodTypeAny>(schema: T) =>
  z.preprocess((value) => {
    if (value === undefined || value === null || value === '') return undefined;
    if (typeof value === 'string') {
      const parsed = Number(value);
      return Number.isNaN(parsed) ? value : parsed;
    }
    return value;
  }, schema);

/**
 * An uploaded image is stored either as an absolute object-store URL
 * (`https://cdn.example.com/foo.jpg`) or as a root-relative path served by the
 * app itself (`/images/coxs-bazar.jpg`). `z.string().url()` only accepts the
 * former, which rejected every seeded listing and forced the app to be the only
 * place a relative path could survive.
 */
const imagePath = (message = 'Invalid image URL') =>
  z.string().min(1, message).refine(
    (value) =>
      /^https?:\/\/\S+$/i.test(value) ||
      (value.startsWith('/') && !value.startsWith('//') && !value.includes('..')),
    { message }
  );

/** A listing must always keep at least one image. */
const imageList = (message = 'At least one image is required') =>
  z.array(imagePath()).min(1, message);

/**
 * MongoDB ObjectIds are 24 hex characters. Validating the shape here means a
 * malformed id is a 400 rather than a Mongoose `CastError` 500.
 */
const objectId = (message: string) =>
  z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{24}$/, message);

/** Every listing is tagged to a destination so it can be browsed destination-first. */
const requiredDestinationId = objectId('Destination ID must be a valid id');
const optionalDestinationId = objectId('Destination ID must be a valid id').optional();

/** Destination filter accepted by the destination-scoped listing endpoints. */
export const destinationFilterSchema = z.object({
  destination_id: optionalDestinationId,
});

// User validation schemas
/** Roles a visitor may pick on the public sign-up form. Never includes `admin`. */
export const SELF_REGISTERABLE_ROLES = [
  UserRole.TOURIST,
  UserRole.HOTEL_OWNER,
  UserRole.PHOTOGRAPHER,
  UserRole.VEHICLE_PROVIDER,
] as const;

/**
 * Public registration payload.
 *
 * `role` is restricted to provider/tourist roles and `account_status` is not
 * accepted at all, so a visitor can never self-grant `admin` or activate an
 * account that an administrator is meant to review.
 */
export const registerSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  name: z.string().min(2, 'Name must be at least 2 characters'),
  phone: z.string().optional(),
  role: z.enum(SELF_REGISTERABLE_ROLES).optional().default(UserRole.TOURIST),
});

export const loginSchema = z.object({
  email: z.string().email('Invalid email address'),
  password: z.string().min(1, 'Password is required'),
});

/** Payload for the emailed verification link. */
export const verifyEmailSchema = z.object({
  token: z.string().min(16, 'Verification token is required'),
});

export const resendVerificationSchema = z.object({
  email: z.string().email('Invalid email address'),
});

/**
 * Forgot-password only needs a syntactically valid address: the response is
 * generic either way, so an unknown email cannot be distinguished from a known
 * one by probing this endpoint.
 */
export const forgotPasswordSchema = z.object({
  email: z.string().email('Invalid email address'),
});

export const resetPasswordSchema = z
  .object({
    token: z.string().min(16, 'Reset token is required'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirm_password: z.string().min(8, 'Password must be at least 8 characters'),
  })
  .refine((data) => data.password === data.confirm_password, {
    message: 'Passwords do not match',
    path: ['confirm_password'],
  });

export const updateUserSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  phone: z.string().optional(),
  bio: z.string().max(500, 'Bio must be less than 500 characters').optional(),
  preferred_language: z.string().optional(),
  travel_preferences: z.array(z.string()).optional(),
  profile_image: imagePath().optional(),
  date_of_birth: z.string().optional(),
  address: z.string().optional(),
});

// Destination validation schemas
export const createDestinationSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  images: imageList(),
  estimated_budget: z.number().positive('Budget must be positive').optional(),
  best_visit_season: z.string().optional(),
  category_id: z.string().min(1, 'Category ID is required'),
  location_id: z.string().min(1, 'Location ID is required'),
});

export const updateDestinationSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  description: z.string().min(10, 'Description must be at least 10 characters').optional(),
  images: imageList().optional(),
  estimated_budget: z.number().positive('Budget must be positive').optional(),
  best_visit_season: z.string().optional(),
  category_id: z.string().min(1, 'Category ID is required').optional(),
  location_id: z.string().min(1, 'Location ID is required').optional(),
});

// Hotel validation schemas
export const createHotelSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  address: z.string().min(5, 'Address must be at least 5 characters'),
  phone: z.string().optional(),
  email: z.string().email('Invalid email address').optional(),
  images: imageList(),
  rating: z.number().min(0).max(5).optional(),
  payment_policy: z.nativeEnum(PaymentPolicy).default(PaymentPolicy.PAY_ON_CONFIRMATION),
  destination_id: z.string().min(1, 'Destination ID is required'),
});

export const updateHotelSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  description: z.string().min(10, 'Description must be at least 10 characters').optional(),
  address: z.string().min(5, 'Address must be at least 5 characters').optional(),
  phone: z.string().optional(),
  email: z.string().email('Invalid email address').optional(),
  images: imageList().optional(),
  rating: z.number().min(0).max(5).optional(),
  payment_policy: z.nativeEnum(PaymentPolicy).optional(),
  destination_id: z.string().min(1, 'Destination ID is required').optional(),
});

// Room validation schemas
export const createRoomSchema = z.object({
  hotel_id: z.string().min(1, 'Hotel ID is required'),
  room_type: z.string().min(2, 'Room type must be at least 2 characters'),
  bed_type: z.string().min(2, 'Bed type must be at least 2 characters'),
  capacity: z.number().int().positive('Capacity must be a positive integer'),
  price_per_night: z.number().positive('Price must be positive'),
  total_rooms: z
    .number()
    .int()
    .positive('Total rooms must be a positive integer')
    .optional()
    .default(1),
  amenities: z.array(z.string()).min(1, 'At least one amenity is required'),
  images: imageList(),
});

export const updateRoomSchema = z.object({
  room_type: z.string().min(2, 'Room type must be at least 2 characters').optional(),
  bed_type: z.string().min(2, 'Bed type must be at least 2 characters').optional(),
  capacity: z.number().int().positive('Capacity must be a positive integer').optional(),
  price_per_night: z.number().positive('Price must be positive').optional(),
  total_rooms: z.number().int().positive('Total rooms must be a positive integer').optional(),
  amenities: z.array(z.string()).min(1, 'At least one amenity is required').optional(),
  images: imageList().optional(),
});

// Booking validation schemas
export const createBookingSchema = z
  .object({
    booking_type: z.enum(['hotel', 'photography', 'vehicle']),
    start_date: dateString('Invalid start date'),
    end_date: dateString('Invalid end date'),
    guest_count: z.number().int().positive('Guest count must be a positive integer'),
    /**
     * Optional. The client may send the total it displayed, but the server always
     * recomputes the authoritative amount and rejects a mismatch. It is never
     * persisted as-is.
     */
    total_amount: z.number().positive('Total amount must be positive').optional(),
    /**
     * How many units of the chosen resource the stay needs. Declaring it here (not
     * just reading `req.body` later) keeps it inside the parsed payload, so a
     * multi-room request can never be silently downgraded to a single room.
     */
    room_count: z
      .number()
      .int()
      .positive('Room count must be a positive integer')
      .max(20)
      .optional(),
    special_requests: z
      .string()
      .max(500, 'Special requests must be less than 500 characters')
      .optional(),
    // Polymorphic references
    hotel_room_id: z.string().optional(),
    photography_service_id: z.string().optional(),
    vehicle_id: z.string().optional(),
  })
  .refine(
    (data) => {
      // Exactly one of the polymorphic references must be provided
      const references = [data.hotel_room_id, data.photography_service_id, data.vehicle_id].filter(
        Boolean,
      );
      return references.length === 1;
    },
    {
      message:
        'Exactly one of hotel_room_id, photography_service_id, or vehicle_id must be provided',
    },
  );

export const updateBookingSchema = z.object({
  status: z.nativeEnum(BookingStatus).optional(),
  special_requests: z
    .string()
    .max(500, 'Special requests must be less than 500 characters')
    .optional(),
});

/** Provider/guest status transition request. */
export const bookingStatusSchema = z.object({
  status: z.nativeEnum(BookingStatus),
  reason: z.string().max(300, 'Reason must be less than 300 characters').optional(),
});

// Payment validation schemas
/**
 * `amount` and `currency` are deliberately absent: the API copies them from the
 * booking's stored price snapshot so a client can never declare its own total.
 */
export const createPaymentSchema = z.object({
  booking_id: z.string().min(1, 'Booking ID is required'),
  payment_method: z.string().min(1, 'Payment method is required'),
  transaction_reference: z.string().max(120, 'Reference must be under 120 characters').optional(),
});

export const updatePaymentSchema = z.object({
  payment_status: z.nativeEnum(PaymentStatus).optional(),
  transaction_reference: z.string().max(120, 'Reference must be under 120 characters').optional(),
});

/**
 * Start (or resume) a hosted gateway checkout for a booking.
 *
 * No amount or currency is accepted: the API re-reads the booking's stored price
 * snapshot and re-checks availability, so the client cannot influence the total.
 * `accept_terms` is the recorded customer consent required before charging.
 */
export const initiateCheckoutSchema = z.object({
  booking_id: z.string().min(1, 'Booking ID is required'),
  gateway: z.nativeEnum(GatewayProvider).optional(),
  accept_terms: z.literal(true, {
    message: 'Payment terms must be accepted before starting a checkout',
  }),
});

/** Refund request raised by an admin or the booking's own provider. */
export const createRefundSchema = z.object({
  /** Omit for a full refund of the captured amount. */
  amount: z.number().positive('Refund amount must be greater than zero').optional(),
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(300),
});

/** Refund query parameters, used by the admin refund ledger. */
export const refundLedgerSchema = z.object({
  page: queryNumber(z.number().int().positive().optional().default(1)),
  limit: queryNumber(z.number().int().positive().max(100).optional().default(20)),
  refund_status: z.nativeEnum(RefundStatus).optional(),
  search: z.string().trim().optional(),
  date_from: dateString('Invalid start date').optional(),
  date_to: dateString('Invalid end date').optional(),
});

// Photographer validation schemas
export const createPhotographerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  bio: z.string().max(500, 'Bio must be less than 500 characters').optional(),
  email: z.string().email('Invalid email address').optional(),
  phone: z.string().optional(),
  profile_image: imagePath().optional(),
  destination_id: requiredDestinationId,
  rating: z.number().min(0).max(5).optional(),
});

export const updatePhotographerSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  bio: z.string().max(500, 'Bio must be less than 500 characters').optional(),
  email: z.string().email('Invalid email address').optional(),
  phone: z.string().optional(),
  profile_image: imagePath().optional(),
  destination_id: optionalDestinationId,
  rating: z.number().min(0).max(5).optional(),
});

/**
 * Photography Service validation schemas.
 *
 * The owning photographer is never part of the payload: it is derived from the
 * authenticated account so a provider cannot publish a service under someone
 * else's profile.
 */
export const createPhotographyServiceSchema = z.object({
  destination_id: optionalDestinationId,
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().min(10, 'Description must be at least 10 characters'),
  price_per_session: z.number().positive('Price must be positive'),
  duration_hours: z.number().positive('Duration must be positive'),
  photo_count: z.number().int().positive('Photo count must be a positive integer').optional(),
  delivery_days: z.number().int().positive('Delivery time must be a positive integer').optional(),
  is_active: z.boolean().optional(),
  images: imageList(),
});

export const updatePhotographyServiceSchema = z.object({
  destination_id: optionalDestinationId,
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  description: z.string().min(10, 'Description must be at least 10 characters').optional(),
  price_per_session: z.number().positive('Price must be positive').optional(),
  duration_hours: z.number().positive('Duration must be positive').optional(),
  photo_count: z.number().int().positive('Photo count must be a positive integer').optional(),
  delivery_days: z.number().int().positive('Delivery time must be a positive integer').optional(),
  is_active: z.boolean().optional(),
  images: imageList().optional(),
});

/** Portfolio entry for one of the signed-in photographer's own services. */
export const createPortfolioSchema = z.object({
  service_id: z.string().min(1, 'Service ID is required'),
  description: z.string().max(500, 'Description must be less than 500 characters').optional(),
  images: imageList(),
});

export const updatePortfolioSchema = z.object({
  description: z.string().max(500, 'Description must be less than 500 characters').optional(),
  images: imageList().optional(),
});

/**
 * Vehicle validation schemas.
 *
 * `provider_id` is intentionally absent — the fleet owner comes from the signed
 * in account, never from the request body.
 */
export const createVehicleSchema = z.object({
  destination_id: optionalDestinationId,
  name: z.string().min(2, 'Name must be at least 2 characters'),
  type: z.string().min(2, 'Type must be at least 2 characters'),
  capacity: z.number().int().positive('Capacity must be a positive integer'),
  price_per_day: z.number().positive('Price must be positive'),
  features: z.array(z.string()).min(1, 'At least one feature is required'),
  images: imageList(),
  default_units: z.number().int().positive('Fleet size must be a positive integer').optional(),
});

export const updateVehicleSchema = z.object({
  destination_id: optionalDestinationId,
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  type: z.string().min(2, 'Type must be at least 2 characters').optional(),
  capacity: z.number().int().positive('Capacity must be a positive integer').optional(),
  price_per_day: z.number().positive('Price must be positive').optional(),
  features: z.array(z.string()).min(1, 'At least one feature is required').optional(),
  images: imageList().optional(),
  default_units: z.number().int().positive('Fleet size must be a positive integer').optional(),
});

// Vehicle Provider validation schemas
export const createVehicleProviderSchema = z.object({
  destination_id: requiredDestinationId,
  name: z.string().min(2, 'Name must be at least 2 characters'),
  email: z.string().email('Invalid email address').optional(),
  phone: z.string().optional(),
  description: z.string().max(500, 'Description must be less than 500 characters').optional(),
  rating: z.number().min(0).max(5).optional(),
});

export const updateVehicleProviderSchema = z.object({
  destination_id: optionalDestinationId,
  name: z.string().min(2, 'Name must be at least 2 characters').optional(),
  email: z.string().email('Invalid email address').optional(),
  phone: z.string().optional(),
  description: z.string().max(500, 'Description must be less than 500 characters').optional(),
  rating: z.number().min(0).max(5).optional(),
});

/** Price preview for a room and date range, before the booking is created. */
export const roomQuoteSchema = z.object({
  check_in: dateString('Invalid check-in date'),
  check_out: dateString('Invalid check-out date'),
  rooms: queryNumber(z.number().int().positive().max(20).optional().default(1)),
  guests: queryNumber(z.number().int().positive().max(50).optional().default(1)),
});

/**
 * Vehicle rental quote. A rental is also priced per day, so the same date-range
 * semantics apply as for a hotel stay.
 */
export const vehicleQuoteSchema = z.object({
  start_date: dateString('Invalid pick-up date'),
  end_date: dateString('Invalid drop-off date'),
  units: queryNumber(z.number().int().positive().max(10).optional().default(1)),
});

// Availability validation schemas

/**
 * The room is already identified by the request path (`/rooms/:id/...`), so the
 * body copy is optional and only validated when present.
 */
export const createRoomAvailabilitySchema = z.object({
  room_id: z.string().min(1, 'Room ID is required').optional(),
  date: dateString('Invalid date'),
  available_rooms: z.number().int().nonnegative('Available rooms must be non-negative'),
  price_override: z.number().positive('Price override must be positive').optional(),
  status: z.enum(['available', 'unavailable', 'partial']).optional(),
});

/** Bulk upsert: one provider action can publish a whole date range. */
export const bulkRoomAvailabilitySchema = z
  .object({
    room_id: z.string().min(1, 'Room ID is required').optional(),
    start_date: dateString('Invalid start date'),
    end_date: dateString('Invalid end date'),
    available_rooms: z.number().int().nonnegative('Available rooms must be non-negative'),
    price_override: z.number().positive('Price override must be positive').nullable().optional(),
    status: z.enum(['available', 'unavailable', 'partial']).optional(),
  })
  .refine((data) => Date.parse(data.end_date) > Date.parse(data.start_date), {
    message: 'End date must be after start date',
    path: ['end_date'],
  });

/** Calendar lookup for a single room. */
export const roomAvailabilityQuerySchema = z.object({
  from: dateString('Invalid from date').optional(),
  to: dateString('Invalid to date').optional(),
});

/**
 * Single-day vehicle availability. The vehicle is identified by the path, so it
 * is optional here and never trusted from the body alone.
 */
export const createVehicleAvailabilitySchema = z.object({
  vehicle_id: z.string().min(1, 'Vehicle ID is required').optional(),
  date: dateString('Invalid date'),
  available_units: z.number().int().nonnegative('Available units must be non-negative'),
  status: z.enum(['available', 'unavailable', 'partial']).optional(),
});

/** Bulk upsert: one provider action can publish a whole date range. */
export const bulkVehicleAvailabilitySchema = z
  .object({
    vehicle_id: z.string().min(1, 'Vehicle ID is required').optional(),
    start_date: dateString('Invalid start date'),
    end_date: dateString('Invalid end date'),
    available_units: z.number().int().nonnegative('Available units must be non-negative'),
    status: z.enum(['available', 'unavailable', 'partial']).optional(),
  })
  .refine((data) => Date.parse(data.end_date) > Date.parse(data.start_date), {
    message: 'End date must be after start date',
    path: ['end_date'],
  });

// Category validation schemas
export const createCategorySchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  description: z.string().optional(),
  icon: z.string().optional(),
});

export const updateCategorySchema = createCategorySchema.partial();

// Location validation schemas
export const createLocationSchema = z.object({
  name: z.string().min(2, 'Name must be at least 2 characters'),
  country: z.string().min(2, 'Country must be at least 2 characters'),
  region: z.string().optional(),
  description: z.string().optional(),
  coordinates: z
    .object({
      latitude: z.number().min(-90).max(90),
      longitude: z.number().min(-180).max(180),
    })
    .optional(),
});

export const updateLocationSchema = createLocationSchema.partial();

// Search and filter schemas

export const destinationSearchSchema = z.object({
  page: queryNumber(z.number().int().positive().optional().default(1)),
  limit: queryNumber(z.number().int().positive().max(100).optional().default(20)),
  category_id: z.string().optional(),
  location_id: z.string().optional(),
  min_rating: queryNumber(z.number().min(0).max(5).optional()),
  max_budget: queryNumber(z.number().positive().optional()),
  search: z.string().optional(),
  sort_by: z.enum(['rating', 'views', 'name', 'created_at']).optional().default('rating'),
  sort_order: z.enum(['asc', 'desc']).optional().default('desc'),
});

export const hotelSearchSchema = z.object({
  page: queryNumber(z.number().int().positive().optional().default(1)),
  limit: queryNumber(z.number().int().positive().max(100).optional().default(20)),
  destination_id: z.string().optional(),
  min_rating: queryNumber(z.number().min(0).max(5).optional()),
  // Price filters apply to room prices, not a hotel field: the controller
  // resolves them into a set of hotel ids that have a matching room.
  min_price: queryNumber(z.number().positive().optional()),
  max_price: queryNumber(z.number().positive().optional()),
  guests: queryNumber(z.number().int().positive().optional()),
  search: z.string().optional(),
  /**
   * Optional stay window. When both dates are supplied the search only returns
   * hotels that still have inventory for every night of the stay; a lone date is
   * rejected by the controller because a half-range cannot be evaluated.
   */
  check_in: dateString('Invalid check-in date').optional(),
  check_out: dateString('Invalid check-out date').optional(),
  sort_by: z.enum(['rating', 'price', 'name', 'created_at']).optional().default('rating'),
  sort_order: z.enum(['asc', 'desc']).optional().default('desc'),
});

/** Hotel availability search across a date range and guest count. */
export const hotelAvailabilitySearchSchema = hotelSearchSchema
  .extend({
    check_in: dateString('Invalid check-in date'),
    check_out: dateString('Invalid check-out date'),
  })
  .refine((data) => Date.parse(data.check_out) > Date.parse(data.check_in), {
    message: 'Check-out must be after check-in',
    path: ['check_out'],
  });

/**
 * Admin booking queue. `date_from` / `date_to` filter on the stay start date so
 * an operator can narrow the queue to a travel window rather than to the moment
 * the booking was created.
 */
export const bookingQueueSchema = z.object({
  page: queryNumber(z.number().int().positive().optional().default(1)),
  limit: queryNumber(z.number().int().positive().max(100).optional().default(20)),
  status: z.nativeEnum(BookingStatus).optional(),
  booking_type: z.enum(['hotel', 'photography', 'vehicle']).optional(),
  search: z.string().trim().optional(),
  date_from: dateString('Invalid start date').optional(),
  date_to: dateString('Invalid end date').optional(),
});

/** Admin payment ledger. */
export const paymentLedgerSchema = z.object({
  page: queryNumber(z.number().int().positive().optional().default(1)),
  limit: queryNumber(z.number().int().positive().max(100).optional().default(20)),
  payment_status: z.nativeEnum(PaymentStatus).optional(),
  search: z.string().trim().optional(),
  date_from: dateString('Invalid start date').optional(),
  date_to: dateString('Invalid end date').optional(),
});

/**
 * Chat request for the tourism assistant.
 *
 * The conversation is stateless: the client replays the recent turns on every
 * request and the server stores nothing, which keeps personal data out of the
 * database. Only `user` and `assistant` roles are accepted, so a client cannot
 * smuggle in a `system` turn and overwrite the assistant's instructions.
 */
export const chatRequestSchema = z.object({
  messages: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().trim().min(1).max(4000),
      }),
    )
    .min(1)
    .max(20),
  /** The page the visitor is looking at, used to ground vague questions. */
  destination_id: z.string().trim().optional(),
});

/** A booking the assistant prepared but did not create. */
export const bookingDraftSchema = z.object({
  hotel_room_id: z.string().trim().min(1),
  hotel_id: z.string().trim().min(1),
  hotel_name: z.string().trim().min(1),
  room_type: z.string().trim().min(1),
  check_in: dateString('Invalid check-in date'),
  check_out: dateString('Invalid check-out date'),
  rooms: z.number().int().min(1).max(20),
  guests: z.number().int().min(1),
  /** Server-computed preview total; the booking endpoint recomputes it again. */
  estimated_total: z.number().min(0),
  currency: z.string().trim().min(1),
  available: z.boolean(),
  /** Human-readable reason the draft cannot be booked, when it cannot. */
  warning: z.string().trim().optional(),
});

// Type exports
export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
export type CreateDestinationInput = z.infer<typeof createDestinationSchema>;
export type UpdateDestinationInput = z.infer<typeof updateDestinationSchema>;
export type CreateHotelInput = z.infer<typeof createHotelSchema>;
export type UpdateHotelInput = z.infer<typeof updateHotelSchema>;
export type CreateRoomInput = z.infer<typeof createRoomSchema>;
export type UpdateRoomInput = z.infer<typeof updateRoomSchema>;
export type CreateBookingInput = z.infer<typeof createBookingSchema>;
export type UpdateBookingInput = z.infer<typeof updateBookingSchema>;
export type BookingStatusInput = z.infer<typeof bookingStatusSchema>;
export type RoomQuoteInput = z.infer<typeof roomQuoteSchema>;
export type VehicleQuoteInput = z.infer<typeof vehicleQuoteSchema>;
export type CreatePaymentInput = z.infer<typeof createPaymentSchema>;
export type UpdatePaymentInput = z.infer<typeof updatePaymentSchema>;
export type InitiateCheckoutInput = z.infer<typeof initiateCheckoutSchema>;
export type CreateRefundInput = z.infer<typeof createRefundSchema>;
export type RefundLedgerInput = z.infer<typeof refundLedgerSchema>;
export type CreatePhotographerInput = z.infer<typeof createPhotographerSchema>;
export type UpdatePhotographerInput = z.infer<typeof updatePhotographerSchema>;
export type CreatePhotographyServiceInput = z.infer<typeof createPhotographyServiceSchema>;
export type UpdatePhotographyServiceInput = z.infer<typeof updatePhotographyServiceSchema>;
export type CreatePortfolioInput = z.infer<typeof createPortfolioSchema>;
export type UpdatePortfolioInput = z.infer<typeof updatePortfolioSchema>;
export type CreateVehicleInput = z.infer<typeof createVehicleSchema>;
export type UpdateVehicleInput = z.infer<typeof updateVehicleSchema>;
export type CreateVehicleProviderInput = z.infer<typeof createVehicleProviderSchema>;
export type UpdateVehicleProviderInput = z.infer<typeof updateVehicleProviderSchema>;
export type CreateRoomAvailabilityInput = z.infer<typeof createRoomAvailabilitySchema>;
export type BulkRoomAvailabilityInput = z.infer<typeof bulkRoomAvailabilitySchema>;
export type RoomAvailabilityQueryInput = z.infer<typeof roomAvailabilityQuerySchema>;
export type CreateVehicleAvailabilityInput = z.infer<typeof createVehicleAvailabilitySchema>;
export type BulkVehicleAvailabilityInput = z.infer<typeof bulkVehicleAvailabilitySchema>;
export type DestinationSearchInput = z.infer<typeof destinationSearchSchema>;
export type HotelSearchInput = z.infer<typeof hotelSearchSchema>;
export type HotelAvailabilitySearchInput = z.infer<typeof hotelAvailabilitySearchSchema>;
export type BookingQueueInput = z.infer<typeof bookingQueueSchema>;
export type PaymentLedgerInput = z.infer<typeof paymentLedgerSchema>;
export type CreateCategoryInput = z.infer<typeof createCategorySchema>;
export type UpdateCategoryInput = z.infer<typeof updateCategorySchema>;
export type CreateLocationInput = z.infer<typeof createLocationSchema>;
export type UpdateLocationInput = z.infer<typeof updateLocationSchema>;
export type ChatRequestInput = z.infer<typeof chatRequestSchema>;
export type BookingDraftDto = z.infer<typeof bookingDraftSchema>;
