import { describe, expect, it } from 'vitest'
import { respond, type Session } from '../src/bot/engine'
import { dental as bot } from '../src/verticals/dental'
import { generic } from '../src/verticals/generic'
import { FakeStore } from './fake-store'

// Monday 21 Dec 2026, 09:00 in Paraguay (UTC-3) = 12:00 UTC.
const NOW = new Date('2026-12-21T12:00:00.000Z')

function chat(store = new FakeStore()) {
  let session: Session | null = null
  let now = NOW
  return {
    store,
    advance(minutes: number) {
      now = new Date(now.getTime() + minutes * 60_000)
    },
    async say(text: string) {
      const out = await respond(bot, store, {
        phone: '595981000000',
        profileName: 'Ana Benítez',
        text,
        now,
        offsetMinutes: -180,
        session,
        handoffUntil: store.handoff['595981000000'] ?? null,
      })
      session = out.session
      return out.replies.join('\n---\n')
    },
  }
}

describe('menu', () => {
  it('greets a new chat with the main menu', async () => {
    const c = chat()
    const r = await c.say('hola')
    expect(r).toContain('¡Hola Ana!')
    expect(r).toContain('1. Pedir un turno')
  })

  it('goes into a submenu and back', async () => {
    const c = chat()
    await c.say('buenas')
    expect(await c.say('2')).toContain('1. Limpieza')
    expect(await c.say('1')).toContain('Limpieza dental')
    expect(await c.say('0')).toContain('1. Pedir un turno')
  })

  it('answers an invalid option with the same menu', async () => {
    const c = chat()
    await c.say('hola')
    const r = await c.say('7')
    expect(r).toContain('No entendí')
    expect(r).toContain('1. Pedir un turno')
  })

  it('accepts a direct number on a fresh chat', async () => {
    const c = chat()
    expect(await c.say('3')).toContain('Dirección')
  })

  it('stays quiet after handoff until the contact writes "menu"', async () => {
    const c = chat()
    await c.say('hola')
    expect(await c.say('5')).toContain('una persona')
    expect(await c.say('tengo una consulta')).toBe('')
    expect(await c.say('menu')).toContain('1. Pedir un turno')
  })

  it('handles opt-out and opt-in words, including Meta’s button text', async () => {
    const c = chat()
    expect(await c.say('BAJA')).toContain('no vas a recibir')
    expect(c.store.optIn['595981000000']).toBe(false)
    expect(await c.say('Alta')).toContain('Gracias')
    expect(c.store.optIn['595981000000']).toBe(true)
    await c.say('Stop promotions')
    expect(c.store.optIn['595981000000']).toBe(false)
  })

  it('restarts after the session expires', async () => {
    const c = chat()
    await c.say('hola')
    await c.say('2')
    c.advance(31)
    expect(await c.say('hola de nuevo')).toContain('¡Hola Ana!')
  })
})

describe('booking', () => {
  it('books a slot end to end and blocks it for others', async () => {
    const c = chat()
    await c.say('hola')
    expect(await c.say('1')).toContain('2. Limpieza')
    const days = await c.say('2')
    expect(days).toContain('1. Lun 21/12')
    const times = await c.say('1')
    // 09:00 now + 2 h notice: first slot 11:00.
    expect(times).toContain('1. 11:00')
    expect(await c.say('1')).toContain('A nombre de quién')
    expect(await c.say('Ana Benítez')).toContain('🦷 limpieza\n📅 Lun 21/12 a las 11:00')
    expect(await c.say('1')).toContain('✅ Turno de limpieza confirmado')
    expect(c.store.appointments[0]?.startsAt).toBe('2026-12-21T14:00:00.000Z')
    expect(c.store.appointments[0]?.service).toBe('limpieza')

    const other = chat(c.store)
    await other.say('hola')
    await other.say('1')
    await other.say('1')
    expect(await other.say('1')).not.toContain('11:00')
  })

  it('tells the contact when the slot was taken meanwhile', async () => {
    const store = new FakeStore()
    const c = chat(store)
    await c.say('1')
    await c.say('2')
    await c.say('1')
    await c.say('1')
    await c.say('Ana')
    await store.book('595900000000', 'Otro', '2026-12-21T14:00:00.000Z')
    const r = await c.say('1')
    expect(r).toContain('se acaba de ocupar')
    expect(r).not.toContain('1. 11:00')
  })

  it('lists and cancels an appointment', async () => {
    const c = chat()
    await c.say('1')
    await c.say('2')
    await c.say('1')
    await c.say('1')
    await c.say('Ana')
    await c.say('1')
    expect(await c.say('4')).toContain('1. Lun 21/12 11:00')
    expect(await c.say('1')).toContain('cancelamos tu turno')
    expect(c.store.appointments[0]?.status).toBe('cancelled')
  })
})

describe('generic vertical', () => {
  it('books straight from the main menu, with no service', async () => {
    const store = new FakeStore()
    const say = (text: string, session: Session | null) =>
      respond(generic, store, { phone: '595981000001', profileName: null, text, now: NOW, offsetMinutes: -180, session, handoffUntil: null })
    let out = await say('hola', null)
    expect(out.replies[0]).toContain('Mi Negocio')
    for (const t of ['1', '1', '1', 'Juan Pérez', '1']) out = await say(t, out.session)
    expect(out.replies[0]).toContain('✅ Turno confirmado')
    expect(store.appointments[0]?.service).toBeNull()
  })
})
