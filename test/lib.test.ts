import { describe, expect, it } from 'vitest'
import { availableDays } from '../src/bot/slots'
import { dental as bot } from '../src/verticals/dental'
import { normalizeWhatsAppPhone } from '../src/lib/phone'
import { parseCsv } from '../src/lib/csv'
import { validSignature } from '../src/meta'
import { isAutoReply } from '../src/lib/text'

describe('slots', () => {
  it('skips Sundays, closed dates and the notice period', () => {
    // Wed 24 Dec 2026 17:30 local.
    const days = availableDays(bot.booking, new Date('2026-12-24T20:30:00.000Z'), -180, new Set())
    const labels = days.map((d) => d.label)
    expect(labels[0]).toBe('Sáb 26/12') // 24 too late, 25 closed
    expect(labels).not.toContain('Dom 27/12')
    expect(days[0]?.slots.at(-1)?.label).toBe('11:30')
  })
})

describe('phones', () => {
  it('normalizes Paraguayan numbers', () => {
    expect(normalizeWhatsAppPhone('0981 123-456')).toBe('595981123456')
    expect(normalizeWhatsAppPhone('+595 981 123456')).toBe('595981123456')
    expect(normalizeWhatsAppPhone('hola')).toBeNull()
  })
})

describe('csv', () => {
  it('parses semicolon exports with quotes', () => {
    const rows = parseCsv('Phone;Name;Tags;opt_in_source\n0981123456;"Benítez; Ana";ortodoncia;form\n')
    expect(rows).toEqual([{ phone: '0981123456', name: 'Benítez; Ana', tags: 'ortodoncia', opt_in_source: 'form' }])
  })
})

describe('signature', () => {
  it('accepts Meta’s HMAC and rejects anything else', async () => {
    const body = '{"a":1}'
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode('secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
    const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body)))
    const hex = [...mac].map((b) => b.toString(16).padStart(2, '0')).join('')
    expect(await validSignature(body, `sha256=${hex}`, 'secret')).toBe(true)
    expect(await validSignature(body, `sha256=${hex}`, 'other')).toBe(false)
    expect(await validSignature(body, null, 'secret')).toBe(false)
  })
})

describe('auto replies', () => {
  it('detects other bots', () => {
    expect(isAutoReply('Gracias por comunicarte con Farmacia X')).toBe(true)
    expect(isAutoReply('quiero un turno')).toBe(false)
  })
})
