import type { Env } from './env'
import { receiveWebhook, verifyWebhook } from './webhook'
import { handleAdmin } from './admin'
import { drainOutbox } from './broadcast'
import { sendReminders } from './reminders'
import { queueFollowUps } from './followups'

export default {
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    const { pathname } = new URL(request.url)
    if (pathname === '/webhook') {
      if (request.method === 'GET') return verifyWebhook(request, env)
      if (request.method === 'POST') return receiveWebhook(request, env, ctx)
    }
    if (pathname.startsWith('/admin/')) return handleAdmin(request, env, pathname)
    if (pathname === '/health') return new Response('ok')
    return new Response('Not found', { status: 404 })
  },

  async scheduled(_event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    ctx.waitUntil(
      Promise.all([
        drainOutbox(env).catch((e: unknown) => console.error('[outbox]', e)),
        sendReminders(env).catch((e: unknown) => console.error('[reminders]', e)),
        queueFollowUps(env).catch((e: unknown) => console.error('[followups]', e)),
      ]),
    )
  },
} satisfies ExportedHandler<Env>
