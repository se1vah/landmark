/**
 * Timezone-safe Date & Time helpers for local wall-clock / IST handling.
 * Avoids JS `.toISOString()` UTC shifts when storing or displaying MySQL DATE and DATETIME values.
 */

const pad2 = (n) => String(n).padStart(2, '0');

/**
 * Parses a Date, MySQL DATETIME ("YYYY-MM-DD HH:mm:ss"), datetime-local ("YYYY-MM-DDTHH:mm"),
 * DD-MM-YYYY HH:mm, or ISO string into numeric wall-clock parts without UTC conversion
 * for naive local date/time values.
 */
export function parseDateTimeParts(val) {
  if (!val) return null;

  if (val instanceof Date) {
    if (isNaN(val.getTime())) return null;
    return {
      year: val.getFullYear(),
      month: val.getMonth() + 1,
      day: val.getDate(),
      hours: val.getHours(),
      minutes: val.getMinutes(),
      seconds: val.getSeconds(),
    };
  }

  const str = String(val).trim();
  if (!str) return null;

  // 1. Naive YYYY-MM-DD[T ]HH:mm(:ss)?(.sss)? (no Z / offset) -> preserve literal clock digits
  const isoLocalMatch = str.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?(?:\.\d+)?)?$/
  );
  if (isoLocalMatch) {
    const year = Number(isoLocalMatch[1]);
    const month = Number(isoLocalMatch[2]);
    const day = Number(isoLocalMatch[3]);
    const hours = Number(isoLocalMatch[4] ?? 0);
    const minutes = Number(isoLocalMatch[5] ?? 0);
    const seconds = Number(isoLocalMatch[6] ?? 0);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hours > 23 || minutes > 59 || seconds > 59) {
      return null;
    }
    return { year, month, day, hours, minutes, seconds };
  }

  // 2. DD-MM-YYYY or DD/MM/YYYY with optional time -> preserve literal clock digits
  const dmyMatch = str.match(
    /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})(?:[T ](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?$/
  );
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]);
    const year = Number(dmyMatch[3]);
    const hours = Number(dmyMatch[4] ?? 0);
    const minutes = Number(dmyMatch[5] ?? 0);
    const seconds = Number(dmyMatch[6] ?? 0);
    if (month < 1 || month > 12 || day < 1 || day > 31 || hours > 23 || minutes > 59 || seconds > 59) {
      return null;
    }
    return { year, month, day, hours, minutes, seconds };
  }

  // 3. Explicit timezone-tagged ISO string (ends in Z or ±HH:MM) -> normalize into Asia/Kolkata
  const parsed = new Date(str);
  if (isNaN(parsed.getTime())) return null;

  if (/(?:Z|[+-]\d{2}:?\d{2})$/i.test(str)) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    }).formatToParts(parsed);
    const get = (type) => Number(parts.find((p) => p.type === type)?.value || 0);
    return {
      year: get('year'),
      month: get('month'),
      day: get('day'),
      hours: get('hour') % 24,
      minutes: get('minute'),
      seconds: get('second'),
    };
  }

  return {
    year: parsed.getFullYear(),
    month: parsed.getMonth() + 1,
    day: parsed.getDate(),
    hours: parsed.getHours(),
    minutes: parsed.getMinutes(),
    seconds: parsed.getSeconds(),
  };
}

/**
 * Formats a date/time value as a MySQL DATETIME string ("YYYY-MM-DD HH:mm:ss")
 * without UTC conversion. Returns null if invalid/empty.
 */
export function toMySqlDateTime(val) {
  const parts = parseDateTimeParts(val);
  if (!parts) return null;
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)} ${pad2(parts.hours)}:${pad2(parts.minutes)}:${pad2(parts.seconds)}`;
}

/**
 * Formats a date/time value for `<input type="datetime-local">` ("YYYY-MM-DDTHH:mm")
 * without timezone conversion.
 */
export function toDateTimeLocalValue(val) {
  const parts = parseDateTimeParts(val);
  if (!parts) return '';
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hours)}:${pad2(parts.minutes)}`;
}

/**
 * Formats a date value as "YYYY-MM-DD" without timezone shift.
 */
export function toDateYmd(val) {
  const parts = parseDateTimeParts(val);
  if (!parts) return null;
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}`;
}

/**
 * Returns current local datetime formatted for `<input type="datetime-local">` ("YYYY-MM-DDTHH:mm").
 */
export function getCurrentLocalDateTime() {
  return toDateTimeLocalValue(new Date());
}

/**
 * Returns current IST calendar date as "YYYY-MM-DD" (safe on both UTC and IST servers).
 */
export function getCurrentIstDateYmd() {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/**
 * Displays a stored date & time exactly as stored in the database (without timezone shifts).
 */
export function formatDisplayDateTime(val) {
  if (!val) return '—';
  const parts = parseDateTimeParts(val);
  if (!parts) return String(val);

  const utcRef = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hours, parts.minutes, parts.seconds)
  );
  if (isNaN(utcRef.getTime())) return String(val);

  return utcRef.toLocaleDateString('en-IN', {
    timeZone: 'UTC',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
}
