/**
 * Returns YYYY-MM-DD in the given IANA business timezone (defaults to Asia/Kolkata).
 */
export function getBusinessLocalDate(date: Date, timeZone = 'Asia/Kolkata'): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;

  if (!year || !month || !day) {
    throw new Error(`Unable to format local date for timezone: ${timeZone}`);
  }

  return `${year}-${month}-${day}`;
}

/**
 * Shifts a YYYY-MM-DD calendar date by `deltaDays` using UTC calendar math (no DST drift).
 */
export function shiftCalendarDate(dateStr: string, deltaDays: number): string {
  const parts = dateStr.split('-').map(Number);
  const year = parts[0];
  const month = parts[1];
  const day = parts[2];
  if (!year || !month || !day) {
    throw new RangeError(`Invalid calendar date: ${dateStr}`);
  }
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * Returns an ascending list of `days` YYYY-MM-DD strings ending at `endDateStr`.
 */
export function listCalendarDateRange(endDateStr: string, days: number): string[] {
  const out: string[] = [];
  for (let offset = -(days - 1); offset <= 0; offset += 1) {
    out.push(shiftCalendarDate(endDateStr, offset));
  }
  return out;
}
