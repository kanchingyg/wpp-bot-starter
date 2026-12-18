import type { BotStore } from '../src/bot/engine'

export class FakeStore implements BotStore {
  appointments: Array<{ id: number; phone: string; name: string; startsAt: string; status: string; service: string | null }> = []
  handoff: Record<string, string | null> = {}
  optIn: Record<string, boolean> = {}
  async bookedStarts(from: string, to: string) {
    return this.appointments.filter((a) => a.status === 'booked' && a.startsAt >= from && a.startsAt < to).map((a) => a.startsAt)
  }
  async book(phone: string, name: string, startsAt: string, service: string | null = null) {
    if (this.appointments.some((a) => a.status === 'booked' && a.startsAt === startsAt)) return false
    this.appointments.push({ id: this.appointments.length + 1, phone, name, startsAt, status: 'booked', service })
    return true
  }
  async upcoming(phone: string, from: string) {
    return this.appointments.filter((a) => a.phone === phone && a.status === 'booked' && a.startsAt >= from).map((a) => ({ id: a.id, startsAt: a.startsAt }))
  }
  async cancel(id: number, phone: string) {
    const a = this.appointments.find((x) => x.id === id && x.phone === phone)
    if (!a) return false
    a.status = 'cancelled'
    return true
  }
  async setHandoff(phone: string, until: string | null) {
    this.handoff[phone] = until
  }
  async setOptIn(phone: string, on: boolean) {
    this.optIn[phone] = on
  }
}
