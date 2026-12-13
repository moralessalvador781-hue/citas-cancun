// Citas Cancún — servidor Express (versión pública y real).
// Registro real con correo + código de 6 dígitos, perfiles 18+ por zona
// de Cancún, Playa del Carmen y Tulum (orden 2026-12-13) y GPS opcional redondeado a ~1 km (nunca ubicación exacta),
// deslizar por distancia real o entre zonas,
// like/superlike, match mutuo, chat entre usuarios reales, filtros,
// cerca de ti, quién te dio like, reportar/bloquear y Premium
// ($79 MXN/mes por defecto, editable en el panel del fundador).
// Pagos: enlace Stripe + transferencia SPEI a CLABE Spin con concepto
// «citas», detección automática leyendo Gmail. Sin perfiles demo:
// arranca vacía y honesta.
import express from "express";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import Stripe from "stripe";
import { createStore, type Account, type Profile, type Store } from "./store.js";
import { hashSecret, hashToken, newAccessCode, newFolio, newSessionToken, verifySecret } from "./auth.js";
import { mailConfigured, sendLoginCodeEmail, sendPremiumEmail } from "./mail.js";
import { pollSpeiNotices } from "./gmail.js";
import { MANIFEST, SERVICE_WORKER, ICON_192_PNG_BASE64, ICON_512_PNG_BASE64 } from "./pwa.js";
import { generateVapidKeys, sendPush, type VapidKeys } from "./push.js";

export const DEFAULT_PREMIUM_PRICE = 79; // MXN/mes (orden de Salvador 2026-12-12)
export const PREMIUM_DAYS = 30;
const SESSION_DAYS = 90;
const FOUNDER_SESSION_DAYS = 3650; // al fundador no se le piden claves cada vez
const LOGIN_CODE_MINUTES = 30;
const LOGIN_CODE_MAX_ATTEMPTS = 5;
const FREE_DAILY_SWIPES = 15; // gratis: 15 swipes al día (orden de Salvador 2026-12-12)
const FREE_DAILY_SUPERLIKES = 1;
const PREMIUM_DAILY_SUPERLIKES = 5;
export const DEFAULT_BOOST_PRICE = 29; // MXN por Boost suelto (30 min destacado)
const BOOST_MINUTES = 30;
const SUPERLIKE_MESSAGE_MAX = 140;
const MAX_PHOTO_CHARS = 2_000_000; // data URI ~1.5 MB
const VISIT_COOLDOWN_MINUTES = 30; // recargas seguidas del mismo aparato no cuentan

// Lugares de la app (orden de Salvador 2026-12-13): Cancún, Playa del
// Carmen y Tulum, cada uno con sus zonas. Coordenadas aproximadas del
// centro de la zona, solo para ordenar por distancia. El GPS es opcional
// y se guarda redondeado a ~1 km (2 decimales): nunca la ubicación exacta.
export const CITIES = ["Cancún", "Playa del Carmen", "Tulum"] as const;
export const ZONES: Record<string, { label: string; city: string; lat: number; lng: number }> = {
  "zona-hotelera": { label: "Zona Hotelera", city: "Cancún", lat: 21.132, lng: -86.752 },
  centro: { label: "Centro", city: "Cancún", lat: 21.161, lng: -86.851 },
  "puerto-juarez": { label: "Puerto Juárez", city: "Cancún", lat: 21.201, lng: -86.807 },
  huayacan: { label: "Huayacán", city: "Cancún", lat: 21.095, lng: -86.842 },
  "las-americas": { label: "Las Américas", city: "Cancún", lat: 21.178, lng: -86.885 },
  "villas-del-mar": { label: "Villas del Mar", city: "Cancún", lat: 21.205, lng: -86.868 },
  "cielo-nuevo": { label: "Cielo Nuevo", city: "Cancún", lat: 21.215, lng: -86.892 },
  "tierra-maya": { label: "Tierra Maya", city: "Cancún", lat: 21.19, lng: -86.893 },
  "region-233": { label: "Región 233", city: "Cancún", lat: 21.152, lng: -86.9 },
  "santa-fe": { label: "Santa Fe", city: "Cancún", lat: 21.118, lng: -86.868 },
  poligono: { label: "Polígono Sur", city: "Cancún", lat: 21.105, lng: -86.875 },
  "puerto-cancun": { label: "Puerto Cancún", city: "Cancún", lat: 21.174, lng: -86.805 },
  "alfredo-bonfil": { label: "Alfredo V. Bonfil", city: "Cancún", lat: 21.088, lng: -86.815 },
  "playa-mujeres": { label: "Costa Mujeres", city: "Cancún", lat: 21.245, lng: -86.815 },
  // Playa del Carmen (la clave «playa-del-carmen» ya existía: se conserva
  // para los perfiles guardados y vale como su centro).
  "playa-del-carmen": { label: "Centro / Quinta Avenida", city: "Playa del Carmen", lat: 20.63, lng: -87.074 },
  "playa-playacar": { label: "Playacar", city: "Playa del Carmen", lat: 20.615, lng: -87.078 },
  "playa-colosio": { label: "Colosio", city: "Playa del Carmen", lat: 20.653, lng: -87.068 },
  "playa-villas-del-sol": { label: "Villas del Sol", city: "Playa del Carmen", lat: 20.664, lng: -87.094 },
  // Tulum (la clave «tulum» ya existía: se conserva como su centro).
  tulum: { label: "Centro", city: "Tulum", lat: 20.211, lng: -87.429 },
  "tulum-aldea-zama": { label: "Aldea Zamá", city: "Tulum", lat: 20.199, lng: -87.462 },
  "tulum-la-veleta": { label: "La Veleta", city: "Tulum", lat: 20.204, lng: -87.455 },
  "tulum-zona-hotelera": { label: "Zona Hotelera", city: "Tulum", lat: 20.17, lng: -87.45 },
};

/** Etiqueta completa de una zona: «Playa del Carmen · Playacar». */
export function zoneLabel(zone: string): string {
  const z = ZONES[zone];
  if (!z) return zone;
  return z.city === "Cancún" ? `${z.label}, Cancún` : `${z.city} · ${z.label}`;
}

// Pasaporte (Premium): deslizar en otro lugar o zona antes de ir.
// Las claves «ciudad-*» abarcan todo el lugar; las demás, una zona.
export const PASSPORT_ZONES: Record<string, string> = {
  "ciudad-cancun": "Todo Cancún",
  centro: "Centro Cancún",
  "zona-hotelera": "Zona Hotelera Cancún",
  "puerto-cancun": "Puerto Cancún",
  "ciudad-playa-del-carmen": "Todo Playa del Carmen",
  "playa-del-carmen": "Playa del Carmen · Centro / Quinta Avenida",
  "playa-playacar": "Playa del Carmen · Playacar",
  "playa-colosio": "Playa del Carmen · Colosio",
  "playa-villas-del-sol": "Playa del Carmen · Villas del Sol",
  "ciudad-tulum": "Todo Tulum",
  tulum: "Tulum · Centro",
  "tulum-aldea-zama": "Tulum · Aldea Zamá",
  "tulum-la-veleta": "Tulum · La Veleta",
  "tulum-zona-hotelera": "Tulum · Zona Hotelera",
};

const PASSPORT_CITY: Record<string, string> = {
  "ciudad-cancun": "Cancún",
  "ciudad-playa-del-carmen": "Playa del Carmen",
  "ciudad-tulum": "Tulum",
};

/** ¿El perfil cae en el lugar/zona del pasaporte elegido? */
function inPassport(profileZone: string, passport: string): boolean {
  const city = PASSPORT_CITY[passport];
  if (city) return ZONES[profileZone]?.city === city;
  return profileZone === passport;
}

