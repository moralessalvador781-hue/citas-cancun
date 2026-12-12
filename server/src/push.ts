// Citas Cancún — notificaciones push web (VAPID) sin dependencias.
// Las llaves VAPID se generan solas la primera vez y se guardan en la
// tabla settings; el aviso va cifrado (RFC 8291, aes128gcm) al endpoint
// que el navegador del cliente registró. Si el navegador no soporta
// push, el aviso dentro de la app sigue funcionando igual.
import {
  createCipheriv, createECDH, createPrivateKey, generateKeyPairSync,
  hkdfSync, randomBytes, sign,
} from "node:crypto";

export type VapidKeys = { publicKey: string; privateKey: string };
export type PushSubscriptionData = { endpoint: string; p256dh: string; auth: string };

const b64url = (buf: Buffer) => buf.toString("base64url");
const fromB64url = (s: string) => Buffer.from(s, "base64url");

/** Genera el par VAPID: pública = punto EC sin comprimir (65 bytes). */
export function generateVapidKeys(): VapidKeys {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pubJwk = publicKey.export({ format: "jwk" }) as { x: string; y: string };
  const privJwk = privateKey.export({ format: "jwk" }) as { d: string };
  const raw = Buffer.concat([Buffer.from([0x04]), fromB64url(pubJwk.x), fromB64url(pubJwk.y)]);
  return { publicKey: b64url(raw), privateKey: privJwk.d };
}

function vapidJwt(keys: VapidKeys, endpoint: string): string {
  const aud = new URL(endpoint).origin;
  const header = b64url(Buffer.from(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const payload = b64url(Buffer.from(JSON.stringify({
    aud,
    exp: Math.floor(Date.now() / 1000) + 12 * 3600,
    sub: "mailto:citas-cancun@onrender.com",
  })));
  const raw = fromB64url(keys.publicKey);
  const key = createPrivateKey({
    key: {
      kty: "EC", crv: "P-256",
      x: b64url(raw.subarray(1, 33)), y: b64url(raw.subarray(33, 65)),
      d: keys.privateKey,
    },
    format: "jwk",
  });
  const signature = sign("sha256", Buffer.from(`${header}.${payload}`), {
    key, dsaEncoding: "ieee-p1363",
  });
  return `${header}.${payload}.${b64url(signature)}`;
}

/** Cifra el payload para el navegador (RFC 8291, aes128gcm). */
export function encryptPushPayload(sub: PushSubscriptionData, payload: string): Buffer {
  const uaPublic = fromB64url(sub.p256dh); // 65 bytes
  const authSecret = fromB64url(sub.auth); // 16 bytes
  const ecdh = createECDH("prime256v1");
  ecdh.generateKeys();
  const asPublic = ecdh.getPublicKey(); // 65 bytes sin comprimir
  const shared = ecdh.computeSecret(uaPublic);

  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0", "utf8"), uaPublic, asPublic,
  ]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, authSecret, keyInfo, 32));
  const salt = randomBytes(16);
  const cek = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0", "utf8"), 16),
  );
  const nonce = Buffer.from(
    hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0", "utf8"), 12),
  );
  const cipher = createCipheriv("aes-128-gcm", cek, nonce);
  // 0x02 = delimitador de relleno del último registro (RFC 8188).
  const ciphertext = Buffer.concat([
    cipher.update(Buffer.concat([Buffer.from(payload, "utf8"), Buffer.from([0x02])])),
    cipher.final(), cipher.getAuthTag(),
  ]);
  const header = Buffer.alloc(16 + 4 + 1);
  salt.copy(header, 0);
  header.writeUInt32BE(4096, 16); // tamaño de registro
  header[20] = asPublic.length;
  return Buffer.concat([header, asPublic, ciphertext]);
}

/**
 * Manda un push. Devuelve el status HTTP (0 si no se pudo conectar);
 * 404/410 = suscripción muerta, hay que borrarla.
 */
export async function sendPush(
  keys: VapidKeys,
  sub: PushSubscriptionData,
  payload: { title: string; body: string; url: string },
): Promise<number> {
  try {
    const res = await fetch(sub.endpoint, {
      method: "POST",
      headers: {
        Authorization: `vapid t=${vapidJwt(keys, sub.endpoint)}, k=${keys.publicKey}`,
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "high",
      },
      body: new Uint8Array(encryptPushPayload(sub, JSON.stringify(payload))),
      signal: AbortSignal.timeout(8000),
    });
    return res.status;
  } catch {
    return 0;
  }
}
