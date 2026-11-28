import jwt from 'jsonwebtoken';
import Hotel from '../../src/models/Hotel';
import Room from '../../src/models/Room';
import Photographer from '../../src/models/Photographer';
import PhotographyService from '../../src/models/PhotographyService';
import Vehicle from '../../src/models/Vehicle';
import VehicleProvider from '../../src/models/VehicleProvider';
import { UserRole } from '@gtour/shared-types';

export const TEST_JWT_SECRET = 'module-2-test-secret';

process.env.JWT_SECRET = TEST_JWT_SECRET;

export function tokenFor(userId: string, role: UserRole = UserRole.TOURIST): string {
  return jwt.sign({ userId, role }, TEST_JWT_SECRET, { expiresIn: '1h' });
}

/** Creates a hotel owned by `ownerId`, with one room that has `totalRooms`. */
export async function seedHotelWithRoom(options: {
  ownerId: string;
  destinationId?: string;
  pricePerNight?: number;
  totalRooms?: number;
  capacity?: number;
}) {
  const hotel = await Hotel.create({
    name: 'Test Harbour Hotel',
    description: 'A test hotel used by the module 2 suite.',
    address: '1 Test Street, Aqaba',
    images: ['https://example.com/hotel.jpg'],
    destination_id: options.destinationId ?? '507f1f77bcf86cd799439011',
    owner_id: options.ownerId,
    rating: 4,
  });

  const room = await Room.create({
    hotel_id: hotel._id,
    room_type: 'Deluxe Sea View',
    bed_type: 'King',
    capacity: options.capacity ?? 2,
    price_per_night: options.pricePerNight ?? 100,
    total_rooms: options.totalRooms ?? 2,
    amenities: ['wifi', 'breakfast'],
    images: ['https://example.com/room.jpg'],
  });

  return { hotel, room };
}

/** UTC-midnight date `offsetDays` from today, as `YYYY-MM-DD`. */
export function dateOffset(offsetDays: number): string {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCDate(date.getUTCDate() + offsetDays);
  return date.toISOString().slice(0, 10);
}
/** Default destination used by provider fixtures so every listing is destination-scoped. */
export const TEST_DESTINATION_ID = '507f1f77bcf86cd799439011';

/**
 * Creates a photographer profile plus one active service, the two records the
 * photography booking branch needs.
 */
export async function seedPhotographerWithService(options: {
  userId: string;
  pricePerSession?: number;
  isActive?: boolean;
  destinationId?: string;
  serviceDestinationId?: string;
}) {
  const destinationId = options.destinationId ?? TEST_DESTINATION_ID;

  const photographer = await Photographer.create({
    user_id: options.userId,
    name: 'Test Lens Studio',
    bio: 'Documentary photographer for the module 3 suite.',
    email: `${options.userId}@photographers.test`,
    destination_id: destinationId,
  });

  const service = await PhotographyService.create({
    photographer_id: photographer._id,
    destination_id: options.serviceDestinationId ?? destinationId,
    name: 'Half-day city shoot',
    description: 'Four hours on location with edited delivery.',
    price_per_session: options.pricePerSession ?? 12000,
    duration_hours: 4,
    photo_count: 80,
    delivery_days: 7,
    is_active: options.isActive ?? true,
    images: ['https://example.com/shoot.jpg'],
  });

  return { photographer, service };
}

/** Creates a vehicle provider profile plus one vehicle with `defaultUnits`. */
export async function seedVehicleWithProvider(options: {
  userId: string;
  pricePerDay?: number;
  defaultUnits?: number;
  capacity?: number;
  destinationId?: string;
}) {
  const destinationId = options.destinationId ?? TEST_DESTINATION_ID;

  const provider = await VehicleProvider.create({
    user_id: options.userId,
    name: 'Test Wheels Rental',
    email: `${options.userId}@vehicles.test`,
    description: 'Self-drive rentals for the module 3 suite.',
    destination_id: destinationId,
  });

  const vehicle = await Vehicle.create({
    provider_id: provider._id,
    destination_id: destinationId,
    name: 'Toyota Noah',
    type: 'microbus',
    capacity: options.capacity ?? 7,
    price_per_day: options.pricePerDay ?? 5500,
    default_units: options.defaultUnits ?? 2,
    features: ['Air conditioning', 'Child seat'],
    images: ['https://example.com/van.jpg'],
  });

  return { provider, vehicle };
}
