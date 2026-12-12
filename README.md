# Citas Cancún — despliegue propio (Render + Neon)

Versión pública y real de la app `citas-cancun`, para publicarla en una URL
pública con servidor y base de datos propios, como Colegio Patria e
Instituto Nova Tech. **Sin perfiles demo: arranca vacía y honesta.**

**Estado: CONSTRUIDA Y PROBADA LOCALMENTE (2026-12-12).** Build y
typecheck limpios; pruebas E2E **58/58** (`scripts/e2e-test.mjs`) contra
MemoryStore; captura de la pantalla de acceso verificada en vista de
teléfono. Falta desplegar (ver abajo).

## Qué hace

- Registro real con correo + código de 6 dígitos (Brevo; vence en 30 min,
  5 intentos). **La sesión queda guardada en el teléfono y no se cierra:**
  sesión por aparato (entrar en otro teléfono no cierra la del primero),
  se renueva sola al usar la app (90 días; fundador ~10 años), el correo
  queda recordado y un error de red al abrir (servidor despertando)
  reintenta sin borrar la sesión; solo un 401 pide código de nuevo.
  Cerrar sesión sigue en el perfil y solo cierra ese aparato.
- **Aviso de mensaje nuevo:** dentro de la app en vivo (insignia en
  Chats + aviso emergente «Nuevo mensaje de X» en otra pestaña, sondeo
  8 s) y **push web con la app cerrada** (VAPID generado solo y guardado
  en `settings`, sin dependencias: `server/src/push.ts`; botón
  «🔔 Activar avisos de mensajes» en el perfil; en iPhone requiere la
  app instalada). Sin correos por mensaje.
- Perfil solo 18+ (el servidor rechaza menores), foto subida por el
  usuario (se reduce en el teléfono a máx. 900 px), zona de Cancún
  (14 zonas), qué busca, bio e intereses. **GPS opcional** («Usar mi
  ubicación» en el perfil, se puede quitar): se guarda redondeado a
  ~1 km y Descubrir ordena por distancia real en km si ambos lo tienen;
  si no, por distancia entre zonas. **Nunca ubicación exacta** y las
  coordenadas de nadie salen del servidor.
- **Instalable como app (PWA):** manifest «Citas Cancún», iconos 192/512
  y service worker servidos desde el servidor (`server/src/pwa.ts`, sin
  binarios en el repo); botón «📲 Descargar la app» en la pantalla
  principal y en la barra superior, con instrucciones si el navegador
  no ofrece el prompt.
- Descubrir deslizando ordenado por distancia, con filtros (distancia,
  edad, intención) y respeto mutuo de preferencias; «Cerca de ti»;
  like/superlike/pase; match solo con like mutuo; chat entre usuarios
  reales guardado en base de datos (rompehielos e ideas de cita).
- Seguridad: reportar (motivo + detalle, bloquea y retira el match) y
  bloquear funcionales; los reportes llegan al panel del fundador, que
  puede suspender cuentas. Consejos de seguridad en la app.
- Premium **$79 MXN/mes** (orden de Salvador 2026-12-12; editable en el
  panel): **deslizar sin límite (gratis 15 swipes/día**, likes, pases y
  superlike cuentan; al llegar a 15 sale la pantalla Premium con pago
  tarjeta/transferencia y «Mañana tienes 15 más»; conteo por día de
  Cancún), ver quién te dio like,
  5 superlikes/día (gratis 1) y deshacer swipe. Fundador gratis de por
  vida (se marca por correo en el panel).
- Pagos: enlace Stripe + transferencia SPEI a CLABE Spin con concepto
  «citas», detección automática leyendo Gmail (barrido
  `POST /api/cron/sweep` con `CRON_SECRET`), webhook de Stripe y
  confirmación manual de respaldo en el panel. La venta queda encendida
  desde el primer día si nunca se configuró (CLABE del entorno).

## Stack (el mismo de las escuelas)