function haversineKm(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return Math.round(6371 * 2 * Math.asin(Math.sqrt(h)) * 10) / 10;
}

function zoneDistanceKm(a: string, b: string): number {
  const za = ZONES[a];
  const zb = ZONES[b];
  if (!za || !zb) return 999;
  return haversineKm(za.lat, za.lng, zb.lat, zb.lng);
}

// Distancia entre dos perfiles: real en km si ambos tienen GPS;
// si falta el GPS de alguno, la distancia entre zonas como antes.
function profileDistanceKm(me: Profile, other: Profile): number {
  if (me.lat != null && me.lng != null && other.lat != null && other.lng != null) {
    return haversineKm(me.lat, me.lng, other.lat, other.lng);
  }
  return zoneDistanceKm(me.zone, other.zone);
}

// GPS opcional: se guarda redondeado a 2 decimales (~1 km).
const roundGps = (v: number) => Math.round(v * 100) / 100;

const app = express();
const store: Store = createStore();

type Handler = (req: express.Request, res: express.Response) => Promise<void>;
const wrap = (fn: Handler): express.RequestHandler => (req, res, next) => {
  fn(req, res).catch(next);
};

function bad(res: express.Response, status: number, message: string, extra?: Record<string, unknown>): void {
  res.status(status).json({ ok: false, error: message, ...(extra ?? {}) });
}

// Día en hora de Cancún: el conteo de swipes se reinicia a medianoche local.
const cancunDay = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Cancun", year: "numeric", month: "2-digit", day: "2-digit",
});
const dayKey = (d: Date) => cancunDay.format(d);

/** Swipes de hoy y cuántos quedan (Premium/fundador: sin límite). */
async function swipeAllowance(account: Account) {
  if (isPremium(account)) return { premium: true, usedToday: 0, swipesLeft: null as number | null, dailyLimit: FREE_DAILY_SWIPES };
  const today = dayKey(new Date());
  const mine = await store.listSwipesFrom(account.id);
  const usedToday = mine.filter((x) => dayKey(new Date(x.createdAt)) === today).length;
  return {
    premium: false, usedToday,
    swipesLeft: Math.max(0, FREE_DAILY_SWIPES - usedToday) as number | null,
    dailyLimit: FREE_DAILY_SWIPES,
  };
}

/** Llaves VAPID: se generan solas la primera vez y quedan en la base. */
let vapidCache: VapidKeys | null = null;
async function vapidKeys(): Promise<VapidKeys> {
  if (vapidCache) return vapidCache;
  const settings = await store.getSettings();
  if (settings.vapidPublicKey && settings.vapidPrivateKey) {
    vapidCache = { publicKey: settings.vapidPublicKey, privateKey: settings.vapidPrivateKey };
    return vapidCache;
  }
  const keys = generateVapidKeys();
  await store.saveSettings({ vapidPublicKey: keys.publicKey, vapidPrivateKey: keys.privateKey });
  vapidCache = keys;
  return keys;
}

/** Aviso push al otro del match cuando llega un mensaje (app cerrada). */
async function pushNewMessage(toAccountId: number, fromName: string, body: string, matchId: number): Promise<void> {
  try {
    const subs = await store.listPushSubscriptions(toAccountId);
    if (subs.length === 0) return;
    const keys = await vapidKeys();
    await Promise.all(subs.map(async (sub) => {
      const status = await sendPush(keys, sub, {
        title: `💬 Nuevo mensaje de ${fromName}`,
        body: body.slice(0, 120),
        url: "/",
      });
      if (status === 404 || status === 410) await store.deletePushSubscription(sub.endpoint);
    }));
  } catch {
    // El push nunca debe tumbar el chat: el aviso dentro de la app sigue.
  }
}

function isValidEmail(email: unknown): email is string {
  return typeof email === "string" && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}
const normEmail = (email: string) => email.trim().toLowerCase();
const daysFromNow = (d: number) => new Date(Date.now() + d * 24 * 3600 * 1000).toISOString();
const isPremium = (a: Account) =>
  a.freeForever || (a.premiumUntil != null && new Date(a.premiumUntil).getTime() > Date.now());

async function effectiveSettings() {
  const s = await store.getSettings();
  const neverConfigured = !s.clabe && !s.stripeLinkPremium;
  return {
    ...s,
    clabe: s.clabe || process.env.PAYMENT_CLABE || null,
    // Pago con tarjeta como las demás apps: enlace Stripe de $79 ya creado;
    // el panel del fundador puede cambiarlo.
    stripeLinkPremium: s.stripeLinkPremium || "https://buy.stripe.com/dRm9AS3Hj2pZbnJd1y5Ne0b",
    stripeLinkBoost: s.stripeLinkBoost || process.env.STRIPE_LINK_BOOST || null,
    // La venta queda encendida desde el primer día si nunca se configuró
    // (la CLABE sale del entorno); el enlace Stripe se pega en el panel.
    saleMode: s.saleMode || neverConfigured,
  };
}

/** Activa Premium 30 días (suma sobre la vigencia actual si sigue activa). */
async function activatePremium(accountId: number): Promise<string> {
  const account = await store.getAccountById(accountId);
  const base =
    account?.premiumUntil && new Date(account.premiumUntil).getTime() > Date.now()
      ? new Date(account.premiumUntil).getTime()
      : Date.now();
  const until = new Date(base + PREMIUM_DAYS * 24 * 3600 * 1000).toISOString();
  await store.setPremiumUntil(accountId, until);
  return until;
}

/** Destaca el perfil 30 minutos (suma si ya estaba destacado). */
async function activateBoost(accountId: number): Promise<string> {
  const profile = await store.getProfile(accountId);
  const base =
    profile?.boostUntil && new Date(profile.boostUntil).getTime() > Date.now()
      ? new Date(profile.boostUntil).getTime()
      : Date.now();
  const until = new Date(base + BOOST_MINUTES * 60 * 1000).toISOString();
  await store.patchProfileExtras(accountId, { boostUntil: until });
  return until;
}

const boostActive = (p: Profile | null) =>
  Boolean(p?.boostUntil && new Date(p.boostUntil).getTime() > Date.now());

/** Premium: 1 Boost gratis cada 30 días. */
function freeBoostAvailable(account: Account, profile: Profile | null): boolean {
  if (!isPremium(account)) return false;
  if (!profile?.boostFreeUsedAt) return true;
  return Date.now() - new Date(profile.boostFreeUsedAt).getTime() >= 30 * 24 * 3600 * 1000;
}

async function confirmPayment(paymentId: number, method: string): Promise<boolean> {
  const payments = await store.listPayments("pending");
  const payment = payments.find((p) => p.id === paymentId);
  if (!payment) return false;
  const account = payment.accountId
    ? await store.getAccountById(payment.accountId)
    : await store.getOrCreateAccount(payment.email);
  if (!account) return false;
  if (payment.kind === "boost") {
    await activateBoost(account.id);
    await store.updatePayment(payment.id, { status: "confirmed", method });
    console.log(`[pagos] Boost activado: ${payment.email} $${payment.amount} (${method})`);
    return true;
  }
  await activatePremium(account.id);
  await store.updatePayment(payment.id, { status: "confirmed", method });
  await sendPremiumEmail(payment.email, payment.amount);
  console.log(`[pagos] Premium activado: ${payment.email} $${payment.amount} (${method})`);
  return true;
}

app.get("/health", (_req, res) => res.json({ ok: true, store: store.kind }));

