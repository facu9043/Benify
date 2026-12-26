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

export const invitationEmail = (to: string, businessName: string, url: string) =>
  compose(
    to,
    `Te invitaron a ${businessName} en BENi`,
    [`${businessName} te invitó a ver tu agenda en BENi.`, "El enlace vence en 7 días y sirve una sola vez."],
    { label: "Aceptar la invitación", url },
  );
