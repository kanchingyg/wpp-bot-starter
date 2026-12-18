export interface Env {
  DB: D1Database
  // Secrets
  WHATSAPP_TOKEN: string
  WHATSAPP_PHONE_NUMBER_ID: string
  WHATSAPP_APP_SECRET: string
  WHATSAPP_VERIFY_TOKEN: string
  ADMIN_TOKEN: string
  // Vars (wrangler.jsonc)
  /** Which bot config to use: see src/verticals/index.ts. */
  VERTICAL?: string
  GRAPH_VERSION?: string
  SEND_PER_MINUTE?: string
  DAILY_LIMIT?: string
  UTC_OFFSET_MINUTES?: string
  REMINDER_TEMPLATE?: string
  REMINDER_TEMPLATE_LANGUAGE?: string
}

export function intVar(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? '', 10)
  return Number.isFinite(n) ? n : fallback
}
