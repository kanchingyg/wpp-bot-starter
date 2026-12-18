import type { Env } from './env'
import { intVar } from './env'
import { MetaError, RETRYABLE_CODES, sendTemplate } from './meta'
import { credentials } from './webhook'
import { D1Store } from './store'
import { firstName } from './lib/text'
import { addMinutesIso, nowIso } from './lib/time'

export type NewBroadcast = {
  name: string
  template: string
  language?: string
  headerImageUrl?: string | null
  /** Template body variables in order. "{name}" is replaced by each contact's first name. */
  bodyParams?: string[]
  /** Only contacts with this tag. Empty = every opted-in contact. */
  tag?: string | null
  /** true = only count who would receive it. */
  dryRun?: boolean
}

const AUDIENCE = `FROM contacts c
  WHERE c.opted_in = 1 AND c.opted_out_at IS NULL
    AND (?1 IS NULL OR (',' || c.tags || ',') LIKE ('%,' || ?1 || ',%'))`

/** Queues a flyer for every opted-in contact (optionally by tag). The cron sends it at SEND_PER_MINUTE. */
export async function createBroadcast(db: D1Database, input: NewBroadcast): Promise<{ id: number | null; recipients: number }> {
  const tag = input.tag?.trim() || null
  const count = await db.prepare(`SELECT COUNT(*) AS n ${AUDIENCE}`).bind(tag).first<{ n: number }>()
  if (input.dryRun) return { id: null, recipients: count?.n ?? 0 }
  const b = await db
    .prepare(
      `INSERT INTO broadcasts (name, template, language, header_image_url, body_params, tag) VALUES (?, ?, ?, ?, ?, ?) RETURNING id`,
    )
    .bind(input.name, input.template, input.language || 'es', input.headerImageUrl || null, JSON.stringify(input.bodyParams ?? []), tag)
    .first<{ id: number }>()
  if (!b) throw new Error('Could not create the broadcast.')
  const r = await db
    .prepare(`INSERT OR IGNORE INTO outbox (broadcast_id, phone) SELECT ?2, c.phone ${AUDIENCE}`)
    .bind(tag, b.id)
    .run()
  return { id: b.id, recipients: r.meta.changes ?? 0 }
}

export async function cancelBroadcast(db: D1Database, id: number): Promise<number> {
  await db.prepare(`UPDATE broadcasts SET status = 'cancelled' WHERE id = ?`).bind(id).run()
  const r = await db.prepare(`UPDATE outbox SET status = 'cancelled' WHERE broadcast_id = ? AND status = 'pending'`).bind(id).run()
  return r.meta.changes ?? 0
}

export async function broadcastStats(db: D1Database, id: number) {
  const b = await db.prepare('SELECT * FROM broadcasts WHERE id = ?').bind(id).first()
  const { results } = await db
    .prepare('SELECT status, COUNT(*) AS n FROM outbox WHERE broadcast_id = ? GROUP BY status')
    .bind(id)
    .all<{ status: string; n: number }>()
  return { broadcast: b, byStatus: Object.fromEntries(results.map((r) => [r.status, r.n])) }
}

type Due = {
  id: number
  phone: string
  attempts: number
  broadcast_id: number
  template: string
  language: string
  header_image_url: string | null
  body_params: string
  name: string | null
}

/**
 * Cron: sends the next batch. Two brakes: SEND_PER_MINUTE per run and DAILY_LIMIT per 24 h
 * (Meta counts unique people reached outside the 24 h window per day: 250 until the business is verified).
 */
export async function drainOutbox(env: Env): Promise<{ sent: number; failed: number }> {
  const db = env.DB
  const store = new D1Store(db)
  const cred = credentials(env)
  const since = new Date(Date.now() - 86_400_000).toISOString()
  const sentToday =
    (await db.prepare(`SELECT COUNT(DISTINCT phone) AS n FROM outbox WHERE sent_at >= ?`).bind(since).first<{ n: number }>())?.n ?? 0
  const batch = Math.min(intVar(env.SEND_PER_MINUTE, 60), intVar(env.DAILY_LIMIT, 250) - sentToday)
  if (batch <= 0) return { sent: 0, failed: 0 }

  const { results } = await db
    .prepare(
      `SELECT o.id, o.phone, o.attempts, o.broadcast_id, b.template, b.language, b.header_image_url, b.body_params, c.name
       FROM outbox o
       JOIN broadcasts b ON b.id = o.broadcast_id
       JOIN contacts c ON c.phone = o.phone
       WHERE o.status = 'pending' AND o.next_attempt_at <= ?
         AND b.status IN ('queued', 'sending')
         AND c.opted_in = 1 AND c.opted_out_at IS NULL
       ORDER BY o.id
       LIMIT ?`,
    )
    .bind(nowIso(), batch)
    .all<Due>()

  let sent = 0
  let failed = 0
  for (const row of results) {
    const params = (JSON.parse(row.body_params) as string[]).map((p) => p.replaceAll('{name}', firstName(row.name) || 'Hola'))
    try {
      const waId = await sendTemplate(cred, {
        to: row.phone,
        template: row.template,
        language: row.language,
        bodyParams: params,
        headerImageUrl: row.header_image_url,
      })
      await db
        .prepare(`UPDATE outbox SET status = 'sent', wa_message_id = ?, sent_at = ?, attempts = attempts + 1, error = NULL WHERE id = ?`)
        .bind(waId, nowIso(), row.id)
        .run()
      await store.saveOutgoing(waId, row.phone, 'template', row.template, row.broadcast_id)
      sent++
    } catch (e) {
      const code = e instanceof MetaError ? e.code : undefined
      const retry = (code === undefined || RETRYABLE_CODES.has(code)) && row.attempts < 4
      await db
        .prepare(`UPDATE outbox SET status = ?, attempts = attempts + 1, error = ?, next_attempt_at = ? WHERE id = ?`)
        .bind(retry ? 'pending' : 'failed', `${code ?? ''} ${String(e instanceof Error ? e.message : e)}`.trim(), addMinutesIso(nowIso(), 5 * 2 ** row.attempts), row.id)
        .run()
      failed++
      if (code === 130429) break // throughput limit: stop this run
    }
  }

  // Mark campaigns as sending/done.
  await db.batch([
    db.prepare(
      `UPDATE broadcasts SET status = 'sending' WHERE status = 'queued' AND id IN (SELECT broadcast_id FROM outbox WHERE status <> 'pending')`,
    ),
    db.prepare(
      `UPDATE broadcasts SET status = 'done' WHERE status IN ('queued', 'sending') AND NOT EXISTS (SELECT 1 FROM outbox WHERE broadcast_id = broadcasts.id AND status = 'pending')`,
    ),
  ])
  return { sent, failed }
}
