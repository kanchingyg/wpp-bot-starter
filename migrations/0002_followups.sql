-- What the appointment was for, and what happened after it.
ALTER TABLE appointments ADD COLUMN service TEXT;
-- status now also: 'no_show' (set by staff through the admin API).
ALTER TABLE appointments ADD COLUMN followup_queued_at TEXT;

-- Recall reminders ("time for your cleaning"), created when staff marks an appointment as done.
CREATE TABLE recalls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  service TEXT NOT NULL,
  due_at TEXT NOT NULL,
  appointment_id INTEGER,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, queued, cancelled
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  UNIQUE (appointment_id)
);
CREATE INDEX recalls_due ON recalls (status, due_at);
