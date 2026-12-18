import type { BotConfig } from '../bot/types'

/**
 * Neutral starting point for any business. Copy it into a new file for a client
 * (see dental.ts), change texts, options and hours, and register it in index.ts.
 */
export const generic: BotConfig = {
  businessName: 'Mi Negocio',
  root: 'menu',
  greeting: '¡Hola{name}! 👋 Soy el asistente de *Mi Negocio*.',
  invalidOption: 'No entendí esa opción. Respondé solo con el número.',
  onlyText: 'Por ahora solo entiendo texto. Escribí *0* para ver el menú.',
  sessionMinutes: 30,
  resetWords: ['0', 'menu', 'hola', 'inicio', 'buenas', 'buen dia', 'buenas tardes', 'buenas noches'],
  optOutWords: ['baja', 'stop', 'salir', 'no quiero recibir', 'detener promociones', 'stop promotions'],
  optedOut: 'Listo, no vas a recibir más promociones. Si querés volver a recibirlas escribí *ALTA*.',
  optInWords: ['alta', 'quiero recibir promociones'],
  optedIn: '¡Gracias! Vas a recibir nuestras promociones por acá. Para dejar de recibirlas escribí *BAJA*.',
  nodes: {
    menu: {
      type: 'menu',
      text: '¿En qué te puedo ayudar? Respondé con el número:',
      options: [
        { key: '1', label: 'Reservar un turno', goto: 'booking' },
        { key: '2', label: 'Productos y precios', goto: 'prices' },
        { key: '3', label: 'Ubicación y horarios', goto: 'location' },
        { key: '4', label: 'Mis turnos / cancelar', goto: 'my_appointments' },
        { key: '5', label: 'Hablar con una persona', goto: 'human' },
      ],
    },
    prices: { type: 'info', text: 'COMPLETAR: lista de precios o link al catálogo.' },
    location: { type: 'info', text: '📍 COMPLETAR dirección\n🕘 COMPLETAR horarios' },
    my_appointments: { type: 'my_appointments' },
    human: { type: 'handoff', text: 'Listo, una persona del equipo te responde por acá en breve.', hours: 12 },
    booking: { type: 'booking' },
  },
  booking: {
    slotMinutes: 30,
    hours: {
      1: [['08:00', '12:00'], ['14:00', '18:00']],
      2: [['08:00', '12:00'], ['14:00', '18:00']],
      3: [['08:00', '12:00'], ['14:00', '18:00']],
      4: [['08:00', '12:00'], ['14:00', '18:00']],
      5: [['08:00', '12:00'], ['14:00', '18:00']],
    },
    closedDates: [],
    daysAhead: 14,
    maxDaysShown: 6,
    minNoticeMinutes: 120,
  },
  texts: {
    backToMenu: 'Escribí *0* para volver al menú.',
    pickDay: '¿Qué día te queda bien?',
    noDays: 'No hay turnos libres en los próximos días. Escribí *5* desde el menú para hablar con una persona.',
    pickTime: 'Horarios libres el {day}:',
    askName: '¿A nombre de quién es el turno? (nombre y apellido)',
    confirm: 'Confirmá tu turno:\n📅 {day} a las {time}\n👤 {name}\n\n1. Confirmar\n2. Cambiar',
    booked: '✅ Turno confirmado: {day} a las {time}. Si no podés venir, escribí *0* y elegí "Mis turnos / cancelar".',
    slotTaken: 'Uy, ese horario se acaba de ocupar. Elegí otro:',
    bookingCancelled: 'Turno no reservado.',
    noAppointments: 'No tenés turnos próximos.',
    myAppointments: 'Tus próximos turnos. Respondé con el número para cancelarlo:',
    appointmentCancelled: 'Listo, cancelamos tu turno del {day} a las {time}.',
  },
}