- Node 20 + TypeScript, servidor Express (`server/src/index.ts`).
- Cliente React + Vite (`client/`).
- Postgres en Neon (`db/schema.ts`, migración `db/migrations/0001_init.sql`,
  11 tablas). Sin `DATABASE_URL` usa MemoryStore (solo desarrollo/pruebas).
- Correo Brevo, pagos Stripe/SPEI/Gmail. Render Blueprint plan Free.

## Comandos

- `npm run dev` — servidor en desarrollo (tsx watch).
- `npm run build` — construye cliente y servidor.
- `npm start` — arranca el servidor compilado.
- `npm run typecheck` — tipos de servidor y cliente.
- `npm run db:migrate` — migraciones a Neon (conexión directa, 5432).
- `npm run db:migrate:dataapi` — migraciones por Data API HTTPS (usar en
  la VM, donde el puerto 5432 está bloqueado).
- `npm run test:e2e` — pruebas de punta a punta (requiere el servidor
  local corriendo: `PORT=3001 PAYMENT_CLABE=012345678901234567 node
  server/dist/index.js`; en local sin Brevo el código de acceso se
  devuelve en la respuesta como `devCode`, nunca en producción).

## Despliegue (lo hace el agente principal)

1. Crear el repo en GitHub (p. ej. `moralessalvador781-hue/citas-cancun`)
   y subir el código con el manifiesto
   `~/workspace/publicar-citas/citas-cancun-paths.txt` (snapshot UTF-8,
   sin binarios; no hay binarios que subir).
2. Crear base Neon nueva (p. ej. `citas-cancun`) y aplicar
   `db/migrations/0001_init.sql` (Data API HTTPS desde la VM).
3. En Render: New → Blueprint, elegir el repo. Plan Free, Oregon.
   Nombre sugerido del servicio: `citas-cancun`
   (`https://citas-cancun.onrender.com`).
4. Pegar los secretos en el dashboard de Render (ver `.env.example`):
   copiar de `ejercicio-y-nutricion` los de Stripe, `PAYMENT_CLABE`,
   Gmail y Brevo; `DATABASE_URL`/`DATABASE_URL_UNPOOLED` de la base
   nueva; `INTERNAL_ACTION_SECRET` y `CRON_SECRET` nuevos aleatorios.
   Recordatorio: el refresh token de Gmail caduca a los 7 días si la app
   OAuth sigue en modo prueba (revisar antes del 2026-12-16).
5. Crear el enlace de pago Stripe de **$79 MXN** (producto nuevo «Citas
   Cancún Premium») en el Panel de Stripe y pegarlo en el panel del
   fundador de la app (o dejar solo transferencia al inicio). Si se
   quiere confirmación por webhook, crear endpoint propio
   `https://citas-cancun.onrender.com/api/webhooks/stripe` y poner su
   secreto en `STRIPE_WEBHOOK_SECRET`; sin él, la activación por tarjeta
   se confirma a mano en el panel (el SPEI sí se detecta solo).
6. UptimeRobot (gratis) pegando a `/health` cada 5 min y barrido de
   pagos a `/api/cron/sweep` (con el secreto) cada 5–10 min.
7. Primera entrada de Salvador: registrarse con su correo, crear su
   perfil y en Mi perfil → Panel del fundador crear su PIN (queda
   recordado en su aparato), marcar su correo como fundador gratis de
   por vida y revisar precio ($79), CLABE y enlace Stripe.
8. Tras cada push a GitHub: Manual Deploy → Deploy latest commit en
   Render y confirmar Live (Render no despliega solo).

## Notas honestas

- Arranca con 0 usuarios: Descubrir muestra el mensaje de «apenas está
  empezando» hasta que entre gente real. No hay perfiles demo.
- La edad 18+ es declarada por el usuario (casilla + edad en el perfil);
  no hay verificación con INE. Los reportes y la suspensión son la red
  de seguridad, como en las apps grandes al inicio.
- El chat se actualiza cada 5 segundos (sin websockets): suficiente y
  gratis en Render Free.
- Las fotos viven en la base de datos como data URI (reducidas en el
  teléfono); con miles de usuarios convendría moverlas a almacenamiento
  de objetos.
