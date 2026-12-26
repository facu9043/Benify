import { formatArPhone } from "@/ui/format";
import type { EmailMessage } from ".";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

function compose(to: string, subject: string, paragraphs: string[], link?: { label: string; url: string }): EmailMessage {
  const html = paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`);
  const text = [...paragraphs];
  if (link) {
    html.push(`<p><a href="${escapeHtml(link.url)}">${escapeHtml(link.label)}</a></p>`);
    text.push(`${link.label}: ${link.url}`);
  }
  return { to, subject, html: html.join("\n"), text: text.join("\n\n") };
}

export const verificationEmail = (to: string, url: string) =>
  compose(to, "Confirmá tu email en BENi", ["Para activar tu cuenta confirmá tu email. El enlace vence en 1 hora."], {
    label: "Confirmar mi email",
    url,
  });

export const resetPasswordEmail = (to: string, url: string) =>
  compose(
    to,
    "Restablecé tu contraseña de BENi",
    ["Pediste cambiar tu contraseña. El enlace vence en 1 hora y sirve una sola vez.", "Si no fuiste vos, ignorá este mensaje."],
    { label: "Elegir una contraseña nueva", url },
  );

export const existingAccountEmail = (to: string) =>
  compose(to, "Ya tenés una cuenta en BENi", [
    "Alguien intentó crear una cuenta con tu email. Tu cuenta no cambió.",
    "Si fuiste vos, iniciá sesión; si no te acordás la contraseña, podés restablecerla.",
  ]);

export const accountLockedEmail = (to: string, url: string) =>
  compose(
    to,
    "Bloqueamos por un rato el ingreso a tu cuenta de BENi",
    [
      "Hubo demasiados intentos con una contraseña incorrecta, así que no vas a poder ingresar durante 15 minutos.",
      "Si fuiste vos y no te acordás la contraseña, restablecela. Si no fuiste vos, también conviene cambiarla.",
    ],
    { label: "Restablecer mi contraseña", url },
  );

export const invitationEmail = (to: string, businessName: string, url: string) =>
  compose(
    to,
    `Te invitaron a ${businessName} en BENi`,
    [`${businessName} te invitó a ver tu agenda en BENi.`, "El enlace vence en 7 días y sirve una sola vez."],
    { label: "Aceptar la invitación", url },
  );

export interface BookingEmailData {
  businessName: string;
  serviceName: string;
  professionalName: string;
  /** Fecha y hora ya escritas en la hora del negocio. */
  when: string;
  durationMin: number;
  /** null si el negocio oculta los precios. */
  priceCents: number | null;
  address: string | null;
  phone: string | null;
  cancelLimitHours: number;
}

const pesos = (cents: number) =>
  cents === 0
    ? "Consultar"
    : new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(
        cents / 100,
      );

const lines = (entries: (string | false | null)[]) => entries.filter((entry): entry is string => Boolean(entry));

/** HU-EML-01. El link para cancelar o reprogramar llega en la etapa 7. */
export function bookingConfirmationEmail(to: string, data: BookingEmailData, replyTo?: string): EmailMessage {
  const message = compose(
    to,
    `Tu turno en ${data.businessName}`,
    lines([
      `Tu turno en ${data.businessName} quedó confirmado.`,
      `Servicio: ${data.serviceName} (${data.durationMin} min)`,
      `Profesional: ${data.professionalName}`,
      `Fecha y hora: ${data.when} (hora de Argentina)`,
      data.priceCents !== null && `Precio: ${pesos(data.priceCents)}`,
      data.address && `Dirección: ${data.address}`,
      data.phone && `Teléfono del negocio: ${formatArPhone(data.phone)}`,
      data.cancelLimitHours > 0
        ? `Para cancelar o cambiar el turno, comunicate con el negocio al menos ${data.cancelLimitHours} horas antes.`
        : "Para cancelar o cambiar el turno, comunicate con el negocio.",
      "Enviado por BENi",
    ]),
  );
  return { ...message, replyTo };
}

/** HU-EML-05: aviso al dueño y al profesional. */
export const newBookingEmail = (
  to: string,
  data: BookingEmailData & { clientName: string; clientPhone: string; comment: string | null },
) =>
  compose(
    to,
    `Nueva reserva: ${data.serviceName}, ${data.when}`,
    lines([
      `Nueva reserva online en ${data.businessName}.`,
      `Cliente: ${data.clientName} (${formatArPhone(data.clientPhone)})`,
      `Servicio: ${data.serviceName} (${data.durationMin} min)`,
      `Profesional: ${data.professionalName}`,
      `Fecha y hora: ${data.when} (hora de Argentina)`,
      data.comment && `Comentario: ${data.comment}`,
      "Enviado por BENi",
    ]),
  );
