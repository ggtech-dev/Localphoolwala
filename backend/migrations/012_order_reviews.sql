-- Customer reviews after delivery: one review per order (stars, quick tags, comment, and an optional
-- "how can we improve" suggestion). Private: only the shop sees them, in Admin → Reviews.

CREATE TABLE IF NOT EXISTS order_reviews (
  id           SERIAL PRIMARY KEY,
  order_id     INTEGER NOT NULL UNIQUE REFERENCES orders(id) ON DELETE CASCADE,
  customer_id  INTEGER REFERENCES customers(id) ON DELETE SET NULL,
  rating       SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  tags         TEXT[] NOT NULL DEFAULT '{}',
  comment      TEXT CHECK (char_length(comment) <= 1000),
  suggestion   TEXT CHECK (char_length(suggestion) <= 1000),
  seen_at      TIMESTAMPTZ,
  seen_by      INTEGER REFERENCES admin_users(id) ON DELETE SET NULL,
  admin_note   TEXT CHECK (char_length(admin_note) <= 1000),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS order_reviews_created_idx ON order_reviews (created_at DESC);
CREATE INDEX IF NOT EXISTS order_reviews_rating_idx ON order_reviews (rating);
CREATE INDEX IF NOT EXISTS order_reviews_unseen_idx ON order_reviews (created_at) WHERE seen_at IS NULL;
