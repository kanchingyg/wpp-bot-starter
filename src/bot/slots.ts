import type { BookingConfig } from './types'
import { dayLabel, localParts, localToUtc, timeLabel } from '../lib/time'

export type Slot = { iso: string; label: string }
export type Day = { key: string; label: string; slots: Slot[] }

const pad = (n: number) => String(n).padStart(2, '0')

/**
 * Free slots from `now` on, by local day. `booked` = UTC ISO starts already taken.
 * Pure: no database, easy to test.
 */
export function availableDays(cfg: BookingConfig, now: Date, offsetMinutes: number, booked: ReadonlySet<string>): Day[] {
  const earliest = now.getTime() + cfg.minNoticeMinutes * 60_000
  const days: Day[] = []
  for (let d = 0; d <= cfg.daysAhead && days.length < cfg.maxDaysShown; d++) {
    const p = localParts(new Date(now.getTime() + d * 86_400_000), offsetMinutes)
    const key = `${p.year}-${pad(p.month)}-${pad(p.day)}`
    if (cfg.closedDates.includes(key)) continue
    const ranges = cfg.hours[p.weekday as 0 | 1 | 2 | 3 | 4 | 5 | 6] ?? []
    const slots: Slot[] = []
    for (const [from, to] of ranges) {
      const start = localToUtc(p.year, p.month, p.day, from, offsetMinutes).getTime()
      const end = localToUtc(p.year, p.month, p.day, to, offsetMinutes).getTime()
      for (let t = start; t + cfg.slotMinutes * 60_000 <= end; t += cfg.slotMinutes * 60_000) {
        if (t < earliest) continue
        const iso = new Date(t).toISOString()
        if (booked.has(iso)) continue
        slots.push({ iso, label: timeLabel(new Date(t), offsetMinutes) })
      }
    }
    if (slots.length > 0) days.push({ key, label: dayLabel(new Date(start0(p, offsetMinutes)), offsetMinutes), slots })
  }
  return days
}

function start0(p: { year: number; month: number; day: number }, offsetMinutes: number): number {
  return localToUtc(p.year, p.month, p.day, '12:00', offsetMinutes).getTime()
}

/** The UTC window that covers the bookable period (to load taken slots in one query). */
export function bookingWindow(cfg: BookingConfig, now: Date): { fromIso: string; toIso: string } {
  return { fromIso: now.toISOString(), toIso: new Date(now.getTime() + (cfg.daysAhead + 1) * 86_400_000).toISOString() }
}
