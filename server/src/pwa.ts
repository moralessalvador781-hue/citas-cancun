// Citas Cancún — PWA instalable («que se pueda descargar»).
// Manifest, service worker e iconos se sirven desde el servidor para que
// todo viaje como texto UTF-8 en el repo (sin binarios). Iconos: corazón
// blanco sobre el degradado rosa de la app, PNG 192 y 512 en base64.
export const MANIFEST = {
  name: "Citas Cancún",
  short_name: "Citas Cancún",
  description: "Conoce gente cercana en Cancún, Playa del Carmen y Tulum. Perfiles reales por zona, match y chat. Solo para mayores de 18 años.",
  lang: "es",
  start_url: "/",
  scope: "/",
  display: "standalone",
  orientation: "portrait",
  background_color: "#fff7f9",
  theme_color: "#ec4899",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
  ],
};

export const SERVICE_WORKER = `
const CACHE = "citas-cancun-v4";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});
// Aviso push: mensaje nuevo de un match, con la app cerrada.
self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (err) { data = {}; }
  const title = data.title || "💬 Nuevo mensaje en Citas Cancún";
  e.waitUntil(
    self.registration.showNotification(title, {
      body: data.body || "Tienes un mensaje nuevo.",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "citas-mensaje",
      data: { url: data.url || "/" },
    })
  );
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || "/";
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if ("focus" in client) return client.focus();
      }
      return self.clients.openWindow(url);
    })
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // La API siempre va a la red: nunca se guarda en caché.
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/")) return;
  // La app (HTML/JS/CSS) NUNCA sale de caché: tras cada despliegue se
  // carga la versión nueva. Solo iconos y manifest se guardan.
  const cacheable = url.pathname.startsWith("/icon-") || url.pathname === "/manifest.webmanifest";
  if (!cacheable) return; // red directa, sin pasar por el service worker
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy)).catch(() => {});
        return res;
      })
      .catch(() => caches.match(e.request))
  );
});
`;

