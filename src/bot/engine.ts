import type { BotConfig, BotNode } from './types'
import { availableDays, bookingWindow } from './slots'
import { normalizeText, firstName } from '../lib/text'
import { dayLabel, timeLabel } from '../lib/time'

export type Session = { node: string; data: Record<string, unknown>; updatedAt: string }

/** What the bot needs from the database. The Worker uses D1; tests use an in-memory fake. */
export interface BotStore {
  bookedStarts(fromIso: string, toIso: string): Promise<string[]>
  /** false = the slot was taken meanwhile. */
  book(phone: string, patientName: string, startsAtIso: string, service: string | null): Promise<boolean>
  upcoming(phone: string, fromIso: string): Promise<Array<{ id: number; startsAt: string }>>
  cancel(id: number, phone: string): Promise<boolean>
  setHandoff(phone: string, untilIso: string | null): Promise<void>
  setOptIn(phone: string, optedIn: boolean): Promise<void>
}

export type Incoming = {
  phone: string
  /** WhatsApp profile name, if any. */
  profileName: string | null
  text: string
  now: Date
  offsetMinutes: number
  session: Session | null
  handoffUntil: string | null
}

export type Outcome = { replies: string[]; session: Session | null }

const fill = (template: string, values: Record<string, string>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => values[k] ?? '')

export function renderMenu(cfg: BotConfig, nodeId: string): string {
  const node = cfg.nodes[nodeId]
  if (!node || node.type !== 'menu') return ''
  const lines = [node.text, '', ...node.options.map((o) => `${o.key}. ${o.label}`)]
  if (nodeId !== cfg.root) lines.push('0. Menú principal')
  return lines.join('\n')
}

function numbered(items: string[]): string {
  return items.map((label, i) => `${i + 1}. ${label}`).join('\n')
}

function pick<T>(list: readonly T[], answer: string): T | undefined {
  if (!/^\d{1,3}$/.test(answer)) return undefined
  return list[Number(answer) - 1]
}

/** Handles one text from a contact. Pure apart from the store calls. */
export async function respond(cfg: BotConfig, store: BotStore, input: Incoming): Promise<Outcome> {
  const norm = normalizeText(input.text)
  const nowIso = input.now.toISOString()
  const at = (node: string, data: Record<string, unknown> = {}): Session => ({ node, data, updatedAt: nowIso })
  const root = () => at(cfg.root)

  if (cfg.optOutWords.includes(norm)) {
    await store.setOptIn(input.phone, false)
    return { replies: [cfg.optedOut], session: input.session }
  }
  if (cfg.optInWords.includes(norm)) {
    await store.setOptIn(input.phone, true)
    return { replies: [cfg.optedIn], session: input.session }
  }

  const reset = cfg.resetWords.includes(norm)
  if (input.handoffUntil && Date.parse(input.handoffUntil) > input.now.getTime()) {
    if (!reset) return { replies: [], session: input.session } // a person is answering
    await store.setHandoff(input.phone, null)
  }

  const expired =
    !input.session || input.now.getTime() - Date.parse(input.session.updatedAt) > cfg.sessionMinutes * 60_000
  const name = firstName(input.profileName)
  const greeting = fill(cfg.greeting, { name: name ? ` ${name}` : '' })

  if (reset || expired) {
    const rootNode = cfg.nodes[cfg.root]
    const directPick = !reset && rootNode?.type === 'menu' && rootNode.options.some((o) => o.key === norm)
    if (!directPick) {
      return { replies: [[expired ? greeting : '', renderMenu(cfg, cfg.root)].filter(Boolean).join('\n\n')], session: root() }
    }
    input = { ...input, session: root() }
  }

  const session = input.session ?? root()
  const node = cfg.nodes[session.node]
  if (!node) return { replies: [renderMenu(cfg, cfg.root)], session: root() }

  switch (node.type) {
    case 'menu': {
      const option = node.options.find((o) => o.key === norm)
      if (!option) return { replies: [`${cfg.invalidOption}\n\n${renderMenu(cfg, session.node)}`], session: at(session.node) }
      return enter(cfg, store, input, option.goto)
    }
    case 'booking':
      return bookingStep(cfg, store, input, session)
    case 'my_appointments':
      return myAppointmentsStep(cfg, store, input, session)
    default:
      // info / handoff nodes are never "current": treat the text as a main-menu answer.
      return respond(cfg, store, { ...input, session: root(), text: input.text })
  }
}

