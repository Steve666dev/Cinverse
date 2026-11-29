/**
 * Client wrapper over the single shared lib/releaseWindow.js source of truth,
 * using the live real-time clock (Asia/Kolkata) to compute exact release dates & statuses.
 */

import {
  parseYMD,
  toDayNumber,
  statusLabel,
  inWindow,
  type YMD
} from '../../lib/releaseWindow.js';
import { getDeviceToday, type DeviceToday } from './deviceDate';

export { parseYMD, toDayNumber };

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function getDeviceTodayYMD(deviceToday: DeviceToday = getDeviceToday()): YMD {
  return { y: deviceToday.y, m: deviceToday.m, d: deviceToday.d };
}

export function getDeviceTodayStr(deviceToday: DeviceToday = getDeviceToday()): string {
  return deviceToday.iso;
}

export function formatExactReleaseDate(releaseDateISO: string | undefined): string {
  const ymd = parseYMD(releaseDateISO);
  if (!ymd) return '';
  return `${String(ymd.d).padStart(2, '0')} ${SHORT_MONTHS[ymd.m - 1]} ${ymd.y}`;
}

export function computeReleaseStatus(
  releaseDateISO: string | undefined,
  refToday: DeviceToday | string | Date = getDeviceToday(new Date())
): string {
  const base = statusLabel(releaseDateISO, refToday);
  if (!base) return '';
  const exactDate = formatExactReleaseDate(releaseDateISO);
  if (!exactDate || base.includes(exactDate)) return base;
  if (base === 'Releasing Today') return `Releasing Today • ${exactDate}`;
  return `${base} (${exactDate})`;
}

export function isInDisplayWindow(
  releaseDateISO: string | undefined,
  refToday: DeviceToday | string | Date = getDeviceToday(new Date())
): boolean {
  return inWindow(releaseDateISO, refToday);
}