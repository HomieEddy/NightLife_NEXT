/**
 * Quiet hours (INV-N4): a user's "HH:mm"–"HH:mm" window in their own timezone.
 * Windows may cross midnight (22:00–07:00). Pure, so tests pin the clock.
 */
export interface QuietWindow {
  startTime: string;
  endTime: string;
  timezone: string;
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function minutesOfDay(hhmm: string): number | null {
  const m = HHMM.exec(hhmm);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

/** Local wall-clock minutes since midnight for `now` in `timezone`. */
export function localMinutesOfDay(now: Date, timezone: string): number | null {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timezone,
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    }).formatToParts(now);
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    const minute = Number(parts.find((p) => p.type === "minute")?.value);
    return hour * 60 + minute;
  } catch {
    // Unknown timezone: fail open so a bad row never silences a venue's staff.
    return null;
  }
}

export function isInQuietHours(window: QuietWindow, now: Date): boolean {
  const start = minutesOfDay(window.startTime);
  const end = minutesOfDay(window.endTime);
  const current = localMinutesOfDay(now, window.timezone);
  if (start === null || end === null || current === null || start === end) return false;
  return start < end
    ? current >= start && current < end
    : current >= start || current < end;
}