export const ICON_192_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAMAAAADACAIAAADdvvtQAAAE4UlEQVR42u3d3VJcRRDA8bOnuE2V6xPJV8o30SBGgxBgJUnpnfHSC/VVwNIX0gCbB8ALTLkRawP7caZ75vevcwcFvT3/6e7ZsxxGf376awcsykZ3cyMLWJheCkAgFGxhnRYGFQgEghYGFQggELQwqEAgEEAgmIGgAoFAgBYGFQgEghYGqEBYugIpQNDCUEygkRzADAQCwQwEFQggELQwqEAgEKCFQQUCgaCFASoQCAQCwQwEqEAgEAq3ME+qhwoEAsEpbFg+Pj+a/w1vHv+YJdpQoT6I0V+7r2uSJtQKLRZtLplGb5IINF5UnVkuB1mblYQ6WLTLC/RDeHWer/YHXj5+nSXUtUZbv0DrWI/1Lcz6oo3sUFyB1mrPahdmgFDDahRRoGHWY1ULM2S0AR3qu+4m1DWwPe8MyBHtMqGu6eqD1Z7jRL+3SLSlUjSnArVuz2K/vWC0oRzqw3Su4xgG54j2/qE20cLG5ydhquBJlmiDhOFmalbXgwTTB2heJ/EUmRNwNNpuYePz05Bl5jRLtMVD0sKQtoXFLD8zOztHtHdDbfeNRGSsQKX2zST8gWuSJdqC4flXBx864gg14Aw0vpikWJTxxSRLtLehmoFgBkJLeLiCOShbBRpfnCXSJ1G0RULVwrBcCxtpYRUx/GqqQCAQnMKQ9CCmAoFAIBDMQDADAfEFutr9LlGCEkVbJFQtLFxTyBWqFgYCoahABT4HebX7KslU8SpLtLehDn/5UL35J2cLu9qJvq1nIwwebcHwnMLUn7RD9NXOy8B7+mWWaMsG5hSGpRhdbr8oG8FHv31vGfJW8fIPmLraecGD5aYfj/nFguWn/N7rJYI9uVvYu0Z2xomH2HMW5TG/o64Lcl1z6H5c75zFWbU+Wmr4kStF3onOeOwKRB9vh33LkUTJ6aWJPTWcwv5zXe9MGPO+PZOYK+WNRFTXwmb2HKKnopc49lQ4A80MQ6dt23MafIH6JElEUHyoPvDO2U6wc6K3sH8a2fZJe/acpFiaPlVCm7LHMZ5DTcxAhqBw++Q4UbS95HqBDQlUt0MZX1qOU9idQ9nzShXKtxZupsYpPyl3RS/dXk6LAtXkUOoXknIGmhmGjow+ZqAlt++R+AuyMTK+lmO6fZQ9/7lb2O013T7Mac9hBcnva9nKh+qZU1hDDlVjvJupRez5RgWyMOypTqD6lscprMih7CCw3weVZdvN1IHtqa8C3dRXg7rpVrilmm4dVJnqaitQQIfMQNmGoa1nYWx+VmuSzUDD2FNzBbJ47NHC5jWyr4tmuPL0NtHCSjlU2l0tLPNatmBP52bq2uz5qp1jvEUFgSI51JSp9Z/C7hzKnq7ZnqdN5dMbiSu3RwuzzCDQ8A616eVournf7O559PtPq/pRb7e+VIHAHgJZeMf4Ia+3W/tLW7jfcgK1sG4Zh5b3Twtr1yH2dF230d24mbooUqcC/VtONr9Y6/cTiEPscQr74KFsc+8e9uxJlFMYtLB1NbK9hb9KIMyzhD13GU0/+VwW/pdHf/z8vj1P5EQFAoGGa2RPlJ/7tLDPZGFuI/vl7aYuTyBoYQiIv0yFCgQCQQuDCgQ8tAL5f2FQgWAGQlaB+AMtDFoYVCAQCNDCoAKBQNDCABUIBAKBYAYCVCAQCFoYVCCAQNDCoAKBQGiUvwFrnT7S/5xXDQAAAABJRU5ErkJggg==";
export const ICON_512_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAgAAAAIACAIAAAB7GkOtAAALiUlEQVR42u3d2XIbxRfAYQ01t5YcnohIkStvwpJACODsIYGCxE7Ylyp4FSwpL0Qs2TyAuDBQLHERRVv3Od9XXP6XuHv6/KYTBppfL//cASCftjOfWwWAhF6zBAACAIAAACAAAAgAAAIAgAAAUKO20/EdAIAbAAACAIAAACAAAAgAAAIAgAAAIAAAlMyHYABuAAAIAAACAIAAACAAAAgAAAIAgAAAUDgfggG4AQAgAAAIAAACAIAAACAAAAgAAPXwHQCAGwAAAgCAAAAgAAAIAAACAIAAACAAABTOh2AAbgAACAAAAgCAAAAgAAAIAAACAIAAAFA4H4IBuAEAIAAACAAAMbX+CADADQAAAQBAAAAIyXcAAG4AAAgAAOG1jTUAcAMAQAAAEAAABAAAAQCgbj4EA3ADAEAAABAAAAQAAAEAQAAAEAAABACAwvkQDMANAAABAEAAABAAAAQAAAEAQAAAqIfvAADcAAAQAAAEAAABAEAAABAAAAQAAAEAoHA+BANwAwBAAAAQAAAEAAABAEAAABAAAAQAgML5EAzADQAAAQBAAAAQAAAEAAABAEAAAKiH7wAA0gbA/AdIyW8BAQgAAAIAgAAAIAAACAAAAgBAlXwIBuAGAECyGwCpvf7L/qL/leO9p9YtxlbazeSa58MnVsGAWJ45EmY3baUAYEyYIHbTVgoAJoXxkX4r7WbMABwLQCAXihkW/zI1O6Jspd0UAAwLsyP7btpKAcCwMDtSb6XdrD0Ah1ahwmFxI8YPMt3z/hFkN22lAGBYmB2pd1MGBADDwuxIvZsyIACYFwZH3q2UAQHAvDA4Uu+mBggAhoXZkXo3ZaBY/mmg5oUV8LP48d0AcGC8PNpKu5ksAAdWoaR5cdMivGhwHNpNW8nK+S0g88LK+DVbFjcAHAwvj7bSbgoA5oXBYTc1IDy/BWReWDG7abkEAAfAutlNiyYAePStnt20dAKAh94a2k0LKAB43K2k3bSMgTTHw8dWYbMP+i2LsFrTvQO7aStxAzD9rardtJUIgIfb2tpNW4kAeKytsN20lQgAGE8WGQHwNFtnEABMJattNx0cAcBDbM3tpuMjAIBhZNlDazuduVVY27N72yJsa2pM93zhGIYZ5QZg+rO99bebjpIA4JHNuAt204ESAAAEAG8rafbCbjpWAgCAAOA9Jc2O2E2HSwDwgGbcF7vpiIXnOwCS8JzbStwA1vhucscihNkdu+mgCQAAAoC3kjR7ZDcdNwEAQADA2yW2KZzWn6iv4Fk88ixWMzWmw0fWIQizyw0AAAHw+s+y+2U3Hb1UfAhGQp55W4kbAPzjjfKuRbBlAoDnz66BAAAgAOBagI0TADx59g4EAAABAEAA4vN7CJF20G46jDn5EIzMPPy20g0AAAEAQAA414WjexYhzD7aTUdSAAAQAAAEAAABACAU3wGQnOffViYOQGMNSMzzbysz81tAC9s9um8R7Ca2UgAAEAAABAAAAQBAAAAQAAC2zodgQBimmRsAAAIAgAAAIAAACACAAAAgAAAIAABR+RAMCMM0cwNYs9nwE4tgN7GVAgCAAAAgAAAIAAACAIAAAFBCAOb+WvSv2fChRyeA2fCh3Yy0lf5a9C83AAC/BQSAAAAgALyY3ziOtIN202EUAAAEAAABwMXT3oEAgCRg4+LwL4QhJ4+9rcQNYNm3jwcWwa5BtTcA+cQr41kYLj3YHfm3SlXV8kta7gYAgAB4B2GZ/bKbjp4AACAAeBOxUyAAIBLYJgEAoHrNdHDfKqzE7uhTi1D2O+PHdjPhVuIGAIAAeCuxO3bTQUMAAAQA7yb2xW46YgKAB9SO2E2HSwAAEAC8pyTdC7vpWAXmXwhDZP52/kBMKjeAat5WfF4HDpQAeGQBR0kAABAAby6AQyQAHl/A8READzHg4AgAAALgXQYcGdagmQ7uWoXN2B19ZhHgJab/PYvgBuCxBscEAQBAALzdgAPCSjQzfwawcT1/GAD/cWL6uwF40MGhQAA87gACAHgfQgA89OAgsBLNbHDHKmxRb/S5RSDx9Pc3obgBOADg4UcAABAA70HgsUcAHAbwwCMAjgR41BEABwNAAABvOQiA4wEeb15GMxvctgql6Y0eWQTCTX/fnLoB4KgAAgB4p0EAcGDwMCMAODZ4jBEAHB48wAgAAALgHQo8uqxCMxvcsgrl640eWwSqmv4+MHIDwHHC44oA4FABAgB4U0EAcLTwiCIAOGB4OBEAHDNg7drO3CIAS7+X+AfLuwHgsOGBpBbNrH/TKlSqNz6wCBQw/X1M6gaAgwcIABqAJxABAEx/BACHEA8eAoCjiEcOAcCBBAQA8LaBAOBY4jFj3ZpZ/4ZViKQ3PrQIrG36+27UDQBHFBAAwLsFAoCDiocKAcBxxeOEAODQAgKABuApQgAA059ta2b9fasQW2/8xCLwStPfR0JuADjGeGwQABxmQAAAbwwIAI40HhUEAAcbDwkCgOMNCADg/QABwCHHg0Ehmln/I6uQUG/81CLwt+nvg1A3ABx4QADQADwJCABg+iMAOPx4ABAAjABAANAA7Dv1aRtrAPmcDvadfdwA+GMcWATbTTbNSf9Dq8CZ7vgLi5Bg+vv2EzcAjAYQANAA+4sAAKY/AoAxgW1FADAsAAFAA7CbCABg+lOz5qT/gVXgPN3xlxah8unvQx/cADA+AAFAA+wdCACY/ggAGCW2DAEAA8VmIQBgrIAAgAbYIwQAMP0JoDnpX7cKLKQ7/soiFDn9fdSJGwAGDSAAaIAdgfO0nblFgMqnv3+iF24AGDo2AgQAowcQADTA+oMAgOkPAoAxZNnJru3424BYwTC63p18bR02y8nFDYBiGmARrDYCgKmEdUYAANMfAcB4wvIiABhSgACgAVhVBAAw/dmk5uTiNavAOnQn31iEFU3/9y0CbgAYW4AAoAHWEAQA88vqgQCA6Q8CgEEGCAAaYMVAADDRrBUIAJj+5OZfCMMmR9u17uRb6/B/HEncAAjaAItgfRAAzDisDAIApr/pjwBg2FkQEACMPEAA0ADrAAKA2WcFQADA9IdX50Mwtj4E3+tOvsv60zt9uAGQvgF+ahAANMDPCwIApj8IAMYiIABogJ8RBADz0U8HAoAp6eeCRfkOADYz/d+1CLgBgHEJRWhOL161CpRpZ/J9jB/kNz3DDQASzk3THwEADQMBAAMUBAACN0C9EADIOElNfwQAFAsK5UMwahmpV3cmP9Tz63WscAOAlTbArxMEAA3wKwQBQAP82kAAABAAXAL8qkAA0ADTHwQADTD94S+tv18Zlpr+/oHqVBwABaDi4Xtl59mP2/5VOEHUym8BUX0D0v6/gwCgAVdS/f+CAEDemwcIABjHIABowAYboDcIAGRsgOmPAEDGBpj+ROI7AFiI84IbAJR7CXinuv9lEAAod1Kb/ggAZGyA6Y8AgJaAAIDBDQIAgRugIggAZGyA6Y8AQMYGmP6E50MwOI+jgRsARLgEvL3W/zwIAERogOmPAEDGBpj+CAAAAgBpLgFe/xEAyNgA0x8BgIwNMP0RAACyaE7feNMqkNPOs5/+fP1/y2rgBgCJnM190x83AADcAAAQAAAEAAABAEAAAKiUfyEMgBsAAAIAgAAAIAAACAAAAgCAAAAgAAAUzodgAG4AAAgAAAIAgAAAEEjbWAMANwAABAAAAQAgIh+CAbgBACAAAAgAADG1/ggAwA0AAAEAQAAACMl3AABuAAAIAAACAIAAACAAAAgAAAIAgAAAUDgfggG4AQAgAAAIAAACAIAAACAAAAgAAAIAQOF8CAbgBgCAAAAgAAAIAAACAIAAACAAANTDdwAAbgAACAAAAgCAAAAgAAAIAAACAIAAAFA4H4IBuAEAIAAACAAAAgCAAAAgAAAIAAACAEDhfAgG4AYAgAAAIAAACAAAAgCAAAAgAADU43fsLHpB2VOeowAAAABJRU5ErkJggg==";
