import { fetchWithTimeout } from './network';

export interface HolidayCnDay {
  name: string;
  date: string; // YYYY-MM-DD
  isOffDay: boolean; // true = 休 (Statutory holiday), false = 班 (Workday overtime)
}

const HOLIDAY_CACHE_KEY_PREFIX = 'statutory_holidays_cache_';
const HOLIDAY_SYNC_TS_PREFIX = 'statutory_holidays_ts_';
const HOLIDAY_STALE_MS = 12 * 60 * 60 * 1000;
const inFlightCnHolidayPromises = new Map<number, Promise<HolidayCnDay[]>>();

export function getChineseHolidayDay(dateStr: string): HolidayCnDay | null {
  const [y] = dateStr.split('-');
  const raw = localStorage.getItem(`${HOLIDAY_CACHE_KEY_PREFIX}${y}`);
  if (!raw) return null;
  try {
    const list: HolidayCnDay[] = JSON.parse(raw);
    return list.find((item) => item.date === dateStr) || null;
  } catch {
    return null;
  }
}

export async function fetchChineseHolidaysOnline(year: number): Promise<HolidayCnDay[]> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return [];
  }
  const existing = inFlightCnHolidayPromises.get(year);
  if (existing) return existing;

  const mirrors = [
    `https://cdn.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${year}.json`,
    `https://fastly.jsdelivr.net/gh/NateScarlet/holiday-cn@master/${year}.json`,
    `https://raw.githubusercontent.com/NateScarlet/holiday-cn/master/${year}.json`,
  ];

  const req = (async () => {
    try {
      const days = await Promise.any(
        mirrors.map(async (url) => {
          const res = await fetchWithTimeout(url, { cache: 'no-store' }, 5500);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          if (!data || !Array.isArray(data.days)) {
            throw new Error('Invalid holiday payload');
          }
          interface RawHolidayCnDay {
            name: string;
            date: string;
            isOffDay?: boolean;
          }
          return (data.days as RawHolidayCnDay[]).map((d) => ({
            name: d.name,
            date: d.date,
            isOffDay: Boolean(d.isOffDay),
          }));
        })
      );

      try {
        localStorage.setItem(`${HOLIDAY_CACHE_KEY_PREFIX}${year}`, JSON.stringify(days));
        localStorage.setItem(`${HOLIDAY_SYNC_TS_PREFIX}${year}`, String(Date.now()));
      } catch {}
      window.dispatchEvent(new CustomEvent('holiday-cn-updated', { detail: { year, count: days.length } }));
      return days;
    } catch {
      return [];
    } finally {
      inFlightCnHolidayPromises.delete(year);
    }
  })();

  inFlightCnHolidayPromises.set(year, req);
  return req;
}

export function hasChineseHolidaysForYear(year: number): boolean {
  try {
    const raw = localStorage.getItem(`${HOLIDAY_CACHE_KEY_PREFIX}${year}`);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0;
  } catch {
    return false;
  }
}

export function isChineseHolidaysStale(year: number, maxAgeMs: number = HOLIDAY_STALE_MS): boolean {
  if (!hasChineseHolidaysForYear(year)) return true;
  try {
    const ts = Number(localStorage.getItem(`${HOLIDAY_SYNC_TS_PREFIX}${year}`) || '0');
    return !Number.isFinite(ts) || Date.now() - ts > maxAgeMs;
  } catch {
    return true;
  }
}

export function getLatestAvailableHolidayYear(baseYear: number = new Date().getFullYear()): number {
  const candidates = [Math.max(baseYear + 1, 2027), baseYear + 1, baseYear];
  for (const y of candidates) {
    if (y >= baseYear && hasChineseHolidaysForYear(y)) {
      return y;
    }
  }
  return baseYear;
}

export function autoLoadChineseHolidays(year: number): void {
  const targetYears = Array.from(new Set([year, Math.max(year + 1, 2027)]));
  for (const y of targetYears) {
    if (isChineseHolidaysStale(y)) {
      fetchChineseHolidaysOnline(y).catch(() => {});
    }
  }
}

