// Citas Cancún — PIN del fundador, códigos de acceso y sesiones.
// Nada se guarda en claro: PIN, códigos y tokens de sesión van con
// hash scrypt con sal (o SHA-256 para tokens largos aleatorios).
import { createHash, randomBytes, randomInt, scryptSync, timingSafeEqual } from "node:crypto";

export function hashSecret(secret: string): string {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(secret, salt, 64).toString("hex");
  return `scrypt:${salt}:${hash}`;
}

export function verifySecret(secret: string, stored: string | null): boolean {
  if (!stored) return false;
  const parts = stored.split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const hash = scryptSync(secret, parts[1], 64);
  const expected = Buffer.from(parts[2], "hex");
  if (hash.length !== expected.length) return false;
  return timingSafeEqual(hash, expected);
}

export function newAccessCode(): string {
  return String(randomInt(100000, 1000000));
}

export function newSessionToken(): string {
  return randomBytes(32).toString("hex");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function newFolio(): string {
  const d = new Date();
  const y = String(d.getFullYear()).slice(2);
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `CIT-${y}${m}${day}-${randomInt(1000, 10000)}`;
}
