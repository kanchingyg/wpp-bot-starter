import type { BotStore, Session } from './bot/engine'
import { nowIso } from './lib/time'

/** D1 implementation of everything the bot and the broadcasts need. */
export class D1Store implements BotStore {
  constructor(private readonly db: D1Database) {}

  // ---- contacts ----
  async touchContact(phone: string, profileName: string | null): Promise<{ handoffUntil: string | null }> {
    const now = nowIso()
    await this.db
      .prepare(
        `INSERT INTO contacts (phone, name, last_inbound_at) VALUES (?1, ?2, ?3)
         ON CONFLICT (phone) DO UPDATE SET last_inbound_at = ?3, name = COALESCE(contacts.name, ?2)`,
      )
      .bind(phone, profileName, now)
      .run()
    const row = await this.db.prepare('SELECT handoff_until FROM contacts WHERE phone = ?').bind(phone).first<{ handoff_until: string | null }>()
    return { handoffUntil: row?.handoff_until ?? null }
  }

  async setHandoff(phone: string, untilIso: string | null): Promise<void> {
    await this.db.prepare('UPDATE contacts SET handoff_until = ? WHERE phone = ?').bind(untilIso, phone).run()
  }

  async setOptIn(phone: string, optedIn: boolean): Promise<void> {
    const now = nowIso()
    if (optedIn) {
      await this.db
        .prepare(
          `INSERT INTO contacts (phone, opted_in, opt_in_source, opt_in_at) VALUES (?1, 1, 'whatsapp', ?2)
           ON CONFLICT (phone) DO UPDATE SET opted_in = 1, opt_in_source = 'whatsapp', opt_in_at = ?2, opted_out_at = NULL`,
        )
        .bind(phone, now)
        .run()
    } else {
      await this.db
        .prepare(
          `INSERT INTO contacts (phone, opted_in, opted_out_at) VALUES (?1, 0, ?2)
           ON CONFLICT (phone) DO UPDATE SET opted_in = 0, opted_out_at = ?2`,
        )
        .bind(phone, now)
        .run()
      // Pending flyers for this contact are dropped.
      await this.db
        .prepare(`UPDATE outbox SET status = 'skipped', error = 'opted out' WHERE phone = ? AND status = 'pending'`)
        .bind(phone)
        .run()
    }
  }

  // ---- sessions ----
  async getSession(phone: string): Promise<Session | null> {
    const row = await this.db
      .prepare('SELECT node, data, updated_at FROM sessions WHERE phone = ?')
      .bind(phone)
      .first<{ node: string; data: string; updated_at: string }>()
    if (!row) return null
    return { node: row.node, data: JSON.parse(row.data) as Record<string, unknown>, updatedAt: row.updated_at }
  }

  async saveSession(phone: string, s: Session | null): Promise<void> {
    if (!s) {
      await this.db.prepare('DELETE FROM sessions WHERE phone = ?').bind(phone).run()
      return
    }
    await this.db
      .prepare(
        `INSERT INTO sessions (phone, node, data, updated_at) VALUES (?1, ?2, ?3, ?4)
         ON CONFLICT (phone) DO UPDATE SET node = ?2, data = ?3, updated_at = ?4`,
      )
      .bind(phone, s.node, JSON.stringify(s.data), s.updatedAt)
      .run()
  }

  // ---- messages ----
  /** Saves an incoming message; false = already seen (Meta retried the webhook). */
  async saveIncoming(waMessageId: string, phone: string, kind: string, body: string): Promise<boolean> {
    const r = await this.db
      .prepare(
        `INSERT OR IGNORE INTO messages (wa_message_id, direction, phone, kind, body, status) VALUES (?, 'in', ?, ?, ?, 'received')`,
      )
      .bind(waMessageId, phone, kind, body)
      .run()
    return (r.meta.changes ?? 0) > 0
  }

  async saveOutgoing(waMessageId: string, phone: string, kind: string, body: string, broadcastId: number | null = null): Promise<void> {
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO messages (wa_message_id, direction, phone, kind, body, status, broadcast_id) VALUES (?, 'out', ?, ?, ?, 'sent', ?)`,
      )
      .bind(waMessageId, phone, kind, body, broadcastId)
      .run()
  }

  async updateStatus(waMessageId: string, status: string, error: string | null, outboxStatus: string): Promise<void> {
    await this.db.batch([
      this.db.prepare('UPDATE messages SET status = ?, error = COALESCE(?, error) WHERE wa_message_id = ?').bind(status, error, waMessageId),
      this.db
        .prepare(`UPDATE outbox SET status = ?, error = COALESCE(?, error) WHERE wa_message_id = ? AND status NOT IN ('read')`)
        .bind(outboxStatus, error, waMessageId),
    ])
  }

  // ---- appointments ----
  async bookedStarts(fromIso: string, toIso: string): Promise<string[]> {
    const { results } = await this.db
      .prepare(`SELECT starts_at FROM appointments WHERE status = 'booked' AND starts_at >= ? AND starts_at < ?`)
      .bind(fromIso, toIso)
      .all<{ starts_at: string }>()
    return results.map((r) => r.starts_at)
  }

  async book(phone: string, patientName: string, startsAtIso: string, service: string | null): Promise<boolean> {
    try {
      await this.db
        .prepare(`INSERT INTO appointments (phone, patient_name, starts_at, service) VALUES (?, ?, ?, ?)`)
        .bind(phone, patientName, startsAtIso, service)
        .run()
      // Booked again: a pending recall for the same treatment is no longer needed.
      if (service) {
        await this.db
          .prepare(`UPDATE recalls SET status = 'cancelled' WHERE phone = ? AND service = ? AND status = 'pending'`)
          .bind(phone, service)
          .run()
      }
      return true
    } catch (e) {
      if (String(e).includes('UNIQUE')) return false // someone took the slot first
      throw e
    }
  }

  async upcoming(phone: string, fromIso: string): Promise<Array<{ id: number; startsAt: string }>> {
    const { results } = await this.db
      .prepare(`SELECT id, starts_at FROM appointments WHERE phone = ? AND status = 'booked' AND starts_at >= ? ORDER BY starts_at LIMIT 5`)
      .bind(phone, fromIso)
      .all<{ id: number; starts_at: string }>()
    return results.map((r) => ({ id: r.id, startsAt: r.starts_at }))
  }

  async cancel(id: number, phone: string): Promise<boolean> {
    const r = await this.db
      .prepare(`UPDATE appointments SET status = 'cancelled' WHERE id = ? AND phone = ? AND status = 'booked'`)
      .bind(id, phone)
      .run()
    return (r.meta.changes ?? 0) > 0
  }
}
