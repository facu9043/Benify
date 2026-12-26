import type { Metadata } from "next";

/**
 * 404 de toda dirección sin ruta, incluidos los slugs que no existen (D-45). Tiene que ser la raíz:
 * es la única pantalla de "no encontrado" que Next entrega ya renderizada y con estado 404.
 */
export const metadata: Metadata = { title: "No encontramos este negocio · BENi" };

export { default } from "./[slug]/not-found";
