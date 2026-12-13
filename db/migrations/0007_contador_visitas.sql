-- Citas Cancún — migración 0007: contador de visitas (orden de Salvador 2026-12-13).
-- Total histórico y por día (día de Cancún); la marca por visitante evita
-- contar recargas seguidas del mismo aparato en pocos minutos. Idempotente.
CREATE TABLE IF NOT EXISTS visits_daily (
  day TEXT PRIMARY KEY,
  visits INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS visit_marks (
  visitor_hash TEXT PRIMARY KEY,
  last_counted_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
