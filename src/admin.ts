import type { Env } from './env'
import { safeEqual } from './meta'
import { normalizeWhatsAppPhone } from './lib/phone'
import { parseCsv } from './lib/csv'
import { nowIso } from './lib/time'
import { broadcastStats, cancelBroadcast, createBroadcast, type NewBroadcast } from './broadcast'
import { setAppointmentOutcome } from './followups'

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data, null, 2), { status, headers: { 'Content-Type': 'application/json; charset=utf-8' } })

function authorized(request: Request, env: Env): boolean {
  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? ''
  return !!env.ADMIN_TOKEN && env.ADMIN_TOKEN.length >= 24 && safeEqual(token, env.ADMIN_TOKEN)
}

type ContactInput = { phone?: string; name?: string; tags?: string; opt_in_source?: string; optInSource?: string }

/**
 * Admin API (Bearer ADMIN_TOKEN). Small on purpose: a panel can be built on top later.
 *   POST /admin/contacts            JSON {contacts:[{phone,name,tags,optInSource}]} or CSV (phone,name,tags,opt_in_source)
 *   GET  /admin/contacts/count
 *   POST /admin/broadcasts          {name, template, language, headerImageUrl, bodyParams, tag, dryRun}
 *   GET  /admin/broadcasts/:id
 *   POST /admin/broadcasts/:id/cancel
 *   GET  /admin/appointments?from=ISO&to=ISO
 *   POST /admin/appointments/:id    {status: 'done' | 'no_show' | 'cancelled'}  (done schedules the recall)
 */
export async function handleAdmin(request: Request, env: Env, path: string): Promise<Response> {
  if (!authorized(request, env)) return json({ error: 'unauthorized' }, 401)
  const db = env.DB

  if (path === '/admin/contacts' && request.method === 'POST') {
    const type = request.headers.get('content-type') ?? ''
    const items: ContactInput[] = type.includes('csv')
      ? parseCsv(await request.text())
      : (((await request.json()) as { contacts?: ContactInput[] }).contacts ?? [])
    const now = nowIso()
    const rejected: string[] = []
    const statements: D1PreparedStatement[] = []
    for (const c of items) {
      const phone = normalizeWhatsAppPhone(c.phone)
      const source = (c.optInSource ?? c.opt_in_source ?? '').trim()
      // No consent source, no marketing: the contact is saved but not opted in.
      if (!phone) {
        rejected.push(c.phone ?? '')
        continue
      }
      statements.push(
        db
          .prepare(
            `INSERT INTO contacts (phone, name, tags, opted_in, opt_in_source, opt_in_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT (phone) DO UPDATE SET
               name = COALESCE(?2, contacts.name),
               tags = CASE WHEN ?3 = '' THEN contacts.tags ELSE ?3 END,
               opted_in = CASE WHEN contacts.opted_out_at IS NULL AND ?4 = 1 THEN 1 ELSE contacts.opted_in END,
               opt_in_source = CASE WHEN contacts.opted_out_at IS NULL AND ?4 = 1 THEN ?5 ELSE contacts.opt_in_source END,
               opt_in_at = CASE WHEN contacts.opted_out_at IS NULL AND ?4 = 1 THEN ?6 ELSE contacts.opt_in_at END`,
          )
          .bind(phone, c.name?.trim() || null, (c.tags ?? '').replace(/\s*,\s*/g, ','), source ? 1 : 0, source || null, source ? now : null),
      )
    }
    for (let i = 0; i < statements.length; i += 50) await db.batch(statements.slice(i, i + 50))
    return json({ saved: statements.length, rejected })
  }

  if (path === '/admin/contacts/count' && request.method === 'GET') {
    const r = await db
      .prepare(
        `SELECT COUNT(*) AS total, SUM(opted_in = 1 AND opted_out_at IS NULL) AS reachable, SUM(opted_out_at IS NOT NULL) AS opted_out FROM contacts`,
      )
      .first()
    return json(r)
  }

  if (path === '/admin/broadcasts' && request.method === 'POST') {
    const body = (await request.json()) as NewBroadcast
    if (!body.name || !body.template) return json({ error: 'name and template are required' }, 400)
    return json(await createBroadcast(db, body))
  }

  const m = path.match(/^\/admin\/broadcasts\/(\d+)(\/cancel)?$/)
  if (m) {
    const id = Number(m[1])
    if (m[2] && request.method === 'POST') return json({ cancelled: await cancelBroadcast(db, id) })
    if (!m[2] && request.method === 'GET') return json(await broadcastStats(db, id))
  }

  if (path === '/admin/appointments' && request.method === 'GET') {
    const url = new URL(request.url)
    const from = url.searchParams.get('from') ?? nowIso()
    const to = url.searchParams.get('to') ?? new Date(Date.now() + 30 * 86_400_000).toISOString()
    const { results } = await db
      .prepare(`SELECT id, phone, patient_name, service, starts_at, status FROM appointments WHERE starts_at >= ? AND starts_at < ? ORDER BY starts_at`)
      .bind(from, to)
      .all()
    return json(results)
  }

  const ap = path.match(/^\/admin\/appointments\/(\d+)$/)
  if (ap && request.method === 'POST') {
    const { status } = (await request.json()) as { status?: string }
    if (status !== 'done' && status !== 'no_show' && status !== 'cancelled') return json({ error: 'status must be done, no_show or cancelled' }, 400)
    const r = await setAppointmentOutcome(env, Number(ap[1]), status)
    return json(r, r.ok ? 200 : 404)
  }

  return json({ error: 'not found' }, 404)
}