// --- PWA instalable: manifest, service worker e iconos desde el servidor ---
app.get("/manifest.webmanifest", (_req, res) => {
  res.setHeader("Content-Type", "application/manifest+json");
  res.json(MANIFEST);
});
app.get("/sw.js", (_req, res) => {
  res.setHeader("Content-Type", "application/javascript");
  res.setHeader("Cache-Control", "no-cache");
  res.send(SERVICE_WORKER);
});
app.get("/icon-192.png", (_req, res) => {
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.send(Buffer.from(ICON_192_PNG_BASE64, "base64"));
});
app.get("/icon-512.png", (_req, res) => {
  res.setHeader("Content-Type", "image/png");
  res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
  res.send(Buffer.from(ICON_512_PNG_BASE64, "base64"));
});

// --- Webhook de Stripe (antes de express.json: necesita el cuerpo crudo) ---
const stripeSecret = process.env.STRIPE_SECRET_KEY ?? "";
const stripeWebhookSecret = process.env.STRIPE_WEBHOOK_SECRET ?? "";
const stripe = stripeSecret ? new Stripe(stripeSecret) : null;

app.post(
  "/api/webhooks/stripe",
  express.raw({ type: "application/json" }),
  wrap(async (req, res) => {
    if (!stripe || !stripeWebhookSecret) return bad(res, 503, "Webhook de Stripe no configurado.");
    let event: Stripe.Event;
    try {
      event = stripe.webhooks.constructEvent(req.body as Buffer, req.headers["stripe-signature"] as string, stripeWebhookSecret);
    } catch {
      return bad(res, 400, "Firma de Stripe inválida.");
    }
    if (event.type === "checkout.session.completed" || event.type === "payment_intent.succeeded") {
      const obj = event.data.object as { amount_total?: number; amount?: number; customer_email?: string; customer_details?: { email?: string } };
      const cents = obj.amount_total ?? obj.amount ?? 0;
      const email = normEmail(obj.customer_email ?? obj.customer_details?.email ?? "");
      const amountMxn = Math.round(cents / 100);
      const settings = await effectiveSettings();
      if (isValidEmail(email) && (amountMxn === settings.premiumPrice || amountMxn === settings.boostPrice)) {
        const pending = (await store.listPaymentsByEmail(email)).filter(
          (p) => p.status === "pending" && p.amount === amountMxn,
        );
        if (pending.length === 1) await confirmPayment(pending[0].id, "stripe");
      }
    }
    res.json({ ok: true });
  }),
);

app.use(express.json({ limit: "4mb" })); // la foto de perfil viaja como data URI

