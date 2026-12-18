-- City UPI change requests.
-- The city manager asks for a new UPI ID / account name (and can attach the city's printed UPI scanner photo);
-- head office approves it, and only then do the delivery partners see it at the door. Customer money goes to this
-- account, so it never changes without head office.
ALTER TABLE franchises ADD COLUMN IF NOT EXISTS upi_qr_url TEXT;   -- photo of the city's own UPI scanner (backup for the app's QR)

CREATE TABLE IF NOT EXISTS franchise_upi_requests (
  id            SERIAL PRIMARY KEY,
  franchise_id  INT NOT NULL REFERENCES franchises(id) ON DELETE CASCADE,
  upi_id        TEXT NOT NULL,
  upi_name      TEXT NOT NULL,
  qr_url        TEXT,
  note          TEXT,
  status        TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'cancelled')),
  reason        TEXT,                                            -- why head office said no
  requested_by  INT REFERENCES admins(id) ON DELETE SET NULL,
  requested_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  reviewed_by   INT REFERENCES super_admins(id) ON DELETE SET NULL,
  reviewed_at   TIMESTAMPTZ
);
-- one waiting request per city
CREATE UNIQUE INDEX IF NOT EXISTS franchise_upi_requests_one_pending ON franchise_upi_requests (franchise_id) WHERE status = 'pending';
