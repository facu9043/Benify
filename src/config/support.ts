/**
 * DIR-08: contacto de soporte provisorio, en un solo lugar (cambia antes de publicar). Solo para
 * links `mailto:` en textos "Escribinos": no es remitente, cuenta ni dato de prueba.
 *
 * La variable se lee en el servidor. Un componente de cliente no la ve: recibe el valor como
 * propiedad o desde `GET /api/v1/panel/me` (`supportEmail`).
 */
const PROVISIONAL = "facu785@gmail.com";

export const supportEmail = (): string => process.env.SUPPORT_EMAIL?.trim() || PROVISIONAL;
