import { useCallback, useEffect, useRef, useState } from "react";
import {
  api, ApiError, getAdultConfirmed, getEmail, getPin, getToken,
  markVisitCounted, setAdultConfirmed, setEmail as saveEmail, setPin, setToken,
  shouldCountVisit, visitorId,
  type Account, type ChatMessage, type MatchView, type Profile, type PublicState,
} from "./api";

const INTENTIONS: Record<string, string> = {
  relacion: "Relación seria",
  salir: "Salir y conocer",
  amistad: "Amistad",
};
const GENDERS: Record<string, string> = { mujer: "Mujer", hombre: "Hombre", otro: "Otro" };
const SEEKING: Record<string, string> = { mujeres: "Mujeres", hombres: "Hombres", todos: "Todos" };
const INTEREST_OPTIONS = [
  "Playa", "Música", "Cine", "Comida", "Deporte", "Viajar", "Baile",
  "Café", "Mascotas", "Libros", "Fotografía", "Cocinar", "Gym", "Naturaleza",
];
const REPORT_REASONS = [
  "Perfil falso o fotos robadas",
  "Menor de edad",
  "Acoso o mensajes ofensivos",
  "Pide dinero o estafa",
  "Contenido sexual no deseado",
  "Contenido sin consentimiento",
  "Contenido ilegal",
  "Otro",
];
const ICEBREAKERS = [
  "¡Hola! ¿Qué es lo que más te gusta de vivir aquí?",
  "Hola, ¿cuál es tu plan perfecto de fin de semana?",
  "¡Hola! Vi que estamos cerca, ¿conoces un buen café por tu zona?",
];

function Avatar({ profile, big }: { profile: Profile; big?: boolean }) {
  if (profile.photoCovered) {
    return (
      <div className={big ? "card-photo avatar-fallback adult-covered" : "avatar avatar-fallback adult-covered"} aria-label="Contenido de adultos">
        <span>🔞</span>
        {big && <p className="adult-covered-text">Contenido de adultos. Se destapa con match si activas «ver contenido de adultos» en tu perfil.</p>}
      </div>
    );
  }
  if (profile.photo) {
    return <img className={big ? "card-photo" : "avatar"} src={profile.photo} alt={profile.name} />;
  }
  const initial = profile.name.trim().charAt(0).toUpperCase() || "?";
  return (
    <div className={big ? "card-photo avatar-fallback" : "avatar avatar-fallback"} aria-label={profile.name}>
      <span>{initial}</span>
    </div>
  );
}

function distanceText(p: Profile): string {
  if (p.distanceKm == null) return p.zoneLabel;
  if (p.distanceKm < 1) return `${p.zoneLabel} · muy cerca`;
  return `${p.zoneLabel} · a ${Math.max(1, Math.round(p.distanceKm))} km`;
}

// Botón «Descargar la app»: dispara el prompt de instalación si el
// navegador lo permite; si no, muestra las instrucciones cortas.
type InstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: string }>;
};
function InstallButton({ small }: { small?: boolean }) {
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);
  const [showHelp, setShowHelp] = useState(false);
  const [installed, setInstalled] = useState(
    () =>
      window.matchMedia("(display-mode: standalone)").matches ||
      (window.navigator as { standalone?: boolean }).standalone === true,
  );
  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setPromptEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => setInstalled(true);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);
  if (installed) return null;
  async function install() {
    if (promptEvent) {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice.catch(() => null);
      if (choice?.outcome === "accepted") setInstalled(true);
      setPromptEvent(null);
    } else {
      setShowHelp(!showHelp);
    }
  }
  return (
    <div>
      <button className={small ? "ghost small-btn" : "primary"} onClick={install}>
        📲 Descargar la app
      </button>
      {showHelp && (
        <p className="muted small">
          Android: menú ⋮ → Instalar app.
          <br />
          iPhone: Compartir → Agregar a pantalla de inicio.
        </p>
      )}
    </div>
  );
}


// Avisos push web: permiso + suscripción guardada en el servidor.
// En iPhone solo funciona con la app instalada en pantalla de inicio.
function urlBase64ToUint8Array(base64: string): Uint8Array {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}
function pushSupported(): boolean {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
async function enablePush(): Promise<string> {
  if (!pushSupported()) {
    return "Este navegador no permite avisos con la app cerrada. En iPhone instala la app en tu pantalla de inicio y vuelve a intentar.";
  }
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return "Permiso de avisos no concedido. Puedes activarlo en los ajustes del navegador.";
  const reg = await navigator.serviceWorker.ready;
  const { publicKey } = await api.pushVapidKey();
  let sub = await reg.pushManager.getSubscription();
  if (!sub) {
    sub = await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
    });
  }
  const json = sub.toJSON();
  await api.pushSubscribe({
    endpoint: sub.endpoint,
    keys: { p256dh: json.keys?.p256dh ?? "", auth: json.keys?.auth ?? "" },
  });
  return "🔔 Avisos activados: te avisamos cuando te llegue un mensaje, aunque cierres la app.";
}

function NotificationsButton() {
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const already = pushSupported() && Notification.permission === "granted";
  return (
    <div>
      <button
        className="ghost"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          try {
            setMessage(await enablePush());
          } catch {
            setMessage("No se pudieron activar los avisos. Inténtalo de nuevo.");
          } finally {
            setBusy(false);
          }
        }}
      >
        🔔 {already ? "Avisos de mensajes activados" : "Activar avisos de mensajes"}
      </button>
      {message && <p className="muted small">{message}</p>}
      {!pushSupported() && (
        <p className="muted small">
          Con la app abierta igual te avisamos aquí dentro. En iPhone, instala la app
          (Compartir → Agregar a pantalla de inicio) para avisos con la app cerrada.
        </p>
      )}
    </div>
  );
}

