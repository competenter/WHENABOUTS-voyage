// Absolute times are integer minutes where 0 is "Day 1 00:00". There are no
// calendar dates or time zones, so there is no daylight-saving arithmetic.

const DAY = 1440;

export function formatTime(minutes: number): string {
  const day = Math.floor(minutes / DAY);
  const rest = minutes - day * DAY;
  const hh = String(Math.floor(rest / 60)).padStart(2, '0');
  const mm = String(rest % 60).padStart(2, '0');
  return `Day ${day + 1} ${hh}:${mm}`;
}

export function toMinutes(day: number, clock: string): number | null {
  const match = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(clock.trim());
  if (!match || !Number.isInteger(day)) return null;
  return (day - 1) * DAY + Number(match[1]) * 60 + Number(match[2]);
}

export function formatDuration(minutes: number): string {
  const abs = Math.abs(minutes);
  const h = Math.floor(abs / 60);
  const m = abs % 60;
  const body = h === 0 ? `${m} min` : m === 0 ? `${h} h` : `${h} h ${m} min`;
  return minutes < 0 ? `−${body}` : body;
}

/** "7 d 1 min", for gaps that can run to weeks. */
export function formatSpan(minutes: number): string {
  const days = Math.floor(Math.abs(minutes) / DAY);
  if (days === 0) return formatDuration(minutes);
  const rest = Math.abs(minutes) % DAY;
  return `${minutes < 0 ? '−' : ''}${days} d${rest === 0 ? '' : ` ${formatDuration(rest)}`}`;
}

export function formatOffset(minutes: number): string {
  return minutes > 0 ? `+${formatDuration(minutes)}` : formatDuration(minutes);
}
