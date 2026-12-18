/**
 * Normalizes a phone typed any way into digits with country code (no '+'), the format the
 * WhatsApp API uses. Paraguay as written locally: "0981123456", "981123456", "+595981123456",
 * "595 981 123-456" -> 595981123456. Abroad: "+55 11 91234-5678", "0054 9 11...".
 * null = empty or not usable.
 */
export function normalizeWhatsAppPhone(raw: string | null | undefined): string | null {
  if (!raw) return null
  const trimmed = raw.trim()
  const digits = trimmed.replace(/\D/g, '')
  if (!digits) return null

  if (trimmed.startsWith('+') || digits.startsWith('00')) {
    const intl = trimmed.startsWith('+') ? digits : digits.slice(2)
    if (intl.startsWith('595')) return paraguayan(intl.slice(3))
    return intl.length >= 8 && intl.length <= 15 ? intl : null
  }
  if (digits.startsWith('595')) return paraguayan(digits.slice(3))
  if (digits.startsWith('0')) return paraguayan(digits.slice(1))
  if (digits.length <= 9) return paraguayan(digits)
  return digits.length <= 15 ? digits : null
}

function paraguayan(national: string): string | null {
  return national.length >= 8 && national.length <= 9 ? `595${national}` : null
}
