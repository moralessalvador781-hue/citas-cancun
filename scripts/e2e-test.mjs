// Citas Cancún — pruebas de punta a punta contra un servidor local
// en MemoryStore (sin DATABASE_URL). Uso:
//   npm run build && PORT=3001 PAYMENT_CLABE=012345678901234567 node server/dist/index.js &
//   BASE=http://localhost:3001 npm run test:e2e
// Cubre: estado público (Premium $79), registro con código, perfil 18+,
// descubrir por distancia, like mutuo → match, chat, reportar/bloquear,
// Premium por SPEI simulado vía panel y panel del fundador.
const BASE = process.env.BASE ?? "http://localhost:3001";
let passed = 0;
let failed = 0;

function check(name, cond, extra = "") {
  if (cond) {
    passed++;
    console.log(`  ✓ ${name}`);
  } else {
    failed++;
    console.log(`  ✗ ${name} ${extra}`);
  }
}

async function call(path, { method = "GET", token, body } = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function register(email) {
  const req = await call("/api/auth/request-code", { method: "POST", body: { email } });
  const code = req.data.devCode;
  const ver = await call("/api/auth/verify-code", { method: "POST", body: { email, code } });
  return { code, token: ver.data.token, account: ver.data.account };
}

const stamp = Date.now();
const ana = `ana.${stamp}@prueba.mx`;
const beto = `beto.${stamp}@prueba.mx`;
const carla = `carla.${stamp}@prueba.mx`;

console.log("Estado público");
const state = await call("/api/state");
check("state ok", state.data.ok === true);
check("Premium $79 por defecto", state.data.premiumPrice === 79, `vino ${state.data.premiumPrice}`);
check("concepto citas", state.data.concept === "citas");
check("zonas de Cancún", Array.isArray(state.data.zones) && state.data.zones.length >= 10);

console.log("Registro con correo + código");
const a = await register(ana);
check("Ana entra con código", Boolean(a.token));
const badCode = await call("/api/auth/verify-code", { method: "POST", body: { email: ana, code: "000000" } });
check("código usado no se reusa", badCode.status >= 400);
const b = await register(beto);
const c = await register(carla);
check("Beto y Carla entran", Boolean(b.token && c.token));
const noAuth = await call("/api/me");
check("sin sesión no entra", noAuth.status === 401);

console.log("Perfil 18+");
const minor = await call("/api/profile", {
  method: "POST", token: a.token,
  body: { name: "Ana", age: 17, gender: "mujer", seeking: "hombres", zone: "centro", intention: "salir", bio: "", interests: [], photo: null },
});
check("menor de 18 rechazada", minor.status === 400);
const profA = await call("/api/profile", {
  method: "POST", token: a.token,
  body: { name: "Ana", age: 28, gender: "mujer", seeking: "hombres", zone: "centro", intention: "salir", bio: "Me gusta la playa", interests: ["Playa", "Café"], photo: null },
});
check("perfil de Ana guardado", profA.data.ok === true && profA.data.profile.zoneLabel === "Centro");
await call("/api/profile", {
  method: "POST", token: b.token,
  body: { name: "Beto", age: 31, gender: "hombre", seeking: "mujeres", zone: "zona-hotelera", intention: "salir", bio: "", interests: [], photo: null },
});
await call("/api/profile", {
  method: "POST", token: c.token,
  body: { name: "Carla", age: 26, gender: "mujer", seeking: "mujeres", zone: "centro", intention: "amistad", bio: "", interests: [], photo: null },
});

console.log("Descubrir por distancia y preferencias");
const deckA = await call("/api/discover", { token: a.token });
check("Ana ve a Beto (busca hombres)", deckA.data.profiles.some((p) => p.name === "Beto"));
check("Ana no ve a Carla (no coincide búsqueda)", !deckA.data.profiles.some((p) => p.name === "Carla"));
check("distancia entre zonas presente", deckA.data.profiles[0]?.distanceKm > 0);
check("sin ubicación exacta en la respuesta", !JSON.stringify(deckA.data).includes("lat"));
const nearby = await call("/api/nearby", { token: b.token });
check("cerca de ti ordena por distancia", nearby.data.profiles.length >= 1);

console.log("GPS opcional y PWA instalable");
const gpsA = await call("/api/profile", {
  method: "POST", token: a.token,
  body: { name: "Ana", age: 28, gender: "mujer", seeking: "hombres", zone: "centro", intention: "salir", bio: "", interests: [], photo: null, lat: 21.1619, lng: -86.8515 },
});
check("Ana activa GPS (hasGps)", gpsA.data.profile.hasGps === true);
check("sin coordenadas en la respuesta", !JSON.stringify(gpsA.data).includes("21.16"));
await call("/api/profile", {
  method: "POST", token: b.token,
  body: { name: "Beto", age: 31, gender: "hombre", seeking: "mujeres", zone: "zona-hotelera", intention: "salir", bio: "", interests: [], photo: null, lat: 21.1701, lng: -86.8402 },
});
const deckGps = await call("/api/discover", { token: a.token });
const betoGps = deckGps.data.profiles.find((p) => p.name === "Beto");
check("distancia real por GPS (cerca, no por zona)", betoGps && betoGps.distanceKm < 3, `vino ${betoGps?.distanceKm}`);
const keepGps = await call("/api/profile", {
  method: "POST", token: a.token,
  body: { name: "Ana", age: 28, gender: "mujer", seeking: "hombres", zone: "centro", intention: "salir", bio: "Hola", interests: [], photo: null },
});
check("guardar sin tocar GPS lo conserva", keepGps.data.profile.hasGps === true);
const badGps = await call("/api/profile", {
  method: "POST", token: a.token,
  body: { name: "Ana", age: 28, gender: "mujer", seeking: "hombres", zone: "centro", intention: "salir", bio: "", interests: [], photo: null, lat: 999, lng: 0 },
});
check("GPS inválido rechazado", badGps.status === 400);
await call("/api/profile", {
  method: "POST", token: b.token,
  body: { name: "Beto", age: 31, gender: "hombre", seeking: "mujeres", zone: "zona-hotelera", intention: "salir", bio: "", interests: [], photo: null, lat: null, lng: null },
});
const deckZone = await call("/api/discover", { token: a.token });
const betoZone = deckZone.data.profiles.find((p) => p.name === "Beto");
check("sin GPS de Beto vuelve distancia entre zonas", betoZone && betoZone.distanceKm > 5, `vino ${betoZone?.distanceKm}`);
const manifest = await fetch(`${BASE}/manifest.webmanifest`).then((r) => r.json()).catch(() => ({}));
check("manifest PWA Citas Cancún", manifest.name === "Citas Cancún" && manifest.display === "standalone" && manifest.icons?.length >= 2);
const sw = await fetch(`${BASE}/sw.js`).then((r) => r.text()).catch(() => "");
check("service worker servido", sw.includes("addEventListener"));
const icon = await fetch(`${BASE}/icon-192.png`);
check("icono 192 PNG servido", icon.status === 200 && (icon.headers.get("content-type") ?? "").includes("image/png"));

console.log("Like mutuo → match → chat");
const like1 = await call("/api/swipe", { method: "POST", token: a.token, body: { toAccountId: b.account.id, kind: "like" } });
check("primer like sin match", like1.data.ok && like1.data.match === null);
const likesB = await call("/api/likes", { token: b.token });
check("Beto ve 1 like (gratis: solo el número)", likesB.data.count === 1 && likesB.data.profiles.length === 0);
const like2 = await call("/api/swipe", { method: "POST", token: b.token, body: { toAccountId: a.account.id, kind: "superlike" } });
check("like mutuo crea match", Boolean(like2.data.match?.id));
const matchId = like2.data.match.id;
const msg = await call(`/api/matches/${matchId}/messages`, { method: "POST", token: a.token, body: { body: "¡Hola Beto!" } });
check("Ana manda mensaje", msg.status === 201);
const msgsB = await call(`/api/matches/${matchId}/messages`, { token: b.token });
check("Beto lee el mensaje", msgsB.data.messages.some((m) => m.body === "¡Hola Beto!" && m.fromMe === false));
const matchesA = await call("/api/matches", { token: a.token });
check("match listado con último mensaje", matchesA.data.matches[0]?.lastMessage?.body === "¡Hola Beto!");
const deckAfter = await call("/api/discover", { token: a.token });
check("ya no aparece quien ya deslicé", !deckAfter.data.profiles.some((p) => p.name === "Beto"));

console.log("Premium: checkout SPEI y confirmación del fundador");
const undoFree = await call("/api/swipe/undo", { method: "POST", token: a.token, body: {} });
check("deshacer es Premium", undoFree.status === 403);
const checkout = await call("/api/premium/checkout", { method: "POST", token: a.token, body: { method: "spei" } });
check("checkout SPEI $79 concepto citas", checkout.data.amount === 79 && checkout.data.concept === "citas");
const pin = "2468";
const settings = await call("/api/creator/settings", {
  method: "POST",
  body: { pin, premiumPrice: 79, saleMode: true, clabe: "012345678901234567" },
});
check("panel fundador crea PIN y guarda", settings.data.ok === true);
const stats = await call("/api/creator/stats", { method: "POST", body: { pin } });
check("estadísticas con pago pendiente", stats.data.paymentsPending >= 1);
const pending = stats.data.pendingPayments.find((p) => p.email === ana);
const decide = await call("/api/creator/decide-payment", { method: "POST", body: { pin, paymentId: pending.id, approve: true } });
check("fundador confirma pago", decide.data.ok === true);
const status = await call("/api/premium/status", { token: a.token });
check("Premium activo tras confirmar", status.data.premium === true);
const undoPremium = await call("/api/swipe/undo", { method: "POST", token: a.token, body: {} });
check("con Premium sí deshace", undoPremium.data.ok === true);

console.log("Fundador gratis de por vida");
const grant = await call("/api/creator/grant-founder", { method: "POST", body: { pin, email: carla } });
check("marcar fundador", grant.data.ok === true);
const meC = await call("/api/me", { token: c.token });
check("Carla Premium gratis de por vida", meC.data.account.freeForever === true && meC.data.account.premium === true);

console.log("Reportar y bloquear");
const report = await call("/api/report", {
  method: "POST", token: c.token,
  body: { toAccountId: b.account.id, reason: "Perfil falso o fotos robadas", detail: "prueba", block: true },
});
check("reporte enviado", report.data.ok === true);
const deckC = await call("/api/discover", { token: c.token });
check("bloqueado no aparece", !deckC.data.profiles.some((p) => p.name === "Beto"));
const stats2 = await call("/api/creator/stats", { method: "POST", body: { pin } });
check("reporte visible en el panel", stats2.data.reportsPending >= 1);
const rep = stats2.data.reports[0];
const decideRep = await call("/api/creator/decide-report", { method: "POST", body: { pin, reportId: rep.id, ban: true } });
check("fundador suspende reportado", decideRep.data.ok === true);
const meB = await call("/api/me", { token: b.token });
check("suspendido no puede entrar", meB.status === 403);

console.log(`\nResultado: ${passed} pasaron, ${failed} fallaron`);
process.exit(failed ? 1 : 0);
