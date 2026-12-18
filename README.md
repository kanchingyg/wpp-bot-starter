# WhatsApp bot starter

Bare-bones kit for WhatsApp "bots" on the official **WhatsApp Cloud API** (Meta), running on **Cloudflare Workers + D1**. One Worker per client.

What it does:

- **Flyer broadcasts**: send an approved marketing template (image header = the flyer) to every opted-in contact, or to a tag. Queued in D1 and sent by a cron every minute, with a per-minute and a per-24 h brake.
- **Reply menu**: numbered decision tree ("1. Pedir un turno, 2. Servicios…"), defined in one config file.
- **Booking**: day → time → name → confirm, with opening hours, closed dates and no double booking. Patients can list and cancel their appointments.
- **Hand-off to a person**: option 5 makes the bot go quiet for that chat; "menu" wakes it again.
- **Opt-out**: "BAJA", "STOP" or Meta's *Stop promotions* button unsubscribe the contact and drop their pending flyers. "ALTA" subscribes.
- **Reminders** (optional): one reminder in the 24 h before each appointment.
- **Verticals**: the core is generic; each business type is one config file in `src/verticals/` (`generic`, `dental`), picked with the `VERTICAL` var.
- **Follow-ups** (per vertical): no-show "want to rebook?" and recalls ("6 months since your cleaning"), sent through the same opt-in queue and limits as flyers.

No secrets in this repo. No admin panel yet: a small JSON API (below) that a panel can sit on later.

## Files

| Path | What |
|---|---|
| `src/verticals/generic.ts` | Neutral config: menu texts, options, hours. Copy it for a new client |
| `src/verticals/dental.ts` | Dental clinic: treatments menu, booking by treatment, no-show and recall follow-ups |
| `src/verticals/index.ts` | Registry; `VERTICAL` var picks one |
| `src/followups.ts` | Queues no-show and recall messages; staff marks appointment outcomes |
| `src/bot/engine.ts` | Menu + booking logic (pure, tested) |
| `src/bot/slots.ts` | Free slots from opening hours |
| `src/webhook.ts` | Meta webhook: verify, signature check, statuses, replies |
| `src/broadcast.ts` | Broadcast queue (outbox) and cron sender |
| `src/reminders.ts` | Appointment reminders |
| `src/admin.ts` | Admin API |
| `src/meta.ts` | Cloud API client |
| `migrations/` | D1 schema |

## Setup for a new client

