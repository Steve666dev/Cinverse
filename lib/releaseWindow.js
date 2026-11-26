export const MIN_WINDOW_DAYS = -20;
export const MAX_WINDOW_DAYS = 45;
export const INDIA_TIMEZONE = 'Asia/Kolkata';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_LOOKUP = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
};

function validateCalendarYMD(y, m, d) {
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null;
  if (y < 1800 || y > 3000 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const check = new Date(Date.UTC(y, m - 1, d));
  if (
    check.getUTCFullYear() !== y ||
    check.getUTCMonth() !== m - 1 ||
    check.getUTCDate() !== d
  ) {
    return null;
  }
  return { y, m, d };
}

export function formatYMD(ymd) {
  if (!ymd || !ymd.y || !ymd.m || !ymd.d) return '';
  return `${String(ymd.y).padStart(4, '0')}-${String(ymd.m).padStart(2, '0')}-${String(ymd.d).padStart(2, '0')}`;
}

export function getIndiaToday(now = new Date()) {
  const ref = now instanceof Date && !Number.isNaN(now.getTime()) ? now : new Date();
  try {
    const formatted = new Intl.DateTimeFormat('en-CA', {
      timeZone: INDIA_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(ref);
    const match = formatted.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (match) {
      const valid = validateCalendarYMD(parseInt(match[1], 10), parseInt(match[2], 10), parseInt(match[3], 10));
      if (valid) return { ...valid, iso: formatted };
    }
  } catch {
    // Fallback below uses fixed UTC+5:30 offset if Intl timezone data is unavailable
  }

  const ist = new Date(ref.getTime() + 330 * 60 * 1000);
  const ymd = {
    y: ist.getUTCFullYear(),
    m: ist.getUTCMonth() + 1,
    d: ist.getUTCDate()
  };
  return { ...ymd, iso: formatYMD(ymd) };
}

export function parseYMD(val) {
  if (!val) return null;

  if (val instanceof Date) {
    if (Number.isNaN(val.getTime())) return null;
    const ist = getIndiaToday(val);
    return { y: ist.y, m: ist.m, d: ist.d };
  }

  if (typeof val === 'object') {
    if ('y' in val && 'm' in val && 'd' in val) {
      return validateCalendarYMD(Number(val.y), Number(val.m), Number(val.d));
    }
    if ('year' in val) {
      return validateCalendarYMD(
        parseInt(String(val.year), 10),
        parseInt(String(val.month ?? 1), 10),
        parseInt(String(val.day ?? 1), 10)
      );
    }
    return null;
  }

  if (typeof val !== 'string') return null;
  const str = val.trim();

  // YYYY-MM-DD or YYYY-MM-DDTHH:mm:ss
  const ymdMatch = str.match(/^(\d{4})-(\d{1,2})-(\d{1,2})(?:$|T|\s)/);
  if (ymdMatch) {
    return validateCalendarYMD(
      parseInt(ymdMatch[1], 10),
      parseInt(ymdMatch[2], 10),
      parseInt(ymdMatch[3], 10)
    );
  }

  // DD Mon YYYY (e.g. "05 Nov 2026" or "5 November 2026")
  const dmyMatch = str.match(/^(\d{1,2})\s+([A-Za-z]{3,9})\s+(\d{4})/);
  if (dmyMatch) {
    const mon = MONTH_LOOKUP[dmyMatch[2].slice(0, 3).toLowerCase()];
    if (mon) {
      return validateCalendarYMD(parseInt(dmyMatch[3], 10), mon, parseInt(dmyMatch[1], 10));
    }
  }

  // Mon DD, YYYY (e.g. "Nov 05, 2026")
  const mdyMatch = str.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{4})/);
  if (mdyMatch) {
    const mon = MONTH_LOOKUP[mdyMatch[1].slice(0, 3).toLowerCase()];
    if (mon) {
      return validateCalendarYMD(parseInt(mdyMatch[3], 10), mon, parseInt(mdyMatch[2], 10));
    }
  }

  return null;
}

export function toDayNumber(y, m, d) {
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000);
}

export function daysUntil(releaseDate, today = getIndiaToday()) {
  const relYMD = parseYMD(releaseDate);
  const todayYMD = parseYMD(today);
  if (!relYMD || !todayYMD) return null;
  return toDayNumber(relYMD.y, relYMD.m, relYMD.d) - toDayNumber(todayYMD.y, todayYMD.m, todayYMD.d);
}

export function inWindow(releaseDate, today = getIndiaToday()) {
  const diff = daysUntil(releaseDate, today);
  return diff !== null && diff >= MIN_WINDOW_DAYS && diff <= MAX_WINDOW_DAYS;
}

export function statusLabel(releaseDate, today = getIndiaToday()) {
  const relYMD = parseYMD(releaseDate);
  const todayYMD = parseYMD(today);
  if (!relYMD || !todayYMD) return '';

  const diffDays = toDayNumber(relYMD.y, relYMD.m, relYMD.d) - toDayNumber(todayYMD.y, todayYMD.m, todayYMD.d);
  if (diffDays < MIN_WINDOW_DAYS || diffDays > MAX_WINDOW_DAYS) return '';

  const formattedDate = `${String(relYMD.d).padStart(2, '0')} ${MONTHS[relYMD.m - 1]} ${relYMD.y}`;

  if (diffDays > 0) {
    return `Releasing in ${diffDays} day${diffDays === 1 ? '' : 's'} • ${formattedDate}`;
  }
  if (diffDays === 0) {
    return 'Releasing Today';
  }
  const daysAgo = Math.abs(diffDays);
  return `Released ${daysAgo} day${daysAgo === 1 ? '' : 's'} ago • Now in Theaters`;
}
