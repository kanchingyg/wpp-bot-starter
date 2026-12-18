/**
 * Minimal WhatsApp Cloud API client (graph.facebook.com).
 * Docs: https://developers.facebook.com/docs/whatsapp/cloud-api
 */

export type MetaCredentials = { accessToken: string; phoneNumberId: string; graphVersion: string }

export class MetaError extends Error {
  constructor(
    message: string,
    readonly code?: number,
  ) {
    super(message)
  }
}

/** Meta error codes worth retrying later (rate limits, temporary errors). */
export const RETRYABLE_CODES = new Set([4, 80007, 130429, 131000, 131016, 131056, 133004])

async function graph<T>(cred: MetaCredentials, path: string, init: RequestInit): Promise<T> {
  const res = await fetch(`https://graph.facebook.com/${cred.graphVersion}/${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${cred.accessToken}`, ...(init.headers ?? {}) },
  })
  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; code?: number; error_data?: { details?: string } }
  } & T
  if (!res.ok || body.error) {
    const e = body.error
    throw new MetaError(e?.error_data?.details || e?.message || `HTTP ${res.status}`, e?.code)
  }
  return body
}

async function send(cred: MetaCredentials, payload: Record<string, unknown>): Promise<string> {
  const body = await graph<{ messages?: Array<{ id: string }> }>(cred, `${cred.phoneNumberId}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messaging_product: 'whatsapp', recipient_type: 'individual', ...payload }),
  })
  const id = body.messages?.[0]?.id
  if (!id) throw new MetaError('Meta did not return a message id.')
  return id
}

/** Free-form text. Only works inside the 24 h window after the contact wrote to us. */
export function sendText(cred: MetaCredentials, to: string, text: string): Promise<string> {
  return send(cred, { to, type: 'text', text: { body: text, preview_url: false } })
}

/**
 * Approved template (needed to start a conversation: flyers, reminders).
 * `headerImageUrl` fills an IMAGE header (the flyer). Body variables can't be empty or have new lines.
 */
export function sendTemplate(
  cred: MetaCredentials,
  input: { to: string; template: string; language: string; bodyParams?: readonly string[]; headerImageUrl?: string | null },
): Promise<string> {
  const components: unknown[] = []
  if (input.headerImageUrl) {
    components.push({ type: 'header', parameters: [{ type: 'image', image: { link: input.headerImageUrl } }] })
  }
  if (input.bodyParams && input.bodyParams.length > 0) {
    components.push({
      type: 'body',
      parameters: input.bodyParams.map((text) => ({
        type: 'text',
        text: (text.replace(/\s+/g, ' ').trim() || '-').slice(0, 1000),
      })),
    })
  }
  return send(cred, {
    to: input.to,
    type: 'template',
    template: { name: input.template, language: { code: input.language }, components },
  })
}

/** Checks the X-Hub-Signature-256 header ("sha256=<hex>") with the App Secret, in constant time. */
export async function validSignature(rawBody: string, header: string | null, appSecret: string): Promise<boolean> {
  if (!header?.startsWith('sha256=') || !appSecret) return false
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(appSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)))
  const expected = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
  return safeEqual(header.slice('sha256='.length).toLowerCase(), expected)
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}
