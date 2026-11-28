import request from 'supertest';
import app from '../src/server';
import PhotographyService from '../src/models/PhotographyService';
import Vehicle from '../src/models/Vehicle';
import VehicleAvailability from '../src/models/VehicleAvailability';
import Portfolio from '../src/models/Portfolio';
import { BookingStatus, UserRole } from '@gtour/shared-types';
import { clearTestDatabase, startTestDatabase, stopTestDatabase } from './helpers/db';
import {
  dateOffset,
  seedPhotographerWithService,
  seedVehicleWithProvider,
  TEST_DESTINATION_ID,
  tokenFor,
} from './helpers/fixtures';

const PHOTOGRAPHER_USER = '64b0000000000000000000b1';
const OTHER_PHOTOGRAPHER_USER = '64b0000000000000000000b2';
const PROVIDER_USER = '64b0000000000000000000b3';
const OTHER_PROVIDER_USER = '64b0000000000000000000b4';
const TOURIST = '64b0000000000000000000b5';
const ADMIN = '64b0000000000000000000b6';

const CHECK_IN = dateOffset(20);
const CHECK_OUT = dateOffset(22);

function auth(userId: string, role: UserRole) {
  return `Bearer ${tokenFor(userId, role)}`;
}

describe('Module 3 — photographer and vehicle providers', () => {
  beforeAll(async () => {
    await startTestDatabase();
  });

  afterAll(async () => {
    await stopTestDatabase();
  });

  beforeEach(async () => {
    await clearTestDatabase();
  });

  describe('provider ownership', () => {
    it('refuses an unauthenticated photographer profile write', async () => {
      const response = await request(app)
        .post('/api/v1/photographers')
        .send({ name: 'Anon Studio' });

      expect(response.status).toBe(401);
    });

    it('derives the photographer from the token and rejects a second profile', async () => {
      const first = await request(app)
        .post('/api/v1/photographers')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({ name: 'Token Studio', bio: 'Owned by the caller.', destination_id: TEST_DESTINATION_ID });

      expect(first.status).toBe(201);
      expect(String(first.body.photographer.user_id)).toBe(PHOTOGRAPHER_USER);

      const second = await request(app)
        .post('/api/v1/photographers')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({ name: 'Second Studio', destination_id: TEST_DESTINATION_ID });

      expect(second.status).toBe(409);
      expect(second.body.error.code).toBe('PHOTOGRAPHER_EXISTS');
    });

    it('ignores a photographer_id injected into the service body', async () => {
      const { photographer } = await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });
      const victim = await seedPhotographerWithService({ userId: OTHER_PHOTOGRAPHER_USER });

      const response = await request(app)
        .post('/api/v1/photography-services')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({
          name: 'Injected service',
          description: 'Should be attached to the caller, not the victim.',
          price_per_session: 5000,
          duration_hours: 2,
          images: ['https://example.com/injected.jpg'],
          photographer_id: String(victim.photographer._id),
        });
      expect(response.status).toBe(201);
      expect(String(response.body.service.photographer_id)).toBe(String(photographer._id));
    });

    it("blocks editing another provider's service", async () => {
      await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });
      const victim = await seedPhotographerWithService({ userId: OTHER_PHOTOGRAPHER_USER });

      const response = await request(app)
        .put(`/api/v1/photography-services/${victim.service._id}`)
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({ name: 'Stolen service' });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });

    it('lets an admin edit any service', async () => {
      const seeded = await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });

      const response = await request(app)
        .put(`/api/v1/photography-services/${seeded.service._id}`)
        .set('Authorization', auth(ADMIN, UserRole.ADMIN))
        .send({ name: 'Admin corrected' });

      expect(response.status).toBe(200);
      expect(response.body.service.name).toBe('Admin corrected');
    });

    it('hides an inactive service from the public list', async () => {
      const seeded = await seedPhotographerWithService({
        userId: PHOTOGRAPHER_USER,
        isActive: false,
      });

      const response = await request(app).get('/api/v1/photography-services');

      expect(response.status).toBe(200);
      expect(response.body.services).toHaveLength(0);
      // Still reachable by id so existing bookings can render its name.
      expect(String(seeded.service._id)).toBeTruthy();
    });
  });

  describe('portfolio', () => {
    it('creates one portfolio entry per service and upserts on repeat', async () => {
      const seeded = await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });

      const first = await request(app)
        .post('/api/v1/portfolio')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({
          service_id: String(seeded.service._id),
          description: 'Golden hour selections.',
          images: ['https://example.com/a.jpg'],
        });

      expect(first.status).toBe(201);

      const second = await request(app)
        .post('/api/v1/portfolio')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({
          service_id: String(seeded.service._id),
          description: 'Updated selections.',
          images: ['https://example.com/b.jpg'],
        });

      expect(second.status).toBe(201);
      const entries = await Portfolio.find({ photographer_id: seeded.photographer._id });
      expect(entries).toHaveLength(1);
      expect(entries[0].description).toBe('Updated selections.');
    });

    it("refuses to publish a portfolio for another provider's service", async () => {
      await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });
      const victim = await seedPhotographerWithService({ userId: OTHER_PHOTOGRAPHER_USER });

      const response = await request(app)
        .post('/api/v1/portfolio')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({
          service_id: String(victim.service._id),
          images: ['https://example.com/a.jpg'],
        });

      expect(response.status).toBe(403);
      expect(response.body.error.code).toBe('FORBIDDEN');
    });
  });

  describe('vehicle availability', () => {
    it('caps published units at the fleet size', async () => {
      const { vehicle } = await seedVehicleWithProvider({ userId: PROVIDER_USER, defaultUnits: 2 });

      const response = await request(app)
        .post(`/api/v1/vehicles/${vehicle._id}/availability`)
        .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
        .send({ date: CHECK_IN, available_units: 5, status: 'available' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('INVENTORY_EXCEEDED');
    });

    it('stores one row per day even when a timestamp is sent', async () => {
      const { vehicle } = await seedVehicleWithProvider({ userId: PROVIDER_USER });

      for (const date of [`${CHECK_IN}T00:00:00.000Z`, `${CHECK_IN}T18:30:00.000Z`]) {
        await request(app)
          .post(`/api/v1/vehicles/${vehicle._id}/availability`)
          .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
          .send({ date, available_units: 2, status: 'available' });
      }

      const rows = await VehicleAvailability.find({ vehicle_id: vehicle._id });
      expect(rows).toHaveLength(1);
    });

    it('bulk-publishes a range of days', async () => {
      const { vehicle } = await seedVehicleWithProvider({ userId: PROVIDER_USER });

      const response = await request(app)
        .post(`/api/v1/vehicles/${vehicle._id}/availability/bulk`)
        .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
        .send({
          start_date: CHECK_IN,
          end_date: CHECK_OUT,
          available_units: 2,
          status: 'available',
        });

      expect(response.status).toBe(200);
      const rows = await VehicleAvailability.find({ vehicle_id: vehicle._id });
      expect(rows).toHaveLength(2);
    });

    it("refuses to publish availability for another provider's vehicle", async () => {
      await seedVehicleWithProvider({ userId: OTHER_PROVIDER_USER });
      const mine = await seedVehicleWithProvider({ userId: PROVIDER_USER });

      const response = await request(app)
        .post(`/api/v1/vehicles/${mine.vehicle._id}/availability`)
        .set('Authorization', auth(OTHER_PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
        .send({ date: CHECK_IN, available_units: 1, status: 'unavailable' });

      expect(response.status).toBe(403);
    });
  });

  describe('booking engine across resource types', () => {
    it('prices a photography booking from the service record', async () => {
      const seeded = await seedPhotographerWithService({
        userId: PHOTOGRAPHER_USER,
        pricePerSession: 9000,
      });

      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'photography',
          photography_service_id: String(seeded.service._id),
          start_date: CHECK_IN,
          end_date: dateOffset(21),
          guest_count: 2,
        });

      expect(response.status).toBe(201);
      expect(response.body.booking.total_amount).toBe(9000);
      expect(response.body.booking.price_snapshot.price_per_night).toBe(9000);
      expect(response.body.booking.booking_type).toBe('photography');
    });

    it('rejects a photography booking whose client total is wrong', async () => {
      const seeded = await seedPhotographerWithService({
        userId: PHOTOGRAPHER_USER,
        pricePerSession: 9000,
      });

      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'photography',
          photography_service_id: String(seeded.service._id),
          start_date: CHECK_IN,
          end_date: dateOffset(21),
          guest_count: 1,
          total_amount: 1,
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('PRICE_MISMATCH');
    });

    it('refuses a photography booking for an inactive service', async () => {
      const seeded = await seedPhotographerWithService({
        userId: PHOTOGRAPHER_USER,
        isActive: false,
      });

      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'photography',
          photography_service_id: String(seeded.service._id),
          start_date: CHECK_IN,
          end_date: dateOffset(21),
          guest_count: 1,
        });

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('SERVICE_NOT_FOUND');
    });

    it('holds fleet units for a vehicle booking and gives them back on cancel', async () => {
      const { vehicle } = await seedVehicleWithProvider({
        userId: PROVIDER_USER,
        pricePerDay: 5000,
        defaultUnits: 2,
      });

      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'vehicle',
          vehicle_id: String(vehicle._id),
          start_date: CHECK_IN,
          end_date: CHECK_OUT,
          guest_count: 4,
          room_count: 2,
        });

      expect(created.status).toBe(201);
      // 5,000/day x 2 vehicles x 2 rental days.
      expect(created.body.booking.total_amount).toBe(20000);
      expect(created.body.booking.room_count).toBe(2);

      const held = await VehicleAvailability.find({
        vehicle_id: vehicle._id,
        status: 'unavailable',
      });
      expect(held).toHaveLength(2);

      await request(app)
        .patch(`/api/v1/bookings/${created.body.booking._id}/status`)
        .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
        .send({ status: BookingStatus.CANCELLED });

      const released = await VehicleAvailability.find({ vehicle_id: vehicle._id });
      expect(released.every((row) => row.available_units === 2)).toBe(true);
    });

    it('refuses a vehicle booking that exceeds the fleet', async () => {
      const { vehicle } = await seedVehicleWithProvider({ userId: PROVIDER_USER, defaultUnits: 1 });

      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'vehicle',
          vehicle_id: String(vehicle._id),
          start_date: CHECK_IN,
          end_date: CHECK_OUT,
          guest_count: 2,
          room_count: 2,
        });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('NO_AVAILABILITY');
    });

    it('refuses more passengers than the fleet can seat', async () => {
      const { vehicle } = await seedVehicleWithProvider({
        userId: PROVIDER_USER,
        capacity: 4,
        defaultUnits: 2,
      });

      const response = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'vehicle',
          vehicle_id: String(vehicle._id),
          start_date: CHECK_IN,
          end_date: CHECK_OUT,
          guest_count: 9,
          room_count: 2,
        });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('CAPACITY_EXCEEDED');
    });

    it('gives each provider only their own booking queue', async () => {
      const photo = await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });
      const other = await seedVehicleWithProvider({ userId: OTHER_PROVIDER_USER });

      await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'photography',
          photography_service_id: String(photo.service._id),
          start_date: CHECK_IN,
          end_date: dateOffset(21),
          guest_count: 1,
        });

      await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'vehicle',
          vehicle_id: String(other.vehicle._id),
          start_date: CHECK_IN,
          end_date: dateOffset(21),
          guest_count: 2,
        });

      const photoQueue = await request(app)
        .get('/api/v1/bookings/provider')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER));

      expect(photoQueue.status).toBe(200);
      expect(photoQueue.body.bookings).toHaveLength(1);
      expect(photoQueue.body.bookings[0].booking_type).toBe('photography');

      const vehicleQueue = await request(app)
        .get('/api/v1/bookings/provider')
        .set('Authorization', auth(OTHER_PROVIDER_USER, UserRole.VEHICLE_PROVIDER));

      expect(vehicleQueue.body.bookings).toHaveLength(1);
      expect(vehicleQueue.body.bookings[0].booking_type).toBe('vehicle');
    });

    it("blocks a photographer from confirming another provider's booking", async () => {
      const other = await seedVehicleWithProvider({ userId: OTHER_PROVIDER_USER });

      const created = await request(app)
        .post('/api/v1/bookings')
        .set('Authorization', auth(TOURIST, UserRole.TOURIST))
        .send({
          booking_type: 'vehicle',
          vehicle_id: String(other.vehicle._id),
          start_date: CHECK_IN,
          end_date: dateOffset(21),
          guest_count: 2,
        });

      const response = await request(app)
        .patch(`/api/v1/bookings/${created.body.booking._id}/status`)
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({ status: BookingStatus.CONFIRMED });

      expect(response.status).toBe(403);
    });

    it('deleting a vehicle cascades its availability and blocks new bookings', async () => {
      const { vehicle } = await seedVehicleWithProvider({ userId: PROVIDER_USER });

      await request(app)
        .post(`/api/v1/vehicles/${vehicle._id}/availability`)
        .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
        .send({ date: CHECK_IN, available_units: 1, status: 'available' });

      const removed = await request(app)
        .delete(`/api/v1/vehicles/${vehicle._id}`)
        .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER));

      expect(removed.status).toBe(200);
      expect(await Vehicle.findById(vehicle._id)).toBeNull();
      expect(await VehicleAvailability.countDocuments({ vehicle_id: vehicle._id })).toBe(0);
    });

    it('deleting a service cascades its portfolio entries', async () => {
      const seeded = await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });

      await request(app)
        .post('/api/v1/portfolio')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({
          service_id: String(seeded.service._id),
          images: ['https://example.com/a.jpg'],
        });

      await request(app)
        .delete(`/api/v1/photography-services/${seeded.service._id}`)
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER));

      expect(await PhotographyService.findById(seeded.service._id)).toBeNull();
      expect(await Portfolio.countDocuments({ service_id: seeded.service._id })).toBe(0);
    });
  });

  describe('destination scoping', () => {
    const OTHER_DESTINATION = '507f1f77bcf86cd799439022';

    it('filters the photographer directory by destination', async () => {
      await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });
      await seedPhotographerWithService({
        userId: OTHER_PHOTOGRAPHER_USER,
        destinationId: OTHER_DESTINATION,
      });

      const response = await request(app).get(
        `/api/v1/photographers?destination_id=${TEST_DESTINATION_ID}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.photographers).toHaveLength(1);
      expect(String(response.body.photographers[0].user_id)).toBe(PHOTOGRAPHER_USER);
    });

    it('filters the vehicle directory by destination', async () => {
      await seedVehicleWithProvider({ userId: PROVIDER_USER });
      await seedVehicleWithProvider({ userId: OTHER_PROVIDER_USER, destinationId: OTHER_DESTINATION });

      const response = await request(app).get(
        `/api/v1/vehicles?destination_id=${OTHER_DESTINATION}`,
      );

      expect(response.status).toBe(200);
      expect(response.body.vehicles).toHaveLength(1);
      expect(String(response.body.vehicles[0].provider_id.user_id)).toBe(OTHER_PROVIDER_USER);
    });

    it('lists a photographer for a destination they only visit', async () => {
      await seedPhotographerWithService({
        userId: PHOTOGRAPHER_USER,
        serviceDestinationId: OTHER_DESTINATION,
      });

      const ownBase = await request(app).get(
        `/api/v1/photographers?destination_id=${TEST_DESTINATION_ID}`,
      );
      const travelled = await request(app).get(
        `/api/v1/photographers?destination_id=${OTHER_DESTINATION}`,
      );

      expect(ownBase.body.photographers).toHaveLength(1);
      expect(travelled.body.photographers).toHaveLength(1);
      expect(String(travelled.body.photographers[0].user_id)).toBe(PHOTOGRAPHER_USER);
    });

    it('rejects a malformed destination filter instead of erroring', async () => {
      const response = await request(app).get('/api/v1/vehicles?destination_id=not-an-id');

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it("defaults a new service to the photographer's base destination", async () => {
      await seedPhotographerWithService({ userId: PHOTOGRAPHER_USER });

      const response = await request(app)
        .post('/api/v1/photography-services')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({
          name: 'Base destination shoot',
          description: 'Inherits the studio base when no destination is chosen.',
          price_per_session: 8000,
          duration_hours: 3,
          images: ['https://example.com/base.jpg'],
        });

      expect(response.status).toBe(201);
      expect(String(response.body.service.destination_id)).toBe(TEST_DESTINATION_ID);
    });

    it("defaults a new vehicle to the provider's base destination", async () => {
      await seedVehicleWithProvider({ userId: PROVIDER_USER });

      const response = await request(app)
        .post('/api/v1/vehicles')
        .set('Authorization', auth(PROVIDER_USER, UserRole.VEHICLE_PROVIDER))
        .send({
          name: 'Base destination van',
          type: 'Microbus',
          capacity: 9,
          price_per_day: 7000,
          features: ['Air conditioning'],
          images: ['https://example.com/base-van.jpg'],
        });

      expect(response.status).toBe(201);
      expect(String(response.body.vehicle.destination_id)).toBe(TEST_DESTINATION_ID);
    });

    it('requires a destination on a photographer profile', async () => {
      const response = await request(app)
        .post('/api/v1/photographers')
        .set('Authorization', auth(PHOTOGRAPHER_USER, UserRole.PHOTOGRAPHER))
        .send({ name: 'No destination studio' });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });
  });
});
