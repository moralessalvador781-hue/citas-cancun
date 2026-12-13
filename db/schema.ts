// Citas Cancún — esquema de base de datos (Drizzle ORM + Postgres/Neon).
// Usuarios reales con correo + código, perfiles 18+ por zona de Cancún,
// swipes, matches, mensajes, bloqueos/reportes y Premium.
import { pgTable, serial, text, integer, boolean, timestamp, uniqueIndex, doublePrecision } from "drizzle-orm/pg-core";

// Cuenta real: se entra con correo + código de 6 dígitos (sin contraseña).
export const accounts = pgTable("accounts", {
  id: serial("id").primaryKey(),
  email: text("email").notNull().unique(),
  sessionTokenHash: text("session_token_hash"),
  sessionExpiresAt: timestamp("session_expires_at"),
  premiumUntil: timestamp("premium_until"),
  freeForever: boolean("free_forever").default(false).notNull(), // fundador
  banned: boolean("banned").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Código de acceso por correo (6 dígitos, 30 min, 5 intentos).
export const loginCodes = pgTable("login_codes", {
  id: serial("id").primaryKey(),
  email: text("email").notNull(),
  codeHash: text("code_hash").notNull(),
  attempts: integer("attempts").default(0).notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  usedAt: timestamp("used_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Perfil público (solo 18+; zona y GPS opcional redondeado, nunca exacto).
export const profiles = pgTable("profiles", {
  id: serial("id").primaryKey(),
  accountId: integer("account_id").references(() => accounts.id).notNull().unique(),
  name: text("name").notNull(),
  age: integer("age").notNull(),
  gender: text("gender").notNull(), // mujer | hombre | otro
  seeking: text("seeking").notNull(), // mujeres | hombres | todos
  zone: text("zone").notNull(), // zona de Cancún (ver ZONES en el servidor)
  lat: doublePrecision("lat"), // GPS opcional redondeado a ~1 km; nunca exacto
  lng: doublePrecision("lng"),
  intention: text("intention").notNull(), // relacion | salir | amistad
  bio: text("bio").default("").notNull(),
  interests: text("interests").default("[]").notNull(), // JSON: lista de textos
  photo: text("photo"), // data URI jpeg/png/webp (máx. ~1.5 MB) o null = avatar
  photoAdult: boolean("photo_adult").default(false).notNull(), // foto marcada contenido de adultos
  showAdultContent: boolean("show_adult_content").default(false).notNull(), // ajuste: ver contenido de adultos
  hidden: boolean("hidden").default(false).notNull(), // pausar perfil
  incognito: boolean("incognito").default(false).notNull(), // Premium: solo me ve quien ya me gustó
  exploreZone: text("explore_zone"), // Premium: pasaporte por zonas (null = mi zona/GPS)
  boostUntil: timestamp("boost_until"), // destacar perfil 30 min
  boostFreeUsedAt: timestamp("boost_free_used_at"), // último Boost gratis mensual Premium
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Swipe: pass | like | superlike. Un solo registro por par (se actualiza).
export const swipes = pgTable(
  "swipes",
  {
    id: serial("id").primaryKey(),
    fromAccountId: integer("from_account_id").references(() => accounts.id).notNull(),
    toAccountId: integer("to_account_id").references(() => accounts.id).notNull(),
    kind: text("kind").notNull(), // pass | like | superlike
    message: text("message").default("").notNull(), // frase del Super Like (Premium)
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("swipes_pair_idx").on(t.fromAccountId, t.toAccountId)],
);

// Match: par ordenado (accountA < accountB) con like mutuo.
export const matches = pgTable(
  "matches",
  {
    id: serial("id").primaryKey(),
    accountA: integer("account_a").references(() => accounts.id).notNull(),
    accountB: integer("account_b").references(() => accounts.id).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("matches_pair_idx").on(t.accountA, t.accountB)],
);

// Mensaje de chat dentro de un match.
export const messages = pgTable("messages", {
  id: serial("id").primaryKey(),
  matchId: integer("match_id").references(() => matches.id).notNull(),
  fromAccountId: integer("from_account_id").references(() => accounts.id).notNull(),
  body: text("body").notNull(),
  photo: text("photo"), // foto en el chat (data URI) o null
  photoAdult: boolean("photo_adult").default(false).notNull(),
  readAt: timestamp("read_at"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Bloqueo: deja de aparecer y retira cualquier match.
export const blocks = pgTable(
  "blocks",
  {
    id: serial("id").primaryKey(),
    fromAccountId: integer("from_account_id").references(() => accounts.id).notNull(),
    toAccountId: integer("to_account_id").references(() => accounts.id).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("blocks_pair_idx").on(t.fromAccountId, t.toAccountId)],
);

// Reporte de seguridad (lo revisa el fundador en su panel).
export const reports = pgTable("reports", {
  id: serial("id").primaryKey(),
  fromAccountId: integer("from_account_id").references(() => accounts.id).notNull(),
  toAccountId: integer("to_account_id").references(() => accounts.id).notNull(),
  reason: text("reason").notNull(),
  detail: text("detail").default("").notNull(),
  status: text("status").default("pending").notNull(), // pending | reviewed
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Pago Premium reportado/confirmado (Stripe o SPEI concepto «citas»).
export const payments = pgTable("payments", {
  id: serial("id").primaryKey(),
  folio: text("folio").notNull().unique(),
  accountId: integer("account_id").references(() => accounts.id),
  email: text("email").notNull(),
  kind: text("kind").notNull().default("premium"),
  amount: integer("amount").notNull(), // MXN enteros (79 por defecto)
  method: text("method"), // spei | stripe
  status: text("status").notNull().default("pending"), // pending | confirmed | rejected
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Avisos SPEI ya vistos en Gmail (para no procesar dos veces).
export const bankNotifications = pgTable("bank_notifications", {
  id: serial("id").primaryKey(),
  messageId: text("message_id").notNull().unique(),
  amountMxn: integer("amount_mxn").notNull(),
  concept: text("concept").notNull(),
  senderName: text("sender_name").notNull(),
  bankReference: text("bank_reference").default("").notNull(),
  trackingKey: text("tracking_key").default("").notNull(),
  movementId: text("movement_id").default("").notNull(),
  processed: boolean("processed").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

// Configuración del fundador (una sola fila): precio Premium editable,
// enlace de pago, CLABE, modo venta y PIN del panel (hash, nunca en claro).
export const settings = pgTable("settings", {
  id: serial("id").primaryKey(),
  premiumPrice: integer("premium_price").default(79).notNull(),
  stripeLinkPremium: text("stripe_link_premium"),
  boostPrice: integer("boost_price").default(29).notNull(),
  stripeLinkBoost: text("stripe_link_boost"),
  clabe: text("clabe"),
  saleMode: boolean("sale_mode").default(false).notNull(),
  creatorPinHash: text("creator_pin_hash"),
  vapidPublicKey: text("vapid_public_key"), // avisos push, se generan solas
  vapidPrivateKey: text("vapid_private_key"),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

// Sesión por aparato: entrar en otro teléfono no cierra la del primero.
// Se renueva sola al usar la app (90 días; fundador ~10 años).
export const sessions = pgTable(
  "sessions",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").references(() => accounts.id).notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("sessions_token_idx").on(t.tokenHash)],
);

// Suscripción de avisos push web de un aparato (mensaje nuevo de un match).
export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: serial("id").primaryKey(),
    accountId: integer("account_id").references(() => accounts.id).notNull(),
    endpoint: text("endpoint").notNull().unique(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (t) => [uniqueIndex("push_subscriptions_endpoint_idx").on(t.endpoint)],
);
