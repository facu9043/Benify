import { formatArPhone } from "@/ui/format";
import type { EmailMessage } from ".";

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ESCAPES[char]!);

interface Link {
  label: string;
  url: string;
}

/** Colores ya calculados y validados al guardar la marca (HU-COL-01). */
export interface EmailBrand {
  brandColor: string;
  brandForeground: string;
  brandStrong: string;
}

function compose(to: string, subject: string, paragraphs: string[], link?: Link): EmailMessage {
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

/** Un nombre con forma de dirección se volvería un link en el cliente de correo (RNF-INV-08). */
const LOOKS_LIKE_LINK = /:\/\/|www\.|\/|@|\p{L}\.\p{L}{2,}/u;

/** Invitación de dueño (spec "Email nuevo"). */
export function ownerInvitationEmail(to: string, name: string | null, url: string, hasAccount: boolean): EmailMessage {
  const greeting = name && !LOOKS_LIKE_LINK.test(name) ? `Hola ${name},` : "Hola,";
  const body = hasAccount
    ? "Te habilitamos para crear tu negocio en BENi. Tocá el botón e ingresá con tu contraseña de siempre."
    : "Te invitamos a usar BENi para los turnos de tu negocio. Tocá el botón para crear tu cuenta.";
  const footer = "El link vence en 24 horas y se puede usar una sola vez. Si no lo esperabas, ignorá este mensaje.";
  const label = "Aceptar la invitación";
  const html = [
    `<p>${escapeHtml(greeting)}</p>`,
    `<p>${escapeHtml(body)}</p>`,
    `<p><a href="${escapeHtml(url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:#0a0a0a;color:#ffffff;text-decoration:none">${label}</a></p>`,
    `<p>Si el botón no funciona, copiá esta dirección en tu navegador:<br>${escapeHtml(url)}</p>`,
    `<p>${escapeHtml(footer)}</p>`,
  ].join("\n");
  return {
    to,
    subject: "Te invitaron a BENi",
    html,
    text: [greeting, body, `${label}: ${url}`, footer].join("\n\n"),
  };
}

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
  brand?: EmailBrand;
  /** URL absoluta. El nombre va siempre en texto: varios clientes de correo no muestran WebP. */
  logoUrl?: string | null;
}

export interface ClientContact {
  clientName: string;
  clientPhone: string;
}

const pesos = (cents: number) =>
  cents === 0
    ? "Consultar"
    : new Intl.NumberFormat("es-AR", { style: "currency", currency: "ARS", maximumFractionDigits: cents % 100 ? 2 : 0 }).format(
        cents / 100,
      );

const lines = (entries: (string | false | null | undefined)[]) =>
  entries.filter((entry): entry is string => Boolean(entry));

const INK = "#0a0a0a";
const HEX = /^#[0-9a-fA-F]{6}$/;
const color = (value: string | undefined, fallback: string) => (value && HEX.test(value) ? value : fallback);

/** Emails de un turno: nombre, logo y color del negocio con estilos en línea, y el pie de BENi. */
function branded(
  to: string,
  subject: string,
  data: BookingEmailData,
  paragraphs: string[],
  link?: Link,
): EmailMessage {
  const message = compose(to, subject, paragraphs, link);
  const strong = color(data.brand?.brandStrong, INK);
  const fill = color(data.brand?.brandColor, INK);
  const onFill = color(data.brand?.brandForeground, "#ffffff");
  const logo = data.logoUrl
    ? `<img src="${escapeHtml(data.logoUrl)}" alt="${escapeHtml(data.businessName)}" width="48" height="48" style="display:block;border-radius:8px;margin-bottom:8px">`
    : "";
  const html = [
    `<div style="max-width:480px;margin:0 auto;padding:16px;font-family:Arial,sans-serif;font-size:16px;line-height:1.5;color:${INK};background:#ffffff">`,
    `<div style="border-bottom:3px solid ${strong};padding-bottom:12px;margin-bottom:16px">${logo}<strong style="font-size:20px">${escapeHtml(data.businessName)}</strong></div>`,
    ...paragraphs.map((p) => `<p>${escapeHtml(p)}</p>`),
    ...(link
      ? [
          `<p><a href="${escapeHtml(link.url)}" style="display:inline-block;padding:12px 20px;border-radius:8px;background:${fill};color:${onFill};border:1px solid ${strong};text-decoration:none">${escapeHtml(link.label)}</a></p>`,
        ]
      : []),
    `<p style="margin-top:24px;font-size:13px;color:#555555">Enviado por BENi</p>`,
    "</div>",
  ].join("\n");
  return { ...message, html, text: `${message.text}\n\nEnviado por BENi` };
}

