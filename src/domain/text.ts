/** D-43: ningún texto de entrada lleva caracteres de control (Postgres rechaza el NUL con un 500). */
const CONTROL = /\p{Cc}/u;
/** En los textos de varias líneas (descripciones) los saltos de línea y la tabulación son válidos. */
const CONTROL_EXCEPT_BREAKS = /(?![\t\n\r])\p{Cc}/u;

export const CONTROL_CHARS_MESSAGE = "El texto tiene caracteres no permitidos";

export function hasControlChars(value: string, options: { multiline?: boolean } = {}): boolean {
  return (options.multiline ? CONTROL_EXCEPT_BREAKS : CONTROL).test(value);
}

/** Clave de búsqueda: sin mayúsculas, tildes ni diéresis, y con la ñ como n. */
export const foldText = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es-AR");
