-- Citas Cancún — migración 0005: sin número de WhatsApp en la app (orden de Salvador 2026-12-13).
ALTER TABLE settings DROP COLUMN IF EXISTS whatsapp;
