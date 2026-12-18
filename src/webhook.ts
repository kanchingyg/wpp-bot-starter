import type { Env } from './env'
import { intVar } from './env'
import { getVertical } from './verticals'
import { respond } from './bot/engine'
import { sendText, validSignature, type MetaCredentials } from './meta'
import { D1Store } from './store'
import { isAutoReply } from './lib/text'

export function credentials(env: Env): MetaCredentials {
  return { accessToken: env.WHATSAPP_TOKEN, phoneNumberId: env.WHATSAPP_PHONE_NUMBER_ID, graphVersion: env.GRAPH_VERSION || 'v26.0' }
}

/** GET: Meta checks the URL once when you set up the webhook. */
export function verifyWebhook(request: Request, env: Env): Response {
  const url = new URL(request.url)
  const ok =
    url.searchParams.get('hub.mode') === 'subscribe' &&
    !!env.WHATSAPP_VERIFY_TOKEN &&
    url.searchParams.get('hub.verify_token') === env.WHATSAPP_VERIFY_TOKEN
  return ok ? new Response(url.searchParams.get('hub.challenge') ?? '', { status: 200 }) : new Response('Forbidden', { status: 403 })
}

type MetaMessage = {
  id: string
  from: string
  timestamp?: string
  type: string
  text?: { body?: string }
  button?: { text?: string }
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } }
}

type Payload = {
  entry?: Array<{
    changes?: Array<{
      value?: {
        metadata?: { phone_number_id?: string }
        contacts?: Array<{ wa_id?: string; profile?: { name?: string } }>
        messages?: MetaMessage[]
        statuses?: Array<{ id: string; status: string; errors?: Array<{ code?: number; title?: string; message?: string }> }>
      }
    }>
  }>
}

function textOf(m: MetaMessage): string | null {
  if (m.type === 'text') return m.text?.body ?? ''
  if (m.type === 'button') return m.button?.text ?? '' // quick-reply buttons of templates (e.g. "Stop promotions")
  if (m.type === 'interactive') return m.interactive?.button_reply?.title ?? m.interactive?.list_reply?.title ?? ''
  return null
}

/** POST: incoming messages and delivery statuses. Signature first, then answer 200 fast and work in the background. */
export async function receiveWebhook(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const raw = await request.text()
  if (!(await validSignature(raw, request.headers.get('x-hub-signature-256'), env.WHATSAPP_APP_SECRET))) {
    return new Response('Invalid signature', { status: 401 })
  }
  let payload: Payload
  try {
    payload = JSON.parse(raw) as Payload
  } catch {
    return new Response('Bad JSON', { status: 400 })
  }
  ctx.waitUntil(processPayload(payload, env).catch((e: unknown) => console.error('[webhook]', e)))
  return new Response('ok')
}

async function processPayload(payload: Payload, env: Env): Promise<void> {
  const store = new D1Store(env.DB)
  const cred = credentials(env)
  const bot = getVertical(env.VERTICAL)
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value
      if (!value || value.metadata?.phone_number_id !== env.WHATSAPP_PHONE_NUMBER_ID) continue

      for (const s of value.statuses ?? []) {
        const err = s.errors?.[0]
        // 131049: Meta's per-user marketing cap. Do not retry before 24 h.
        const outboxStatus = err?.code === 131049 ? 'capped' : s.status
        const error = err ? `${err.code ?? ''} ${err.message ?? err.title ?? ''}`.trim() : null
        await store.updateStatus(s.id, s.status, error, outboxStatus).catch((e) => console.error('[status]', e))
      }

      for (const m of value.messages ?? []) {
        try {
          const phone = m.from.replace(/\D/g, '')
          const profileName = value.contacts?.find((c) => c.wa_id === m.from)?.profile?.name ?? null
          const text = textOf(m)
          const isNew = await store.saveIncoming(m.id, phone, m.type, text ?? `(${m.type})`)
          if (!isNew) continue
          const { handoffUntil } = await store.touchContact(phone, profileName)
          // Ignore what Meta re-delivers late.
          const sentAt = m.timestamp ? Number(m.timestamp) * 1000 : Date.now()
          if (Date.now() - sentAt > 3_600_000) continue

          let replies: string[]
          if (text === null) {
            const quiet = handoffUntil && Date.parse(handoffUntil) > Date.now()
            replies = quiet ? [] : [bot.onlyText]
          } else {
            if (isAutoReply(text)) continue
            const outcome = await respond(bot, store, {
              phone,
              profileName,
              text,
              now: new Date(),
              offsetMinutes: intVar(env.UTC_OFFSET_MINUTES, -180),
              session: await store.getSession(phone),
              handoffUntil,
            })
            await store.saveSession(phone, outcome.session)
            replies = outcome.replies
          }
          for (const reply of replies) {
            const id = await sendText(cred, phone, reply)
            await store.saveOutgoing(id, phone, 'text', reply)
          }
        } catch (e) {
          console.error('[message]', e)
        }
      }
    }
  }
}
