-- Citas Cancún — migración 0003: sesión que no se cierra y avisos push.
-- Sesiones por aparato (antes una sola por cuenta: entrar en otro
-- teléfono cerraba la sesión del primero) y suscripciones push web
-- con las llaves VAPID guardadas en settings. Idempotente.
CREATE TABLE IF NOT EXISTS sessions (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS sessions_account_idx ON sessions (account_id);
CREATE TABLE IF NOT EXISTS push_subscriptions (
  id SERIAL PRIMARY KEY,
  account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS push_subscriptions_account_idx ON push_subscriptions (account_id);
ALTER TABLE settings ADD COLUMN IF NOT EXISTS vapid_public_key TEXT;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS vapid_private_key TEXT;