// --- Sesión ---
// La sesión viaja en cookie puesta por el servidor (HttpOnly) además del
// token que guarda el cliente: en iPhone el localStorage se pierde entre
// Safari y la app instalada, y la cookie del servidor sí se queda.
const SESSION_COOKIE = "citas_token";
function requestToken(req: express.Request): string {
  const header = String(req.headers.authorization ?? "");
  if (header.startsWith("Bearer ") && header.slice(7)) return header.slice(7);
  const raw = String(req.headers.cookie ?? "");
  for (const part of raw.split(";")) {
    const [name, ...rest] = part.trim().split("=");
    if (name === SESSION_COOKIE && rest.length) {
      try { return decodeURIComponent(rest.join("=")); } catch { return rest.join("="); }
    }
  }
  return "";
}
function setSessionCookie(req: express.Request, res: express.Response, token: string, days: number): void {
  const https = req.secure || String(req.headers["x-forwarded-proto"] ?? "").includes("https");
  res.setHeader(
    "Set-Cookie",
    `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; Max-Age=${days * 86400}; HttpOnly; SameSite=Lax${https ? "; Secure" : ""}`,
  );
}
function clearSessionCookie(res: express.Response): void {
  res.setHeader("Set-Cookie", `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
}

async function requireAccount(req: express.Request, res: express.Response): Promise<Account | null> {
  const token = requestToken(req);
  if (!token) {
    bad(res, 401, "Inicia sesión para continuar.");
    return null;
  }
  const account = await store.getAccountBySessionHash(hashToken(token));
  if (!account || (account.sessionExpiresAt && new Date(account.sessionExpiresAt).getTime() < Date.now())) {
    bad(res, 401, "Tu sesión venció. Entra de nuevo con tu correo.");
    return null;
  }
  // La sesión se renueva sola al usar la app: no se cierra mientras
  // la persona siga entrando (90 días; fundador ~10 años).
  const daysLeft = account.sessionExpiresAt
    ? (new Date(account.sessionExpiresAt).getTime() - Date.now()) / 86400000
    : 0;
  if (daysLeft < 45) {
    const days = account.freeForever ? FOUNDER_SESSION_DAYS : SESSION_DAYS;
    await store.touchSession(hashToken(token), daysFromNow(days)).catch(() => undefined);
    setSessionCookie(req, res, token, days); // la cookie también se renueva
  }
  if (account.banned) {
    bad(res, 403, "Tu cuenta fue suspendida por reportes de la comunidad.");
    return null;
  }
  // Quien entró con token guardado de antes recibe su cookie en la
  // primera respuesta: de ahí en adelante la sesión vive en la cookie.
  if (!String(req.headers.cookie ?? "").includes(`${SESSION_COOKIE}=`)) {
    setSessionCookie(req, res, token, account.freeForever ? FOUNDER_SESSION_DAYS : SESSION_DAYS);
  }
  return account;
}

// Contenido de adultos entre 18+ (orden 2026-12-13): sin censura entre
// adultos. Una foto marcada de adultos viaja tapada (photo: null) y solo
// se destapa si hay match Y la otra persona activó «ver contenido de
// adultos». Lo ilegal se sigue bloqueando por reporte/bloqueo/suspensión.
function publicProfile(
  p: Profile, from?: Profile | null,
  extra?: { superlikeMessage?: string; adultVisible?: boolean },
) {
  const covered = p.photoAdult && !extra?.adultVisible;
  return {
    accountId: p.accountId,
    name: p.name,
    age: p.age,
    gender: p.gender,
    zone: p.zone,
    zoneLabel: zoneLabel(p.zone),
    city: ZONES[p.zone]?.city ?? "Cancún",
    intention: p.intention,
    bio: p.bio,
    interests: p.interests,
    photo: covered ? null : p.photo,
    photoAdult: p.photoAdult,
    photoCovered: covered && Boolean(p.photo),
    // Solo la distancia: las coordenadas de nadie salen del servidor.
    distanceKm: from ? profileDistanceKm(from, p) : null,
    boosted: boostActive(p),
    // Frase que esta persona te dejó con su Super Like (si te dio uno).
    superlikeMessage: extra?.superlikeMessage || undefined,
  };
}

function myProfileView(p: Profile | null) {
  if (!p) return null;
  return {
    ...publicProfile(p, null, { adultVisible: true }), seeking: p.seeking, hidden: p.hidden,
    showAdultContent: p.showAdultContent,
    hasGps: p.lat != null && p.lng != null,
    incognito: p.incognito, exploreZone: p.exploreZone, boostUntil: p.boostUntil,
  };
}

function accountView(a: Account) {
  return {
    id: a.id,
    email: a.email,
    premium: isPremium(a),
    premiumUntil: a.premiumUntil,
    freeForever: a.freeForever,
  };
}

// --- Estado público ---
app.get(
  "/api/state",
  wrap(async (_req, res) => {
    const settings = await effectiveSettings();
    res.json({
      ok: true,
      app: "Citas Cancún",
      zones: Object.entries(ZONES).map(([key, z]) => ({ key, label: z.label, city: z.city })),
      cities: [...CITIES],
      premiumPrice: settings.premiumPrice,
      boostPrice: settings.boostPrice,
      passportZones: Object.entries(PASSPORT_ZONES).map(([key, label]) => ({ key, label })),
      saleMode: settings.saleMode,
      clabe: settings.saleMode ? settings.clabe : null,
      concept: "citas",
      stripeLinkPremium: settings.saleMode ? settings.stripeLinkPremium : null,
      hasPin: Boolean(settings.creatorPinHash),
      users: await store.countProfiles(),
      visits: (await store.visitStats(dayKey(new Date()), dayKey(new Date()))).total,
    });
  }),
);

// --- Contador de visitas (orden de Salvador 2026-12-13) ---
// Cada visita cuenta una vez por aparato cada 30 minutos: el cliente
// manda su identificador guardado y el servidor guarda solo su hash.
app.post(
  "/api/visit",
  wrap(async (req, res) => {
    const visitorId = (req.body as { visitorId?: unknown })?.visitorId;
    if (typeof visitorId !== "string" || visitorId.length < 8 || visitorId.length > 128) {
      return bad(res, 400, "Falta el identificador de visita.");
    }
    const result = await store.recordVisit(
      hashToken(visitorId), dayKey(new Date()), VISIT_COOLDOWN_MINUTES);
    res.json({ ok: true, counted: result.counted, visits: result.total, visitsToday: result.today });
  }),
);

// --- Registro / acceso con correo + código ---
app.post(
  "/api/auth/request-code",
  wrap(async (req, res) => {
    const emailRaw = (req.body as { email?: unknown })?.email;
    if (!isValidEmail(emailRaw)) return bad(res, 400, "Escribe un correo válido.");
    const email = normEmail(emailRaw);
    const code = newAccessCode();
    await store.createLoginCode(email, hashSecret(code), new Date(Date.now() + LOGIN_CODE_MINUTES * 60 * 1000).toISOString());
    const sent = await sendLoginCodeEmail(email, code);
    // En desarrollo local (sin Brevo y fuera de producción) el código se
    // devuelve para poder probar; en producción nunca sale en la respuesta.
    const devCode = !sent && process.env.NODE_ENV !== "production" ? code : undefined;
    res.json({
      ok: true,
      sent,
      message: sent
        ? "Te enviamos un código de 6 dígitos a tu correo."
        : "Código generado. Si no llega el correo, revisa spam o inténtalo de nuevo.",
      ...(devCode ? { devCode } : {}),
    });
  }),
);

app.post(
  "/api/auth/verify-code",
  wrap(async (req, res) => {
    const { email: emailRaw, code } = (req.body ?? {}) as { email?: unknown; code?: unknown };
    if (!isValidEmail(emailRaw) || typeof code !== "string") return bad(res, 400, "Falta el correo o el código.");
    const email = normEmail(emailRaw);
    const row = await store.latestLoginCode(email);
    if (!row || row.usedAt) return bad(res, 400, "Pide un código nuevo.");
    if (new Date(row.expiresAt).getTime() < Date.now()) return bad(res, 400, "El código venció. Pide uno nuevo.");
    if (row.attempts >= LOGIN_CODE_MAX_ATTEMPTS) return bad(res, 429, "Demasiados intentos. Pide un código nuevo.");
    if (!verifySecret(code.trim(), row.codeHash)) {
      await store.bumpLoginAttempts(row.id);
      return bad(res, 400, "Código incorrecto.");
    }
    await store.markLoginCodeUsed(row.id);
    const account = await store.getOrCreateAccount(email);
    if (account.banned) return bad(res, 403, "Tu cuenta fue suspendida por reportes de la comunidad.");
    const token = newSessionToken();
    const days = account.freeForever ? FOUNDER_SESSION_DAYS : SESSION_DAYS;
    // Sesión por aparato: entrar aquí no cierra la sesión de otro teléfono.
    await store.createSession(account.id, hashToken(token), daysFromNow(days));
    setSessionCookie(req, res, token, days);
    const profile = await store.getProfile(account.id);
    res.json({ ok: true, token, account: accountView(account), profile: myProfileView(profile) });
  }),
);

app.post(
  "/api/auth/logout",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const token = requestToken(req);
    if (token) await store.deleteSession(hashToken(token)); // solo este aparato
    clearSessionCookie(res);
    res.json({ ok: true });
  }),
);

app.get(
  "/api/me",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const profile = await store.getProfile(account.id);
    res.json({
      ok: true, account: accountView(account), profile: myProfileView(profile),
      boostUntil: profile?.boostUntil ?? null,
      freeBoostAvailable: freeBoostAvailable(account, profile),
      ...(await swipeAllowance(account)),
    });
  }),
);

// --- Perfil (solo 18+, zona y GPS opcional) ---
app.post(
  "/api/profile",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const b = (req.body ?? {}) as Record<string, unknown>;
    const name = typeof b.name === "string" ? b.name.trim() : "";
    const age = Number(b.age);
    const gender = String(b.gender ?? "");
    const seeking = String(b.seeking ?? "");
    const zone = String(b.zone ?? "");
    const intention = String(b.intention ?? "");
    const bio = typeof b.bio === "string" ? b.bio.trim().slice(0, 500) : "";
    const interests = Array.isArray(b.interests)
      ? b.interests.filter((x): x is string => typeof x === "string").map((x) => x.trim().slice(0, 30)).filter(Boolean).slice(0, 10)
      : [];
    const photo = typeof b.photo === "string" && b.photo.length > 0 ? b.photo : null;
    const photoAdult = photo ? b.photoAdult === true : false;
    const hidden = b.hidden === true;
    // GPS opcional: sin lat/lng en el cuerpo se conserva el guardado;
    // lat/lng en null lo quita; con números se guarda redondeado a ~1 km.
    const existing = await store.getProfile(account.id);
    let lat: number | null = existing?.lat ?? null;
    let lng: number | null = existing?.lng ?? null;
    if ("lat" in b || "lng" in b) {
      if (b.lat == null && b.lng == null) {
        lat = null;
        lng = null;
      } else {
        const la = Number(b.lat);
        const ln = Number(b.lng);
        if (!Number.isFinite(la) || !Number.isFinite(ln) || la < -90 || la > 90 || ln < -180 || ln > 180) {
          return bad(res, 400, "Ubicación no válida.");
        }
        lat = roundGps(la);
        lng = roundGps(ln);
      }
    }
    if (name.length < 2 || name.length > 40) return bad(res, 400, "Escribe tu nombre (2 a 40 letras).");
    if (!Number.isInteger(age) || age < 18) return bad(res, 400, "Citas Cancún es solo para mayores de 18 años.");
    if (age > 99) return bad(res, 400, "Edad no válida.");
    if (!["mujer", "hombre", "otro"].includes(gender)) return bad(res, 400, "Elige cómo te identificas.");
    if (!["mujeres", "hombres", "todos"].includes(seeking)) return bad(res, 400, "Elige a quién buscas.");
    if (!ZONES[zone]) return bad(res, 400, "Elige tu lugar y tu zona (Cancún, Playa del Carmen o Tulum).");
    if (!["relacion", "salir", "amistad"].includes(intention)) return bad(res, 400, "Elige qué buscas.");
    if (photo) {
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(photo)) return bad(res, 400, "La foto debe ser JPG, PNG o WebP.");
      if (photo.length > MAX_PHOTO_CHARS) return bad(res, 400, "La foto es muy pesada. Usa una más ligera.");
    }
    const saved = await store.saveProfile(account.id, {
      name, age, gender, seeking, zone, lat, lng, intention, bio, interests, photo, photoAdult,
      // El ajuste de ver contenido de adultos se conserva si no viene.
      showAdultContent: typeof b.showAdultContent === "boolean"
        ? b.showAdultContent : (existing?.showAdultContent ?? false),
      hidden,
    });
    res.json({ ok: true, profile: myProfileView(saved) });
  }),
);

// --- Descubrir: deslizar por distancia, filtros y cerca de ti ---
function wantsGender(seeking: string, gender: string): boolean {
  if (seeking === "todos") return true;
  if (seeking === "mujeres") return gender === "mujer";
  if (seeking === "hombres") return gender === "hombre";
  return false;
}

async function discoverable(account: Account, me: Profile): Promise<Profile[]> {
  const [profiles, mySwipes, blockedByMe, blockedMe] = await Promise.all([
    store.listProfiles(),
    store.listSwipesFrom(account.id),
    store.listBlocksFrom(account.id),
    store.listBlocksTo(account.id),
  ]);
  const swiped = new Set(mySwipes.map((s) => s.toAccountId));
  // Incógnito: esa persona solo aparece a quien ella ya dio like.
  const likedMe = new Set((await store.listLikesTo(account.id)).map((x) => x.fromAccountId));
  const blocked = new Set([...blockedByMe, ...blockedMe]);
  // Pasaporte: con zona elegida (Premium) la cola es solo de esa zona.
  const passport = isPremium(account) && me.exploreZone && PASSPORT_ZONES[me.exploreZone]
    ? me.exploreZone : null;
  const out: Profile[] = [];
  for (const p of profiles) {
    if (p.accountId === account.id || p.hidden) continue;
    if (swiped.has(p.accountId) || blocked.has(p.accountId)) continue;
    if (!wantsGender(me.seeking, p.gender)) continue;
    if (!wantsGender(p.seeking, me.gender)) continue;
    // Incógnito: solo aparece a quien ya le dio like.
    if (p.incognito && !likedMe.has(p.accountId)) continue;
    if (passport && !inPassport(p.zone, passport)) continue;
    const other = await store.getAccountById(p.accountId);
    if (!other || other.banned) continue;
    out.push(p);
  }
  // Destacados (Boost activo) primero; después, por distancia.
  out.sort((a, b) => {
    const ba = boostActive(a) ? 0 : 1;
    const bb = boostActive(b) ? 0 : 1;
    if (ba !== bb) return ba - bb;
    return profileDistanceKm(me, a) - profileDistanceKm(me, b);
  });
  return out;
}

app.get(
  "/api/discover",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const maxKm = Number(req.query.maxKm ?? 0);
    const minAge = Number(req.query.minAge ?? 18);
    const maxAge = Number(req.query.maxAge ?? 99);
    const intention = String(req.query.intention ?? "");
    let list = await discoverable(account, me);
    list = list.filter((p) => {
      if (maxKm > 0 && profileDistanceKm(me, p) > maxKm) return false;
      if (p.age < minAge || p.age > maxAge) return false;
      if (intention && p.intention !== intention) return false;
      return true;
    });
    const incoming = new Map(
      (await store.listLikesTo(account.id))
        .filter((x) => x.kind === "superlike" && x.message)
        .map((x) => [x.fromAccountId, x.message]),
    );
    res.json({
      ok: true,
      profiles: list.slice(0, 50).map((p) =>
        publicProfile(p, me, { superlikeMessage: incoming.get(p.accountId) })),
      ...(await swipeAllowance(account)),
    });
  }),
);

app.get(
  "/api/nearby",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const list = await discoverable(account, me);
    res.json({ ok: true, profiles: list.slice(0, 50).map((p) => publicProfile(p, me)) });
  }),
);

// --- Swipe, match, deshacer ---
app.post(
  "/api/swipe",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const { toAccountId, kind, message: rawMessage } = (req.body ?? {}) as
      { toAccountId?: unknown; kind?: unknown; message?: unknown };
    const message = typeof rawMessage === "string" ? rawMessage.trim().slice(0, SUPERLIKE_MESSAGE_MAX) : "";
    const targetId = Number(toAccountId);
    if (!Number.isInteger(targetId) || targetId === account.id) return bad(res, 400, "Perfil no válido.");
    if (!["pass", "like", "superlike"].includes(String(kind))) return bad(res, 400, "Acción no válida.");
    const targetProfile = await store.getProfile(targetId);
    const targetAccount = await store.getAccountById(targetId);
    if (!targetProfile || !targetAccount || targetAccount.banned) return bad(res, 404, "Ese perfil ya no existe.");
    const blocked = new Set([...(await store.listBlocksFrom(account.id)), ...(await store.listBlocksTo(account.id))]);
    if (blocked.has(targetId)) return bad(res, 403, "No puedes interactuar con ese perfil.");

    // Límite diario: gratis 15 swipes al día (likes, pases y superlike
    // cuentan); Premium desliza sin límite. Superlike gratis: 1 al día.
    const premium = isPremium(account);
    const today = dayKey(new Date());
    const mine = await store.listSwipesFrom(account.id);
    const usedToday = mine.filter((x) => dayKey(new Date(x.createdAt)) === today).length;
    if (!premium && usedToday >= FREE_DAILY_SWIPES) {
      return bad(
        res, 429,
        `Ya usaste tus ${FREE_DAILY_SWIPES} de hoy. Hazte Premium para seguir deslizando sin límite.`,
        { code: "swipe_limit", swipesLeft: 0, dailyLimit: FREE_DAILY_SWIPES },
      );
    }
    if (kind === "superlike") {
      const supersToday = mine.filter(
        (x) => x.kind === "superlike" && dayKey(new Date(x.createdAt)) === today,
      ).length;
      const superLimit = premium ? PREMIUM_DAILY_SUPERLIKES : FREE_DAILY_SUPERLIKES;
      if (supersToday >= superLimit) {
        return bad(res, 429, `Ya usaste tus superlikes de hoy (${superLimit}).`);
      }
    }

    if (message && (kind !== "superlike" || !premium)) {
      return bad(res, 403, "Mandar una frase con tu Super Like es función Premium.");
    }
    await store.upsertSwipe(account.id, targetId, String(kind), kind === "superlike" ? message : "");
    let match = null;
    if (kind === "like" || kind === "superlike") {
      const back = await store.getSwipe(targetId, account.id);
      if (back && (back.kind === "like" || back.kind === "superlike")) {
        const created = await store.createMatch(account.id, targetId);
        match = { id: created.id, profile: publicProfile(targetProfile, me, { adultVisible: me.showAdultContent }) };
      }
    }
    res.json({ ok: true, match, ...(await swipeAllowance(account)) });
  }),
);

app.post(
  "/api/swipe/undo",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    if (!isPremium(account)) return bad(res, 403, "Deshacer el último swipe es función Premium.");
    const last = await store.lastSwipe(account.id);
    if (!last) return bad(res, 400, "No hay swipe que deshacer.");
    await store.deleteSwipe(account.id, last.toAccountId);
    const existing = await store.getMatchBetween(account.id, last.toAccountId);
    if (existing) {
      const messages = await store.listMessages(existing.id);
      if (messages.length === 0) await store.deleteMatch(existing.id);
    }
    const profile = await store.getProfile(last.toAccountId);
    const me = await store.getProfile(account.id);
    res.json({ ok: true, profile: profile ? publicProfile(profile, me) : null });
  }),
);

// Quién te dio like (Premium; gratis solo ve cuántos).
app.get(
  "/api/likes",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const likes = await store.listLikesTo(account.id);
    const blocked = new Set([...(await store.listBlocksFrom(account.id)), ...(await store.listBlocksTo(account.id))]);
    const visible = [];
    for (const like of likes) {
      if (blocked.has(like.fromAccountId)) continue;
      if (await store.getMatchBetween(account.id, like.fromAccountId)) continue;
      const p = await store.getProfile(like.fromAccountId);
      if (p && !p.hidden) {
        visible.push({
          ...publicProfile(p, me, { superlikeMessage: like.message || undefined }),
          superlike: like.kind === "superlike",
        });
      }
    }
    if (!isPremium(account)) {
      // Gratis: solo el conteo y tarjetas borrosas. No sale nombre,
      // foto, edad ni ningún dato que identifique a la persona.
      res.json({
        ok: true, premium: false, count: visible.length, profiles: [],
        blurred: visible.map((v) => ({ blurred: true, superlike: v.superlike })),
      });
      return;
    }
    res.json({ ok: true, premium: true, count: visible.length, profiles: visible });
  }),
);

// --- Matches y chat ---
app.get(
  "/api/matches",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    const matches = await store.listMatches(account.id);
    const out = [];
    for (const m of matches) {
      const otherId = m.accountA === account.id ? m.accountB : m.accountA;
      const profile = await store.getProfile(otherId);
      if (!profile) continue;
      const messages = await store.listMessages(m.id);
      const last = messages[messages.length - 1] ?? null;
      const unread = messages.filter((x) => x.fromAccountId !== account.id && !x.readAt).length;
      out.push({
        id: m.id,
        createdAt: m.createdAt,
        profile: publicProfile(profile, me, { adultVisible: me?.showAdultContent ?? false }),
        lastMessage: last
          ? { body: last.photo && !last.body ? "📷 Foto" : last.body, fromMe: last.fromAccountId === account.id, createdAt: last.createdAt }
          : null,
        unread,
      });
    }
    out.sort((a, b) => String(b.lastMessage?.createdAt ?? b.createdAt).localeCompare(String(a.lastMessage?.createdAt ?? a.createdAt)));
    res.json({ ok: true, matches: out });
  }),
);

async function requireMatch(req: express.Request, res: express.Response, account: Account) {
  const id = Number(req.params.id);
  const match = Number.isInteger(id) ? await store.getMatch(id) : null;
  if (!match || (match.accountA !== account.id && match.accountB !== account.id)) {
    bad(res, 404, "Esa conversación ya no existe.");
    return null;
  }
  return match;
}

app.get(
  "/api/matches/:id/messages",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const match = await requireMatch(req, res, account);
    if (!match) return;
    await store.markMessagesRead(match.id, account.id);
    const me = await store.getProfile(account.id);
    const messages = await store.listMessages(match.id);
    res.json({
      ok: true,
      messages: messages.map((m) => {
        const fromMe = m.fromAccountId === account.id;
        // Foto de adultos ajena: tapada si no activó ver contenido de adultos.
        const covered = Boolean(m.photo && m.photoAdult && !fromMe && !me?.showAdultContent);
        return {
          id: m.id, body: m.body, fromMe, createdAt: m.createdAt,
          photo: covered ? null : m.photo, photoAdult: m.photoAdult, photoCovered: covered,
        };
      }),
    });
  }),
);

app.post(
  "/api/matches/:id/messages",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const match = await requireMatch(req, res, account);
    if (!match) return;
    const b = (req.body ?? {}) as { body?: unknown; photo?: unknown; photoAdult?: unknown };
    const body = typeof b.body === "string" ? b.body.trim().slice(0, 1000) : "";
    const photo = typeof b.photo === "string" && b.photo.length > 0 ? b.photo : null;
    const photoAdult = photo ? b.photoAdult === true : false;
    if (!body && !photo) return bad(res, 400, "Escribe un mensaje o manda una foto.");
    if (photo) {
      if (!/^data:image\/(jpeg|png|webp);base64,/.test(photo)) return bad(res, 400, "La foto debe ser JPG, PNG o WebP.");
      if (photo.length > MAX_PHOTO_CHARS) return bad(res, 400, "La foto es muy pesada. Usa una más ligera.");
    }
    const saved = await store.addMessage(match.id, account.id, body, photo, photoAdult);
    res.status(201).json({
      ok: true,
      message: {
        id: saved.id, body: saved.body, fromMe: true, createdAt: saved.createdAt,
        photo: saved.photo, photoAdult: saved.photoAdult, photoCovered: false,
      },
    });
    // Aviso al otro: push con la app cerrada (sin correo por mensaje).
    // El aviso nunca lleva la foto ni su contenido.
    const otherId = match.accountA === account.id ? match.accountB : match.accountA;
    const myProfile = await store.getProfile(account.id);
    void pushNewMessage(otherId, myProfile?.name ?? "tu match", body || "📷 Te envió una foto", match.id);
  }),
);

// --- Avisos push web (mensaje nuevo con la app cerrada) ---
app.get(
  "/api/push/vapid-public-key",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const keys = await vapidKeys();
    res.json({ ok: true, publicKey: keys.publicKey });
  }),
);

app.post(
  "/api/push/subscribe",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const b = (req.body ?? {}) as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } };
    const endpoint = typeof b.endpoint === "string" ? b.endpoint : "";
    const p256dh = typeof b.keys?.p256dh === "string" ? b.keys.p256dh : "";
    const auth = typeof b.keys?.auth === "string" ? b.keys.auth : "";
    if (!endpoint.startsWith("https://") || endpoint.length > 2000 || !p256dh || !auth) {
      return bad(res, 400, "Suscripción de avisos no válida.");
    }
    await store.savePushSubscription(account.id, endpoint, p256dh, auth);
    res.json({ ok: true });
  }),
);

app.post(
  "/api/push/unsubscribe",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const endpoint = typeof (req.body as { endpoint?: unknown })?.endpoint === "string"
      ? String((req.body as { endpoint: string }).endpoint) : "";
    if (endpoint) await store.deletePushSubscription(endpoint);
    res.json({ ok: true });
  }),
);

app.post(
  "/api/matches/:id/unmatch",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const match = await requireMatch(req, res, account);
    if (!match) return;
    await store.deleteMatch(match.id);
    res.json({ ok: true });
  }),
);

// --- Reportar y bloquear ---
app.post(
  "/api/report",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const { toAccountId, reason, detail, block } = (req.body ?? {}) as Record<string, unknown>;
    const targetId = Number(toAccountId);
    if (!Number.isInteger(targetId) || targetId === account.id) return bad(res, 400, "Perfil no válido.");
    const reasonText = typeof reason === "string" ? reason.trim().slice(0, 80) : "";
    if (!reasonText) return bad(res, 400, "Elige el motivo del reporte.");
    await store.addReport(account.id, targetId, reasonText, typeof detail === "string" ? detail.trim().slice(0, 500) : "");
    if (block !== false) {
      await store.addBlock(account.id, targetId);
      const match = await store.getMatchBetween(account.id, targetId);
      if (match) await store.deleteMatch(match.id);
    }
    res.json({ ok: true, message: "Reporte enviado. Gracias por cuidar la comunidad." });
  }),
);

app.post(
  "/api/block",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const targetId = Number((req.body as { toAccountId?: unknown })?.toAccountId);
    if (!Number.isInteger(targetId) || targetId === account.id) return bad(res, 400, "Perfil no válido.");
    await store.addBlock(account.id, targetId);
    const match = await store.getMatchBetween(account.id, targetId);
    if (match) await store.deleteMatch(match.id);
    res.json({ ok: true });
  }),
);

// --- Incógnito y pasaporte por zonas (Premium) ---
app.post(
  "/api/profile/incognito",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    if (!isPremium(account)) return bad(res, 403, "El modo incógnito es función Premium.");
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const enabled = (req.body as { enabled?: unknown })?.enabled === true;
    const saved = await store.patchProfileExtras(account.id, { incognito: enabled });
    res.json({ ok: true, incognito: saved?.incognito ?? enabled });
  }),
);

// Ajuste «ver contenido de adultos» (gratis, solo 18+): destapa fotos
// marcadas de adultos de tus matches y del chat.
app.post(
  "/api/profile/adult-content",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const enabled = (req.body as { enabled?: unknown })?.enabled === true;
    const saved = await store.patchProfileExtras(account.id, { showAdultContent: enabled });
    res.json({ ok: true, showAdultContent: saved?.showAdultContent ?? enabled });
  }),
);

app.post(
  "/api/profile/explore-zone",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    const zoneRaw = (req.body as { zone?: unknown })?.zone;
    const zone = typeof zoneRaw === "string" && zoneRaw ? zoneRaw : null;
    if (zone && !PASSPORT_ZONES[zone]) return bad(res, 400, "Esa zona no está en el pasaporte.");
    if (zone && !isPremium(account)) {
      return bad(res, 403, "Deslizar en otra zona es función Premium.");
    }
    const saved = await store.patchProfileExtras(account.id, { exploreZone: zone });
    res.json({
      ok: true, exploreZone: saved?.exploreZone ?? null,
      exploreZoneLabel: zone ? PASSPORT_ZONES[zone] : null,
    });
  }),
);

// --- Boost: destacar el perfil 30 minutos ---
// Premium: 1 gratis cada 30 días. Suelto: $29 por tarjeta (enlace
// Stripe STRIPE_LINK_BOOST) o transferencia concepto «citas» monto $29;
// la detección SPEI distingue por monto (29 Boost, 79 Premium).
app.post(
  "/api/boost",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const me = await store.getProfile(account.id);
    if (!me) return bad(res, 400, "Primero crea tu perfil.");
    if (boostActive(me)) {
      res.json({ ok: true, active: true, boostUntil: me.boostUntil, note: "Tu perfil ya está destacado." });
      return;
    }
    if (freeBoostAvailable(account, me)) {
      const until = await activateBoost(account.id);
      await store.patchProfileExtras(account.id, { boostFreeUsedAt: new Date().toISOString() });
      res.json({
        ok: true, active: true, boostUntil: until, free: true,
        note: "🔥 Boost gratis de Premium activado: tu perfil sale primero por 30 minutos.",
      });
      return;
    }
    const settings = await effectiveSettings();
    if (!settings.saleMode) return bad(res, 403, "La venta aún no está encendida.");
    const method = String((req.body as { method?: unknown })?.method ?? "");
    if (!["stripe", "spei"].includes(method)) {
      return bad(res, 400, "Elige cómo pagar tu Boost.", { code: "boost_pay", amount: settings.boostPrice });
    }
    if (method === "stripe" && !settings.stripeLinkBoost) {
      return bad(res, 503, "El pago con tarjeta del Boost aún no está configurado. Usa transferencia.");
    }
    if (method === "spei" && !settings.clabe) {
      return bad(res, 503, "La transferencia aún no está configurada.");
    }
    const payment = await store.createPayment({
      folio: newFolio(),
      accountId: account.id,
      email: account.email,
      kind: "boost",
      amount: settings.boostPrice,
      method,
    });
    res.status(201).json({
      ok: true, active: false,
      folio: payment.folio, amount: payment.amount, method,
      stripeLink: method === "stripe" ? settings.stripeLinkBoost : null,
      clabe: method === "spei" ? settings.clabe : null,
      concept: "citas",
      note:
        method === "stripe"
          ? "Paga con el mismo correo de tu cuenta y tu Boost se activa solo."
          : `Transfiere $${settings.boostPrice} exactos con concepto «citas» y tu Boost se activa solo en minutos.`,
    });
  }),
);

// --- Premium: pagar con tarjeta (enlace Stripe) o transferencia SPEI ---
app.post(
  "/api/premium/checkout",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const settings = await effectiveSettings();
    if (!settings.saleMode) return bad(res, 403, "La venta de Premium aún no está encendida.");
    if (account.freeForever) return bad(res, 400, "Eres fundador: tu Premium es gratis de por vida.");
    const method = String((req.body as { method?: unknown })?.method ?? "");
    if (!["stripe", "spei"].includes(method)) return bad(res, 400, "Elige cómo pagar.");
    if (method === "stripe" && !settings.stripeLinkPremium) {
      return bad(res, 503, "El pago con tarjeta aún no está configurado. Usa transferencia.");
    }
    if (method === "spei" && !settings.clabe) {
      return bad(res, 503, "La transferencia aún no está configurada.");
    }
    const payment = await store.createPayment({
      folio: newFolio(),
      accountId: account.id,
      email: account.email,
      kind: "premium",
      amount: settings.premiumPrice,
      method,
    });
    res.status(201).json({
      ok: true,
      folio: payment.folio,
      amount: payment.amount,
      method,
      stripeLink: method === "stripe" ? settings.stripeLinkPremium : null,
      clabe: method === "spei" ? settings.clabe : null,
      concept: "citas",
      note:
        method === "stripe"
          ? "Paga con el mismo correo de tu cuenta para que se active solo."
          : "Transfiere el monto exacto con concepto «citas» y se activa solo en minutos.",
    });
  }),
);

app.get(
  "/api/premium/status",
  wrap(async (req, res) => {
    const account = await requireAccount(req, res);
    if (!account) return;
    const payments = await store.listPaymentsByEmail(account.email);
    res.json({
      ok: true,
      premium: isPremium(account),
      premiumUntil: account.premiumUntil,
      freeForever: account.freeForever,
      pending: payments.some((p) => p.status === "pending"),
    });
  }),
);

// --- Panel del fundador (PIN; la primera vez se crea) ---
async function requireCreator(req: express.Request, res: express.Response): Promise<boolean> {
  const settings = await store.getSettings();
  const pin = String((req.body as { pin?: unknown })?.pin ?? req.headers["x-creator-pin"] ?? "");
  if (!settings.creatorPinHash) {
    bad(res, 400, "Aún no hay PIN del fundador. Créalo guardando los ajustes por primera vez.");
    return false;
  }
  if (!verifySecret(pin, settings.creatorPinHash)) {
    bad(res, 403, "PIN incorrecto.");
    return false;
  }
  return true;
}

app.post(
  "/api/creator/settings",
  wrap(async (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const settings = await store.getSettings();
    const pin = typeof body.pin === "string" ? body.pin : "";
    if (settings.creatorPinHash) {
      if (!verifySecret(pin, settings.creatorPinHash)) return bad(res, 403, "PIN incorrecto.");
    } else {
      if (pin.length < 4) return bad(res, 400, "El PIN debe tener al menos 4 dígitos.");
      await store.saveSettings({ creatorPinHash: hashSecret(pin) });
    }
    const patch: Record<string, unknown> = {};
    if (Number.isInteger(Number(body.premiumPrice)) && Number(body.premiumPrice) >= 1 && Number(body.premiumPrice) <= 10000) {
      patch.premiumPrice = Number(body.premiumPrice);
    }
    if (Number.isInteger(Number(body.boostPrice)) && Number(body.boostPrice) >= 1 && Number(body.boostPrice) <= 10000) {
      patch.boostPrice = Number(body.boostPrice);
    }
    for (const field of ["stripeLinkPremium", "stripeLinkBoost", "clabe"] as const) {
      if (typeof body[field] === "string") patch[field] = (body[field] as string).trim() || null;
    }
    if (typeof body.saleMode === "boolean") patch.saleMode = body.saleMode;
    if (typeof body.newPin === "string" && body.newPin.length >= 4) {
      patch.creatorPinHash = hashSecret(body.newPin);
    }
    const saved = await store.saveSettings(patch as never);
    res.json({
      ok: true,
      premiumPrice: saved.premiumPrice,
      saleMode: saved.saleMode,
      hasClabe: Boolean(saved.clabe),
      hasStripeLink: Boolean(saved.stripeLinkPremium),
    });
  }),
);

app.post(
  "/api/creator/stats",
  wrap(async (req, res) => {
    if (!(await requireCreator(req, res))) return;
    const settings = await effectiveSettings();
    const pending = await store.listPayments("pending");
    const reports = await store.listReports("pending");
    const reportViews = [];
    for (const r of reports.slice(0, 50)) {
      const from = await store.getProfile(r.fromAccountId);
      const to = await store.getProfile(r.toAccountId);
      const toAccount = await store.getAccountById(r.toAccountId);
      reportViews.push({
        id: r.id, reason: r.reason, detail: r.detail, createdAt: r.createdAt,
        fromName: from?.name ?? `#${r.fromAccountId}`,
        toName: to?.name ?? `#${r.toAccountId}`,
        toAccountId: r.toAccountId,
        toEmail: toAccount?.email ?? null,
        toBanned: toAccount?.banned ?? false,
      });
    }
    const todayKey = dayKey(new Date());
    const weekAgoKey = dayKey(new Date(Date.now() - 6 * 24 * 3600 * 1000));
    const visits = await store.visitStats(todayKey, weekAgoKey);
    res.json({
      ok: true,
      visitsTotal: visits.total,
      visitsToday: visits.today,
      visitsLast7: visits.last7,
      accounts: await store.countAccounts(),
      profiles: await store.countProfiles(),
      paymentsTotal: await store.countPayments(),
      paymentsConfirmed: await store.countPayments("confirmed"),
      paymentsPending: pending.length,
      pendingPayments: pending.map((p) => ({ id: p.id, folio: p.folio, email: p.email, amount: p.amount, method: p.method, kind: p.kind })),
      reportsPending: reports.length,
      reports: reportViews,
      premiumPrice: settings.premiumPrice,
      boostPrice: settings.boostPrice,
      saleMode: settings.saleMode,
      hasClabe: Boolean(settings.clabe),
      hasStripeLink: Boolean(settings.stripeLinkPremium),
      hasStripeLinkBoost: Boolean(settings.stripeLinkBoost),
      mailConfigured: mailConfigured(),
    });
  }),
);

