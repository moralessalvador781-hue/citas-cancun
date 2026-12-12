// Citas Cancún — lectura directa de los avisos SPEI en Gmail.
// El aviso real del banco es el correo «Recibiste un SPEI ✅» de Spin by
// OXXO (noresponder@spinbyoxxo.com.mx): trae monto, remitente, número de
// referencia, clave de rastreo, concepto e id de movimiento. Se lee con
// la API de Gmail (HTTPS) usando OAuth 2.0 de solo lectura.
// Credenciales (en Render, nunca en el repo):
//   GMAIL_CLIENT_ID, GMAIL_CLIENT_SECRET, GMAIL_REFRESH_TOKEN
// Sin ellas, la revisión se apaga sola y el creador confirma los pagos
// a mano desde su panel (decidepayment). El concepto que nos toca es
// «citas» (exacto, sin correo ni usuario); el monto debe cuadrar con
// el precio Premium vigente (editable en el panel, $79 por defecto).
// Otros conceptos no se activan solos.
import type { Store } from "./store.js";

export type ParsedSpeiNotice = {
  messageId: string;
  amountMxn: number;
  concept: string;
  senderName: string;
  bankReference: string;
  trackingKey: string;
  movementId: string;
};

const CONCEPT = "citas";

let warnedNoCreds = false;

async function getAccessToken(): Promise<string | null> {
  const clientId = process.env.GMAIL_CLIENT_ID ?? "";
  const clientSecret = process.env.GMAIL_CLIENT_SECRET ?? "";
  const refreshToken = process.env.GMAIL_REFRESH_TOKEN ?? "";
  if (!clientId || !clientSecret || !refreshToken) {
    if (!warnedNoCreds) {
      warnedNoCreds = true;
      console.warn("[gmail] Sin credenciales GMAIL_*: revisión automática de SPEI apagada.");
    }
    return null;
  }
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  if (!res.ok) {
    console.error(`[gmail] No se pudo renovar el token: ${res.status}`);
    return null;
  }
  const data = (await res.json()) as { access_token?: string };
  return data.access_token ?? null;
}

function htmlToLines(html: string): string[] {
  const withBreaks = html
    .replace(/<\/(td|tr|p|div|li|h\d)>/gi, "\n")
    .replace(/<br[^>]*>/gi, "\n");
  const noTags = withBreaks.replace(/<[^>]+>/g, " ");
  const decoded = noTags
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec: string) => String.fromCodePoint(parseInt(dec, 10)));
  return decoded
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter((line) => line.length > 0);
}

const LABELS = [
  "fecha",
  "hora",
  "quién lo envía",
  "cuenta que lo envía",
  "número de cuenta spin",
  "número de referencia",
  "id de movimiento",
  "clave de rastreo",
  "concepto",
  "cantidad total",
  "cep (comprobante electrónico de pago)",
] as const;

function isLabel(line: string): boolean {
  return (LABELS as readonly string[]).includes(line.toLowerCase() as (typeof LABELS)[number]);
}

function fieldValue(lines: string[], label: string): string | null {
  const idx = lines.findIndex((l) => l.toLowerCase() === label);
  if (idx < 0) return null;
  const next = lines[idx + 1];
  if (next == null || isLabel(next)) return "";
  return next;
}

function parseAmount(raw: string | null): number | null {
  if (!raw) return null;
  const cleaned = raw.replace(/[^0-9.,]/g, "").replace(/,/g, "");
  const n = Number(cleaned);
  return Number.isFinite(n) && n > 0 ? n : null;
}

function parseSpeiBody(messageId: string, bodyText: string): ParsedSpeiNotice | null {
  // El aviso «Recibiste una transferencia» (giro interno Spin→Spin)
  // NO trae concepto ni remitente completo: no es un aviso SPEI.
  const lines = htmlToLines(bodyText);
  const concept = fieldValue(lines, "concepto");
  const sender = fieldValue(lines, "quién lo envía");
  if (!concept || !sender) return null;
  const amount = parseAmount(fieldValue(lines, "cantidad total"));
  if (amount === null) return null;
  return {
    messageId,
    amountMxn: amount,
    concept: concept.trim(),
    senderName: sender.trim(),
    bankReference: fieldValue(lines, "número de referencia") ?? "",
    trackingKey: fieldValue(lines, "clave de rastreo") ?? "",
    movementId: fieldValue(lines, "id de movimiento") ?? "",
  };
}

function decodeBodyPart(part: Record<string, unknown>): string {
  const data = (part?.body as { data?: string } | undefined)?.data;
  if (data) return Buffer.from(data.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
  const parts = part?.parts as Record<string, unknown>[] | undefined;
  if (parts) {
    for (const p of parts) {
      const text = decodeBodyPart(p);
      if (text) return text;
    }
  }
  return "";
}

/** Busca avisos SPEI nuevos en Gmail y devuelve los que tocan a «citas». */
export async function pollSpeiNotices(store: Store): Promise<ParsedSpeiNotice[]> {
  const token = await getAccessToken();
  if (!token) return [];
  const headers = { Authorization: `Bearer ${token}` };
  const found: ParsedSpeiNotice[] = [];
  try {
    const q = encodeURIComponent("from:noresponder@spinbyoxxo.com.mx Recibiste un SPEI newer_than:2d");
    const listRes = await fetch(`https://gmail.googleapis.com/gmail/v1/users/me/messages?q=${q}&maxResults=20`, { headers });
    if (!listRes.ok) {
      console.error(`[gmail] Listar mensajes falló: ${listRes.status}`);
      return [];
    }
    const list = (await listRes.json()) as { messages?: { id: string }[] };
    for (const msg of list.messages ?? []) {
      if (await store.getBankNotice(msg.id)) continue; // ya procesado
      const getRes = await fetch(
        `https://gmail.googleapis.com/gmail/v1/users/me/messages/${msg.id}?format=full`,
        { headers },
      );
      if (!getRes.ok) continue;
      const full = (await getRes.json()) as Record<string, unknown>;
      const bodyText = decodeBodyPart(full.payload as Record<string, unknown>);
      const parsed = parseSpeiBody(msg.id, bodyText);
      if (!parsed) continue;
      if (parsed.concept.toLowerCase() !== CONCEPT) continue;
      if (!(parsed.amountMxn > 0)) continue;
      await store.saveBankNotice({
        messageId: parsed.messageId,
        amountMxn: parsed.amountMxn,
        concept: parsed.concept,
        senderName: parsed.senderName,
        bankReference: parsed.bankReference,
        trackingKey: parsed.trackingKey,
        movementId: parsed.movementId,
      });
      found.push(parsed);
    }
  } catch (err) {
    console.error("[gmail] Error revisando avisos SPEI:", (err as Error).message);
  }
  return found;
}

export { CONCEPT };
