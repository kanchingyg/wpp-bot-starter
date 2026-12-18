import type { BotConfig } from '../bot/types'
import { generic } from './generic'

/**
 * Dental clinic. Prices are placeholders: fill them in with the clinic.
 * Booking asks the treatment first, so recalls know what was done.
 * Templates named in followUps must exist and be approved in WhatsApp Manager (see README).
 */
export const dental: BotConfig = {
  ...generic,
  businessName: 'Clínica Dental',
  greeting: '¡Hola{name}! 👋 Soy el asistente de *Clínica Dental*.',
  nodes: {
    menu: {
      type: 'menu',
      text: '¿En qué te puedo ayudar? Respondé con el número:',
      options: [
        { key: '1', label: 'Pedir un turno', goto: 'book_pick' },
        { key: '2', label: 'Tratamientos y precios', goto: 'services' },
        { key: '3', label: 'Ubicación y horarios', goto: 'location' },
        { key: '4', label: 'Mis turnos / cancelar', goto: 'my_appointments' },
        { key: '5', label: 'Hablar con una persona', goto: 'human' },
      ],
    },
    book_pick: {
      type: 'menu',
      text: '¿Para qué es el turno?',
      options: [
        { key: '1', label: 'Consulta / control', goto: 'book_checkup' },
        { key: '2', label: 'Limpieza', goto: 'book_cleaning' },
        { key: '3', label: 'Ortodoncia (control de brackets)', goto: 'book_ortho' },
        { key: '4', label: 'Blanqueamiento', goto: 'book_whitening' },
        { key: '5', label: 'Dolor o urgencia', goto: 'svc_urgent' },
      ],
    },
    book_checkup: { type: 'booking', service: 'consulta' },
    book_cleaning: { type: 'booking', service: 'limpieza' },
    book_ortho: { type: 'booking', service: 'ortodoncia' },
    book_whitening: { type: 'booking', service: 'blanqueamiento' },
    services: {
      type: 'menu',
      text: '¿Qué tratamiento te interesa?',
      options: [
        { key: '1', label: 'Limpieza', goto: 'svc_cleaning' },
        { key: '2', label: 'Ortodoncia', goto: 'svc_ortho' },
        { key: '3', label: 'Blanqueamiento', goto: 'svc_whitening' },
        { key: '4', label: 'Implantes', goto: 'svc_implants' },
        { key: '5', label: 'Urgencias', goto: 'svc_urgent' },
      ],
    },
    svc_cleaning: { type: 'info', text: '*Limpieza dental*: desde Gs. XXX.XXX. Dura unos 40 minutos. Recomendamos una cada 6 meses.' },
    svc_ortho: { type: 'info', text: '*Ortodoncia*: primera consulta Gs. XXX.XXX. Te armamos el plan en la visita.' },
    svc_whitening: { type: 'info', text: '*Blanqueamiento*: desde Gs. XXX.XXX.' },
    svc_implants: { type: 'info', text: '*Implantes*: precio según evaluación. La consulta es Gs. XXX.XXX.' },
    svc_urgent: { type: 'handoff', text: 'Te pasamos con el equipo ahora mismo para tu urgencia. 🦷', hours: 12 },
    location: {
      type: 'info',
      text: '📍 Dirección: COMPLETAR\n🕘 Lunes a viernes 8:00–12:00 y 14:00–18:00, sábados 8:00–12:00\n🗺️ Mapa: COMPLETAR',
    },
    my_appointments: { type: 'my_appointments' },
    human: { type: 'handoff', text: 'Listo, una persona del equipo te responde por acá en breve.', hours: 12 },
  },
  booking: {
    ...generic.booking,
    hours: { ...generic.booking.hours, 6: [['08:00', '12:00']] },
    closedDates: ['2026-12-25', '2027-01-01'],
  },
  followUps: {
    // Marketing template: "Hola {{1}}, te esperábamos en tu turno. ¿Querés reprogramarlo? Respondé este mensaje."
    noShow: { template: 'turno_perdido', afterHours: 3, bodyParams: ['{name}'] },
    recalls: {
      // Marketing template: "Hola {{1}}, ya pasaron 6 meses de tu última limpieza. Respondé 1 para pedir turno."
      limpieza: { template: 'control_limpieza', afterDays: 180, bodyParams: ['{name}'] },
      consulta: { template: 'control_anual', afterDays: 365, bodyParams: ['{name}'] },
      ortodoncia: { template: 'control_ortodoncia', afterDays: 30, bodyParams: ['{name}'] },
    },
  },
  texts: {
    ...generic.texts,
    confirm: 'Confirmá tu turno:\n🦷 {service}\n📅 {day} a las {time}\n👤 {name}\n\n1. Confirmar\n2. Cambiar',
    booked: '✅ Turno de {service} confirmado: {day} a las {time}. Te esperamos. Si no podés venir, escribí *0* y elegí "Mis turnos / cancelar".',
  },
}
