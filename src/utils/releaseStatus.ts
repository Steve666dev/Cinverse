/**
 * Client wrapper over the single shared lib/releaseWindow.js source of truth.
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

export function getDeviceTodayYMD(deviceToday: DeviceToday = getDeviceToday()): YMD {
  return { y: deviceToday.y, m: deviceToday.m, d: deviceToday.d };
}

export function getDeviceTodayStr(deviceToday: DeviceToday = getDeviceToday()): string {
  return deviceToday.iso;
}

export function computeReleaseStatus(
  releaseDateISO: string | undefined,
  refToday: DeviceToday | string | Date = getDeviceToday()
): string {
  return statusLabel(releaseDateISO, refToday);
}

export function isInDisplayWindow(
  releaseDateISO: string | undefined,
  refToday: DeviceToday | string | Date = getDeviceToday()
): boolean {
  return inWindow(releaseDateISO, refToday);
}
