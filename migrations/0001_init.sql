-- Contacts: who can receive broadcasts. opted_in must be 1 AND opted_out_at NULL to get marketing.
CREATE TABLE contacts (
  phone TEXT PRIMARY KEY,                 -- digits with country code, e.g. 595981123456
  name TEXT,
  tags TEXT NOT NULL DEFAULT '',          -- comma separated, e.g. "ortodoncia,2025"
  opted_in INTEGER NOT NULL DEFAULT 0,
  opt_in_source TEXT,                     -- where the consent came from: 'whatsapp', 'form', 'reception', ...
  opt_in_at TEXT,
  opted_out_at TEXT,
  last_inbound_at TEXT,                   -- last message from the contact (24 h service window)
  handoff_until TEXT,                     -- bot stays quiet until this time (a person is answering)
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- Where each contact is in the reply menu.
CREATE TABLE sessions (
  phone TEXT PRIMARY KEY,
  node TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}',
  updated_at TEXT NOT NULL
);

-- Every message in and out (also dedups Meta's webhook retries).
CREATE TABLE messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  wa_message_id TEXT UNIQUE,
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  phone TEXT NOT NULL,
  kind TEXT NOT NULL,
  body TEXT,
  status TEXT,                            -- received, sent, delivered, read, failed
  error TEXT,
  broadcast_id INTEGER,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX messages_phone ON messages (phone, created_at);

-- A flyer campaign: one approved template sent to a list.
CREATE TABLE broadcasts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  template TEXT NOT NULL,
  language TEXT NOT NULL DEFAULT 'es',
  header_image_url TEXT,                  -- the flyer (public https URL, e.g. on R2)
  body_params TEXT NOT NULL DEFAULT '[]', -- JSON array; "{name}" becomes the contact's first name
  tag TEXT,                               -- NULL = every opted-in contact
  status TEXT NOT NULL DEFAULT 'queued',  -- queued, sending, done, cancelled
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- One row per recipient; the cron drains it at SEND_PER_MINUTE.
CREATE TABLE outbox (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  broadcast_id INTEGER NOT NULL REFERENCES broadcasts (id),
  phone TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, sent, delivered, read, failed, capped, skipped, cancelled
  attempts INTEGER NOT NULL DEFAULT 0,
  next_attempt_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  wa_message_id TEXT,
  error TEXT,
  sent_at TEXT,
  UNIQUE (broadcast_id, phone)
);
CREATE INDEX outbox_due ON outbox (status, next_attempt_at);
CREATE INDEX outbox_wa ON outbox (wa_message_id);

-- Appointments booked through the bot. One chair: a slot can only be booked once.
CREATE TABLE appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  patient_name TEXT,
  starts_at TEXT NOT NULL,                -- UTC ISO
  status TEXT NOT NULL DEFAULT 'booked',  -- booked, cancelled, done
  reminder_sent_at TEXT,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE UNIQUE INDEX appointments_slot ON appointments (starts_at) WHERE status = 'booked';
CREATE INDEX appointments_phone ON appointments (phone, starts_at);
