# BENi — Assets y licencias

| Asset | Origen | Versión | Licencia | Uso |
|---|---|---|---|---|
| Geist Sans (variable, woff2) | paquete npm `geist` (Vercel + basement.studio) | 1.10.0 | SIL Open Font License 1.1 (`node_modules/geist/LICENSE.txt`) | Toda la interfaz; se sirve desde la propia app con `next/font/local` (sin Google Fonts). |
| Geist Sans (variable, woff2), copia para maquetas | mismo paquete `geist`, copiado a `docs/design/maquetas/assets/Geist-Variable.woff2` | 1.10.0 | SIL OFL 1.1 (copia en `docs/design/maquetas/assets/Geist-LICENSE.txt`) | Maquetas estáticas de la etapa 3 (sin red). |
| Íconos Lucide (SVG) | paquete npm `lucide-static` (instalado solo fuera del repo); los SVG usados van copiados dentro de cada HTML de `docs/design/maquetas/` | 1.96.0 | ISC (copia en `docs/design/maquetas/assets/Lucide-LICENSE.txt`) | Maquetas de la etapa 3. Sin logos de marcas. |
| Íconos Lucide para la app (propuesto, no instalado) | paquete npm `lucide-react` (verificado con `npm view lucide-react version license` el 2026-12-26) | 1.96.0 | ISC | Interfaz de la app, si el Director aprueba la dirección de arte y el Líder la dependencia. |

Se quitaron los SVG de ejemplo de create-next-app (`public/*.svg`).