async function enter(cfg: BotConfig, store: BotStore, input: Incoming, nodeId: string): Promise<Outcome> {
  const node: BotNode | undefined = cfg.nodes[nodeId]
  const nowIso = input.now.toISOString()
  const root: Session = { node: cfg.root, data: {}, updatedAt: nowIso }
  if (!node) return { replies: [renderMenu(cfg, cfg.root)], session: root }
  switch (node.type) {
    case 'menu':
      return { replies: [renderMenu(cfg, nodeId)], session: { node: nodeId, data: {}, updatedAt: nowIso } }
    case 'info':
      return { replies: [`${node.text}\n\n${cfg.texts.backToMenu}`], session: root }
    case 'handoff': {
      const until = new Date(input.now.getTime() + (node.hours ?? 12) * 3_600_000).toISOString()
      await store.setHandoff(input.phone, until)
      return { replies: [node.text], session: root }
    }
    case 'booking':
      return showDays(cfg, store, input, nodeId)
    case 'my_appointments':
      return showMyAppointments(cfg, store, input, nodeId)
  }
}

function serviceOf(cfg: BotConfig, nodeId: string): string | null {
  const node = cfg.nodes[nodeId]
  return node?.type === 'booking' ? (node.service ?? null) : null
}

// ---------- Booking: day -> time -> name -> confirm ----------

async function freeDays(cfg: BotConfig, store: BotStore, input: Incoming) {
  const { fromIso, toIso } = bookingWindow(cfg.booking, input.now)
  const booked = new Set(await store.bookedStarts(fromIso, toIso))
  return availableDays(cfg.booking, input.now, input.offsetMinutes, booked)
}

async function showDays(cfg: BotConfig, store: BotStore, input: Incoming, nodeId: string, prefix = ''): Promise<Outcome> {
  const nowIso = input.now.toISOString()
  const days = await freeDays(cfg, store, input)
  if (days.length === 0) {
    return { replies: [`${cfg.texts.noDays}\n\n${cfg.texts.backToMenu}`], session: { node: cfg.root, data: {}, updatedAt: nowIso } }
  }
  const text = [prefix, cfg.texts.pickDay, '', numbered(days.map((d) => d.label)), '0. Menú principal']
    .filter((l, i) => i > 0 || l)
    .join('\n')
  return { replies: [text], session: { node: nodeId, data: { step: 'day', days: days.map((d) => d.key) }, updatedAt: nowIso } }
}

async function showTimes(cfg: BotConfig, store: BotStore, input: Incoming, nodeId: string, dayKey: string, prefix = ''): Promise<Outcome> {
  const day = (await freeDays(cfg, store, input)).find((d) => d.key === dayKey)
  if (!day) return showDays(cfg, store, input, nodeId, cfg.texts.slotTaken)
  const text = [prefix, fill(cfg.texts.pickTime, { day: day.label }), '', numbered(day.slots.map((s) => s.label)), '0. Menú principal']
    .filter((l, i) => i > 0 || l)
    .join('\n')
  return {
    replies: [text],
    session: { node: nodeId, data: { step: 'time', day: dayKey, slots: day.slots.map((s) => s.iso) }, updatedAt: input.now.toISOString() },
  }
}

