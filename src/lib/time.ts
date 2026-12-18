export const nowIso = (): string => new Date().toISOString()

export function addMinutesIso(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * 60_000).toISOString()
}

/** Local wall-clock parts for a UTC instant, given a fixed UTC offset in minutes (Paraguay: -180). */
export function localParts(utc: Date, offsetMinutes: number) {
  const d = new Date(utc.getTime() + offsetMinutes * 60_000)
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    weekday: d.getUTCDay(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  }
}

/** UTC instant for a local date and "HH:MM", given a fixed UTC offset in minutes. */
export function localToUtc(year: number, month: number, day: number, hhmm: string, offsetMinutes: number): Date {
  const [h = 0, m = 0] = hhmm.split(':').map(Number)
  return new Date(Date.UTC(year, month - 1, day, h, m) - offsetMinutes * 60_000)
}

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const pad = (n: number) => String(n).padStart(2, '0')

/** "Lun 22/12" */
export function dayLabel(utc: Date, offsetMinutes: number): string {
  const p = localParts(utc, offsetMinutes)
  return `${DAYS[p.weekday]} ${pad(p.day)}/${pad(p.month)}`
}

/** "10:30" */
export function timeLabel(utc: Date, offsetMinutes: number): string {
  const p = localParts(utc, offsetMinutes)
  return `${pad(p.hour)}:${pad(p.minute)}`
}
