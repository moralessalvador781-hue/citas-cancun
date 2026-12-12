// Citas Cancún — cliente de la API del servidor propio.
const TOKEN_KEY = "citas-cancun-token";
const PIN_KEY = "citas-cancun-creator-pin";
const EMAIL_KEY = "citas-cancun-email";
const ADULT_KEY = "citas-cancun-adult";

// La sesión se guarda en el teléfono: al abrir la app entra directo,
// sin pedir correo ni código otra vez.
export function getEmail(): string {
  return localStorage.getItem(EMAIL_KEY) ?? "";
}
export function setEmail(email: string): void {
  if (email) localStorage.setItem(EMAIL_KEY, email);
}
export function getAdultConfirmed(): boolean {
  return localStorage.getItem(ADULT_KEY) === "1";
}
export function setAdultConfirmed(): void {
  localStorage.setItem(ADULT_KEY, "1");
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
  return localStorage.getItem(TOKEN_KEY) ?? "";
}
export function setToken(token: string): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}
export function getPin(): string {
  return localStorage.getItem(PIN_KEY) ?? "";
}
export function setPin(pin: string): void {
  if (pin) localStorage.setItem(PIN_KEY, pin);
  else localStorage.removeItem(PIN_KEY);
}

export type Zone = { key: string; label: string };
export type PublicState = {
  ok: boolean;
  zones: Zone[];
  premiumPrice: number;
  saleMode: boolean;
  clabe: string | null;
  concept: string;
  stripeLinkPremium: string | null;
  whatsapp: string;
  hasPin: boolean;
  users: number;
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
  intention: string;
  bio: string;
  interests: string[];
  photo: string | null;
  distanceKm: number | null;
  seeking?: string;
  hidden?: boolean;
  hasGps?: boolean; // solo en mi perfil: si tengo GPS guardado
  superlike?: boolean;
};
export type MatchView = {
  id: number;
  createdAt: string;
  profile: Profile;
  lastMessage: { body: string; fromMe: boolean; createdAt: string } | null;
  unread: number;
};
export type ChatMessage = { id: number; body: string; fromMe: boolean; createdAt: string };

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

export const api = {
  state: () => call<PublicState>("/api/state"),
  requestCode: (email: string) =>
    post<{ ok: boolean; sent: boolean; message: string; devCode?: string }>("/api/auth/request-code", { email }),
  verifyCode: (email: string, code: string) =>
    post<{ ok: boolean; token: string; account: Account; profile: Profile | null }>("/api/auth/verify-code", { email, code }),
  logout: () => post<{ ok: boolean }>("/api/auth/logout", {}),
  me: () => call<{ ok: boolean; account: Account; profile: Profile | null } & SwipeAllowance>("/api/me"),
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
  swipe: (toAccountId: number, kind: "pass" | "like" | "superlike") =>
    post<{ ok: boolean; match: { id: number; profile: Profile } | null } & SwipeAllowance>(
      "/api/swipe", { toAccountId, kind },
    ),
  pushVapidKey: () => call<{ ok: boolean; publicKey: string }>("/api/push/vapid-public-key"),
  pushSubscribe: (sub: { endpoint: string; keys: { p256dh: string; auth: string } }) =>
    post<{ ok: boolean }>("/api/push/subscribe", sub),
  pushUnsubscribe: (endpoint: string) => post<{ ok: boolean }>("/api/push/unsubscribe", { endpoint }),
  undoSwipe: () => post<{ ok: boolean; profile: Profile | null }>("/api/swipe/undo", {}),
  likes: () => call<{ ok: boolean; premium: boolean; count: number; profiles: Profile[] }>("/api/likes"),
  matches: () => call<{ ok: boolean; matches: MatchView[] }>("/api/matches"),
  messages: (matchId: number) =>
    call<{ ok: boolean; messages: ChatMessage[] }>(`/api/matches/${matchId}/messages`),
  sendMessage: (matchId: number, body: string) =>
    post<{ ok: boolean; message: ChatMessage }>(`/api/matches/${matchId}/messages`, { body }),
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