**Meta side** (with the client's own Facebook account; they own the business):

1. Business portfolio in Meta Business Suite with the clinic's legal name, then **business verification** (RUC certificate or similar, address, website or email on the business domain). Unverified portfolios can reach 250 people per 24 h.
2. Meta developer app (type Business) → add **WhatsApp** → link the business portfolio.
3. Add the phone number (must not be active on the WhatsApp app, unless you use Coexistence via a provider) and get its **Phone number ID**. Register it with a 6-digit PIN.
4. **Permanent token**: Business settings → System users → add admin system user → generate token with `whatsapp_business_messaging` and `whatsapp_business_management`.
5. **Payment method** in WhatsApp Manager (marketing templates are paid).
6. Create the templates in WhatsApp Manager:
   - `promo_flyer` (category **Marketing**, language `es`): header **Image**, body e.g. `¡Hola {{1}}! Este mes tenemos ... Pedí tu turno respondiendo este mensaje.` Add the **Marketing opt-out** button ("Detener promociones").
   - `recordatorio_turno` (category **Utility**): `Hola {{1}}, te recordamos tu turno el {{2}} a las {{3}}. Respondé 0 si necesitás cambiarlo.`
   - Dental follow-ups (category **Marketing**, body `{{1}}` = first name): `turno_perdido`, `control_limpieza`, `control_anual`, `control_ortodoncia`. Example texts are in `src/verticals/dental.ts`.
7. Webhook: callback `https://<worker>/webhook`, verify token = `WHATSAPP_VERIFY_TOKEN`, subscribe the **messages** field.

**Cloudflare side**:

```bash
npm install
npx wrangler d1 create whatsapp-bot          # paste the id into wrangler.jsonc
npm run db:migrate:remote
npx wrangler secret put WHATSAPP_TOKEN
npx wrangler secret put WHATSAPP_PHONE_NUMBER_ID
npx wrangler secret put WHATSAPP_APP_SECRET    # Meta app → App settings → Basic
npx wrangler secret put WHATSAPP_VERIFY_TOKEN  # any long random string
npx wrangler secret put ADMIN_TOKEN            # 24+ random characters
npm run deploy
```

Vars in `wrangler.jsonc`: `VERTICAL` (generic or dental), `GRAPH_VERSION` (v26.0), `SEND_PER_MINUTE` (60), `DAILY_LIMIT` (250, raise after verification), `UTC_OFFSET_MINUTES` (-180 for Paraguay), `REMINDER_TEMPLATE` (empty = no reminders).

Local: copy `.dev.vars.example` to `.dev.vars`, `npm run db:migrate:local`, `npx wrangler dev --test-scheduled`.

## Admin API

All calls need `Authorization: Bearer $ADMIN_TOKEN`.

```bash
# Import contacts. A contact without opt_in_source is saved but never gets flyers.
curl -X POST $URL/admin/contacts -H "Authorization: Bearer $T" -H 'content-type: text/csv' \
  --data-binary @pacientes.csv        # columns: phone;name;tags;opt_in_source

curl $URL/admin/contacts/count -H "Authorization: Bearer $T"

# How many would get it (no send)
curl -X POST $URL/admin/broadcasts -H "Authorization: Bearer $T" -H 'content-type: application/json' \
  -d '{"name":"Promo enero","template":"promo_flyer","headerImageUrl":"https://.../flyer.jpg","bodyParams":["{name}"],"dryRun":true}'

# Queue it for real (remove dryRun). Optional "tag":"ortodoncia".
curl $URL/admin/broadcasts/1 -H "Authorization: Bearer $T"          # progress by status
curl -X POST $URL/admin/broadcasts/1/cancel -H "Authorization: Bearer $T"
curl "$URL/admin/appointments?from=2027-01-01T00:00:00Z" -H "Authorization: Bearer $T"

# After the visit: done (schedules the recall for that treatment) or no_show (rebook invite after a few hours)
curl -X POST $URL/admin/appointments/12 -H "Authorization: Bearer $T" -d '{"status":"done"}'
```

The flyer image must be a public https URL (an R2 public bucket works).

## Rules that keep the number healthy

- Only message people who **agreed** to get WhatsApp promos from the clinic, and keep where that consent came from (`opt_in_source`).
- Honour opt-outs at once (built in).
- Meta caps marketing messages per person across all businesses (error **131049**): the kit marks those as `capped` and doesn't retry. Wait 24 h before trying that person again.
- Bad quality (blocks, reports) lowers the messaging limit for the whole portfolio. Start with the most engaged patients.

## Costs (Paraguay = "Rest of Latin America", USD, Meta rate card)

- Marketing template delivered: about **US$0.074**.
- Utility template (reminder) delivered: about **US$0.0113**; **free** inside the 24 h window after the patient wrote.
- Replies to patients inside the 24 h window (menu, booking): **free**.
- Cloudflare: free plan is enough for a clinic (Workers + D1 + cron).

## Tests

```bash
npm test         # menu, booking, slots, CSV, phone format, signature
npm run typecheck
```

## Adding a vertical

1. Copy `src/verticals/generic.ts` to `src/verticals/<name>.ts` and edit texts, options, hours.
2. For booking by service, point menu options at `{ type: 'booking', service: '<name>' }` nodes.
3. Optional `followUps`: `noShow` and `recalls` per service, each with an approved template.
4. Register it in `src/verticals/index.ts` and set `VERTICAL`.

## License

[PolyForm Noncommercial 1.0.0](LICENSE.md): free to read, run and change for noncommercial use. Commercial use (selling it, or running it for paying clients) needs a separate license from the author.

## Next steps (not built)

- Admin panel (upload flyer to R2, pick tag, see stats, mark appointments done or no-show).
- Google Calendar sync if the clinic keeps its agenda there.
- Several chairs/dentists: add a `chair` column and make the unique index `(chair, starts_at)`.
