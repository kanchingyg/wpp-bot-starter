import type { Env } from './env'
import type { FollowUpTemplate } from './bot/types'
import { getVertical } from './verticals'
import { nowIso } from './lib/time'

/**
 * Cron: turns no-shows and due recalls into rows of the broadcast queue, so they get the same
 * opt-in check and rate limits as flyers. One campaign per template per day ("followup:<template>:<date>").
 */
export async function queueFollowUps(env: Env): Promise<{ noShows: number; recalls: number }> {
  const cfg = getVertical(env.VERTICAL).followUps
  if (!cfg) return { noShows: 0, recalls: 0 }
  const db = env.DB
  let noShows = 0
  let recalls = 0

  if (cfg.noShow) {
    const cutoff = new Date(Date.now() - cfg.noShow.afterHours * 3_600_000).toISOString()
    const { results } = await db
      .prepare(
        `SELECT id, phone FROM appointments
         WHERE status = 'no_show' AND followup_queued_at IS NULL AND starts_at <= ?
           -- skip patients who already booked again
           AND NOT EXISTS (SELECT 1 FROM appointments b WHERE b.phone = appointments.phone AND b.status = 'booked' AND b.starts_at > ?)
         LIMIT 100`,
      )
      .bind(cutoff, nowIso())
      .all<{ id: number; phone: string }>()
    if (results.length > 0) {
      const id = await campaign(db, cfg.noShow)
      for (const a of results) {
        await db.batch([
          db.prepare('INSERT OR IGNORE INTO outbox (broadcast_id, phone) VALUES (?, ?)').bind(id, a.phone),
          db.prepare('UPDATE appointments SET followup_queued_at = ? WHERE id = ?').bind(nowIso(), a.id),
        ])
        noShows++
      }
    }
  }

  for (const [service, rule] of Object.entries(cfg.recalls ?? {})) {
    const { results } = await db
      .prepare(`SELECT id, phone FROM recalls WHERE status = 'pending' AND service = ? AND due_at <= ? LIMIT 100`)
      .bind(service, nowIso())
      .all<{ id: number; phone: string }>()
    if (results.length === 0) continue
    const id = await campaign(db, rule)
    for (const r of results) {
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO outbox (broadcast_id, phone) VALUES (?, ?)').bind(id, r.phone),
        db.prepare(`UPDATE recalls SET status = 'queued' WHERE id = ?`).bind(r.id),
      ])
      recalls++
    }
  }
  return { noShows, recalls }
}

/** Today's campaign for this template (created if missing, reopened if the drain closed it). */
async function campaign(db: D1Database, t: FollowUpTemplate): Promise<number> {
  const name = `followup:${t.template}:${nowIso().slice(0, 10)}`
  const found = await db.prepare('SELECT id FROM broadcasts WHERE name = ?').bind(name).first<{ id: number }>()
  if (found) {
    await db.prepare(`UPDATE broadcasts SET status = 'sending' WHERE id = ? AND status = 'done'`).bind(found.id).run()
    return found.id
  }
  const row = await db
    .prepare(`INSERT INTO broadcasts (name, template, language, header_image_url, body_params, status) VALUES (?, ?, ?, ?, ?, 'sending') RETURNING id`)
    .bind(name, t.template, t.language ?? 'es', t.headerImageUrl ?? null, JSON.stringify(t.bodyParams ?? []))
    .first<{ id: number }>()
  if (!row) throw new Error('Could not create the follow-up campaign.')
  return row.id
}

/**
 * Staff marks how an appointment went. `done` schedules the recall for its service (if the vertical
 * has one); `no_show` lets the cron invite the patient to book again.
 */
export async function setAppointmentOutcome(env: Env, id: number, status: 'done' | 'no_show' | 'cancelled'): Promise<{ ok: boolean; recallDue?: string }> {
  const db = env.DB
  const a = await db
    .prepare('SELECT id, phone, service, starts_at FROM appointments WHERE id = ?')
    .bind(id)
    .first<{ id: number; phone: string; service: string | null; starts_at: string }>()
  if (!a) return { ok: false }
  await db.prepare('UPDATE appointments SET status = ? WHERE id = ?').bind(status, id).run()
  if (status !== 'done' || !a.service) return { ok: true }
  const rule = getVertical(env.VERTICAL).followUps?.recalls?.[a.service]
  if (!rule) return { ok: true }
  const due = new Date(Date.parse(a.starts_at) + rule.afterDays * 86_400_000).toISOString()
  await db
    .prepare(`INSERT OR IGNORE INTO recalls (phone, service, due_at, appointment_id) VALUES (?, ?, ?, ?)`)
    .bind(a.phone, a.service, due, a.id)
    .run()
  return { ok: true, recallDue: due }
}
