import type { BotConfig } from '../bot/types'
import { generic } from './generic'
import { dental } from './dental'

/** Register each client's vertical here; the VERTICAL var in wrangler.jsonc picks one. */
export const verticals: Record<string, BotConfig> = { generic, dental }

export function getVertical(name: string | undefined): BotConfig {
  return verticals[name ?? ''] ?? generic
}
