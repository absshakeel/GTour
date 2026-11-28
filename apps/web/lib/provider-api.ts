import { apiClient } from '@gtour/utils';
import type {
  MyPhotographerResponse,
  MyVehicleProviderResponse,
  MyPhotographyServiceDto,
  MyPortfolioDto,
  PhotographerDto,
  PortfolioDto,
  ProviderBookingDto,
  VehicleDto,
  VehicleAvailabilityDto,
  VehicleProviderDto,
} from '@gtour/utils';

/**
 * Workspace API calls for the two non-hotel provider roles.
 *
 * Every mutation below is authenticated and scoped server-side to the signed-in
 * account, so the browser never sends an owner id. That is why these payloads
 * carry no `photographer_id` or `provider_id` field.
 */

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function fetchMyPhotographer(): Promise<MyPhotographerResponse> {
  const { data } = await apiClient.get<MyPhotographerResponse>('/photographers/mine');
  return data;
}

export async function fetchMyVehicleProvider(): Promise<MyVehicleProviderResponse> {
  const { data } = await apiClient.get<MyVehicleProviderResponse>('/vehicle-providers/mine');
  return data;
}

// ---------------------------------------------------------------------------
// Photographer profile
// ---------------------------------------------------------------------------

export interface PhotographerProfileInput {
  name?: string;
  bio?: string;
  email?: string;
  phone?: string;
  profile_image?: string;
  destination_id?: string;
}

export async function createMyPhotographer(
  input: PhotographerProfileInput,
): Promise<PhotographerDto> {
  const { data } = await apiClient.post<{ photographer: PhotographerDto }>('/photographers', input);
  return data.photographer;
}

export async function updateMyPhotographer(
  id: string,
  input: PhotographerProfileInput,
): Promise<PhotographerDto> {
  const { data } = await apiClient.put<{ photographer: PhotographerDto }>(
    `/photographers/${encodeURIComponent(id)}`,
    input,
  );
  return data.photographer;
}

// ---------------------------------------------------------------------------
// Photography services
// ---------------------------------------------------------------------------

export interface PhotographyServiceInput {
  name?: string;
  description?: string;
  price_per_session?: number;
  duration_hours?: number;
  photo_count?: number;
  delivery_days?: number;
  is_active?: boolean;
  images?: string[];
  /** Omit to inherit the photographer's base destination. */
  destination_id?: string;
}

export async function createPhotographyService(
  input: PhotographyServiceInput,
): Promise<MyPhotographyServiceDto> {
  const { data } = await apiClient.post<{ service: MyPhotographyServiceDto }>(
    '/photography-services',
    input,
  );
  return data.service;
}

export async function updatePhotographyService(
  id: string,
  input: PhotographyServiceInput,
): Promise<MyPhotographyServiceDto> {
  const { data } = await apiClient.put<{ service: MyPhotographyServiceDto }>(
    `/photography-services/${encodeURIComponent(id)}`,
    input,
  );
  return data.service;
}

export async function deletePhotographyService(id: string): Promise<void> {
  await apiClient.delete(`/photography-services/${encodeURIComponent(id)}`);
}

export async function setPhotographyServiceActive(
  id: string,
  isActive: boolean,
): Promise<MyPhotographyServiceDto> {
  return updatePhotographyService(id, { is_active: isActive });
}

// ---------------------------------------------------------------------------
// Portfolio
// ---------------------------------------------------------------------------

export interface PortfolioInput {
  service_id: string;
  description?: string;
  images: string[];
}

export async function createPortfolioEntry(input: PortfolioInput): Promise<PortfolioDto> {
  const { data } = await apiClient.post<{ portfolio: PortfolioDto }>('/portfolio', input);
  return data.portfolio;
}

export async function updatePortfolioEntry(
  id: string,
  input: Omit<PortfolioInput, 'service_id'>,
): Promise<PortfolioDto> {
  const { data } = await apiClient.put<{ portfolio: PortfolioDto }>(
    `/portfolio/${encodeURIComponent(id)}`,
    input,
  );
  return data.portfolio;
}

export async function deletePortfolioEntry(id: string): Promise<void> {
  await apiClient.delete(`/portfolio/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------------------
// Vehicle provider profile
// ---------------------------------------------------------------------------

export interface VehicleProviderInput {
  name?: string;
  email?: string;
  phone?: string;
  description?: string;
  destination_id?: string;
}

export async function createMyVehicleProvider(
  input: VehicleProviderInput,
): Promise<VehicleProviderDto> {
  const { data } = await apiClient.post<{ provider: VehicleProviderDto }>(
    '/vehicle-providers',
    input,
  );
  return data.provider;
}

export async function updateMyVehicleProvider(
  id: string,
  input: VehicleProviderInput,
): Promise<VehicleProviderDto> {
  const { data } = await apiClient.put<{ provider: VehicleProviderDto }>(
    `/vehicle-providers/${encodeURIComponent(id)}`,
    input,
  );
  return data.provider;
}

// ---------------------------------------------------------------------------
// Fleet
// ---------------------------------------------------------------------------

export interface VehicleInput {
  name?: string;
  type?: string;
  capacity?: number;
  price_per_day?: number;
  features?: string[];
  images?: string[];
  default_units?: number;
  /** Omit to inherit the provider's base destination. */
  destination_id?: string;
}

export async function createVehicle(input: VehicleInput): Promise<VehicleDto> {
  const { data } = await apiClient.post<{ vehicle: VehicleDto }>('/vehicles', input);
  return data.vehicle;
}

export async function updateVehicle(id: string, input: VehicleInput): Promise<VehicleDto> {
  const { data } = await apiClient.put<{ vehicle: VehicleDto }>(
    `/vehicles/${encodeURIComponent(id)}`,
    input,
  );
  return data.vehicle;
}

export async function deleteVehicle(id: string): Promise<void> {
  await apiClient.delete(`/vehicles/${encodeURIComponent(id)}`);
}

export async function setVehicleDayAvailability(
  vehicleId: string,
  input: { date: string; available_units: number; status?: string },
): Promise<VehicleAvailabilityDto> {
  const { data } = await apiClient.post<{ availability: VehicleAvailabilityDto }>(
    `/vehicles/${encodeURIComponent(vehicleId)}/availability`,
    input,
  );
  return data.availability;
}

/** Publishes one range in a single request. The API answers with a row count. */
export async function bulkSetVehicleAvailability(
  vehicleId: string,
  input: { start_date: string; end_date: string; available_units: number; status?: string },
): Promise<number> {
  const { data } = await apiClient.post<{ success: boolean; updated: number }>(
    `/vehicles/${encodeURIComponent(vehicleId)}/availability/bulk`,
    input,
  );
  return data.updated ?? 0;
}

export type {
  MyPhotographerResponse,
  MyVehicleProviderResponse,
  MyPhotographyServiceDto,
  MyPortfolioDto,
  PhotographerDto,
  ProviderBookingDto,
  VehicleDto,
  VehicleAvailabilityDto,
  VehicleProviderDto,
};