const appointmentLines = (data: BookingEmailData) =>
  lines([
    `Servicio: ${data.serviceName} (${data.durationMin} min)`,
    `Profesional: ${data.professionalName}`,
    `Fecha y hora: ${data.when} (hora de Argentina)`,
    data.priceCents !== null && `Precio: ${pesos(data.priceCents)}`,
    data.address && `Dirección: ${data.address}`,
    data.phone && `Teléfono del negocio: ${formatArPhone(data.phone)}`,
  ]);

const changeLimit = (hours: number) =>
  hours > 0
    ? `Podés cancelar o cambiar el turno desde el link hasta ${hours} ${hours === 1 ? "hora" : "horas"} antes.`
    : "Podés cancelar o cambiar el turno desde el link hasta el horario del turno.";

const manageLink = (url: string): Link => ({ label: "Ver, cancelar o reprogramar tu turno", url });
const withReply = (message: EmailMessage, replyTo?: string) => ({ ...message, replyTo });

/** HU-EML-01. */
export function bookingConfirmationEmail(
  to: string,
  data: BookingEmailData,
  replyTo?: string,
  manageUrl?: string,
): EmailMessage {
  return withReply(
    branded(
      to,
      `Tu turno en ${data.businessName}`,
      data,
      [
        `Tu turno en ${data.businessName} quedó confirmado.`,
        ...appointmentLines(data),
        manageUrl ? changeLimit(data.cancelLimitHours) : "Para cancelar o cambiar el turno, comunicate con el negocio.",
      ],
      manageUrl ? manageLink(manageUrl) : undefined,
    ),
    replyTo,
  );
}

/** HU-EML-02. */
export const reminderEmail = (to: string, data: BookingEmailData, manageUrl: string, replyTo?: string) =>
  withReply(
    branded(
      to,
      `Recordatorio: tu turno en ${data.businessName}`,
      data,
      [`Te recordamos tu turno en ${data.businessName}.`, ...appointmentLines(data), changeLimit(data.cancelLimitHours)],
      manageLink(manageUrl),
    ),
    replyTo,
  );

/** HU-EML-03. */
export const cancellationEmail = (
  to: string,
  data: BookingEmailData & { cancelledBy: "cliente" | "negocio" },
  bookingUrl: string,
  replyTo?: string,
) =>
  withReply(
    branded(
      to,
      `Turno cancelado en ${data.businessName}`,
      data,
      [
        data.cancelledBy === "cliente"
          ? `Cancelaste tu turno en ${data.businessName}.`
          : `${data.businessName} canceló tu turno.`,
        ...appointmentLines(data),
      ],
      { label: "Reservar otro turno", url: bookingUrl },
    ),
    replyTo,
  );

/** HU-EML-04. */
export const rescheduleEmail = (
  to: string,
  data: BookingEmailData & { previousWhen: string },
  manageUrl: string,
  replyTo?: string,
) =>
  withReply(
    branded(
      to,
      `Tu turno en ${data.businessName} cambió de horario`,
      data,
      [
        `Tu turno en ${data.businessName} cambió de horario.`,
        `Antes: ${data.previousWhen} (hora de Argentina)`,
        ...appointmentLines(data),
        changeLimit(data.cancelLimitHours),
      ],
      manageLink(manageUrl),
    ),
    replyTo,
  );

const staffLines = (data: BookingEmailData & ClientContact) => [
  `Cliente: ${data.clientName} (${formatArPhone(data.clientPhone)})`,
  `Servicio: ${data.serviceName} (${data.durationMin} min)`,
  `Profesional: ${data.professionalName}`,
];

/** HU-EML-05: avisos al dueño y al profesional. Sin link de gestión. */
export const newBookingEmail = (to: string, data: BookingEmailData & ClientContact & { comment: string | null }) =>
  branded(
    to,
    `Nueva reserva: ${data.serviceName}, ${data.when}`,
    data,
    lines([
      `Nueva reserva online en ${data.businessName}.`,
      ...staffLines(data),
      `Fecha y hora: ${data.when} (hora de Argentina)`,
      data.comment && `Comentario: ${data.comment}`,
    ]),
  );

export const businessCancellationEmail = (to: string, data: BookingEmailData & ClientContact & { reason: string | null }) =>
  branded(
    to,
    `Turno cancelado: ${data.serviceName}, ${data.when}`,
    data,
    lines([
      `Un cliente canceló su turno en ${data.businessName}.`,
      ...staffLines(data),
      `Fecha y hora: ${data.when} (hora de Argentina)`,
      data.reason && `Motivo: ${data.reason}`,
    ]),
  );

export const businessRescheduleEmail = (to: string, data: BookingEmailData & ClientContact & { previousWhen: string }) =>
  branded(to, `Turno reprogramado: ${data.serviceName}, ${data.when}`, data, [
    `Un cliente cambió el horario de su turno en ${data.businessName}.`,
    ...staffLines(data),
    `Antes: ${data.previousWhen} (hora de Argentina)`,
    `Ahora: ${data.when} (hora de Argentina)`,
  ]);
