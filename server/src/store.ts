// Citas Cancún — capa de datos.
// Dos implementaciones del mismo contrato:
//   - PgStore: Postgres en Neon (producción en Render, DATABASE_URL).
//   - MemoryStore: en memoria, solo cuando no hay DATABASE_URL
//     (desarrollo y pruebas locales; se anuncia en el log al arrancar).
// Las rutas usan solo este contrato, así que el comportamiento es el
// mismo con o sin base de datos.
import pg from "pg";
import { MIGRATION_SQL } from "./migration-sql.js";

export type Account = {
  id: number;
  email: string;
  premiumUntil: string | null;
  freeForever: boolean;
  banned: boolean;
  createdAt: string;
};

export type Profile = {
  id: number;
  accountId: number;
  name: string;
  age: number;
  gender: string; // mujer | hombre | otro
  seeking: string; // mujeres | hombres | todos
  zone: string;
  lat: number | null; // GPS opcional, redondeado a ~1 km; nunca exacto
  lng: number | null;
  intention: string; // relacion | salir | amistad
  bio: string;
  interests: string[];
  photo: string | null;
  photoAdult: boolean; // foto marcada contenido de adultos
  showAdultContent: boolean; // ajuste: ver contenido de adultos
  hidden: boolean;
  incognito: boolean; // Premium: solo me ve quien ya me dio like
  exploreZone: string | null; // Premium: pasaporte por zonas
  boostUntil: string | null; // destacar 30 min
  boostFreeUsedAt: string | null; // último Boost gratis mensual
  createdAt: string;
  updatedAt: string;
};

export type Swipe = {
  id: number;
  fromAccountId: number;
  toAccountId: number;
  kind: string; // pass | like | superlike
  message: string; // frase adjunta al Super Like (Premium)
  createdAt: string;
};

export type Match = {
  id: number;
  accountA: number;
  accountB: number;
  createdAt: string;
};

export type Message = {
  id: number;
  matchId: number;
  fromAccountId: number;
  body: string;
  photo: string | null; // foto en el chat o null
  photoAdult: boolean;
  readAt: string | null;
  createdAt: string;
};

export type Report = {
  id: number;
  fromAccountId: number;
  toAccountId: number;
  reason: string;
  detail: string;
  status: string; // pending | reviewed
  createdAt: string;
};

export type Payment = {
  id: number;
  folio: string;
  accountId: number | null;
  email: string;
  kind: string; // premium | boost
  amount: number; // MXN enteros (79 por defecto, editable)
  method: string | null; // spei | stripe
  status: string; // pending | confirmed | rejected
  createdAt: string;
};

export type Settings = {
  id: number;
  premiumPrice: number;
  stripeLinkPremium: string | null;
  boostPrice: number;
  stripeLinkBoost: string | null;
  clabe: string | null;
  saleMode: boolean;
  creatorPinHash: string | null;
  vapidPublicKey: string | null; // llaves VAPID de avisos push (se generan solas)
  vapidPrivateKey: string | null;
  updatedAt: string;
};

export type PushSubscription = {
  id: number;
  accountId: number;
  endpoint: string;
  p256dh: string;
  auth: string;
  createdAt: string;
};

export type BankNotice = {
  id: number;
  messageId: string;
  amountMxn: number;
  concept: string;
  senderName: string;
  bankReference: string;
  trackingKey: string;
  movementId: string;
  processed: boolean;
  createdAt: string;
};

