-- Citas Cancún — migración 0004: funciones tipo Tinder (orden 2026-12-12).
-- Boost (destacar 30 min, 1 gratis al mes Premium, venta suelta),
-- modo incógnito, pasaporte por zonas y mensaje con Super Like.
-- Idempotente: todo usa IF NOT EXISTS.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS incognito BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS explore_zone TEXT;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS boost_until TIMESTAMPTZ;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS boost_free_used_at TIMESTAMPTZ;
ALTER TABLE swipes ADD COLUMN IF NOT EXISTS message TEXT NOT NULL DEFAULT '';
ALTER TABLE settings ADD COLUMN IF NOT EXISTS stripe_link_boost TEXT;
ALTER TABLE settings ADD COLUMN IF NOT EXISTS boost_price INTEGER NOT NULL DEFAULT 29;
