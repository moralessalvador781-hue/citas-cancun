// Citas Cancún — cliente de la API del servidor propio.
const TOKEN_KEY = "citas-cancun-token";
const PIN_KEY = "citas-cancun-creator-pin";
const EMAIL_KEY = "citas-cancun-email";
const ADULT_KEY = "citas-cancun-adult";

// La sesión se guarda en el teléfono: al abrir la app entra directo,
// sin pedir correo ni código otra vez. Se guarda en localStorage Y en
// cookie de respaldo: en iPhone el localStorage se pierde al cambiar
// entre Safari y la app instalada (o lo borra el sistema), y la cookie
// que pone el servidor (citas_token, HttpOnly) es la que de verdad
// mantiene la sesión aunque todo lo demás se borre.
function lsGet(key: string): string {
  try { return localStorage.getItem(key) ?? ""; } catch { return ""; }
}
function lsSet(key: string, value: string): void {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch { /* la cookie de respaldo sigue valiendo */ }
}
function cookieGet(name: string): string {
  const hit = document.cookie.split("; ").find((c) => c.startsWith(`${name}=`));
  return hit ? decodeURIComponent(hit.slice(name.length + 1)) : "";
}
function cookieSet(name: string, value: string): void {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  document.cookie = value
    ? `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${400 * 86400}; SameSite=Lax${secure}`
    : `${name}=; Path=/; Max-Age=0; SameSite=Lax${secure}`;
}
/** Lee de localStorage; si ahí se perdió, rescata de la cookie y lo repone. */
function savedValue(key: string, cookie: string): string {
  const fromLs = lsGet(key);
  if (fromLs) return fromLs;
  const fromCookie = cookieGet(cookie);
  if (fromCookie) lsSet(key, fromCookie);
  return fromCookie;
}
function saveValue(key: string, cookie: string, value: string): void {
  lsSet(key, value);
  cookieSet(cookie, value);
}

export function getEmail(): string {
  return savedValue(EMAIL_KEY, "citas_email");
}
export function setEmail(email: string): void {
  if (email) saveValue(EMAIL_KEY, "citas_email", email);
}
export function getAdultConfirmed(): boolean {
  return savedValue(ADULT_KEY, "citas_adult") === "1";
}
export function setAdultConfirmed(): void {
  saveValue(ADULT_KEY, "citas_adult", "1");
}

/** Error con status HTTP: 0 = sin conexión (servidor despertando). */
export class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function getToken(): string {
  return savedValue(TOKEN_KEY, "citas_token_js");
}
export function setToken(token: string): void {
  saveValue(TOKEN_KEY, "citas_token_js", token);
}
export function getPin(): string {
  return lsGet(PIN_KEY);
}
export function setPin(pin: string): void {
  lsSet(PIN_KEY, pin);
}

export type Zone = { key: string; label: string; city?: string };
export type PublicState = {
  ok: boolean;
  zones: Zone[];
  cities?: string[];
  premiumPrice: number;
  boostPrice: number;
  passportZones: Zone[];
  saleMode: boolean;
  clabe: string | null;
  concept: string;
  stripeLinkPremium: string | null;
  hasPin: boolean;
  users: number;
  visits?: number; // contador de visitas (prueba social en la portada)
};
export type Account = {
  id: number;
  email: string;
  premium: boolean;
  premiumUntil: string | null;
  freeForever: boolean;
};
export type Profile = {
  accountId: number;
  name: string;
  age: number;
  gender: string;
  zone: string;
  zoneLabel: string;
  city?: string;
  intention: string;
  bio: string;
  interests: string[];
  photo: string | null;
  photoAdult?: boolean; // foto marcada contenido de adultos
  photoCovered?: boolean; // tapada: sin match o sin ajuste activado
  showAdultContent?: boolean; // solo en mi perfil
  distanceKm: number | null;
  seeking?: string;
  hidden?: boolean;
  hasGps?: boolean; // solo en mi perfil: si tengo GPS guardado
  superlike?: boolean;
  boosted?: boolean;
  superlikeMessage?: string; // frase que te dejó con su Super Like
  incognito?: boolean; // solo en mi perfil
  exploreZone?: string | null; // solo en mi perfil (pasaporte)
  boostUntil?: string | null; // solo en mi perfil
};
export type MatchView = {
  id: number;
  createdAt: string;
  profile: Profile;
  lastMessage: { body: string; fromMe: boolean; createdAt: string } | null;
  unread: number;
};
export type ChatMessage = {
  id: number; body: string; fromMe: boolean; createdAt: string;
  photo?: string | null; photoAdult?: boolean; photoCovered?: boolean;
};