export interface Store {
  readonly kind: "pg" | "memory";
  init(): Promise<void>;
  // Cuentas y sesión
  getOrCreateAccount(email: string): Promise<Account>;
  getAccountById(id: number): Promise<Account | null>;
  getAccountByEmail(email: string): Promise<Account | null>;
  setSession(id: number, tokenHash: string | null, expiresAt: string | null): Promise<void>;
  // Sesiones por aparato: entrar en otro teléfono no cierra la del primero.
  createSession(accountId: number, tokenHash: string, expiresAt: string): Promise<void>;
  touchSession(tokenHash: string, expiresAt: string): Promise<void>;
  deleteSession(tokenHash: string): Promise<void>;
  getAccountBySessionHash(tokenHash: string): Promise<(Account & { sessionExpiresAt: string | null }) | null>;
  // Avisos push web por aparato
  savePushSubscription(accountId: number, endpoint: string, p256dh: string, auth: string): Promise<void>;
  listPushSubscriptions(accountId: number): Promise<PushSubscription[]>;
  deletePushSubscription(endpoint: string): Promise<void>;
  setPremiumUntil(id: number, until: string | null): Promise<void>;
  setFreeForever(id: number, value: boolean): Promise<void>;
  setBanned(id: number, value: boolean): Promise<void>;
  countAccounts(): Promise<number>;
  // Códigos de acceso por correo
  createLoginCode(email: string, codeHash: string, expiresAt: string): Promise<void>;
  latestLoginCode(email: string): Promise<{ id: number; codeHash: string; attempts: number; expiresAt: string; usedAt: string | null } | null>;
  bumpLoginAttempts(id: number): Promise<void>;
  markLoginCodeUsed(id: number): Promise<void>;
  // Perfiles
  getProfile(accountId: number): Promise<Profile | null>;
  saveProfile(accountId: number, p: Omit<Profile, "id" | "accountId" | "createdAt" | "updatedAt" | "incognito" | "exploreZone" | "boostUntil" | "boostFreeUsedAt">): Promise<Profile>;
  patchProfileExtras(accountId: number, patch: Partial<Pick<Profile, "incognito" | "exploreZone" | "boostUntil" | "boostFreeUsedAt" | "showAdultContent">>): Promise<Profile | null>;
  listProfiles(): Promise<Profile[]>;
  countProfiles(): Promise<number>;
  // Swipes
  upsertSwipe(fromAccountId: number, toAccountId: number, kind: string, message?: string): Promise<Swipe>;
  getSwipe(fromAccountId: number, toAccountId: number): Promise<Swipe | null>;
  deleteSwipe(fromAccountId: number, toAccountId: number): Promise<boolean>;
  listSwipesFrom(fromAccountId: number): Promise<Swipe[]>;
  listLikesTo(toAccountId: number): Promise<Swipe[]>;
  lastSwipe(fromAccountId: number): Promise<Swipe | null>;
  // Matches y mensajes
  createMatch(a: number, b: number): Promise<Match>;
  getMatch(id: number): Promise<Match | null>;
  getMatchBetween(a: number, b: number): Promise<Match | null>;
  listMatches(accountId: number): Promise<Match[]>;
  deleteMatch(id: number): Promise<boolean>;
  addMessage(matchId: number, fromAccountId: number, body: string, photo?: string | null, photoAdult?: boolean): Promise<Message>;
  listMessages(matchId: number): Promise<Message[]>;
  markMessagesRead(matchId: number, readerAccountId: number): Promise<void>;
  // Bloqueos y reportes
  addBlock(fromAccountId: number, toAccountId: number): Promise<void>;
  listBlocksFrom(fromAccountId: number): Promise<number[]>;
  listBlocksTo(toAccountId: number): Promise<number[]>;
  addReport(fromAccountId: number, toAccountId: number, reason: string, detail: string): Promise<Report>;
  listReports(status?: string): Promise<Report[]>;
  setReportStatus(id: number, status: string): Promise<void>;
  // Pagos Premium
  createPayment(p: Omit<Payment, "id" | "status" | "createdAt">): Promise<Payment>;
  listPayments(status?: string): Promise<Payment[]>;
  listPaymentsByEmail(email: string): Promise<Payment[]>;
  updatePayment(id: number, patch: Partial<Pick<Payment, "status" | "method">>): Promise<Payment | null>;
  countPayments(status?: string): Promise<number>;
  // Configuración del fundador
  getSettings(): Promise<Settings>;
  saveSettings(patch: Partial<Omit<Settings, "id" | "updatedAt">>): Promise<Settings>;
  // Avisos SPEI (para no procesar dos veces el mismo correo)
  getBankNotice(messageId: string): Promise<BankNotice | null>;
  saveBankNotice(n: Omit<BankNotice, "id" | "processed" | "createdAt">): Promise<BankNotice>;
  markBankNoticeProcessed(id: number): Promise<void>;
  listUnprocessedNotices(): Promise<BankNotice[]>;
  // Contador de visitas (orden 2026-12-13): total y por día de Cancún.
  // La marca por visitante evita contar recargas seguidas en pocos minutos.
  recordVisit(visitorHash: string, day: string, cooldownMinutes: number): Promise<{ counted: boolean; total: number; today: number }>;
  visitStats(today: string, sinceDay: string): Promise<{ total: number; today: number; last7: number }>;
}

const now = () => new Date().toISOString();
const iso = (v: unknown): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString() : String(v);

// ---------------------------------------------------------------------------
// MemoryStore (desarrollo y pruebas locales, sin DATABASE_URL)
// ---------------------------------------------------------------------------
class MemoryStore implements Store {
  readonly kind = "memory" as const;
  private seq = 1;
  private accounts: (Account & { sessionTokenHash: string | null; sessionExpiresAt: string | null })[] = [];
  private codes: { id: number; email: string; codeHash: string; attempts: number; expiresAt: string; usedAt: string | null }[] = [];
  private profiles: Profile[] = [];
  private swipes: Swipe[] = [];
  private matches: Match[] = [];
  private messages: Message[] = [];
  private blocks: { fromAccountId: number; toAccountId: number }[] = [];
  private reports: Report[] = [];
  private payments: Payment[] = [];
  private notices: BankNotice[] = [];
  private settings: Settings = {
    id: 1, premiumPrice: 79, stripeLinkPremium: null, boostPrice: 29, stripeLinkBoost: null, clabe: null,
    saleMode: false, creatorPinHash: null,
    vapidPublicKey: null, vapidPrivateKey: null, updatedAt: now(),
  };
  private sessions: { accountId: number; tokenHash: string; expiresAt: string }[] = [];
  private pushSubs: PushSubscription[] = [];
  private visitsDaily = new Map<string, number>();
  private visitMarks = new Map<string, number>();

