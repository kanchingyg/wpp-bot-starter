/** Lowercase, no accents or punctuation, single spaces. */
export function normalizeText(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

/**
 * Auto-replies from other businesses ("Gracias por comunicarte...", "Estamos fuera de horario").
 * The bot ignores them so two bots don't talk forever.
 */
const AUTOMATIC = [
  /\bagradece (seu|su|tu|el|o) (contato|contacto|mensaje|mensagem)\b/,
  /\b(gracias|obrigad[oa]) (por|pelo|pela) (comunicarte|comunicarse|contactarnos|escribirnos|su contacto|tu contacto|seu contato|o contato|contato|contacto|tu mensaje|su mensaje|sua mensagem|a mensagem|escrever)\b/,
  /\bcomo podemos ajudar\b/,
  /\ben (que|como) (te|le|lo|la)? ?(podemos|puedo) ayudar/,
  /\b(mensaje|respuesta|mensagem|resposta) automatica\b/,
  /\bfuera de(l)? horario\b/,
  /\bnuestro horario de atencion\b/,
  /\ben breve (te|le|nos) (responderemos|contactaremos|atenderemos|comunicaremos)\b/,
  /\bthank you for (contacting|your message)\b/,
]

export function isAutoReply(text: string): boolean {
  const t = normalizeText(text)
  return AUTOMATIC.some((re) => re.test(t))
}

export function firstName(name: string | null | undefined): string {
  return (name ?? '').trim().split(/\s+/)[0] ?? ''
}
