import { safeLocalStorage } from './safeStorage';

export interface TicketBookingPlatform {
  id: 'bms' | 'district' | 'pvr';
  name: string;
  badge: string;
  url: string;
  direct: boolean;
}

export interface TicketLinksResult {
  city: string;
  cityLabel: string;
  platforms: TicketBookingPlatform[];
}

export interface TicketCityOption {
  id: string;
  label: string;
  bms: string;
  district: string;
}

export const DEFAULT_TICKET_CITY = 'bengaluru';
const CITY_STORAGE_KEY = 'cineverse_ticket_city';

export const TICKET_CITIES: TicketCityOption[] = [
  { id: 'bengaluru', label: 'Bengaluru', bms: 'bengaluru', district: 'bengaluru' },
  { id: 'mumbai', label: 'Mumbai', bms: 'mumbai', district: 'mumbai' },
  { id: 'delhi-ncr', label: 'Delhi-NCR', bms: 'national-capital-region-ncr', district: 'delhi-ncr' },
  { id: 'hyderabad', label: 'Hyderabad', bms: 'hyderabad', district: 'hyderabad' },
  { id: 'chennai', label: 'Chennai', bms: 'chennai', district: 'chennai' },
  { id: 'kolkata', label: 'Kolkata', bms: 'kolkata', district: 'kolkata' },
  { id: 'pune', label: 'Pune', bms: 'pune', district: 'pune' },
  { id: 'kochi', label: 'Kochi', bms: 'kochi', district: 'kochi' },
  { id: 'ahmedabad', label: 'Ahmedabad', bms: 'ahmedabad', district: 'ahmedabad' },
  { id: 'jaipur', label: 'Jaipur', bms: 'jaipur', district: 'jaipur' },
  { id: 'chandigarh', label: 'Chandigarh', bms: 'chandigarh', district: 'chandigarh' },
  { id: 'lucknow', label: 'Lucknow', bms: 'lucknow', district: 'lucknow' },
];

const clientCache = new Map<string, { data: TicketLinksResult; expiresAt: number }>();
const CLIENT_CACHE_TTL_MS = 15 * 60 * 1000;

export function getSavedTicketCity(): string {
  const saved = safeLocalStorage.getItem(CITY_STORAGE_KEY);
  if (saved && TICKET_CITIES.some((c) => c.id === saved)) return saved;
  return DEFAULT_TICKET_CITY;
}

export function saveTicketCity(cityId: string): void {
  if (TICKET_CITIES.some((c) => c.id === cityId)) {
    safeLocalStorage.setItem(CITY_STORAGE_KEY, cityId);
  }
}

export function getFallbackTicketBookingPlatforms(cityId: string): TicketBookingPlatform[] {
  const cfg = TICKET_CITIES.find((c) => c.id === cityId) || TICKET_CITIES[0];
  return [
    {
      id: 'bms',
      name: 'BookMyShow',
      badge: 'BMS',
      url: `https://in.bookmyshow.com/explore/movies-${cfg.bms}`,
      direct: false,
    },
    {
      id: 'district',
      name: 'District by Zomato',
      badge: 'DST',
      url: `https://www.district.in/movies/${cfg.district}-movie-tickets`,
      direct: false,
    },
    {
      id: 'pvr',
      name: 'PVR INOX',
      badge: 'PVR',
      url: 'https://www.pvrcinemas.com/',
      direct: false,
    },
  ];
}

export async function fetchTicketBookingLinks(
  title: string,
  city: string,
  year?: string | number,
  signal?: AbortSignal
): Promise<TicketLinksResult | null> {
  const cleanTitle = title.trim();
  if (!cleanTitle) return null;
  const cleanYear = String(year || '').match(/\d{4}/)?.[0] || '';
  const key = `${cleanTitle.toLowerCase()}|${city}|${cleanYear}`;

  const cached = clientCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.data;
  }

  const params = new URLSearchParams({ title: cleanTitle, city });
  if (cleanYear) params.set('year', cleanYear);

  const res = await fetch(`/api/ticket-links?${params.toString()}`, {
    signal,
    headers: { Accept: 'application/json' },
  });
  if (!res.ok) return null;
  const json = await res.json();
  if (!json?.ok || !Array.isArray(json.platforms)) return null;

  const data: TicketLinksResult = {
    city: json.city || city,
    cityLabel: json.cityLabel || city,
    platforms: json.platforms,
  };
  clientCache.set(key, { data, expiresAt: Date.now() + CLIENT_CACHE_TTL_MS });
  return data;
}