  async init(): Promise<void> {
    console.warn("[store] Sin DATABASE_URL: usando MemoryStore (los datos se pierden al reiniciar).");
  }
  async getOrCreateAccount(email: string): Promise<Account> {
    let a = this.accounts.find((x) => x.email === email);
    if (!a) {
      a = { id: this.seq++, email, premiumUntil: null, freeForever: false, banned: false, createdAt: now(), sessionTokenHash: null, sessionExpiresAt: null };
      this.accounts.push(a);
    }
    return { ...a };
  }
  async getAccountById(id: number) { const a = this.accounts.find((x) => x.id === id); return a ? { ...a } : null; }
  async getAccountByEmail(email: string) { const a = this.accounts.find((x) => x.email === email); return a ? { ...a } : null; }
  async setSession(id: number, tokenHash: string | null, expiresAt: string | null) {
    const a = this.accounts.find((x) => x.id === id);
    if (a) { a.sessionTokenHash = tokenHash; a.sessionExpiresAt = expiresAt; }
  }
  async getAccountBySessionHash(tokenHash: string) {
    const sess = this.sessions.find((x) => x.tokenHash === tokenHash);
    if (sess) {
      const a = this.accounts.find((x) => x.id === sess.accountId);
      return a ? { ...a, sessionExpiresAt: sess.expiresAt } : null;
    }
    // Sesión vieja (antes de sesiones por aparato): sigue valiendo.
    const a = this.accounts.find((x) => x.sessionTokenHash === tokenHash);
    return a ? { ...a } : null;
  }
  async createSession(accountId: number, tokenHash: string, expiresAt: string) {
    this.sessions.push({ accountId, tokenHash, expiresAt });
  }
  async touchSession(tokenHash: string, expiresAt: string) {
    const sess = this.sessions.find((x) => x.tokenHash === tokenHash);
    if (sess) sess.expiresAt = expiresAt;
    const a = this.accounts.find((x) => x.sessionTokenHash === tokenHash);
    if (a) a.sessionExpiresAt = expiresAt;
  }
  async deleteSession(tokenHash: string) {
    this.sessions = this.sessions.filter((x) => x.tokenHash !== tokenHash);
    const a = this.accounts.find((x) => x.sessionTokenHash === tokenHash);
    if (a) { a.sessionTokenHash = null; a.sessionExpiresAt = null; }
  }
  async savePushSubscription(accountId: number, endpoint: string, p256dh: string, auth: string) {
    const existing = this.pushSubs.find((x) => x.endpoint === endpoint);
    if (existing) { existing.accountId = accountId; existing.p256dh = p256dh; existing.auth = auth; return; }
    this.pushSubs.push({ id: this.seq++, accountId, endpoint, p256dh, auth, createdAt: now() });
  }
  async listPushSubscriptions(accountId: number) {
    return this.pushSubs.filter((x) => x.accountId === accountId).map((x) => ({ ...x }));
  }
  async deletePushSubscription(endpoint: string) {
    this.pushSubs = this.pushSubs.filter((x) => x.endpoint !== endpoint);
  }
  async setPremiumUntil(id: number, until: string | null) { const a = this.accounts.find((x) => x.id === id); if (a) a.premiumUntil = until; }
  async setFreeForever(id: number, value: boolean) { const a = this.accounts.find((x) => x.id === id); if (a) a.freeForever = value; }
  async setBanned(id: number, value: boolean) { const a = this.accounts.find((x) => x.id === id); if (a) a.banned = value; }
  async countAccounts() { return this.accounts.length; }
  async createLoginCode(email: string, codeHash: string, expiresAt: string) {
    this.codes.push({ id: this.seq++, email, codeHash, attempts: 0, expiresAt, usedAt: null });
  }
  async latestLoginCode(email: string) {
    const list = this.codes.filter((c) => c.email === email);
    return list.length ? { ...list[list.length - 1] } : null;
  }
  async bumpLoginAttempts(id: number) { const c = this.codes.find((x) => x.id === id); if (c) c.attempts++; }
  async markLoginCodeUsed(id: number) { const c = this.codes.find((x) => x.id === id); if (c) c.usedAt = now(); }
  async getProfile(accountId: number) { const p = this.profiles.find((x) => x.accountId === accountId); return p ? { ...p } : null; }
  async saveProfile(accountId: number, p: Omit<Profile, "id" | "accountId" | "createdAt" | "updatedAt" | "incognito" | "exploreZone" | "boostUntil" | "boostFreeUsedAt">) {
    const existing = this.profiles.find((x) => x.accountId === accountId);
    if (existing) { Object.assign(existing, p, { updatedAt: now() }); return { ...existing }; }
    const created: Profile = { id: this.seq++, accountId, ...p, incognito: false, exploreZone: null, boostUntil: null, boostFreeUsedAt: null, showAdultContent: p.showAdultContent ?? false, createdAt: now(), updatedAt: now() };
    this.profiles.push(created);
    return { ...created };
  }
  async patchProfileExtras(accountId: number, patch: Partial<Pick<Profile, "incognito" | "exploreZone" | "boostUntil" | "boostFreeUsedAt" | "showAdultContent">>) {
    const existing = this.profiles.find((x) => x.accountId === accountId);
    if (!existing) return null;
    Object.assign(existing, patch, { updatedAt: now() });
    return { ...existing };
  }
  async listProfiles() { return this.profiles.map((p) => ({ ...p })); }
  async countProfiles() { return this.profiles.length; }
  async upsertSwipe(fromAccountId: number, toAccountId: number, kind: string, message = "") {
    const existing = this.swipes.find((s) => s.fromAccountId === fromAccountId && s.toAccountId === toAccountId);
    if (existing) { existing.kind = kind; existing.message = message; existing.createdAt = now(); return { ...existing }; }
    const s: Swipe = { id: this.seq++, fromAccountId, toAccountId, kind, message, createdAt: now() };
    this.swipes.push(s);
    return { ...s };
  }
  async getSwipe(fromAccountId: number, toAccountId: number) {
    const s = this.swipes.find((x) => x.fromAccountId === fromAccountId && x.toAccountId === toAccountId);
    return s ? { ...s } : null;
  }
  async deleteSwipe(fromAccountId: number, toAccountId: number) {
    const i = this.swipes.findIndex((s) => s.fromAccountId === fromAccountId && s.toAccountId === toAccountId);
    if (i < 0) return false;
    this.swipes.splice(i, 1);
    return true;
  }
  async listSwipesFrom(fromAccountId: number) { return this.swipes.filter((s) => s.fromAccountId === fromAccountId).map((s) => ({ ...s })); }
  async listLikesTo(toAccountId: number) {
    return this.swipes.filter((s) => s.toAccountId === toAccountId && (s.kind === "like" || s.kind === "superlike")).map((s) => ({ ...s }));
  }
  async lastSwipe(fromAccountId: number) {
    const list = this.swipes.filter((s) => s.fromAccountId === fromAccountId);
    return list.length ? { ...list[list.length - 1] } : null;
  }
  async createMatch(a: number, b: number) {
    const [accountA, accountB] = a < b ? [a, b] : [b, a];
    const existing = this.matches.find((m) => m.accountA === accountA && m.accountB === accountB);
    if (existing) return { ...existing };
    const m: Match = { id: this.seq++, accountA, accountB, createdAt: now() };
    this.matches.push(m);
    return { ...m };
  }
  async getMatch(id: number) { const m = this.matches.find((x) => x.id === id); return m ? { ...m } : null; }
  async getMatchBetween(a: number, b: number) {
    const [accountA, accountB] = a < b ? [a, b] : [b, a];
    const m = this.matches.find((x) => x.accountA === accountA && x.accountB === accountB);
    return m ? { ...m } : null;
  }
  async listMatches(accountId: number) {
    return this.matches.filter((m) => m.accountA === accountId || m.accountB === accountId).map((m) => ({ ...m }));
  }
  async deleteMatch(id: number) {
    const i = this.matches.findIndex((m) => m.id === id);
    if (i < 0) return false;
    this.matches.splice(i, 1);
    this.messages = this.messages.filter((m) => m.matchId !== id);
    return true;
  }
  async addMessage(matchId: number, fromAccountId: number, body: string, photo: string | null = null, photoAdult = false) {
    const m: Message = { id: this.seq++, matchId, fromAccountId, body, photo, photoAdult, readAt: null, createdAt: now() };
    this.messages.push(m);
    return { ...m };
  }
  async listMessages(matchId: number) { return this.messages.filter((m) => m.matchId === matchId).map((m) => ({ ...m })); }
  async markMessagesRead(matchId: number, readerAccountId: number) {
    for (const m of this.messages) {
      if (m.matchId === matchId && m.fromAccountId !== readerAccountId && !m.readAt) m.readAt = now();
    }
  }
  async addBlock(fromAccountId: number, toAccountId: number) {
    if (!this.blocks.some((b) => b.fromAccountId === fromAccountId && b.toAccountId === toAccountId)) {
      this.blocks.push({ fromAccountId, toAccountId });
    }
  }
  async listBlocksFrom(fromAccountId: number) { return this.blocks.filter((b) => b.fromAccountId === fromAccountId).map((b) => b.toAccountId); }
  async listBlocksTo(toAccountId: number) { return this.blocks.filter((b) => b.toAccountId === toAccountId).map((b) => b.fromAccountId); }
  async addReport(fromAccountId: number, toAccountId: number, reason: string, detail: string) {
    const r: Report = { id: this.seq++, fromAccountId, toAccountId, reason, detail, status: "pending", createdAt: now() };
    this.reports.push(r);
    return { ...r };
  }
  async listReports(status?: string) { return this.reports.filter((r) => !status || r.status === status).map((r) => ({ ...r })); }
  async setReportStatus(id: number, status: string) { const r = this.reports.find((x) => x.id === id); if (r) r.status = status; }
  async createPayment(p: Omit<Payment, "id" | "status" | "createdAt">) {
    const created: Payment = { id: this.seq++, ...p, status: "pending", createdAt: now() };
    this.payments.push(created);
    return { ...created };
  }
  async listPayments(status?: string) { return this.payments.filter((p) => !status || p.status === status).map((p) => ({ ...p })); }
  async listPaymentsByEmail(email: string) { return this.payments.filter((p) => p.email === email).map((p) => ({ ...p })); }
  async updatePayment(id: number, patch: Partial<Pick<Payment, "status" | "method">>) {
    const p = this.payments.find((x) => x.id === id);
    if (!p) return null;
    Object.assign(p, patch);
    return { ...p };
  }
  async countPayments(status?: string) { return this.payments.filter((p) => !status || p.status === status).length; }
  async getSettings() { return { ...this.settings }; }
  async saveSettings(patch: Partial<Omit<Settings, "id" | "updatedAt">>) {
    Object.assign(this.settings, patch, { updatedAt: now() });
    return { ...this.settings };
  }
  async getBankNotice(messageId: string) { const n = this.notices.find((x) => x.messageId === messageId); return n ? { ...n } : null; }
  async saveBankNotice(n: Omit<BankNotice, "id" | "processed" | "createdAt">) {
    const created: BankNotice = { id: this.seq++, ...n, processed: false, createdAt: now() };
    this.notices.push(created);
    return { ...created };
  }
  async markBankNoticeProcessed(id: number) { const n = this.notices.find((x) => x.id === id); if (n) n.processed = true; }
  async listUnprocessedNotices() { return this.notices.filter((n) => !n.processed).map((n) => ({ ...n })); }
  async recordVisit(visitorHash: string, day: string, cooldownMinutes: number) {
    const last = this.visitMarks.get(visitorHash) ?? 0;
    const counted = Date.now() - last >= cooldownMinutes * 60 * 1000;
    if (counted) {
      this.visitMarks.set(visitorHash, Date.now());
      this.visitsDaily.set(day, (this.visitsDaily.get(day) ?? 0) + 1);
    }
    let total = 0;
    for (const n of this.visitsDaily.values()) total += n;
    return { counted, total, today: this.visitsDaily.get(day) ?? 0 };
  }
  async visitStats(today: string, sinceDay: string) {
    let total = 0, last7 = 0;
    for (const [day, n] of this.visitsDaily) {
      total += n;
      if (day >= sinceDay) last7 += n;
    }
    return { total, today: this.visitsDaily.get(today) ?? 0, last7 };
  }
}

