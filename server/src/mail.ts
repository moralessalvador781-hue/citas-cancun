// Citas Cancún — correo por Brevo (códigos de acceso).
// Sin BREVO_API_KEY, el envío se apaga solo y se avisa en el log
// (en desarrollo local el código se devuelve en la respuesta de la
// API solo si NODE_ENV no es production; ver server/src/index.ts).
// Nunca se imprime la clave.
const brevoKey = process.env.BREVO_API_KEY ?? "";
const brevoSender = process.env.BREVO_SENDER_EMAIL ?? "";
const mailFrom = process.env.MAIL_FROM ?? "Citas Cancún <noreply@citascancun.mx>";

export function mailConfigured(): boolean {
  return brevoKey.length > 0 && brevoSender.length > 0;
}

async function sendEmail(to: string, subject: string, html: string, text: string): Promise<boolean> {
  if (!mailConfigured()) {
    console.warn("[mail] Sin BREVO_API_KEY: no se envió correo.");
    return false;
  }
  try {
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "Content-Type": "application/json", "api-key": brevoKey },
      body: JSON.stringify({
        sender: { email: brevoSender, name: "Citas Cancún" },
        to: [{ email: to }],
        subject,
        htmlContent: html,
        textContent: text,
      }),
    });
    if (!res.ok) {
      console.error(`[mail] Brevo ${res.status}: ${(await res.text()).slice(0, 200)}`);
      return false;
    }
    return true;
  } catch (err) {
    console.error("[mail] Error enviando correo:", (err as Error).message);
    return false;
  }
}

export async function sendLoginCodeEmail(to: string, code: string): Promise<boolean> {
  return sendEmail(
    to,
    `Tu código de acceso — Citas Cancún (${code})`,
    `<p>Hola,</p><p>Tu código para entrar a Citas Cancún es:</p><p style="font-size:28px;font-weight:bold;letter-spacing:4px">${code}</p><p>Vence en 30 minutos. Si no lo pediste, ignora este correo.</p><p>Citas Cancún — solo para mayores de 18 años.</p>`,
    `Hola,\n\nTu código para entrar a Citas Cancún es: ${code}\n\nVence en 30 minutos. Si no lo pediste, ignora este correo.\n\nCitas Cancún — solo para mayores de 18 años.`,
  );
}

export async function sendPremiumEmail(to: string, price: number): Promise<boolean> {
  return sendEmail(
    to,
    "Tu Premium quedó activo — Citas Cancún",
    `<p>Hola,</p><p>Tu pago de $${price} MXN quedó confirmado y tu Premium de Citas Cancún ya está activo por 30 días.</p><p>Entra a la app con tu correo y tu código para usarlo.</p>`,
    `Hola,\n\nTu pago de $${price} MXN quedó confirmado y tu Premium de Citas Cancún ya está activo por 30 días.\n\nEntra a la app con tu correo y tu código para usarlo.`,
  );
}

export { mailFrom };