// Botones de pago Premium (tarjeta y transferencia), usados en el perfil
// y en la pantalla de «ya usaste tus 15 de hoy».
function PremiumPay({ state, onActive }: { state: PublicState; onActive?: () => void }) {
  const [checkout, setCheckout] = useState<{
    folio: string; amount: number; stripeLink: string | null;
    clabe: string | null; concept: string; note: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function pay(method: "stripe" | "spei") {
    setError("");
    setMessage("");
    try {
      const res = await api.premiumCheckout(method);
      setCheckout(res);
      if (method === "stripe" && res.stripeLink) window.open(res.stripeLink, "_blank");
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function checkPremium() {
    try {
      const res = await api.premiumStatus();
      if (res.premium) {
        setMessage("🎉 Tu Premium ya está activo.");
        onActive?.();
      } else {
        setMessage(res.pending ? "Tu pago sigue en revisión. Se activa solo en minutos." : "Aún no vemos tu pago.");
      }
    } catch (e) {
      setError((e as Error).message);
    }
  }
  if (!state.saleMode) return <p className="muted">La venta de Premium aún no está encendida.</p>;
  return (
    <div>
      <div className="row-actions">
        <button className="primary small-btn" onClick={() => pay("stripe")}>💳 Pagar con tarjeta</button>
        <button className="ghost small-btn" onClick={() => pay("spei")}>🏦 Transferencia</button>
      </div>
      {checkout && (
        <div className="checkout-box">
          <p><strong>Folio {checkout.folio}</strong> · ${checkout.amount} MXN</p>
          {checkout.clabe && (
            <>
              <p>CLABE: <code>{checkout.clabe}</code>{" "}
                <button className="ghost small-btn" onClick={() => navigator.clipboard?.writeText(checkout.clabe ?? "")}>
                  Copiar CLABE
                </button>
              </p>
              <p>Concepto: <code>{checkout.concept}</code> (solo esa palabra)</p>
            </>
          )}
          <p className="muted small">{checkout.note}</p>
          <button className="ghost small-btn" onClick={checkPremium}>Ya pagué, revisar</button>
        </div>
      )}
      {message && <p>{message}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

export default function App() {
  const [state, setState] = useState<PublicState | null>(null);
  const [account, setAccount] = useState<Account | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [view, setView] = useState<"discover" | "nearby" | "likes" | "matches" | "profile">("discover");
  const [loading, setLoading] = useState(true);
  const [bootMsg, setBootMsg] = useState("Cargando Citas Cancún…");
  const [error, setError] = useState("");
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [toast, setToast] = useState<string | null>(null);
  const seenUnreadRef = useRef<Map<number, string> | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;

  // Al abrir: si hay sesión guardada en el teléfono entra directo, sin
  // correo ni código. Un error de red (servidor despertando) NUNCA
  // borra la sesión: se reintenta; solo un 401 la da por vencida.
  const boot = useCallback(async () => {
    setLoading(true);
    setError("");
    navigator.storage?.persist?.().catch(() => undefined);
    for (let attempt = 0; attempt < 8; attempt++) {
      try {
        // Siempre se pregunta /api/me: aunque el localStorage se haya
        // perdido (iPhone: Safari vs app instalada), la cookie que pone
        // el servidor trae la sesión y entra directo, sin código.
        const [st, me] = await Promise.all([
          api.state(),
          api.me().catch((e: unknown) => {
            if (e instanceof ApiError && e.status === 401) return null;
            throw e;
          }),
        ]);
        setState(st);
        if (me) {
          setAccount(me.account);
          setProfile(me.profile);
          saveEmail(me.account.email);
        } else if (getToken()) {
          // Había token guardado pero el servidor ya no lo reconoce:
          // se limpia para no reintentarlo en cada apertura.
          setToken("");
        }
        setLoading(false);
        return;
      } catch (e) {
        const status = e instanceof ApiError ? e.status : 0;
        if (status === 401) {
          // Sesión vencida de verdad: se pide código, con el correo ya puesto.
          setToken("");
          try { setState(await api.state()); } catch { /* sigue abajo */ }
          setLoading(false);
          return;
        }
        setBootMsg(
          getToken()
            ? "Conectando… tu sesión está guardada, no necesitas tu correo."
            : "Conectando con el servidor…",
        );
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
    setError("No se pudo conectar con el servidor. Revisa tu internet y toca Reintentar.");
    setLoading(false);
  }, []);

  useEffect(() => { void boot(); }, [boot]);

  // Contador de visitas: una vez por aparato cada 30 minutos, en segundo
  // plano para no frenar la carga ni pedir permisos.
  useEffect(() => {
    if (!shouldCountVisit()) return;
    api.recordVisit(visitorId())
      .then((res) => {
        markVisitCounted();
        setState((prev) => (prev ? { ...prev, visits: res.visits } : prev));
      })
      .catch(() => undefined);
  }, []);

  // Aviso en vivo dentro de la app: sondeo de mensajes sin leer,
  // insignia en Chats y aviso emergente si estás en otra pestaña.
  useEffect(() => {
    if (!account || !profile) return;
    let alive = true;
    async function poll() {
      try {
        const res = await api.matches();
        if (!alive) return;
        const total = res.matches.reduce((n, m) => n + m.unread, 0);
        setUnreadTotal(total);
        const nav = navigator as { setAppBadge?: (n?: number) => Promise<void>; clearAppBadge?: () => Promise<void> };
        if (total > 0) nav.setAppBadge?.(total).catch(() => undefined);
        else nav.clearAppBadge?.().catch(() => undefined);
        const current = new Map(
          res.matches
            .filter((m) => m.unread > 0 && m.lastMessage && !m.lastMessage.fromMe)
            .map((m) => [m.id, m.lastMessage!.createdAt] as [number, string]),
        );
        const seen = seenUnreadRef.current;
        if (seen && viewRef.current !== "matches") {
          for (const m of res.matches) {
            const at = current.get(m.id);
            if (at && seen.get(m.id) !== at) {
              setToast(`💬 Nuevo mensaje de ${m.profile.name}`);
              break;
            }
          }
        }
        seenUnreadRef.current = current;
      } catch {
        // Sin conexión momentánea: el siguiente sondeo lo intenta.
      }
    }
    void poll();
    const timer = setInterval(poll, 8000);
    return () => { alive = false; clearInterval(timer); };
  }, [account, profile]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  if (loading) return <div className="center-screen"><p>{bootMsg}</p></div>;
  if (!state) {
    return (
      <div className="center-screen">
        <div className="login-card">
          <p>{error || "Sin conexión."}</p>
          <button className="primary" onClick={() => void boot()}>Reintentar</button>
        </div>
      </div>
    );
  }

  if (!account) {
    return (
      <Login
        state={state}
        onLogin={(acc, prof) => {
          setAccount(acc);
          setProfile(prof);
        }}
      />
    );
  }

  if (!profile) {
    return (
      <ProfileForm
        state={state}
        initial={null}
        title="Crea tu perfil"
        subtitle="Solo mayores de 18 años. Elige tu lugar (Cancún, Playa del Carmen o Tulum) y tu zona; si quieres, se muestra tu distancia por GPS redondeada. Nunca tu ubicación exacta."
        onSaved={(p) => setProfile(p)}
      />
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">💘 Citas Cancún</div>
        <InstallButton small />
        {account.premium && <span className="premium-badge">{account.freeForever ? "Fundador" : "Premium"}</span>}
      </header>
      {toast && (
        <button className="toast" onClick={() => { setToast(null); setView("matches"); }}>
          {toast} — tocar para abrir
        </button>
      )}
      <main className="main">
        {view === "discover" && (
          <Discover
            state={state}
            account={account}
            profile={profile}
            onProfile={setProfile}
            onPremiumActive={() => setAccount({ ...account, premium: true })}
          />
        )}
        {view === "nearby" && <Nearby />}
        {view === "likes" && (
          <Likes state={state} account={account} onPremium={() => setView("profile")} />
        )}
        {view === "matches" && <Matches />}
        {view === "profile" && (
          <MyProfile
            state={state}
            account={account}
            profile={profile}
            onProfile={setProfile}
            onAccount={setAccount}
            onLogout={() => {
              setAccount(null);
              setProfile(null);
              setView("discover");
            }}
          />
        )}
      </main>
      <nav className="tabbar">
        <button className={view === "discover" ? "active" : ""} onClick={() => setView("discover")}>🔥<span>Descubrir</span></button>
        <button className={view === "nearby" ? "active" : ""} onClick={() => setView("nearby")}>📍<span>Cerca</span></button>
        <button className={view === "likes" ? "active" : ""} onClick={() => setView("likes")}>💛<span>Likes</span></button>
        <button className={view === "matches" ? "active" : ""} onClick={() => setView("matches")}>
          <span className="tab-icon">💬{unreadTotal > 0 && <span className="tab-badge">{unreadTotal}</span>}</span>
          <span>Chats</span>
        </button>
        <button className={view === "profile" ? "active" : ""} onClick={() => setView("profile")}>👤<span>Perfil</span></button>
      </nav>
    </div>
  );
}

function Login({
  state,
  onLogin,
}: {
  state: PublicState;
  onLogin: (account: Account, profile: Profile | null) => void;
}) {
  const [email, setEmail] = useState(getEmail());
  const [code, setCode] = useState("");
  const [step, setStep] = useState<"email" | "code">("email");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [adult, setAdult] = useState(getAdultConfirmed());

  async function requestCode() {
    setError("");
    if (!adult) return setError("Confirma que tienes 18 años o más.");
    setBusy(true);
    try {
      saveEmail(email.trim());
      setAdultConfirmed();
      const res = await api.requestCode(email.trim());
      setMessage(res.message + (res.devCode ? ` (prueba local: ${res.devCode})` : ""));
      setStep("code");
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function verify() {
    setError("");
    setBusy(true);
    try {
      const res = await api.verifyCode(email.trim(), code.trim());
      setToken(res.token);
      saveEmail(res.account.email);
      navigator.storage?.persist?.().catch(() => undefined);
      onLogin(res.account, res.profile);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-screen">
      <div className="login-card">
        <h1>💘 Citas Cancún</h1>
        <p className="tagline">Conoce gente cercana en Cancún, Playa del Carmen y Tulum: perfiles reales por zona, match y chat.</p>
        <p className="muted">
          {state.users > 0
            ? `Ya hay ${state.users} ${state.users === 1 ? "persona" : "personas"} con perfil.`
            : "Sé de las primeras personas en crear tu perfil."}{" "}
          Solo mayores de 18 años.
        </p>
        {(state.visits ?? 0) > 0 && (
          <p className="muted">👀 {state.visits!.toLocaleString("es-MX")} {state.visits === 1 ? "visita" : "visitas"} a la app.</p>
        )}
        {step === "email" ? (
          <>
            <label>
              Tu correo
              <input
                type="email"
                inputMode="email"
                autoComplete="email"
                placeholder="tucorreo@ejemplo.com"
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  if (e.target.value.includes("@")) saveEmail(e.target.value.trim());
                }}
              />
            </label>
            <label className="check">
              <input type="checkbox" checked={adult} onChange={(e) => setAdult(e.target.checked)} />
              Tengo 18 años o más
            </label>
            <button className="primary" disabled={busy || !email.trim()} onClick={requestCode}>
              Enviarme mi código
            </button>
            <p className="muted small">Sin contraseña: te llega un código de 6 dígitos a tu correo. Tu sesión queda guardada en este teléfono.</p>
          </>
        ) : (
          <>
            <p>{message}</p>
            <label>
              Código de 6 dígitos
              <input
                inputMode="numeric"
                autoComplete="one-time-code"
                placeholder="123456"
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, "").slice(0, 6))}
              />
            </label>
            <button className="primary" disabled={busy || code.length !== 6} onClick={verify}>
              Entrar
            </button>
            <button className="ghost" onClick={() => setStep("email")}>Usar otro correo</button>
          </>
        )}
        {error && <p className="error">{error}</p>}
        <p className="muted small">
          Premium ${state.premiumPrice} MXN/mes: desliza sin límite (gratis 15 al día), ve quién te dio like y deshace.
        </p>
        <p className="muted small">
          Reglas: solo mayores de 18 años. Entre adultos no hay censura; el contenido
          de adultos va marcado y tapado. Prohibido contenido de menores, sin
          consentimiento o ilegal: se bloquea y la cuenta se suspende.
        </p>
        <InstallButton />
      </div>
    </div>
  );
}

function ProfileForm({
  state,
  initial,
  title,
  subtitle,
  onSaved,
  onCancel,
}: {
  state: PublicState;
  initial: Profile | null;
  title: string;
  subtitle?: string;
  onSaved: (p: Profile) => void;
  onCancel?: () => void;
}) {
  const [name, setName] = useState(initial?.name ?? "");
  const [age, setAge] = useState(initial ? String(initial.age) : "");
  const [gender, setGender] = useState(initial?.gender ?? "mujer");
  const [seeking, setSeeking] = useState(initial?.seeking ?? "todos");
  const cities = state.cities ?? ["Cancún", "Playa del Carmen", "Tulum"];
  const [zone, setZone] = useState(initial?.zone ?? state.zones[1]?.key ?? state.zones[0]?.key ?? "");
  const [city, setCity] = useState(
    initial?.city ?? state.zones.find((z) => z.key === (initial?.zone ?? ""))?.city ?? cities[0] ?? "Cancún",
  );
  const cityZones = state.zones.filter((z) => (z.city ?? "Cancún") === city);
  function chooseCity(next: string) {
    setCity(next);
    const first = state.zones.find((z) => (z.city ?? "Cancún") === next);
    if (first) setZone(first.key);
  }
  const [intention, setIntention] = useState(initial?.intention ?? "salir");
  const [bio, setBio] = useState(initial?.bio ?? "");
  const [interests, setInterests] = useState<string[]>(initial?.interests ?? []);
  const [photo, setPhoto] = useState<string | null>(initial?.photo ?? null);
  const [photoAdult, setPhotoAdult] = useState(initial?.photoAdult ?? false);
  const [hidden, setHidden] = useState(initial?.hidden ?? false);
  const [hasGps, setHasGps] = useState(initial?.hasGps ?? false);
  const [gps, setGps] = useState<{ lat: number; lng: number } | null | undefined>(undefined);
  const [gpsMsg, setGpsMsg] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function useMyLocation() {
    setGpsMsg("");
    if (!("geolocation" in navigator)) {
      setGpsMsg("Tu navegador no permite ubicación. Sigue solo con tu zona.");
      return;
    }
    setGpsMsg("Buscando tu ubicación…");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        // Se redondea a ~1 km antes de enviar; el servidor también redondea.
        const lat = Math.round(pos.coords.latitude * 100) / 100;
        const lng = Math.round(pos.coords.longitude * 100) / 100;
        setGps({ lat, lng });
        setHasGps(true);
        setGpsMsg("Ubicación lista 📍 Se guarda redondeada a ~1 km. Guarda tu perfil para activarla.");
      },
      () => setGpsMsg("No se pudo obtener tu ubicación. Revisa el permiso o sigue solo con tu zona."),
      { timeout: 10000 },
    );
  }
  function removeLocation() {
    setGps(null);
    setHasGps(false);
    setGpsMsg("GPS quitado. Guarda tu perfil y seguirás solo con tu zona.");
  }

  function onPhotoFile(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        // Se reduce a máx. 900 px para que pese poco.
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        setPhoto(canvas.toDataURL("image/jpeg", 0.82));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  async function save() {
    setError("");
    setBusy(true);
    try {
      const res = await api.saveProfile({
        name: name.trim(), age: Number(age), gender, seeking, zone,
        intention, bio: bio.trim(), interests, photo, photoAdult, hidden,
        // Solo se manda si tocó el GPS; si no, el servidor conserva el guardado.
        ...(gps === undefined ? {} : gps === null ? { lat: null, lng: null } : { lat: gps.lat, lng: gps.lng }),
      });
      onSaved(res.profile);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-screen scroll">
      <div className="login-card wide">
        <h2>{title}</h2>
        {subtitle && <p className="muted">{subtitle}</p>}
        <div className="photo-row">
          {photo ? (
            <img className="avatar large" src={photo} alt="Tu foto" />
          ) : (
            <div className="avatar large avatar-fallback"><span>{name.trim().charAt(0).toUpperCase() || "?"}</span></div>
          )}
          <div>
            <label className="file-button">
              Subir mi foto
              <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => onPhotoFile(e.target.files?.[0])} />
            </label>
            {photo && <button className="ghost" onClick={() => { setPhoto(null); setPhotoAdult(false); }}>Quitar foto</button>}
            <p className="muted small">Sin foto se muestra tu inicial. Una foto real consigue más matches.</p>
            {photo && (
              <label className="check">
                <input type="checkbox" checked={photoAdult} onChange={(e) => setPhotoAdult(e.target.checked)} />
                🔞 Mi foto es contenido de adultos (va tapada; solo la destapa tu match si activó verlo)
              </label>
            )}
          </div>
        </div>
        <label>Nombre
          <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Tu nombre" />
        </label>
        <label>Edad (18+)
          <input inputMode="numeric" value={age} onChange={(e) => setAge(e.target.value.replace(/\D/g, "").slice(0, 2))} placeholder="25" />
        </label>
        <div className="grid2">
          <label>Soy
            <select value={gender} onChange={(e) => setGender(e.target.value)}>
              {Object.entries(GENDERS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
          <label>Busco
            <select value={seeking} onChange={(e) => setSeeking(e.target.value)}>
              {Object.entries(SEEKING).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
        <div className="grid2">
          <label>Mi lugar
            <select value={city} onChange={(e) => chooseCity(e.target.value)}>
              {cities.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>Mi zona
            <select value={zone} onChange={(e) => setZone(e.target.value)}>
              {cityZones.map((z) => <option key={z.key} value={z.key}>{z.label}</option>)}
            </select>
          </label>
        </div>
        <div>
          <p className="label">Mi ubicación (GPS, opcional)</p>
          <p className="muted small">
            {hasGps
              ? "GPS activado: te ordenamos por distancia real en km. Se guarda redondeado a ~1 km, nunca tu ubicación exacta."
              : "Con GPS ves a cuántos km está cada persona. Se guarda redondeado a ~1 km, nunca tu ubicación exacta."}
          </p>
          <div className="row-actions">
            <button type="button" className="ghost small-btn" onClick={useMyLocation}>📍 Usar mi ubicación</button>
            {hasGps && (
              <button type="button" className="ghost small-btn" onClick={removeLocation}>Quitar mi ubicación</button>
            )}
          </div>
          {gpsMsg && <p className="muted small">{gpsMsg}</p>}
        </div>
        <label>Qué busco
          <select value={intention} onChange={(e) => setIntention(e.target.value)}>
            {Object.entries(INTENTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Sobre mí
          <textarea value={bio} maxLength={500} rows={3} onChange={(e) => setBio(e.target.value)} placeholder="Cuéntale algo de ti…" />
        </label>
        <div>
          <p className="label">Intereses</p>
          <div className="chips">
            {INTEREST_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                className={interests.includes(opt) ? "chip selected" : "chip"}
                onClick={() =>
                  setInterests(interests.includes(opt) ? interests.filter((x) => x !== opt) : [...interests, opt].slice(0, 10))
                }
              >
                {opt}
              </button>
            ))}
          </div>
        </div>
        {initial && (
          <label className="check">
            <input type="checkbox" checked={hidden} onChange={(e) => setHidden(e.target.checked)} />
            Pausar mi perfil (no aparezco en Descubrir)
          </label>
        )}
        {error && <p className="error">{error}</p>}
        <button className="primary" disabled={busy} onClick={save}>Guardar perfil</button>
        {onCancel && <button className="ghost" onClick={onCancel}>Cancelar</button>}
      </div>
    </div>
  );
}

function ReportBox({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState(REPORT_REASONS[0] ?? "");
  const [detail, setDetail] = useState("");
  const [message, setMessage] = useState("");
  if (!open) {
    return (
      <div className="row-actions">
        <button className="ghost small-btn" onClick={() => setOpen(true)}>🚩 Reportar</button>
        <button
          className="ghost small-btn"
          onClick={async () => {
            await api.block(profile.accountId).catch(() => undefined);
            onDone();
          }}
        >
          🚫 Bloquear
        </button>
      </div>
    );
  }
  return (
    <div className="report-box">
      <p className="label">Reportar a {profile.name} (también se bloquea)</p>
      <select value={reason} onChange={(e) => setReason(e.target.value)}>
        {REPORT_REASONS.map((r) => <option key={r} value={r}>{r}</option>)}
      </select>
      <textarea rows={2} maxLength={500} value={detail} onChange={(e) => setDetail(e.target.value)} placeholder="Detalle (opcional)" />
      {message && <p>{message}</p>}
      <div className="row-actions">
        <button
          className="primary small-btn"
          onClick={async () => {
            try {
              const res = await api.report(profile.accountId, reason, detail);
              setMessage(res.message);
              setTimeout(onDone, 900);
            } catch (e) {
              setMessage((e as Error).message);
            }
          }}
        >
          Enviar reporte
        </button>
        <button className="ghost small-btn" onClick={() => setOpen(false)}>Cancelar</button>
      </div>
    </div>
  );
}

function ProfileCard({ profile }: { profile: Profile }) {
  return (
    <div className="profile-card">
      <Avatar profile={profile} big />
      <div className="card-info">
        <h3>
          {profile.name}, {profile.age}
          {profile.superlike && <span className="super-badge"> ⭐ Superlike</span>}
          {profile.boosted && <span className="boost-badge"> 🔥 Destacado</span>}
        </h3>
        {profile.superlikeMessage && (
          <p className="super-message">⭐ Te dejó este mensaje: “{profile.superlikeMessage}”</p>
        )}
        <p className="muted">📍 {distanceText(profile)} · {INTENTIONS[profile.intention] ?? profile.intention}</p>
        {profile.bio && <p>{profile.bio}</p>}
        {profile.interests.length > 0 && (
          <div className="chips">
            {profile.interests.map((i) => <span key={i} className="chip static">{i}</span>)}
          </div>
        )}
      </div>
    </div>
  );
}


// Pasaporte (Premium): deslizar en otro lugar (Cancún, Playa del
// Carmen o Tulum, completo o por zona) antes de ir.
function PassportBar({
  state, account, profile, onProfile, onChanged,
}: {
  state: PublicState; account: Account; profile: Profile;
  onProfile: (p: Profile) => void; onChanged: () => void;
}) {
  const [error, setError] = useState("");
  async function choose(zone: string) {
    setError("");
    try {
      const res = await api.setExploreZone(zone || null);
      onProfile({ ...profile, exploreZone: res.exploreZone });
      onChanged();
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <div className="passport-bar">
      <label>
        🛂 Deslizar en
        <select value={profile.exploreZone ?? ""} onChange={(e) => choose(e.target.value)}>
          <option value="">Cerca de mí (mi zona/GPS)</option>
          {state.passportZones.map((z) => (
            <option key={z.key} value={z.key}>
              {z.label}{account.premium ? "" : " 🔒 Premium"}
            </option>
          ))}
        </select>
      </label>
      {profile.exploreZone && (
        <p className="muted small">
          Estás deslizando en {state.passportZones.find((z) => z.key === profile.exploreZone)?.label ?? profile.exploreZone}.
        </p>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

// Boost: destacar el perfil 30 minutos. Premium trae 1 gratis al mes;
// suelto cuesta $29 (tarjeta o transferencia concepto «citas»).
function BoostBox({
  state, account, profile, onProfile, compact,
}: {
  state: PublicState; account: Account; profile: Profile;
  onProfile: (p: Profile) => void; compact?: boolean;
}) {
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [checkout, setCheckout] = useState<{
    folio?: string; amount?: number; stripeLink?: string | null;
    clabe?: string | null; concept?: string; note: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const active = Boolean(profile.boostUntil && new Date(profile.boostUntil).getTime() > Date.now());

  async function activate(method?: "stripe" | "spei") {
    setError("");
    setMessage("");
    setBusy(true);
    try {
      const res = await api.boost(method);
      if (res.active) {
        onProfile({ ...profile, boostUntil: res.boostUntil ?? null });
        setMessage(res.note);
        setCheckout(null);
      } else {
        setCheckout(res);
        if (method === "stripe" && res.stripeLink) window.open(res.stripeLink, "_blank");
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  if (active) {
    return (
      <div className="boost-box">
        <p>🔥 <strong>Tu perfil está destacado</strong> hasta las{" "}
          {new Date(profile.boostUntil!).toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" })}.
          Sales primero en tu zona.</p>
        {message && <p>{message}</p>}
      </div>
    );
  }
  return (
    <div className="boost-box">
      {!compact && <h3>🔥 Destacar mi perfil — 30 minutos</h3>}
      <p className="muted small">
        Tu perfil sale primero en tu zona por 30 minutos y te ve mucha más gente.
        {account.premium
          ? " Con Premium tienes 1 gratis cada mes."
          : ` Cuesta $${state.boostPrice} MXN; con Premium, 1 gratis al mes.`}
      </p>
      <div className="row-actions">
        {account.premium ? (
          <button className="primary small-btn" disabled={busy} onClick={() => activate()}>
            🔥 Activar mi Boost
          </button>
        ) : (
          <>
            <button className="primary small-btn" disabled={busy} onClick={() => activate("stripe")}>
              💳 Boost ${state.boostPrice} con tarjeta
            </button>
            <button className="ghost small-btn" disabled={busy} onClick={() => activate("spei")}>
              🏦 Boost por transferencia
            </button>
          </>
        )}
        {account.premium && (
          <>
            <button className="ghost small-btn" disabled={busy} onClick={() => activate("stripe")}>
              💳 Otro Boost ${state.boostPrice}
            </button>
            <button className="ghost small-btn" disabled={busy} onClick={() => activate("spei")}>
              🏦 Otro por transferencia
            </button>
          </>
        )}
      </div>
      {checkout && (
        <div className="checkout-box">
          <p><strong>Folio {checkout.folio}</strong> · ${checkout.amount} MXN</p>
          {checkout.clabe && (
            <>
              <p>CLABE: <code>{checkout.clabe}</code>{" "}
                <button className="ghost small-btn" onClick={() => navigator.clipboard?.writeText(checkout.clabe ?? "")}>
                  Copiar CLABE
                </button>
              </p>
              <p>Concepto: <code>{checkout.concept}</code> (solo esa palabra)</p>
            </>
          )}
          <p className="muted small">{checkout.note}</p>
        </div>
      )}
      {message && <p>{message}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function Discover({
  state, account, profile, onProfile, onPremiumActive,
}: {
  state: PublicState; account: Account; profile: Profile;
  onProfile: (p: Profile) => void; onPremiumActive: () => void;
}) {
  const [deck, setDeck] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [match, setMatch] = useState<Profile | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [maxKm, setMaxKm] = useState(0);
  const [minAge, setMinAge] = useState(18);
  const [maxAge, setMaxAge] = useState(99);
  const [intention, setIntention] = useState("");
  const [swipesLeft, setSwipesLeft] = useState<number | null>(null);
  const [dailyLimit, setDailyLimit] = useState(15);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await api.discover({ maxKm, minAge, maxAge, intention });
      setDeck(res.profiles);
      setSwipesLeft(res.swipesLeft);
      setDailyLimit(res.dailyLimit);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [maxKm, minAge, maxAge, intention]);

  useEffect(() => { void load(); }, [load]);

  const current = deck[0];

  async function swipe(kind: "pass" | "like" | "superlike") {
    if (!current) return;
    const target = current;
    let message: string | undefined;
    if (kind === "superlike" && account.premium) {
      const text = window.prompt(
        `⭐ Super Like para ${target.name}. ¿Quieres dejarle una frase corta? (opcional, Premium)`,
        "",
      );
      if (text === null) return; // canceló
      message = text.trim().slice(0, 140) || undefined;
    }
    setDeck((d) => d.slice(1));
    try {
      const res = await api.swipe(target.accountId, kind, message);
      setSwipesLeft(res.swipesLeft);
      setDailyLimit(res.dailyLimit);
      if (res.match) setMatch(res.match.profile);
    } catch (e) {
      if (e instanceof ApiError && e.code === "swipe_limit") {
        setSwipesLeft(0);
        setDeck((d) => [target, ...d]);
      } else {
        setError((e as Error).message);
        setDeck((d) => [target, ...d]);
      }
    }
  }

  async function undo() {
    setError("");
    try {
      const res = await api.undoSwipe();
      if (res.profile) setDeck((d) => [res.profile!, ...d.filter((p) => p.accountId !== res.profile!.accountId)]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <section>
      <div className="row-between">
        <h2>Descubrir</h2>
        <button className="ghost small-btn" onClick={() => setShowFilters(!showFilters)}>⚙️ Filtros</button>
      </div>
      <PassportBar state={state} account={account} profile={profile} onProfile={onProfile} onChanged={load} />
      <BoostBox state={state} account={account} profile={profile} onProfile={onProfile} compact />
      {showFilters && (
        <div className="filters">
          <label>Distancia máxima
            <select value={maxKm} onChange={(e) => setMaxKm(Number(e.target.value))}>
              <option value={0}>Todos los lugares</option>
              <option value={3}>3 km</option>
              <option value={5}>5 km</option>
              <option value={10}>10 km</option>
              <option value={20}>20 km</option>
              <option value={80}>80 km (Playa del Carmen)</option>
              <option value={150}>150 km (Tulum)</option>
            </select>
          </label>
          <div className="grid2">
            <label>Edad desde
              <input inputMode="numeric" value={minAge} onChange={(e) => setMinAge(Math.max(18, Number(e.target.value) || 18))} />
            </label>
            <label>Edad hasta
              <input inputMode="numeric" value={maxAge} onChange={(e) => setMaxAge(Math.min(99, Number(e.target.value) || 99))} />
            </label>
          </div>
          <label>Qué busca
            <select value={intention} onChange={(e) => setIntention(e.target.value)}>
              <option value="">Todo</option>
              {Object.entries(INTENTIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </label>
        </div>
      )}
      {error && <p className="error">{error}</p>}
      {match && (
        <div className="match-banner">
          <h3>🎉 ¡Es un match con {match.name}!</h3>
          <p>Ya pueden platicar en la pestaña Chats.</p>
          <button className="primary small-btn" onClick={() => setMatch(null)}>Seguir descubriendo</button>
        </div>
      )}
      {!account.premium && swipesLeft !== null && swipesLeft > 0 && swipesLeft <= 5 && (
        <p className="muted small">Te quedan {swipesLeft} hoy</p>
      )}
      {loading ? (
        <p className="muted">Buscando gente cercana…</p>
      ) : !account.premium && swipesLeft === 0 ? (
        <div className="empty">
          <h3>Ya usaste tus {dailyLimit} de hoy</h3>
          <p>
            Hazte Premium por ${state.premiumPrice} al mes para seguir deslizando sin límite.
          </p>
          <PremiumPay state={state} onActive={onPremiumActive} />
          <p className="muted">Mañana tienes {dailyLimit} más.</p>
        </div>
      ) : !current ? (
        <div className="empty">
          <p>🌴 Ya viste a todas las personas cercanas por ahora.</p>
          <p className="muted">
            Citas Cancún apenas está empezando: comparte la app con tus amistades de Cancún, Playa del Carmen y Tulum
            y vuelve pronto, cada día entra gente nueva.
          </p>
          <button className="ghost" onClick={load}>Actualizar</button>
        </div>
      ) : (
        <>
          <ProfileCard profile={current} />
          <div className="swipe-actions">
            <button className="round pass" aria-label="Pasar" onClick={() => swipe("pass")}>✕</button>
            <button className="round super" aria-label="Superlike" onClick={() => swipe("superlike")}>⭐</button>
            <button className="round like" aria-label="Me gusta" onClick={() => swipe("like")}>♥</button>
          </div>
          <div className="row-actions">
            <button className="ghost small-btn" onClick={undo}>
              ↩ Deshacer{account.premium ? "" : ` (Premium $${state.premiumPrice}/mes)`}
            </button>
          </div>
          <ReportBox profile={current} onDone={() => setDeck((d) => d.slice(1))} />
        </>
      )}
      <p className="muted small safety">
        🛡️ Seguridad: nunca compartas tu dirección exacta ni dinero. La primera cita, en un lugar público.
      </p>
    </section>
  );
}

function Nearby() {
  const [list, setList] = useState<Profile[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    api.nearby()
      .then((res) => setList(res.profiles))
      .catch((e) => setError((e as Error).message))
      .finally(() => setLoading(false));
  }, []);
  return (
    <section>
      <h2>📍 Cerca de ti</h2>
      <p className="muted">Ordenado por distancia: por GPS si ambos lo activaron, si no, entre zonas de Cancún, Playa del Carmen y Tulum. Nunca se muestra la ubicación exacta.</p>
      {error && <p className="error">{error}</p>}
      {loading ? <p className="muted">Cargando…</p> : list.length === 0 ? (
        <div className="empty"><p>Aún no hay más perfiles cerca. Vuelve pronto 🌴</p></div>
      ) : (
        <div className="list">
          {list.map((p) => (
            <div key={p.accountId} className="list-row">
              <Avatar profile={p} />
              <div>
                <strong>{p.name}, {p.age}</strong>
                <p className="muted small">📍 {distanceText(p)} · {INTENTIONS[p.intention] ?? p.intention}</p>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Likes({ state, account, onPremium }: { state: PublicState; account: Account; onPremium: () => void }) {
  const [count, setCount] = useState(0);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [blurred, setBlurred] = useState<{ blurred: true; superlike: boolean }[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    api.likes()
      .then((res) => { setCount(res.count); setProfiles(res.profiles); setBlurred(res.blurred ?? []); })
      .catch((e) => setError((e as Error).message));
  }, []);
  return (
    <section>
      <h2>💛 Quién te dio like</h2>
      {error && <p className="error">{error}</p>}
      {count === 0 ? (
        <div className="empty"><p>Todavía nadie te ha dado like. Completa tu foto y tu bio para destacar.</p></div>
      ) : !account.premium ? (
        <div className="empty">
          <p>💛 {count} {count === 1 ? "persona te dio" : "personas te dieron"} like.</p>
          <div className="blurred-grid" aria-hidden="true">
            {(blurred.length ? blurred : Array.from({ length: count }, () => ({ blurred: true as const, superlike: false })))
              .slice(0, 12)
              .map((b, i) => (
                <div key={i} className="blurred-card">
                  <span className="blurred-face">👤</span>
                  {b.superlike && <span className="blurred-star">⭐</span>}
                  <span className="blurred-lock">🔒</span>
                </div>
              ))}
          </div>
          <p className="muted">Con Premium (${state.premiumPrice} MXN/mes) ves quiénes son y les das like de vuelta al instante.</p>
          <button className="primary" onClick={onPremium}>Quiero Premium</button>
        </div>
      ) : (
        <div className="list">
          {profiles.map((p) => (
            <div key={p.accountId} className="list-row">
              <Avatar profile={p} />
              <div>
                <strong>{p.name}, {p.age}{p.superlike ? " ⭐" : ""}</strong>
                <p className="muted small">📍 {distanceText(p)}</p>
                {p.superlikeMessage && <p className="super-message">“{p.superlikeMessage}”</p>}
              </div>
              <button
                className="primary small-btn"
                onClick={async () => {
                  await api.swipe(p.accountId, "like").catch(() => undefined);
                  setProfiles((list) => list.filter((x) => x.accountId !== p.accountId));
                  setCount((c) => Math.max(0, c - 1));
                }}
              >
                ♥ Match
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function Matches() {
  const [matches, setMatches] = useState<MatchView[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => {
    api.matches().then((res) => setMatches(res.matches)).catch((e) => setError((e as Error).message));
  }, []);
  useEffect(() => {
    load();
    const timer = setInterval(load, 8000);
    return () => clearInterval(timer);
  }, [load]);
  const open = matches.find((m) => m.id === openId);
  if (open) {
    return <Chat match={open} onBack={() => { setOpenId(null); load(); }} />;
  }
  return (
    <section>
      <h2>💬 Tus matches</h2>
      {error && <p className="error">{error}</p>}
      {matches.length === 0 ? (
        <div className="empty">
          <p>Aún no tienes matches.</p>
          <p className="muted">Cuando tú y otra persona se den like, aparecerá aquí para platicar.</p>
        </div>
      ) : (
        <div className="list">
          {matches.map((m) => (
            <button key={m.id} className="list-row clickable" onClick={() => setOpenId(m.id)}>
              <Avatar profile={m.profile} />
              <div className="grow">
                <strong>{m.profile.name}, {m.profile.age}</strong>
                <p className="muted small">
                  {m.lastMessage ? `${m.lastMessage.fromMe ? "Tú: " : ""}${m.lastMessage.body}` : "¡Es un match! Di hola 👋"}
                </p>
              </div>
              {m.unread > 0 && <span className="unread">{m.unread}</span>}
            </button>
          ))}
        </div>
      )}
    </section>
  );
}

function Chat({ match, onBack }: { match: MatchView; onBack: () => void }) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [photoAdult, setPhotoAdult] = useState(false);
  // Aviso la primera vez que se destapa una foto de adultos en este chat.
  const [adultWarned, setAdultWarned] = useState(
    () => localStorage.getItem(`citas-adult-warned-${match.id}`) === "1",
  );
  const bottomRef = useRef<HTMLDivElement>(null);

  const load = useCallback(() => {
    api.messages(match.id).then((res) => setMessages(res.messages)).catch((e) => setError((e as Error).message));
  }, [match.id]);

  useEffect(() => {
    load();
    const timer = setInterval(load, 5000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length]);

  async function send(body: string) {
    if (!body.trim()) return;
    setText("");
    try {
      const res = await api.sendMessage(match.id, body.trim());
      setMessages((list) => [...list, res.message]);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  function onChatPhoto(file: File | undefined) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const scale = Math.min(1, 900 / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d")?.drawImage(img, 0, 0, canvas.width, canvas.height);
        try {
          const res = await api.sendMessage(match.id, "", canvas.toDataURL("image/jpeg", 0.82), photoAdult);
          setMessages((list) => [...list, res.message]);
        } catch (e) {
          setError((e as Error).message);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  }

  return (
    <section className="chat">
      <div className="row-between">
        <button className="ghost small-btn" onClick={onBack}>← Chats</button>
        <strong>{match.profile.name}, {match.profile.age}</strong>
        <span className="muted small">📍 {match.profile.zoneLabel}</span>
      </div>
      <ReportBox profile={match.profile} onDone={onBack} />
      <div className="chat-messages">
        {messages.length === 0 && (
          <div className="empty">
            <p>¡Es un match! Rompe el hielo:</p>
            <div className="chips column">
              {ICEBREAKERS.map((idea) => (
                <button key={idea} className="chip" onClick={() => send(idea)}>{idea}</button>
              ))}
            </div>
            <p className="muted small">💡 Ideas de cita: café en el centro, atardecer en la playa, tacos en el mercado.</p>
          </div>
        )}
        {messages.map((m) => (
          <div key={m.id} className={m.fromMe ? "bubble mine" : "bubble theirs"}>
            {m.photoCovered ? (
              <p className="adult-covered-text">🔞 Foto de contenido de adultos tapada. Activa «ver contenido de adultos» en tu perfil para destaparla.</p>
            ) : m.photo && m.photoAdult && !m.fromMe && !adultWarned ? (
              <button
                className="ghost small-btn"
                onClick={() => {
                  localStorage.setItem(`citas-adult-warned-${match.id}`, "1");
                  setAdultWarned(true);
                }}
              >
                🔞 Contenido de adultos. Toca para ver
              </button>
            ) : m.photo ? (
              <img className="chat-photo" src={m.photo} alt="Foto del chat" />
            ) : null}
            {m.body && <p className="bubble-body">{m.body}</p>}
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      {error && <p className="error">{error}</p>}
      <label className="check">
        <input type="checkbox" checked={photoAdult} onChange={(e) => setPhotoAdult(e.target.checked)} />
        🔞 La foto que mande es contenido de adultos
      </label>
      <div className="chat-input">
        <label className="file-button" aria-label="Mandar foto">
          📷
          <input type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={(e) => onChatPhoto(e.target.files?.[0])} />
        </label>
        <input
          value={text}
          maxLength={1000}
          placeholder="Escribe un mensaje…"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") void send(text); }}
        />
        <button className="primary small-btn" onClick={() => send(text)}>Enviar</button>
      </div>
      <button
        className="ghost small-btn danger"
        onClick={async () => {
          if (confirm(`¿Deshacer el match con ${match.profile.name}? Se borra la conversación.`)) {
            await api.unmatch(match.id).catch(() => undefined);
            onBack();
          }
        }}
      >
        Deshacer match
      </button>
    </section>
  );
}

function MyProfile({
  state, account, profile, onProfile, onAccount, onLogout,
}: {
  state: PublicState;
  account: Account;
  profile: Profile;
  onProfile: (p: Profile) => void;
  onAccount: (a: Account) => void;
  onLogout: () => void;
}) {
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <ProfileForm
        state={state}
        initial={profile}
        title="Editar mi perfil"
        onSaved={(p) => { onProfile(p); setEditing(false); }}
        onCancel={() => setEditing(false)}
      />
    );
  }

  return (
    <section>
      <h2>👤 Mi perfil</h2>
      <ProfileCard profile={profile} />
      <p className="muted small">{account.email}{profile.hidden ? " · Perfil pausado" : ""}</p>
      <button className="primary" onClick={() => setEditing(true)}>Editar perfil</button>

      <div className="premium-box">
        <h3>⭐ Premium — ${state.premiumPrice} MXN/mes</h3>
        {account.freeForever ? (
          <p>🎉 Eres fundador: Premium gratis de por vida.</p>
        ) : account.premium ? (
          <p>
            🎉 Premium activo
            {account.premiumUntil
              ? ` hasta el ${new Date(account.premiumUntil).toLocaleDateString("es-MX")}`
              : ""}
            .
          </p>
        ) : (
          <>
            <ul>
              <li>Deslizar sin límite (gratis: 15 swipes al día)</li>
              <li>Ver quién te dio like</li>
              <li>🔥 1 Boost gratis al mes (destacar 30 minutos)</li>
              <li>🛂 Pasaporte: deslizar en otra zona o ciudad</li>
              <li>🕶️ Modo incógnito: solo te ve quien tú eliges</li>
              <li>⭐ Frase con tu Super Like, 5 al día y deshacer swipe</li>
            </ul>
            <PremiumPay
              state={state}
              onActive={() => onAccount({ ...account, premium: true })}
            />
          </>
        )}
      </div>

      <BoostBox state={state} account={account} profile={profile} onProfile={onProfile} />

      <div className="premium-box">
        <h3>🕶️ Modo incógnito</h3>
        <p className="muted small">
          Activado, tu perfil solo aparece a las personas a las que tú ya les diste like.
          {!account.premium && ` Es función Premium ($${state.premiumPrice} MXN/mes).`}
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(profile.incognito)}
            disabled={!account.premium}
            onChange={async (e) => {
              const enabled = e.target.checked;
              try {
                const res = await api.setIncognito(enabled);
                onProfile({ ...profile, incognito: res.incognito });
              } catch {
                onProfile({ ...profile });
              }
            }}
          />
          Solo me ve quien yo elija{account.premium ? "" : " 🔒"}
        </label>
      </div>

      <div className="premium-box">
        <h3>🔞 Contenido de adultos</h3>
        <p className="muted small">
          Entre adultos no hay censura. Las fotos marcadas de adultos van tapadas y
          solo se destapan con match si activas esto. Prohibido contenido de menores,
          sin consentimiento o ilegal: se bloquea y la cuenta se suspende.
        </p>
        <label className="check">
          <input
            type="checkbox"
            checked={Boolean(profile.showAdultContent)}
            onChange={async (e) => {
              const enabled = e.target.checked;
              try {
                const res = await api.setAdultContent(enabled);
                onProfile({ ...profile, showAdultContent: res.showAdultContent });
              } catch {
                onProfile({ ...profile });
              }
            }}
          />
          Ver contenido de adultos
        </label>
      </div>

      <div className="premium-box">
        <h3>🔔 Avisos de mensajes</h3>
        <p className="muted small">
          Te avisamos cuando te llegue un mensaje de un match, también con la app cerrada.
        </p>
        <NotificationsButton />
      </div>

      <CreatorPanel state={state} />
      <button
        className="ghost danger"
        onClick={async () => {
          await api.logout().catch(() => undefined);
          setToken("");
          onLogout();
        }}
      >
        Cerrar sesión
      </button>
    </section>
  );
}

function CreatorPanel({ state }: { state: PublicState }) {
  const [open, setOpen] = useState(false);
  const [pin, setPinState] = useState(getPin());
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [price, setPrice] = useState(String(state.premiumPrice));
  const [stripeLink, setStripeLink] = useState(state.stripeLinkPremium ?? "");
  const [boostPrice, setBoostPrice] = useState(String(state.boostPrice));
  const [stripeLinkBoost, setStripeLinkBoost] = useState("");
  const [clabe, setClabe] = useState(state.clabe ?? "");
  const [saleMode, setSaleMode] = useState(state.saleMode);
  const [founderEmail, setFounderEmail] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadStats() {
    setError("");
    try {
      const res = await api.creatorStats(pin);
      setStats(res);
      setPin(pin);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function save() {
    setError("");
    setMessage("");
    try {
      const res = await api.creatorSettings({
        pin,
        premiumPrice: Number(price),
        stripeLinkPremium: stripeLink.trim(),
        boostPrice: Number(boostPrice),
        ...(stripeLinkBoost.trim() ? { stripeLinkBoost: stripeLinkBoost.trim() } : {}),
        clabe: clabe.trim(),
        saleMode,
      });
      setPin(pin);
      setMessage(`Guardado: Premium $${res.premiumPrice} MXN/mes, venta ${res.saleMode ? "encendida" : "apagada"}.`);
      await loadStats();
    } catch (e) {
      setError((e as Error).message);
    }
  }

  if (!open) {
    return <button className="ghost small-btn" onClick={() => setOpen(true)}>🔐 Panel del fundador</button>;
  }

  const pendingPayments = (stats?.pendingPayments as { id: number; folio: string; email: string; amount: number; method: string; kind?: string }[]) ?? [];
  const reports = (stats?.reports as {
    id: number; reason: string; detail: string; fromName: string;
    toName: string; toEmail: string | null; toBanned: boolean;
  }[]) ?? [];

  return (
    <div className="creator-box">
      <h3>🔐 Panel del fundador</h3>
      {!state.hasPin && <p className="muted small">Primera vez: el PIN que escribas al guardar queda como tu PIN de fundador.</p>}
      <label>PIN del fundador
        <input type="password" inputMode="numeric" value={pin} onChange={(e) => setPinState(e.target.value)} placeholder="Tu PIN" />
      </label>
      <div className="row-actions">
        <button className="ghost small-btn" onClick={loadStats}>Ver estadísticas</button>
      </div>
      {stats && (
        <ul className="stats">
          <li>👀 Visitas: {String(stats.visitsTotal ?? 0)} en total · {String(stats.visitsToday ?? 0)} hoy · {String(stats.visitsLast7 ?? 0)} últimos 7 días</li>
          <li>Registrados: {String(stats.accounts)} cuentas · {String(stats.profiles)} perfiles</li>
          <li>Pagos: {String(stats.paymentsConfirmed)} confirmados · {String(stats.paymentsPending)} pendientes</li>
          <li>Reportes pendientes: {String(stats.reportsPending)}</li>
          <li>Correo (Brevo): {stats.mailConfigured ? "configurado" : "sin configurar"}</li>
        </ul>
      )}
      <label>Precio Premium (MXN/mes)
        <input inputMode="numeric" value={price} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label>Enlace de pago Stripe (Premium)
        <input value={stripeLink} onChange={(e) => setStripeLink(e.target.value)} placeholder="https://buy.stripe.com/…" />
      </label>
      <label>Precio Boost suelto (MXN, 30 minutos)
        <input inputMode="numeric" value={boostPrice} onChange={(e) => setBoostPrice(e.target.value.replace(/\D/g, ""))} />
      </label>
      <label>Enlace de pago Stripe (Boost, opcional)
        <input value={stripeLinkBoost} onChange={(e) => setStripeLinkBoost(e.target.value)} placeholder="https://buy.stripe.com/… (vacío = no cambiar)" />
      </label>
      <label>CLABE para transferencia (concepto «citas»)
        <input value={clabe} onChange={(e) => setClabe(e.target.value.replace(/\D/g, "").slice(0, 18))} placeholder="18 dígitos" />
      </label>
      <label className="check">
        <input type="checkbox" checked={saleMode} onChange={(e) => setSaleMode(e.target.checked)} />
        Modo venta encendido
      </label>
      <button className="primary small-btn" onClick={save}>Guardar ajustes</button>

      {pendingPayments.length > 0 && (
        <>
          <h4>Pagos pendientes</h4>
          {pendingPayments.map((p) => (
            <div key={p.id} className="list-row">
              <div className="grow">
                <strong>{p.folio}</strong>
                <p className="muted small">{p.email} · ${p.amount} · {p.method ?? ""}{p.kind === "boost" ? " · 🔥 Boost" : " · Premium"}</p>
              </div>
              <button className="primary small-btn" onClick={async () => { await api.creatorDecidePayment(pin, p.id, true); await loadStats(); }}>Confirmar</button>
              <button className="ghost small-btn" onClick={async () => { await api.creatorDecidePayment(pin, p.id, false); await loadStats(); }}>Rechazar</button>
            </div>
          ))}
        </>
      )}
      {reports.length > 0 && (
        <>
          <h4>Reportes pendientes</h4>
          {reports.map((r) => (
            <div key={r.id} className="list-row">
              <div className="grow">
                <strong>{r.reason}</strong>
                <p className="muted small">
                  {r.fromName} reportó a {r.toName} ({r.toEmail ?? "sin correo"}){r.toBanned ? " · suspendido" : ""}
                  {r.detail ? ` — ${r.detail}` : ""}
                </p>
              </div>
              <button className="ghost small-btn" onClick={async () => { await api.creatorDecideReport(pin, r.id, false); await loadStats(); }}>Revisado</button>
              <button className="ghost small-btn danger" onClick={async () => { await api.creatorDecideReport(pin, r.id, true); await loadStats(); }}>Suspender</button>
            </div>
          ))}
        </>
      )}
      <h4>Fundador gratis de por vida</h4>
      <label>Correo del fundador
        <input type="email" value={founderEmail} onChange={(e) => setFounderEmail(e.target.value)} placeholder="correo@ejemplo.com" />
      </label>
      <button
        className="ghost small-btn"
        onClick={async () => {
          try {
            const res = await api.creatorGrantFounder(pin, founderEmail.trim());
            setMessage(`${res.email} quedó como fundador gratis de por vida.`);
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        Marcar fundador
      </button>
      {message && <p>{message}</p>}
      {error && <p className="error">{error}</p>}
    </div>
  );
}