// Confirmar o rechazar un pago a mano (respaldo si la detección falla).
app.post(
  "/api/creator/decide-payment",
  wrap(async (req, res) => {
    if (!(await requireCreator(req, res))) return;
    const { paymentId, approve } = (req.body ?? {}) as { paymentId?: unknown; approve?: unknown };
    const id = Number(paymentId);
    if (!Number.isInteger(id)) return bad(res, 400, "Pago no válido.");
    if (approve === true) {
      const done = await confirmPayment(id, "manual");
      if (!done) return bad(res, 404, "Ese pago ya no está pendiente.");
    } else {
      await store.updatePayment(id, { status: "rejected" });
    }
    res.json({ ok: true });
  }),
);

// Revisar un reporte y, si hace falta, suspender la cuenta reportada.
app.post(
  "/api/creator/decide-report",
  wrap(async (req, res) => {
    if (!(await requireCreator(req, res))) return;
    const { reportId, ban } = (req.body ?? {}) as { reportId?: unknown; ban?: unknown };
    const id = Number(reportId);
    if (!Number.isInteger(id)) return bad(res, 400, "Reporte no válido.");
    const reports = await store.listReports();
    const report = reports.find((r) => r.id === id);
    if (!report) return bad(res, 404, "Ese reporte ya no existe.");
    await store.setReportStatus(id, "reviewed");
    if (ban === true) await store.setBanned(report.toAccountId, true);
    res.json({ ok: true });
  }),
);

