-- Citas Cancún — migración 0002: GPS opcional en el perfil.
-- Coordenadas redondeadas a ~1 km (2 decimales) en el servidor;
-- nunca se guarda ni se muestra la ubicación exacta. Idempotente.
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS lat DOUBLE PRECISION;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS lng DOUBLE PRECISION;
