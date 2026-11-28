import type { ProviderBookingDto } from '@gtour/utils';
import { providerBookingDestination } from '@/lib/provider-booking';
import type { TouristBookingDto } from '@/lib/tourist-api';
import {
  bookingCover,
  bookingDestination,
  bookingDestinationId,
  bookingSubtitle,
} from '@/lib/booking-display';

const DESTINATION = { _id: 'dest-dhaka', name: 'Dhaka' };

function booking(overrides: Partial<TouristBookingDto>): TouristBookingDto {
  return {
    _id: 'booking-1',
    booking_type: 'hotel',
    status: 'pending',
    start_date: '2026-03-01T00:00:00.000Z',
    end_date: '2026-03-03T00:00:00.000Z',
    guest_count: 2,
    ...overrides,
  } as TouristBookingDto;
}

describe('bookingDestination', () => {
  it('reads the hotel destination for a stay', () => {
    const stay = booking({
      booking_type: 'hotel',
      hotel_id: { _id: 'hotel-1', name: 'Riverside', destination_id: DESTINATION } as never,
    });

    expect(bookingDestination(stay)).toBe('Dhaka');
    expect(bookingDestinationId(stay)).toBe('dest-dhaka');
  });

  it('reads the photographed service destination, not the photographer base', () => {
    const shoot = booking({
      booking_type: 'photography',
      photography_service_id: {
        _id: 'service-1',
        name: 'Sunrise shoot',
        destination_id: { _id: 'dest-sylhet', name: 'Sylhet' },
      } as never,
    });

    expect(bookingDestination(shoot)).toBe('Sylhet');
    expect(bookingDestinationId(shoot)).toBe('dest-sylhet');
  });

  it('reads the vehicle destination for transport', () => {
    const ride = booking({
      booking_type: 'vehicle',
      vehicle_id: {
        _id: 'vehicle-1',
        name: 'Noah',
        destination_id: DESTINATION,
      } as never,
    });

    expect(bookingDestination(ride)).toBe('Dhaka');
    expect(bookingDestinationId(ride)).toBe('dest-dhaka');
  });

  it('returns nothing when the listing carries no destination reference', () => {
    const ride = booking({
      booking_type: 'vehicle',
      vehicle_id: { _id: 'vehicle-1', name: 'Noah' } as never,
    });

    expect(bookingDestination(ride)).toBeUndefined();
    expect(bookingDestinationId(ride)).toBeUndefined();
  });

  it('returns nothing when only the listing id was stored unpopulated', () => {
    const ride = booking({ booking_type: 'vehicle', vehicle_id: 'vehicle-1' as never });

    expect(bookingDestination(ride)).toBeUndefined();
    expect(bookingDestinationId(ride)).toBeUndefined();
  });
});

describe('bookingCover', () => {
  it('prefers the listing image over anything else', () => {
    const shoot = booking({
      booking_type: 'photography',
      photography_service_id: {
        _id: 'service-1',
        name: 'Sunrise shoot',
        images: ['https://cdn.test/sunrise.jpg'],
      } as never,
    });

    expect(bookingCover(shoot)).toBe('https://cdn.test/sunrise.jpg');
  });

  it('falls back to the hotel image for a stay', () => {
    const stay = booking({
      booking_type: 'hotel',
      hotel_id: { _id: 'hotel-1', name: 'Riverside', images: ['https://cdn.test/room.jpg'] } as never,
    });

    expect(bookingCover(stay)).toBe('https://cdn.test/room.jpg');
  });

  it('returns nothing when the listing has no images', () => {
    const ride = booking({
      booking_type: 'vehicle',
      vehicle_id: { _id: 'vehicle-1', name: 'Noah', images: [] } as never,
    });

    expect(bookingCover(ride)).toBeUndefined();
  });
});

describe('bookingSubtitle', () => {
  it('still leads with the destination for a stay', () => {
    const stay = booking({
      booking_type: 'hotel',
      hotel_id: { _id: 'hotel-1', name: 'Riverside', destination_id: DESTINATION } as never,
      hotel_room_id: { _id: 'room-1', room_type: 'Deluxe' } as never,
    });

    expect(bookingSubtitle(stay)).toBe('Dhaka · Deluxe');
  });
});

describe('providerBookingDestination', () => {
  function booking(overrides: Partial<ProviderBookingDto>): ProviderBookingDto {
    return {
      _id: 'b1',
      booking_reference: 'BTG-1',
      booking_type: 'hotel',
      status: 'pending',
      start_date: '2026-01-01',
      end_date: '2026-01-02',
      guest_count: 2,
      room_count: 1,
      total_amount: 1000,
      user_id: 'u1',
      createdAt: '2025-01-01T00:00:00.000Z',
      updatedAt: '2025-01-01T00:00:00.000Z',
      ...overrides,
    };
  }

  it('reads the destination from the hotel listing', () => {
    const result = providerBookingDestination(
      booking({
        hotel_id: { _id: 'h1', name: 'Sea View', destination_id: { _id: 'd1', name: "Cox's Bazar Beach" } },
      }),
    );
    expect(result).toEqual({ _id: 'd1', name: "Cox's Bazar Beach" });
  });

  it('reads the destination from the photography service', () => {
    const result = providerBookingDestination(
      booking({
        booking_type: 'photography',
        photography_service_id: {
          _id: 's1',
          name: 'Sunrise shoot',
          destination_id: { _id: 'd2', name: 'Sundarbans Mangrove Forest' },
        },
      }),
    );
    expect(result?.name).toBe('Sundarbans Mangrove Forest');
  });

  it('reads the destination from the vehicle', () => {
    const result = providerBookingDestination(
      booking({
        booking_type: 'vehicle',
        vehicle_id: { _id: 'v1', name: 'Coaster', destination_id: { _id: 'd3', name: 'Dhaka City Break' } },
      }),
    );
    expect(result?.name).toBe('Dhaka City Break');
  });

  it('returns null when the listing carries no destination', () => {
    expect(providerBookingDestination(booking({ hotel_id: { _id: 'h1', name: 'Sea View' } }))).toBeNull();
    expect(providerBookingDestination(booking({ hotel_id: 'h1' }))).toBeNull();
    expect(providerBookingDestination(booking({}))).toBeNull();
  });
});