async function bookingStep(cfg: BotConfig, store: BotStore, input: Incoming, session: Session): Promise<Outcome> {
  const data = session.data as {
    step?: string
    days?: string[]
    day?: string
    slots?: string[]
    start?: string
    name?: string
  }
  const answer = normalizeText(input.text)
  const keep = (extra: Record<string, unknown> = {}): Session => ({
    node: session.node,
    data: { ...data, ...extra },
    updatedAt: input.now.toISOString(),
  })
  const label = (iso: string) => ({
    day: dayLabel(new Date(iso), input.offsetMinutes),
    time: timeLabel(new Date(iso), input.offsetMinutes),
  })

  switch (data.step) {
    case 'day': {
      const day = pick(data.days ?? [], answer)
      if (!day) return { replies: [cfg.invalidOption], session: keep() }
      return showTimes(cfg, store, input, session.node, day)
    }
    case 'time': {
      const start = pick(data.slots ?? [], answer)
      if (!start) return { replies: [cfg.invalidOption], session: keep() }
      return { replies: [cfg.texts.askName], session: keep({ step: 'name', start }) }
    }
    case 'name': {
      const name = input.text.replace(/\s+/g, ' ').trim().slice(0, 80)
      if (name.length < 3 || /^\d+$/.test(name)) return { replies: [cfg.texts.askName], session: keep() }
      const l = label(data.start ?? '')
      const service = serviceOf(cfg, session.node) ?? ''
      return { replies: [fill(cfg.texts.confirm, { ...l, name, service })], session: keep({ step: 'confirm', name }) }
    }
    case 'confirm': {
      if (answer === '2') return showDays(cfg, store, input, session.node)
      if (answer !== '1' || !data.start) return { replies: [cfg.invalidOption], session: keep() }
      const ok = await store.book(input.phone, data.name ?? '', data.start, serviceOf(cfg, session.node))
      if (!ok) return showTimes(cfg, store, input, session.node, data.day ?? '', cfg.texts.slotTaken)
      return {
        replies: [fill(cfg.texts.booked, { ...label(data.start), service: serviceOf(cfg, session.node) ?? '' })],
        session: { node: cfg.root, data: {}, updatedAt: input.now.toISOString() },
      }
    }
    default:
      return showDays(cfg, store, input, session.node)
  }
}

// ---------- My appointments / cancel ----------

async function showMyAppointments(cfg: BotConfig, store: BotStore, input: Incoming, nodeId: string): Promise<Outcome> {
  const nowIso = input.now.toISOString()
  const list = await store.upcoming(input.phone, nowIso)
  if (list.length === 0) {
    return { replies: [`${cfg.texts.noAppointments}\n\n${cfg.texts.backToMenu}`], session: { node: cfg.root, data: {}, updatedAt: nowIso } }
  }
  const lines = list.map(
    (a) => `${dayLabel(new Date(a.startsAt), input.offsetMinutes)} ${timeLabel(new Date(a.startsAt), input.offsetMinutes)}`,
  )
  return {
    replies: [`${cfg.texts.myAppointments}\n\n${numbered(lines)}\n0. Menú principal`],
    session: { node: nodeId, data: { ids: list.map((a) => a.id), starts: list.map((a) => a.startsAt) }, updatedAt: nowIso },
  }
}

async function myAppointmentsStep(cfg: BotConfig, store: BotStore, input: Incoming, session: Session): Promise<Outcome> {
  const data = session.data as { ids?: number[]; starts?: string[] }
  if (!data.ids) return showMyAppointments(cfg, store, input, session.node)
  const answer = normalizeText(input.text)
  const index = /^\d{1,2}$/.test(answer) ? Number(answer) - 1 : -1
  const id = data.ids[index]
  const start = data.starts?.[index]
  if (id === undefined || !start) return { replies: [cfg.invalidOption], session: { ...session, updatedAt: input.now.toISOString() } }
  await store.cancel(id, input.phone)
  return {
    replies: [
      `${fill(cfg.texts.appointmentCancelled, {
        day: dayLabel(new Date(start), input.offsetMinutes),
        time: timeLabel(new Date(start), input.offsetMinutes),
      })}\n\n${cfg.texts.backToMenu}`,
    ],
    session: { node: cfg.root, data: {}, updatedAt: input.now.toISOString() },
  }
}