async function call<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(path, { ...options, headers: { ...headers, ...(options.headers as object) } });
  } catch {
    throw new ApiError("Sin conexión con el servidor.", 0);
  }
  const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; code?: string };
  if (!res.ok || data.ok === false) {
    throw new ApiError(data.error ?? "Algo salió mal. Inténtalo de nuevo.", res.status, data.code);
  }
  return data as T;
}

export type SwipeAllowance = {
  premium: boolean;
  usedToday: number;
  swipesLeft: number | null; // null = sin límite (Premium)
  dailyLimit: number;
};

const post = <T>(path: string, body: unknown) =>
  call<T>(path, { method: "POST", body: JSON.stringify(body) });

// Contador de visitas: identificador del aparato guardado en el teléfono;
// no se manda ningún dato personal y no pide permisos.
const VISITOR_KEY = "citas-cancun-visitor";
const VISIT_AT_KEY = "citas-cancun-visit-at";
export function shouldCountVisit(): boolean {
  const last = Number(lsGet(VISIT_AT_KEY) || 0);
  return Date.now() - last >= 30 * 60 * 1000;
}
export function visitorId(): string {
  let id = savedValue(VISITOR_KEY, "citas_visitor");
  if (!id) {
    id = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}${Math.random().toString(36).slice(2)}`);
    saveValue(VISITOR_KEY, "citas_visitor", id);
  }
  return id;
}
export function markVisitCounted(): void {
  lsSet(VISIT_AT_KEY, String(Date.now()));
}

export const api = {
  state: () => call<PublicState>("/api/state"),
  recordVisit: (id: string) =>
    post<{ ok: boolean; counted: boolean; visits: number; visitsToday: number }>("/api/visit", { visitorId: id }),
  requestCode: (email: string) =>
    post<{ ok: boolean; sent: boolean; message: string; devCode?: string }>("/api/auth/request-code", { email }),
  verifyCode: (email: string, code: string) =>
    post<{ ok: boolean; token: string; account: Account; profile: Profile | null }>("/api/auth/verify-code", { email, code }),
  logout: () => post<{ ok: boolean }>("/api/auth/logout", {}),
  me: () =>
    call<
      { ok: boolean; account: Account; profile: Profile | null; boostUntil: string | null; freeBoostAvailable: boolean }
      & SwipeAllowance
    >("/api/me"),
  saveProfile: (profile: Record<string, unknown>) =>
    post<{ ok: boolean; profile: Profile }>("/api/profile", profile),
  discover: (filters: { maxKm?: number; minAge?: number; maxAge?: number; intention?: string }) => {
    const q = new URLSearchParams();
    if (filters.maxKm) q.set("maxKm", String(filters.maxKm));
    if (filters.minAge) q.set("minAge", String(filters.minAge));
    if (filters.maxAge) q.set("maxAge", String(filters.maxAge));
    if (filters.intention) q.set("intention", filters.intention);
    return call<{ ok: boolean; profiles: Profile[] } & SwipeAllowance>(`/api/discover?${q.toString()}`);
  },
  nearby: () => call<{ ok: boolean; profiles: Profile[] }>("/api/nearby"),
  swipe: (toAccountId: number, kind: "pass" | "like" | "superlike", message?: string) =>
    post<{ ok: boolean; match: { id: number; profile: Profile } | null } & SwipeAllowance>(
      "/api/swipe", { toAccountId, kind, ...(message ? { message } : {}) },
    ),
  setIncognito: (enabled: boolean) =>
    post<{ ok: boolean; incognito: boolean }>("/api/profile/incognito", { enabled }),
  setExploreZone: (zone: string | null) =>
    post<{ ok: boolean; exploreZone: string | null; exploreZoneLabel: string | null }>(
      "/api/profile/explore-zone", { zone },
    ),
  boost: (method?: "stripe" | "spei") =>
    post<{
      ok: boolean; active: boolean; boostUntil?: string; free?: boolean; note: string;
      folio?: string; amount?: number; stripeLink?: string | null;
      clabe?: string | null; concept?: string;
    }>("/api/boost", method ? { method } : {}),
  pushVapidKey: () => call<{ ok: boolean; publicKey: string }>("/api/push/vapid-public-key"),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    post<{ ok: boolean }>("/api/push/subscribe", sub),
  pushUnsubscribe: (endpoint: string) => post<{ ok: boolean }>("/api/push/unsubscribe", { endpoint }),
  undoSwipe: () => post<{ ok: boolean; profile: Profile | null }>("/api/swipe/undo", {}),
  likes: () =>
    call<{
      ok: boolean; premium: boolean; count: number; profiles: Profile[];
      blurred?: { blurred: true; superlike: boolean }[];
    }>("/api/likes"),
  matches: () => call<{ ok: boolean; matches: MatchView[] }>("/api/matches"),
  messages: (matchId: number) =>
    call<{ ok: boolean; messages: ChatMessage[] }>(`/api/matches/${matchId}/messages`),
  sendMessage: (matchId: number, body: string, photo?: string | null, photoAdult?: boolean) =>
    post<{ ok: boolean; message: ChatMessage }>(
      `/api/matches/${matchId}/messages`,
      { body, ...(photo ? { photo, photoAdult: Boolean(photoAdult) } : {}) },
    ),
  setAdultContent: (enabled: boolean) =>
    post<{ ok: boolean; showAdultContent: boolean }>("/api/profile/adult-content", { enabled }),
  unmatch: (matchId: number) => post<{ ok: boolean }>(`/api/matches/${matchId}/unmatch`, {}),
  report: (toAccountId: number, reason: string, detail: string) =>
    post<{ ok: boolean; message: string }>("/api/report", { toAccountId, reason, detail, block: true }),
  block: (toAccountId: number) => post<{ ok: boolean }>("/api/block", { toAccountId }),
  premiumCheckout: (method: "stripe" | "spei") =>
    post<{
      ok: boolean; folio: string; amount: number; method: string;
      stripeLink: string | null; clabe: string | null; concept: string; note: string;
    }>("/api/premium/checkout", { method }),
  premiumStatus: () =>
    call<{ ok: boolean; premium: boolean; premiumUntil: string | null; freeForever: boolean; pending: boolean }>(
      "/api/premium/status",
    ),
  creatorSettings: (body: Record<string, unknown>) =>
    post<{ ok: boolean; premiumPrice: number; saleMode: boolean; hasClabe: boolean; hasStripeLink: boolean }>(
      "/api/creator/settings", body),
  creatorStats: (pin: string) => post<Record<string, unknown>>("/api/creator/stats", { pin }),
  creatorDecidePayment: (pin: string, paymentId: number, approve: boolean) =>
    post<{ ok: boolean }>("/api/creator/decide-payment", { pin, paymentId, approve }),
  creatorDecideReport: (pin: string, reportId: number, ban: boolean) =>
    post<{ ok: boolean }>("/api/creator/decide-report", { pin, reportId, ban }),
  creatorGrantFounder: (pin: string, email: string) =>
    post<{ ok: boolean; email: string }>("/api/creator/grant-founder", { pin, email }),
};
