import type { Movie, CastMember } from '../types';
import { safeLocalStorage } from './safeStorage';

const TASTE_KEY = 'cineverse_user_tastes';
const CAST_KEY = 'cineverse_user_cast';

export const recordTaste = (movie: Movie) => {
  if (!movie.genre_ids || movie.genre_ids.length === 0) return;
  const raw = safeLocalStorage.getJson<Record<string, number>>(TASTE_KEY, {});
  const tastes: Record<string, number> = raw && typeof raw === 'object' ? { ...raw } : {};
  movie.genre_ids.forEach((id) => {
    tastes[id] = (tastes[id] || 0) + 1;
  });
  if (safeLocalStorage.setJson(TASTE_KEY, tastes) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('taste_updated'));
  }
};

export const recordActor = (actor: CastMember) => {
  if (!actor.id) return;
  const raw = safeLocalStorage.getJson<Record<string, number>>(CAST_KEY, {});
  const castTastes: Record<string, number> = raw && typeof raw === 'object' ? { ...raw } : {};
  castTastes[actor.id] = (castTastes[actor.id] || 0) + 1;
  if (safeLocalStorage.setJson(CAST_KEY, castTastes) && typeof window !== 'undefined') {
    window.dispatchEvent(new Event('taste_updated'));
  }
};

export const getTopTastes = (limit = 3): number[] => {
  const raw = safeLocalStorage.getJson<Record<string, number>>(TASTE_KEY, {});
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw)
    .sort(([, a], [, b]) => Number(b) - Number(a))
    .map(([id]) => parseInt(id, 10))
    .filter((id) => Number.isFinite(id))
    .slice(0, limit);
};

export const getTopActors = (limit = 2): number[] => {
  const raw = safeLocalStorage.getJson<Record<string, number>>(CAST_KEY, {});
  if (!raw || typeof raw !== 'object') return [];
  return Object.entries(raw)
    .sort(([, a], [, b]) => Number(b) - Number(a))
    .map(([id]) => parseInt(id, 10))
    .filter((id) => Number.isFinite(id))
    .slice(0, limit);
};