// ---------------------------------------------------------------------------
// PgStore (Neon Postgres, producción)
// ---------------------------------------------------------------------------
type Row = Record<string, unknown>;

const toAccount = (r: Row): Account => ({
  id: Number(r.id), email: String(r.email),
  premiumUntil: iso(r.premium_until), freeForever: Boolean(r.free_forever),
  banned: Boolean(r.banned), createdAt: iso(r.created_at) ?? now(),
});
const toProfile = (r: Row): Profile => {
  let interests: string[] = [];
  try { interests = JSON.parse(String(r.interests ?? "[]")) as string[]; } catch { interests = []; }
  return {
    id: Number(r.id), accountId: Number(r.account_id), name: String(r.name),
    age: Number(r.age), gender: String(r.gender), seeking: String(r.seeking),
    zone: String(r.zone),
    lat: r.lat == null ? null : Number(r.lat),
    lng: r.lng == null ? null : Number(r.lng),
    intention: String(r.intention), bio: String(r.bio ?? ""),
    interests, photo: r.photo == null ? null : String(r.photo),
    photoAdult: Boolean(r.photo_adult),
    showAdultContent: Boolean(r.show_adult_content),
    hidden: Boolean(r.hidden),
    incognito: Boolean(r.incognito),
    exploreZone: r.explore_zone == null ? null : String(r.explore_zone),
    boostUntil: iso(r.boost_until),
    boostFreeUsedAt: iso(r.boost_free_used_at),
    createdAt: iso(r.created_at) ?? now(),
    updatedAt: iso(r.updated_at) ?? now(),
  };
};
const toSwipe = (r: Row): Swipe => ({
  id: Number(r.id), fromAccountId: Number(r.from_account_id),
  toAccountId: Number(r.to_account_id), kind: String(r.kind),
  message: String(r.message ?? ""),
  createdAt: iso(r.created_at) ?? now(),
});
const toMatch = (r: Row): Match => ({
  id: Number(r.id), accountA: Number(r.account_a), accountB: Number(r.account_b),
  createdAt: iso(r.created_at) ?? now(),
});
const toMessage = (r: Row): Message => ({
  id: Number(r.id), matchId: Number(r.match_id), fromAccountId: Number(r.from_account_id),
  body: String(r.body), photo: r.photo == null ? null : String(r.photo),
  photoAdult: Boolean(r.photo_adult),
  readAt: iso(r.read_at), createdAt: iso(r.created_at) ?? now(),
});
const toReport = (r: Row): Report => ({
  id: Number(r.id), fromAccountId: Number(r.from_account_id),
  toAccountId: Number(r.to_account_id), reason: String(r.reason),
  detail: String(r.detail ?? ""), status: String(r.status),
  createdAt: iso(r.created_at) ?? now(),
});
const toPayment = (r: Row): Payment => ({
  id: Number(r.id), folio: String(r.folio),
  accountId: r.account_id == null ? null : Number(r.account_id),
  email: String(r.email), kind: String(r.kind), amount: Number(r.amount),
  method: r.method == null ? null : String(r.method), status: String(r.status),
  createdAt: iso(r.created_at) ?? now(),
});
const toSettings = (r: Row): Settings => ({
  id: Number(r.id), premiumPrice: Number(r.premium_price),
  stripeLinkPremium: r.stripe_link_premium == null ? null : String(r.stripe_link_premium),
  boostPrice: r.boost_price == null ? 29 : Number(r.boost_price),
  stripeLinkBoost: r.stripe_link_boost == null ? null : String(r.stripe_link_boost),
  clabe: r.clabe == null ? null : String(r.clabe),
  saleMode: Boolean(r.sale_mode),
  creatorPinHash: r.creator_pin_hash == null ? null : String(r.creator_pin_hash),
  vapidPublicKey: r.vapid_public_key == null ? null : String(r.vapid_public_key),
  vapidPrivateKey: r.vapid_private_key == null ? null : String(r.vapid_private_key),
  updatedAt: iso(r.updated_at) ?? now(),
});
const toPushSub = (r: Row): PushSubscription => ({
  id: Number(r.id), accountId: Number(r.account_id), endpoint: String(r.endpoint),
  p256dh: String(r.p256dh), auth: String(r.auth), createdAt: iso(r.created_at) ?? now(),
});
const toNotice = (r: Row): BankNotice => ({
  id: Number(r.id), messageId: String(r.message_id), amountMxn: Number(r.amount_mxn),
  concept: String(r.concept), senderName: String(r.sender_name),
  bankReference: String(r.bank_reference ?? ""), trackingKey: String(r.tracking_key ?? ""),
  movementId: String(r.movement_id ?? ""), processed: Boolean(r.processed),
  createdAt: iso(r.created_at) ?? now(),
});

