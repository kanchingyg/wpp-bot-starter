export type MenuOption = { key: string; label: string; goto: string }

export type BotNode =
  /** Numbered list of options; the contact answers with the number. */
  | { type: 'menu'; text: string; options: MenuOption[] }
  /** A fixed answer (prices, address, hours). Afterwards the contact is back at the main menu. */
  | { type: 'info'; text: string }
  /** Hands the chat to a person: the bot stays quiet for `hours` or until the contact writes "menu". */
  | { type: 'handoff'; text: string; hours?: number }
  /** Appointment booking flow (day -> time -> name -> confirm). `service` is saved with the appointment. */
  | { type: 'booking'; service?: string }
  /** Lists the contact's upcoming appointments and lets them cancel one. */
  | { type: 'my_appointments' }

export type BookingConfig = {
  slotMinutes: number
  /** Opening hours per weekday (0 = Sunday ... 6 = Saturday), local time. */
  hours: Partial<Record<0 | 1 | 2 | 3 | 4 | 5 | 6, Array<[string, string]>>>
  /** Dates the clinic is closed, local "YYYY-MM-DD". */
  closedDates: string[]
  /** How many days ahead can be booked. */
  daysAhead: number
  /** How many days to offer in the list. */
  maxDaysShown: number
  /** No bookings closer than this to now. */
  minNoticeMinutes: number
}

/** A message sent later from the cron through the broadcast queue (same opt-in and rate limits). */
export type FollowUpTemplate = {
  /** Approved template name in WhatsApp Manager. */
  template: string
  language?: string
  /** Body variables in order. {name} = contact's first name. */
  bodyParams?: string[]
  headerImageUrl?: string
}

export type FollowUps = {
  /** After staff marks an appointment as `no_show`, wait this long and invite the patient to book again. */
  noShow?: FollowUpTemplate & { afterHours: number }
  /** After staff marks an appointment `done`, schedule a recall per service ("time for your cleaning"). */
  recalls?: Record<string, FollowUpTemplate & { afterDays: number }>
}

export type BotConfig = {
  businessName: string
  root: string
  nodes: Record<string, BotNode>
  /** First message of a new chat. {name} = contact's first name (may be empty). */
  greeting: string
  /** When the answer is not one of the options. */
  invalidOption: string
  /** Sent for images, audios, stickers... */
  onlyText: string
  /** Idle minutes after which the chat starts again at the main menu. */
  sessionMinutes: number
  /** Words that go back to the main menu (and wake the bot after a handoff). */
  resetWords: string[]
  /** Unsubscribe from promotions. Includes the text of Meta's "Stop promotions" button. */
  optOutWords: string[]
  optedOut: string
  /** Subscribe to promotions (explicit opt-in by WhatsApp). */
  optInWords: string[]
  optedIn: string
  booking: BookingConfig
  followUps?: FollowUps
  texts: {
    backToMenu: string
    pickDay: string
    noDays: string
    pickTime: string
    askName: string
    confirm: string
    booked: string
    slotTaken: string
    bookingCancelled: string
    noAppointments: string
    myAppointments: string
    appointmentCancelled: string
  }
}
