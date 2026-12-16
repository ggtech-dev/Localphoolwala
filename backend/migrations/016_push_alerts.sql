-- 016: phone alerts (Web Push) for riders and shops.
-- push_subscriptions: one row per phone/browser that said "yes" to alerts.
-- push_log: which alert was already sent, so every offer / new order alerts exactly once,
-- even with several API processes (the INSERT ... ON CONFLICT DO NOTHING is the claim).

CREATE TABLE IF NOT EXISTS push_subscriptions (
  id          SERIAL PRIMARY KEY,
  role        TEXT NOT NULL CHECK (role IN ('agent', 'shop')),
  owner_id    INTEGER NOT NULL,
  endpoint    TEXT NOT NULL UNIQUE,
  p256dh      TEXT NOT NULL,
  auth        TEXT NOT NULL,
  lang        TEXT NOT NULL DEFAULT 'en' CHECK (lang IN ('en', 'te')),
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_ok_at  TIMESTAMPTZ,
  fail_count  INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_push_subs_owner ON push_subscriptions (role, owner_id);

CREATE TABLE IF NOT EXISTS push_log (
  kind     TEXT NOT NULL CHECK (kind IN ('offer', 'assigned', 'shop_order')),
  ref_id   INTEGER NOT NULL,
  sent_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_push_log_sent ON push_log (sent_at);