class PgStore implements Store {
  readonly kind = "pg" as const;
  private pool: pg.Pool;
  constructor(connectionString: string) {
    this.pool = new pg.Pool({ connectionString, ssl: { rejectUnauthorized: false } });
  }
  async init(): Promise<void> {
    await this.pool.query(MIGRATION_SQL);
    console.log("[store] Postgres (Neon) conectado, tablas listas.");
  }
  private async one(sql: string, params: unknown[] = []): Promise<Row | null> {
    const res = await this.pool.query(sql, params as never[]);
    return (res.rows[0] as Row) ?? null;
  }
  private async all(sql: string, params: unknown[] = []): Promise<Row[]> {
    const res = await this.pool.query(sql, params as never[]);
    return res.rows as Row[];
  }
  async getOrCreateAccount(email: string) {
    const row = await this.one(
      `INSERT INTO accounts (email) VALUES ($1)
       ON CONFLICT (email) DO UPDATE SET email = EXCLUDED.email RETURNING *`, [email]);
    return toAccount(row!);
  }
  async getAccountById(id: number) { const r = await this.one("SELECT * FROM accounts WHERE id = $1", [id]); return r ? toAccount(r) : null; }
  async getAccountByEmail(email: string) { const r = await this.one("SELECT * FROM accounts WHERE email = $1", [email]); return r ? toAccount(r) : null; }
  async setSession(id: number, tokenHash: string | null, expiresAt: string | null) {
    await this.pool.query("UPDATE accounts SET session_token_hash = $2, session_expires_at = $3 WHERE id = $1", [id, tokenHash, expiresAt]);
  }
  async getAccountBySessionHash(tokenHash: string) {
    const r = await this.one(
      `SELECT a.*, s.expires_at AS sess_expires_at FROM sessions s
       JOIN accounts a ON a.id = s.account_id WHERE s.token_hash = $1`, [tokenHash]);
    if (r) return { ...toAccount(r), sessionExpiresAt: iso(r.sess_expires_at) };
    // Sesión vieja (antes de sesiones por aparato): sigue valiendo.
    const legacy = await this.one("SELECT * FROM accounts WHERE session_token_hash = $1", [tokenHash]);
    return legacy ? { ...toAccount(legacy), sessionExpiresAt: iso(legacy.session_expires_at) } : null;
  }
  async createSession(accountId: number, tokenHash: string, expiresAt: string) {
    await this.pool.query(
      "INSERT INTO sessions (account_id, token_hash, expires_at) VALUES ($1,$2,$3) ON CONFLICT (token_hash) DO NOTHING",
      [accountId, tokenHash, expiresAt]);
  }
  async touchSession(tokenHash: string, expiresAt: string) {
    await this.pool.query("UPDATE sessions SET expires_at=$2 WHERE token_hash=$1", [tokenHash, expiresAt]);
    await this.pool.query("UPDATE accounts SET session_expires_at=$2 WHERE session_token_hash=$1", [tokenHash, expiresAt]);
  }
  async deleteSession(tokenHash: string) {
    await this.pool.query("DELETE FROM sessions WHERE token_hash=$1", [tokenHash]);
    await this.pool.query(
      "UPDATE accounts SET session_token_hash=NULL, session_expires_at=NULL WHERE session_token_hash=$1",
      [tokenHash]);
  }
  async savePushSubscription(accountId: number, endpoint: string, p256dh: string, auth: string) {
    await this.pool.query(
      `INSERT INTO push_subscriptions (account_id, endpoint, p256dh, auth) VALUES ($1,$2,$3,$4)
       ON CONFLICT (endpoint) DO UPDATE SET account_id=EXCLUDED.account_id,
         p256dh=EXCLUDED.p256dh, auth=EXCLUDED.auth`,
      [accountId, endpoint, p256dh, auth]);
  }
  async listPushSubscriptions(accountId: number) {
    return (await this.all("SELECT * FROM push_subscriptions WHERE account_id=$1 ORDER BY id", [accountId])).map(toPushSub);
  }
  async deletePushSubscription(endpoint: string) {
    await this.pool.query("DELETE FROM push_subscriptions WHERE endpoint=$1", [endpoint]);
  }
  async setPremiumUntil(id: number, until: string | null) {
    await this.pool.query("UPDATE accounts SET premium_until = $2 WHERE id = $1", [id, until]);
  }
  async setFreeForever(id: number, value: boolean) {
    await this.pool.query("UPDATE accounts SET free_forever = $2 WHERE id = $1", [id, value]);
  }
  async setBanned(id: number, value: boolean) {
    await this.pool.query("UPDATE accounts SET banned = $2 WHERE id = $1", [id, value]);
  }
  async countAccounts() { const r = await this.one("SELECT COUNT(*)::int AS n FROM accounts"); return Number(r?.n ?? 0); }
  async createLoginCode(email: string, codeHash: string, expiresAt: string) {
    await this.pool.query("INSERT INTO login_codes (email, code_hash, expires_at) VALUES ($1, $2, $3)", [email, codeHash, expiresAt]);
  }
  async latestLoginCode(email: string) {
    const r = await this.one("SELECT * FROM login_codes WHERE email = $1 ORDER BY id DESC LIMIT 1", [email]);
    return r ? { id: Number(r.id), codeHash: String(r.code_hash), attempts: Number(r.attempts), expiresAt: iso(r.expires_at) ?? now(), usedAt: iso(r.used_at) } : null;
  }
  async bumpLoginAttempts(id: number) { await this.pool.query("UPDATE login_codes SET attempts = attempts + 1 WHERE id = $1", [id]); }
  async markLoginCodeUsed(id: number) { await this.pool.query("UPDATE login_codes SET used_at = now() WHERE id = $1", [id]); }
  async getProfile(accountId: number) { const r = await this.one("SELECT * FROM profiles WHERE account_id = $1", [accountId]); return r ? toProfile(r) : null; }
  async saveProfile(accountId: number, p: Omit<Profile, "id" | "accountId" | "createdAt" | "updatedAt" | "incognito" | "exploreZone" | "boostUntil" | "boostFreeUsedAt">) {
    const r = await this.one(
      `INSERT INTO profiles (account_id, name, age, gender, seeking, zone, lat, lng, intention, bio, interests, photo, photo_adult, show_adult_content, hidden)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
       ON CONFLICT (account_id) DO UPDATE SET name=EXCLUDED.name, age=EXCLUDED.age,
         gender=EXCLUDED.gender, seeking=EXCLUDED.seeking, zone=EXCLUDED.zone,
         lat=EXCLUDED.lat, lng=EXCLUDED.lng,
         intention=EXCLUDED.intention, bio=EXCLUDED.bio, interests=EXCLUDED.interests,
         photo=EXCLUDED.photo, photo_adult=EXCLUDED.photo_adult,
         show_adult_content=EXCLUDED.show_adult_content,
         hidden=EXCLUDED.hidden, updated_at=now()
       RETURNING *`,
      [accountId, p.name, p.age, p.gender, p.seeking, p.zone, p.lat, p.lng, p.intention, p.bio, JSON.stringify(p.interests), p.photo, p.photoAdult, p.showAdultContent, p.hidden]);
    return toProfile(r!);
  }
  async patchProfileExtras(accountId: number, patch: Partial<Pick<Profile, "incognito" | "exploreZone" | "boostUntil" | "boostFreeUsedAt" | "showAdultContent">>) {
    const current = await this.getProfile(accountId);
    if (!current) return null;
    const next = { ...current, ...patch };
    const r = await this.one(
      `UPDATE profiles SET incognito=$2, explore_zone=$3, boost_until=$4,
         boost_free_used_at=$5, show_adult_content=$6, updated_at=now() WHERE account_id=$1 RETURNING *`,
      [accountId, next.incognito, next.exploreZone, next.boostUntil, next.boostFreeUsedAt, next.showAdultContent]);
    return r ? toProfile(r) : null;
  }
  async listProfiles() { return (await this.all("SELECT * FROM profiles ORDER BY id")).map(toProfile); }
  async countProfiles() { const r = await this.one("SELECT COUNT(*)::int AS n FROM profiles"); return Number(r?.n ?? 0); }
  async upsertSwipe(fromAccountId: number, toAccountId: number, kind: string, message = "") {
    const r = await this.one(
      `INSERT INTO swipes (from_account_id, to_account_id, kind, message) VALUES ($1,$2,$3,$4)
       ON CONFLICT (from_account_id, to_account_id) DO UPDATE SET kind=EXCLUDED.kind,
         message=EXCLUDED.message, created_at=now()
       RETURNING *`, [fromAccountId, toAccountId, kind, message]);
    return toSwipe(r!);
  }
  async getSwipe(fromAccountId: number, toAccountId: number) {
    const r = await this.one("SELECT * FROM swipes WHERE from_account_id=$1 AND to_account_id=$2", [fromAccountId, toAccountId]);
    return r ? toSwipe(r) : null;
  }
  async deleteSwipe(fromAccountId: number, toAccountId: number) {
    const res = await this.pool.query("DELETE FROM swipes WHERE from_account_id=$1 AND to_account_id=$2", [fromAccountId, toAccountId]);
    return (res.rowCount ?? 0) > 0;
  }
  async listSwipesFrom(fromAccountId: number) {
    return (await this.all("SELECT * FROM swipes WHERE from_account_id=$1 ORDER BY id", [fromAccountId])).map(toSwipe);
  }
  async listLikesTo(toAccountId: number) {
    return (await this.all("SELECT * FROM swipes WHERE to_account_id=$1 AND kind IN ('like','superlike') ORDER BY id DESC", [toAccountId])).map(toSwipe);
  }
  async lastSwipe(fromAccountId: number) {
    const r = await this.one("SELECT * FROM swipes WHERE from_account_id=$1 ORDER BY created_at DESC, id DESC LIMIT 1", [fromAccountId]);
    return r ? toSwipe(r) : null;
  }
  async createMatch(a: number, b: number) {
    const [accountA, accountB] = a < b ? [a, b] : [b, a];
    const r = await this.one(
      `INSERT INTO matches (account_a, account_b) VALUES ($1,$2)
       ON CONFLICT (account_a, account_b) DO UPDATE SET account_a=EXCLUDED.account_a RETURNING *`,
      [accountA, accountB]);
    return toMatch(r!);
  }
  async getMatch(id: number) { const r = await this.one("SELECT * FROM matches WHERE id=$1", [id]); return r ? toMatch(r) : null; }
  async getMatchBetween(a: number, b: number) {
    const [accountA, accountB] = a < b ? [a, b] : [b, a];
    const r = await this.one("SELECT * FROM matches WHERE account_a=$1 AND account_b=$2", [accountA, accountB]);
    return r ? toMatch(r) : null;
  }
  async listMatches(accountId: number) {
    return (await this.all("SELECT * FROM matches WHERE account_a=$1 OR account_b=$1 ORDER BY id DESC", [accountId])).map(toMatch);
  }
  async deleteMatch(id: number) {
    const res = await this.pool.query("DELETE FROM matches WHERE id=$1", [id]);
    return (res.rowCount ?? 0) > 0;
  }
  async addMessage(matchId: number, fromAccountId: number, body: string, photo: string | null = null, photoAdult = false) {
    const r = await this.one("INSERT INTO messages (match_id, from_account_id, body, photo, photo_adult) VALUES ($1,$2,$3,$4,$5) RETURNING *", [matchId, fromAccountId, body, photo, photoAdult]);
    return toMessage(r!);
  }
  async listMessages(matchId: number) {
    return (await this.all("SELECT * FROM messages WHERE match_id=$1 ORDER BY id", [matchId])).map(toMessage);
  }
  async markMessagesRead(matchId: number, readerAccountId: number) {
    await this.pool.query("UPDATE messages SET read_at=now() WHERE match_id=$1 AND from_account_id<>$2 AND read_at IS NULL", [matchId, readerAccountId]);
  }
  async addBlock(fromAccountId: number, toAccountId: number) {
    await this.pool.query(
      "INSERT INTO blocks (from_account_id, to_account_id) VALUES ($1,$2) ON CONFLICT DO NOTHING",
      [fromAccountId, toAccountId]);
  }
  async listBlocksFrom(fromAccountId: number) {
    return (await this.all("SELECT to_account_id FROM blocks WHERE from_account_id=$1", [fromAccountId])).map((r) => Number(r.to_account_id));
  }
  async listBlocksTo(toAccountId: number) {
    return (await this.all("SELECT from_account_id FROM blocks WHERE to_account_id=$1", [toAccountId])).map((r) => Number(r.from_account_id));
  }
  async addReport(fromAccountId: number, toAccountId: number, reason: string, detail: string) {
    const r = await this.one(
      "INSERT INTO reports (from_account_id, to_account_id, reason, detail) VALUES ($1,$2,$3,$4) RETURNING *",
      [fromAccountId, toAccountId, reason, detail]);
    return toReport(r!);
  }
  async listReports(status?: string) {
    const rows = status
      ? await this.all("SELECT * FROM reports WHERE status=$1 ORDER BY id DESC", [status])
      : await this.all("SELECT * FROM reports ORDER BY id DESC");
    return rows.map(toReport);
  }
  async setReportStatus(id: number, status: string) {
    await this.pool.query("UPDATE reports SET status=$2 WHERE id=$1", [id, status]);
  }
  async createPayment(p: Omit<Payment, "id" | "status" | "createdAt">) {
    const r = await this.one(
      "INSERT INTO payments (folio, account_id, email, kind, amount, method) VALUES ($1,$2,$3,$4,$5,$6) RETURNING *",
      [p.folio, p.accountId, p.email, p.kind, p.amount, p.method]);
    return toPayment(r!);
  }
  async listPayments(status?: string) {
    const rows = status
      ? await this.all("SELECT * FROM payments WHERE status=$1 ORDER BY id DESC", [status])
      : await this.all("SELECT * FROM payments ORDER BY id DESC");
    return rows.map(toPayment);
  }
  async listPaymentsByEmail(email: string) {
    return (await this.all("SELECT * FROM payments WHERE email=$1 ORDER BY id DESC", [email])).map(toPayment);
  }
  async updatePayment(id: number, patch: Partial<Pick<Payment, "status" | "method">>) {
    const r = await this.one(
      "UPDATE payments SET status=COALESCE($2,status), method=COALESCE($3,method) WHERE id=$1 RETURNING *",
      [id, patch.status ?? null, patch.method ?? null]);
    return r ? toPayment(r) : null;
  }
  async countPayments(status?: string) {
    const r = status
      ? await this.one("SELECT COUNT(*)::int AS n FROM payments WHERE status=$1", [status])
      : await this.one("SELECT COUNT(*)::int AS n FROM payments");
    return Number(r?.n ?? 0);
  }
  async getSettings() {
    let r = await this.one("SELECT * FROM settings ORDER BY id LIMIT 1");
    if (!r) r = await this.one("INSERT INTO settings DEFAULT VALUES RETURNING *");
    return toSettings(r!);
  }
  async saveSettings(patch: Partial<Omit<Settings, "id" | "updatedAt">>) {
    const current = await this.getSettings();
    const next = { ...current, ...patch };
    const r = await this.one(
      `UPDATE settings SET premium_price=$2, stripe_link_premium=$3, clabe=$4,
         sale_mode=$5, creator_pin_hash=$6, vapid_public_key=$7, vapid_private_key=$8,
         boost_price=$9, stripe_link_boost=$10,
         updated_at=now() WHERE id=$1 RETURNING *`,
      [current.id, next.premiumPrice, next.stripeLinkPremium, next.clabe,
       next.saleMode, next.creatorPinHash, next.vapidPublicKey, next.vapidPrivateKey,
       next.boostPrice, next.stripeLinkBoost]);
    return toSettings(r!);
  }
  async getBankNotice(messageId: string) {
    const r = await this.one("SELECT * FROM bank_notifications WHERE message_id=$1", [messageId]);
    return r ? toNotice(r) : null;
  }
  async saveBankNotice(n: Omit<BankNotice, "id" | "processed" | "createdAt">) {
    const r = await this.one(
      `INSERT INTO bank_notifications (message_id, amount_mxn, concept, sender_name, bank_reference, tracking_key, movement_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT (message_id) DO UPDATE SET message_id=EXCLUDED.message_id RETURNING *`,
      [n.messageId, n.amountMxn, n.concept, n.senderName, n.bankReference, n.trackingKey, n.movementId]);
    return toNotice(r!);
  }
  async markBankNoticeProcessed(id: number) {
    await this.pool.query("UPDATE bank_notifications SET processed=true WHERE id=$1", [id]);
  }
  async listUnprocessedNotices() {
    return (await this.all("SELECT * FROM bank_notifications WHERE processed=false ORDER BY id")).map(toNotice);
  }
  async recordVisit(visitorHash: string, day: string, cooldownMinutes: number) {
    // Marca atómica: solo cuenta si la última visita contada de este
    // aparato fue hace más del enfriamiento (recargas seguidas no cuentan).
    const mark = await this.one(
      `INSERT INTO visit_marks (visitor_hash, last_counted_at) VALUES ($1, now())
       ON CONFLICT (visitor_hash) DO UPDATE SET last_counted_at = now()
         WHERE visit_marks.last_counted_at < now() - ($2 || ' minutes')::interval
       RETURNING visitor_hash`,
      [visitorHash, String(cooldownMinutes)]);
    const counted = Boolean(mark);
    if (counted) {
      await this.pool.query(
        `INSERT INTO visits_daily (day, visits) VALUES ($1, 1)
         ON CONFLICT (day) DO UPDATE SET visits = visits_daily.visits + 1`, [day]);
    }
    const stats = await this.visitStats(day, day);
    return { counted, total: stats.total, today: stats.today };
  }
  async visitStats(today: string, sinceDay: string) {
    const r = await this.one(
      `SELECT COALESCE(SUM(visits),0)::int AS total,
              COALESCE(SUM(visits) FILTER (WHERE day = $1),0)::int AS today,
              COALESCE(SUM(visits) FILTER (WHERE day >= $2),0)::int AS last7
       FROM visits_daily`, [today, sinceDay]);
    return { total: Number(r?.total ?? 0), today: Number(r?.today ?? 0), last7: Number(r?.last7 ?? 0) };
  }
}

export function createStore(): Store {
  const url = process.env.DATABASE_URL ?? "";
  return url ? new PgStore(url) : new MemoryStore();
}
