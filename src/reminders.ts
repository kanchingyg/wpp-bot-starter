import type { Env } from './env'
import { intVar } from './env'
import { sendTemplate, sendText } from './meta'
import { credentials } from './webhook'
import { D1Store } from './store'
import { dayLabel, nowIso, timeLabel } from './lib/time'
import { firstName } from './lib/text'

/**
 * Cron: reminds appointments in the next 24 h, once. Inside the 24 h window a free text is enough;
 * outside it Meta requires an approved UTILITY template (REMINDER_TEMPLATE, body: {{1}} name, {{2}} day, {{3}} time).
 * With REMINDER_TEMPLATE empty, reminders are off.
 */
export async function sendReminders(env: Env): Promise<number> {
  if (!env.REMINDER_TEMPLATE) return 0
  const db = env.DB
  const store = new D1Store(db)
  const cred = credentials(env)
  const offset = intVar(env.UTC_OFFSET_MINUTES, -180)
  const now = Date.now()
  const { results } = await db
    .prepare(
      `SELECT a.id, a.phone, a.patient_name, a.starts_at, c.last_inbound_at
       FROM appointments a LEFT JOIN contacts c ON c.phone = a.phone
       WHERE a.status = 'booked' AND a.reminder_sent_at IS NULL AND a.starts_at > ? AND a.starts_at <= ?
       LIMIT 30`,
    )
    .bind(new Date(now).toISOString(), new Date(now + 86_400_000).toISOString())
    .all<{ id: number; phone: string; patient_name: string | null; starts_at: string; last_inbound_at: string | null }>()

  let count = 0
  for (const a of results) {
    const start = new Date(a.starts_at)
    const day = dayLabel(start, offset)
    const time = timeLabel(start, offset)
    const name = firstName(a.patient_name) || 'Hola'
    const windowOpen = a.last_inbound_at && now - Date.parse(a.last_inbound_at) < 23 * 3_600_000
    try {
      const id = windowOpen
        ? await sendText(cred, a.phone, `Hola ${name}, te recordamos tu turno: ${day} a las ${time}. Si no podés venir, escribí 0 y elegí "Mis turnos / cancelar".`)
        : await sendTemplate(cred, {
            to: a.phone,
            template: env.REMINDER_TEMPLATE,
            language: env.REMINDER_TEMPLATE_LANGUAGE || 'es',
            bodyParams: [name, day, time],
          })
      await store.saveOutgoing(id, a.phone, windowOpen ? 'text' : 'template', `reminder ${a.id}`)
      await db.prepare('UPDATE appointments SET reminder_sent_at = ? WHERE id = ?').bind(nowIso(), a.id).run()
      count++
    } catch (e) {
      console.error('[reminder]', a.id, e)
    }
  }
  return count
}
