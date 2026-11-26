export interface YMD {
  y: number;
  m: number;
  d: number;
}

export interface IndiaToday extends YMD {
  iso: string;
}

export type DateLike = string | Date | YMD | { year: number | string; month?: number | string; day?: number | string } | null | undefined;

export const MIN_WINDOW_DAYS: number;
export const MAX_WINDOW_DAYS: number;
export const INDIA_TIMEZONE: string;

export function formatYMD(ymd: YMD | null | undefined): string;
export function getIndiaToday(now?: Date): IndiaToday;
export function parseYMD(val: DateLike): YMD | null;
export function toDayNumber(y: number, m: number, d: number): number;
export function daysUntil(releaseDate: DateLike, today?: DateLike): number | null;
export function inWindow(releaseDate: DateLike, today?: DateLike): boolean;
export function statusLabel(releaseDate: DateLike, today?: DateLike): string;
