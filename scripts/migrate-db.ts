// Aplica el esquema Postgres (db/migrations/*.sql, en orden) sobre la
// base de Neon. Idempotente: el SQL usa IF NOT EXISTS. Uso: npm run db:migrate
// Conexión DIRECTA (sin pooler) para migraciones; si no hay directa, se
// usa DATABASE_URL como respaldo.
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import pg from "pg";

const url = process.env.DATABASE_URL_UNPOOLED ?? process.env.DATABASE_URL;
if (!url) throw new Error("Falta DATABASE_URL (o DATABASE_URL_UNPOOLED).");

const dir = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../db/migrations",
);
const files = (await readdir(dir)).filter((f) => f.endsWith(".sql")).sort();
const client = new pg.Client({ connectionString: url });
await client.connect();
try {
  for (const file of files) {
    const sql = await readFile(path.join(dir, file), "utf8");
    for (const stmt of sql.split("--> statement-breakpoint")) {
      const clean = stmt.trim();
      if (clean) await client.query(clean);
    }
    console.log(`Aplicada: ${file}`);
  }
  console.log("Esquema listo.");
} finally {
  await client.end();
}
