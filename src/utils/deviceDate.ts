/**
 * Authoritative Client Date Provider (IST / Asia/Kolkata)
 *
 * India theatrical release dates are calendar dates in IST, so both window filtering
 * and relative day labels use the IST calendar date regardless of viewer timezone.
 */

import { getIndiaToday } from '../../lib/releaseWindow.js';

export interface DeviceToday {
  y: number;
  m: number;
  d: number;
  iso: string; // YYYY-MM-DD in Asia/Kolkata
  tz: string;  // "Asia/Kolkata"
}

export function getDeviceToday(overrideDate?: Date): DeviceToday {
  const ist = getIndiaToday(overrideDate instanceof Date ? overrideDate : new Date());
  return {
    y: ist.y,
    m: ist.m,
    d: ist.d,
    iso: ist.iso,
    tz: 'Asia/Kolkata'
  };
}

export interface TheatricalDateInfo {
  dayOfWeek: string;
  dayOfWeekShort: string;
  day: number;
  dayPadded: string;
  month: string;
  monthShort: string;
  year: number;
  currentMonthBadge: string;
  formattedBadge: string;
  fullScheduleDate: string;
  isoDate: string;
}

export function getTheatricalDateInfo(deviceToday: DeviceToday = getDeviceToday()): TheatricalDateInfo {
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const fullMonths = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'
  ];
  const daysOfWeek = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

  const utcDate = new Date(Date.UTC(deviceToday.y, deviceToday.m - 1, deviceToday.d));
  const dayOfWeek = daysOfWeek[utcDate.getUTCDay()];
  const dayOfWeekShort = dayOfWeek.slice(0, 3).toUpperCase();
  const dayPadded = String(deviceToday.d).padStart(2, '0');
  const monthName = fullMonths[deviceToday.m - 1];
  const monthShort = months[deviceToday.m - 1].toUpperCase();

  return {
    dayOfWeek,
    dayOfWeekShort,
    day: deviceToday.d,
    dayPadded,
    month: monthName,
    monthShort,
    year: deviceToday.y,
    currentMonthBadge: `${monthShort} ${deviceToday.y}`,
    formattedBadge: `${dayOfWeekShort}, ${dayPadded} ${monthShort} ${deviceToday.y}`,
    fullScheduleDate: `${dayOfWeek}, ${deviceToday.d} ${monthName} ${deviceToday.y}`,
    isoDate: deviceToday.iso,
  };
}
