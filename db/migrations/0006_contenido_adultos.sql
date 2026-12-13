-- Citas Cancún — migración 0006: contenido de adultos entre 18+ (orden 2026-12-13).
-- Sin censura entre adultos: foto de perfil y de chat de adultos permitidas,
-- marcadas, tapadas y solo visibles con ajuste activado y match.
-- Lo ilegal se sigue bloqueando (reporte/bloqueo/suspensión). Idempotente.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS photo_adult BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS show_adult_content BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS photo TEXT;
ALTER TABLE messages ADD COLUMN IF NOT EXISTS photo_adult BOOLEAN NOT NULL DEFAULT false;