// Fundador gratis de por vida: se marca por correo desde el panel.
app.post(
  "/api/creator/grant-founder",
  wrap(async (req, res) => {
    if (!(await requireCreator(req, res))) return;
    const emailRaw = (req.body as { email?: unknown })?.email;
    if (!isValidEmail(emailRaw)) return bad(res, 400, "Escribe el correo del fundador.");
    const account = await store.getOrCreateAccount(normEmail(emailRaw));
    await store.setFreeForever(account.id, true);
    res.json({ ok: true, email: account.email, freeForever: true });
  }),
);

// --- Revisión automática de pagos SPEI (cron) ---
app.post(
  "/api/cron/sweep",
  wrap(async (req, res) => {
    const secret = String((req.body as { secret?: unknown })?.secret ?? req.headers["x-cron-secret"] ?? "");
    if (!process.env.CRON_SECRET || secret !== process.env.CRON_SECRET) {
      return bad(res, 403, "Sin autorización.");
    }
    const settings = await effectiveSettings();
    const notices = await pollSpeiNotices(store);
    const pending = [...notices];
    for (const n of await store.listUnprocessedNotices()) {
      if (!pending.some((x) => x.messageId === n.messageId)) {
        pending.push({
          messageId: n.messageId, amountMxn: n.amountMxn, concept: n.concept,
          senderName: n.senderName, bankReference: n.bankReference,
          trackingKey: n.trackingKey, movementId: n.movementId,
        });
      }
    }
    const sevenDaysAgo = Date.now() - 7 * 24 * 3600 * 1000;
    let activated = 0;
    for (const notice of pending) {
      if (notice.amountMxn !== settings.premiumPrice && notice.amountMxn !== settings.boostPrice) continue;
      const candidates = (await store.listPayments("pending")).filter(
        (p) => p.amount === notice.amountMxn && new Date(p.createdAt).getTime() >= sevenDaysAgo,
      );
      if (candidates.length !== 1) continue; // 0 o varios: lo decide el fundador
      const done = await confirmPayment(candidates[0].id, "spei");
      if (done) {
        activated++;
        const stored = await store.getBankNotice(notice.messageId);
        if (stored) await store.markBankNoticeProcessed(stored.id);
      }
    }
    res.json({ ok: true, noticesFound: notices.length, activated });
  }),
);

// --- Cliente compilado ---
const here = path.dirname(fileURLToPath(import.meta.url));
const candidates = [
  path.resolve(here, "../../client/dist"),
  path.resolve(here, "../../../../client/dist"),
];
const clientDist = candidates.find((c) => existsSync(path.join(c, "index.html")));
if (clientDist) {
  app.use(
    express.static(clientDist, {
      setHeaders: (res, filePath) => {
        if (filePath.endsWith("index.html")) {
          res.setHeader("Cache-Control", "no-cache");
        } else if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
        }
      },
    }),
  );
  app.get("*", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.sendFile(path.join(clientDist, "index.html"));
  });
} else {
  app.get("/", (_req, res) =>
    res.send("<h1>Citas Cancún</h1><p>El cliente aún no está compilado. Ejecuta <code>npm run build</code>.</p>"),
  );
}

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error("[error]", err);
  res.status(500).json({ ok: false, error: "Error interno del servidor." });
});

const port = Number(process.env.PORT || 3000);
store
  .init()
  .then(() => {
    app.listen(port, () => console.log(`Citas Cancún en puerto ${port} (store: ${store.kind})`));
  })
  .catch((err) => {
    console.error("[store] No se pudo iniciar la base de datos:", err);
    process.exit(1);
  });
