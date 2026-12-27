# BENi — Dirección de arte (etapa 3)

Estado: PROPUESTA de Frontend (2026-12-26), pendiente de aprobación del Director.
Fuentes: `docs/BRIEF.md`, `docs/DESIGN.md`, `docs/specs/v1.md` (§2, §3.2, RES, GES, PAN, PRF, ADM, §4.3–4.7, §8), `docs/STACK.md`, `docs/DECISIONES.md` (D-09, D-24, D-25, decisiones del 2026-12-26), `docs/api/etapa-4-5.md` §2, `docs/qa/etapa-2.md` (OBS-1).
Maquetas: `docs/design/maquetas/index.html` (abrir con doble clic, sin internet). Capturas: `docs/design/capturas/`. Evidencia: `docs/evidencia/etapa-3-fe-*.txt`.
Fuera de las maquetas (diferido por el bloque pagos): precios del plan, cobros, promociones, "Mi suscripción", avisos de vencimiento y modo solo lectura.

## 1. Concepto: "La hora manda"

Quien entra a la página de una barbería desde Instagram quiere saber una sola cosa: **a qué hora me atienden**. Toda la interfaz se ordena alrededor de ese dato.

- **La hora es la protagonista.** Las horas van en Geist 600 a 48 px con cifras tabulares y tracking -0,05em (el "display" de DESIGN.md). Nombres, servicios y precios quedan un escalón abajo. El contraste de tamaños es lo que da jerarquía: no hacen falta colores ni ilustraciones.
- **El talón como firma visual.** Un turno se muestra como el talón de papel que te da el negocio: una tarjeta cortada por una línea punteada con dos muescas a los costados. Arriba va el cuándo (día y hora grandes) y abajo, el qué y el dónde. Aparece en tres momentos: el "próximo lugar libre" de la página pública, la confirmación de la reserva y el link para gestionar el turno. Es el único gesto decorativo del sistema, y además cuenta algo: es tu comprobante.
- **Ritmo.** La página pública alterna zonas densas y zonas con aire. Primero un bloque compacto (nombre y talón), después la lista de servicios con aire y filas largas (no una grilla de tarjetas iguales) y al final un bloque de datos compacto (equipo, horario, contacto).
- **El color es del negocio, no de BENi.** BENi es monocromático (DESIGN.md). El único color de la página pública es el que eligió el dueño. El panel y el super-admin son neutros.

### Voz de los textos
Español rioplatense, con voseo, cercano y concreto. Cada texto dice qué pasa y qué hacer, sin culpar a nadie y sin jerga técnica. Los textos de las maquetas son propios. Ejemplos:

| Situación | Texto |
|---|---|
| Elegir servicio | "¿Qué te querés hacer?" / "Elegí un servicio. Después vemos día y hora." |
| Profesional | "¿Con quién?" / "Cualquiera con lugar" |
| Día | "¿Qué día te queda bien?" |
| Datos | "Solo para avisarte del turno. No necesitás crear una cuenta." |
| Confirmación | "Te esperamos, Lucía" |
| 409 | "Ese horario ya no está disponible. Alguien reservó el jueves 14 a las 16:30 hace un momento. Elegí otro: tus datos quedaron guardados." |
| Sin horarios | "Caro no tiene lugar el miércoles 13. El próximo día con horarios es el jueves 14, desde las 10:00." |
| Campo con error | "Faltan números. Escribilo con código de área, por ejemplo 11 0000-0000." |
| Pausa | "Por ahora no tomamos turnos online. Escribinos y coordinamos por mensaje." |
| Link inválido | "Este link no es válido" (igual para inexistente o vencido, HU-GES-01) |

Se evitan las frases genéricas de marketing. El pie de la página pública dice solo "Turnos online con BENi".

## 2. Cómo se aplica DESIGN.md

Se respeta: Geist como única familia, la paleta acromática (canvas `#f5f5f5`, paper `#fff`, surface-alt `#fafafa`, ink `#0a0a0a`, hairline `#e5e5e5`), tarjetas de 24 px con borde hairline y la sombra "subtle", tres niveles de superficie, el rojo `#e7000b` solo para errores y acciones destructivas, la escala tipográfica 12–48 y el tracking entre -0,05em y 0,05em. No hay degradados, sombras de color ni fotos de stock.

Desvíos propuestos (cada uno está en la lista de decisiones, §10):

| DESIGN.md | Propuesta | Motivo |
|---|---|---|
| Texto secundario `#737373` | `#666666` | Decisión del Director (a): `#737373` da 4,35:1 sobre canvas (evidencia en §6) |
| Campos sin borde en reposo (relleno `#f5f5f5`) | Relleno canvas + borde de 1 px `#8a8a8a` | Sin borde, el campo se distingue de la tarjeta con 1,09:1. WCAG 1.4.11 pide 3:1 para identificar un control, y el borde da 3,45:1 sobre paper. Ayuda a quien reserva desde el celular al sol |
| Botón de 36–40 px con radio 18 px | Mínimo 44 px de alto y radio de píldora real (9999 px) | HU-RES-04 pide objetivos de 44 px. Con 44 px de alto, 18 px de radio ya no es una píldora, y DESIGN.md quiere "perfect pill geometry" |
| Cuerpo de 14 px en campos | 16 px en todos los campos de la página pública | Decisión del Director (b): evita el zoom automático de iOS |
| Sin color de marca | El color del negocio reemplaza a la tinta como acento en la página pública | BRIEF punto 4 |

## 3. Color de marca

Tres variables por negocio, calculadas en el servidor (D-09, contrato §2) e inyectadas en el contenedor raíz de la página pública. Sin negocio valen tinta, así que el panel y el admin quedan neutros (P35).

| Variable | Dónde se usa | Dónde NO se usa |
|---|---|---|
| `brand` | Rellenos: botón principal, chip de horario elegido, día elegido, círculo de la opción elegida, avatar con iniciales, badge de marca, punto del talón | Texto, bordes ni íconos sobre fondo claro (puede no llegar a 3:1, como el amarillo: 1,29:1) |
| `brand-foreground` | Texto e ícono sobre `brand` | — |
| `brand-strong` | Foco (`outline` de 2 px con separación de 2 px), borde de 2 px de lo elegido, íconos de acento, flecha de "volver", barra de progreso, subrayado de enlaces, borde de un campo con foco | Texto de cuerpo: 3:1 alcanza para componentes y texto grande, no para texto de 14–16 px. El texto sigue en tinta |

Reglas:
- Lo elegido nunca se marca solo con color: lleva relleno, borde de 2 px en `brand-strong` e ícono de tilde (chips de horario y opciones).
- El rojo `#e7000b` es de los errores aunque un negocio lo elija como marca. Por eso los errores llevan además ícono, borde de 2 px y texto.
- Las pantallas que no saben de qué negocio son (dirección inexistente, link inválido) van sin marca, para no revelar el negocio (HU-GES-01).

### Los tres negocios de las maquetas (ficticios)
Calculados con culori 4.0.2 y el algoritmo del contrato §2. Script y salida en `docs/evidencia/etapa-3-fe-colores.txt`.

| Negocio | brand | brand-foreground | brand-strong | ¿Ajustado? |
|---|---|---|---|---|
| Barbería Ombú | `#1d4ed8` | `#ffffff` (6,70:1) | `#1d4ed8` (6,70:1 sobre blanco) | no |
| Nácar Uñas | `#be185d` | `#ffffff` (6,04:1) | `#be185d` (6,04:1) | no |
| Estudio Girasol | `#f5e642` | `#0a0a0a` (15,35:1) | `#a19500` (3,08:1; el original da 1,29:1) | sí |

Casos de QA, con el mismo cálculo: `#e7000b` da foreground `#ffffff` (4,77) y strong igual al color. `#ffffff` da `#0a0a0a` (19,8) y strong `#929292` (3,11). `#000000` da `#ffffff` (21) y strong igual.

**Hallazgo (afecta al contrato):** el contrato calcula `brand-strong` contra blanco, pero la página pública usa canvas `#f5f5f5` de fondo. Sobre canvas, el amarillo ajustado `#a19500` da **2,83:1** (no cumple 3:1). Con el blanco elegido como marca pasa lo mismo: `#929292` da 2,85:1. Hay dos salidas:
1. Calcular `brand-strong` contra `#f5f5f5`, el fondo más oscuro de la página. Da `#9a8f00` (3,33 sobre blanco y 3,06 sobre canvas) y alcanza con cambiar el color de referencia en `brand-color.ts`.
2. Mantener el contrato y no usar `brand-strong` nunca sobre canvas, lo que obliga a poner todo control de la página pública sobre paper.

Recomiendo la 1 (decisión 12). Como cambia el contrato, la decide el Líder. En las maquetas quedó el valor actual del contrato (`#a19500`).

## 4. Tipografía, grilla e iconografía

**Tipografía.** Geist variable (paquete `geist`, OFL), con la pila de sistema de respaldo. Una sola familia y `font-feature-settings: "ss01", "cv11"`.

| Uso | Tamaño / peso |
|---|---|
| Hora del talón | 48 px / 600, tabular, -0,05em |
| Nombre del negocio | 36 px / 600, -0,025em |
| Título de paso | 24 px / 600 (30 px en la confirmación) |
| Servicio y precio (página pública) | 16 px / 500 y 600, precio tabular |
| Campos de la página pública | 16 px |
| Cuerpo | 14 px; secundario en `#666666` |
| Etiqueta de sección | 12 px / 500, mayúsculas, +0,05em |

Precios en formato argentino con espacio duro (`$ 16.000`) para que no se partan.

**Grilla mobile-first.**
- Página pública y reserva: una columna de hasta 560 px, centrada, con márgenes de 16 px. Probada a 375 px y pensada desde 360 px.
- Ritmo de 4 px. Separación entre elementos de 8 px, tarjetas con 20 px de relleno, 32 px entre secciones.
- Chips de horario: 4 columnas a 375 px.
- Panel y admin: en celular, cabecera y barra inferior de 4 secciones. Desde 1024 px, menú lateral de 248 px y contenido de hasta 1280 px.
- Agenda del día en escritorio: una columna por profesional, a 64 px por hora.

**Iconografía.** Lucide, trazo de 1,75 px, 16/20/24 px, en `currentColor`; en reposo, tinta o gris secundario. Siempre acompañan texto y nunca lo reemplazan, salvo en botones de ícono con `aria-label`. Sin logos de marcas: WhatsApp usa el ícono genérico `message-circle` e Instagram, `at-sign` (Lucide no incluye logos de marcas).
- Verificado en npm (2026-12-26): `lucide-react` 1.96.0, licencia ISC (`npm view lucide-react version license`).
- Para las maquetas se usó `lucide-static` 1.96.0 (ISC), instalado solo en el scratchpad. Los SVG van copiados dentro de cada HTML. Ambos están en `docs/ASSETS.md`. En la app se instalaría `lucide-react` cuando la apruebe el Líder.

**Ícono por rubro (DIR-04).** Reemplaza a la tijera fija. Vive en un solo módulo, `src/ui/rubro.ts` (`CATEGORY_ICONS`), y se usa al lado del rubro en la página pública, en el dato "Servicio" del talón de la reserva y, desde la etapa 7, en el talón de gestión. Va siempre junto a la palabra del rubro o del servicio; nunca solo. Todos verificados en `node_modules/lucide-react` 1.96.0 (exportados por el paquete instalado).

| Rubro (`category`) | Ícono Lucide | Por qué |
|---|---|---|
| `barberia` | `scissors` | La herramienta del oficio; conserva la tijera que ya tenía la demo |
| `unas` | `paintbrush-vertical` | El pincel del esmalte |
| `pestanas_cejas` | `eye` | La zona que se trabaja; se lee igual a 16 px |
| `estetica` | `flower-2` | Cuidado y bienestar, sin caer en `sparkles` (gastado en interfaces genéricas) |
| `peluqueria` | `mirror-round` | El espejo de salón; distinto de la tijera de barbería para que los dos rubros no se confundan |
| `otro` | `store` | Neutro: un local, sin suponer el oficio |

Capturas a 375 y 1280 px: `docs/design/capturas-app/rubro-*.png`.

## 5. Componentes clave (ver `componentes.html`)

| Componente | Especificación |
|---|---|
| Botón | Píldora, mínimo 44 px (52 px para la acción principal de la página pública), 14–16 px / 500. Variantes: marca (relleno `brand`), tinta (panel), secundario (canvas, solo sobre paper), con borde (`#8a8a8a`, sobre canvas), destructivo (relleno rojo y texto blanco, 4,77:1) y destructivo suave (texto rojo sobre paper). Al apretarlo se achica a 0,98 |
| Campo | Mínimo 48 px de alto, radio de 18 px, relleno canvas y borde de 1 px `#8a8a8a`. Con foco: fondo paper, borde `brand-strong` y anillo de 2 px. Etiqueta visible arriba, ayuda debajo y "(opcional)" en gris. Con error: `aria-invalid`, borde rojo de 2 px y mensaje con ícono `circle-x` enlazado con `aria-describedby`. El mensaje lleva su propia placa paper (radio 10 px), porque el texto rojo va solo sobre paper: 4,77:1, contra 4,38:1 sobre canvas (QA-E6-01) |
| Chip de horario | `input type=radio` real dentro de un `label`. Píldora de 44 px, 16 px / 500, tabular. Elegido: relleno `brand`, borde de 2 px `brand-strong`, tilde y peso 600 |
| Tarjeta de servicio | En la página pública, filas de una lista: nombre, precio, duración con ícono y descripción. En la reserva, opción radio de 64 px o más con círculo que se rellena con `brand` y tilde |
| Selector de día | Tira horizontal con scroll de 60×72 px: día de la semana, número y cuántos lugares quedan. Elegido: relleno `brand`. Cerrado: borde punteado y deshabilitado. "Sin lugar" se puede elegir y lleva al estado "sin horarios" (decisión 9) |
| Badge de estado del turno | Neutro, con ícono y palabra. Confirmado: sólido con tilde. Vino: suave con `user-check`. No vino: borde punteado con `user-x`. Canceló o cancelado por el negocio: borde con `ban`. Fuera de horario: borde tinta con `triangle-alert` |
| Bloque de agenda | Tarjeta de radio 10 px con borde izquierdo de 4 px: lleno si está confirmado, gris si ya vino, punteado si no vino; tachado y con fondo apagado si está cancelado; todo punteado si quedó fuera de horario. Los bloqueos llevan relleno canvas, borde punteado y candado. La hora actual es una línea tinta. Las horas fuera del horario, una franja surface-alt con texto |
| Navegación del panel | Escritorio: menú lateral surface-alt con selector de negocio (P14); la sección activa sube a paper con sombra y `aria-current`. Celular: barra inferior de 60 px y 4 secciones, la activa con raya superior tinta |

## 6. Estados (ver `estados.html` y los pasos de `reserva.html` y `gestion.html`)

- **Cargando:** esqueleto de chips con pulso de opacidad (quieto con movimiento reducido) y texto "Buscando horarios libres…" con `role=status`.
- **Vacío:** el negocio sin servicios muestra "Este negocio todavía no tiene turnos disponibles" y el botón de WhatsApp. El día sin turnos en el panel lleva la acción "Nuevo turno".
- **Error:** aviso con borde rojo de 2 px, ícono y botón "Reintentar", con `role=alert`.
- **Sin horarios:** se nombra el día y se ofrece el próximo con lugar, o probar con otra profesional.
- **Horario tomado (409):** se vuelve a los horarios actualizados con el aviso y los datos guardados.
- **Reservas pausadas:** el talón cambia "próximo lugar libre" por "Por ahora no tomamos turnos online" y el contacto.
- **Fuera de plazo (GES):** el candado y "Ya no se puede cambiar desde acá", con WhatsApp y teléfono.
- **Link inválido o dirección inexistente:** pantalla sin marca.

## 7. Animación

Solo con CSS. Cada animación tiene un propósito:
- **Cambio de paso:** aparece con fundido y un desplazamiento de 8 px en 200 ms, `cubic-bezier(0.2, 0, 0, 1)`. Así se ve que la pantalla cambió.
- **Al apretar:** el botón se achica a 0,98 en 120 ms.
- **Hover:** cambio de fondo en 120 ms.
- **Cargando:** el esqueleto pulsa.

Los tokens son `--dur-fast: 120ms`, `--dur-base: 200ms` y `--ease-out`. Se anima solo `transform`, `opacity` y colores. Con `prefers-reduced-motion: reduce` las duraciones pasan a 0. Ninguna animación bloquea contenido. Al cambiar de paso, el foco va al título del paso nuevo.

**3D: no.** No refuerza el mensaje (reservar rápido desde el celular) y le cuesta carga y batería a celulares de gama media.

## 8. Accesibilidad (verificada en las maquetas)

- Foco visible: `outline` de 2 px `brand-strong` con 2 px de separación. En el panel es tinta.
- Objetivos táctiles de 44 px o más en página pública, reserva y gestión. En el panel con celular también, salvo el menú lateral de escritorio: 40 px, cumple el mínimo de 24 px de WCAG 2.2 y se usa con puntero (decisión 18).
- Errores con ícono, borde de 2 px y texto, nunca solo color. Estados del turno con ícono y palabra. Lo elegido, con tilde y borde.
- Radios y checkboxes nativos, `fieldset` y `legend`, etiquetas visibles, `autocomplete` (name, tel, email) e `inputmode=tel`.
- Enlace para saltar al contenido, puntos de referencia (`main`, `nav`, `aside`) y `aria-live` en el resumen de la reserva.
- Texto secundario `#666666`: 5,74:1 sobre paper, 5,27:1 sobre canvas y 5,50:1 sobre surface-alt.

## 9. OBS-1 de QA: utilidades de marca en el CSS compilado

Problema: Tailwind v4 genera `.bg-brand` solo si encuentra ese texto en algún archivo del proyecto. Hoy lo encuentra en `docs/STACK.md`, por casualidad.

Solución para cuando se construyan las pantallas, en `src/app/globals.css`. No lo toqué: está fuera del alcance de esta etapa.

```css
@source inline("{hover:,focus-visible:,}{bg,text,border,ring,outline,fill,stroke,decoration}-brand{,-foreground,-strong}");
@source not "../../docs";
```

- La primera línea fuerza las utilidades de marca aunque ninguna pantalla las use todavía.
- La segunda evita que lo que hay en `docs/` (incluidas estas maquetas HTML) meta clases en el bundle.

Verificado en la versión instalada, `tailwindcss` 4.3.3:
- **Parser:** el de `@source` en `node_modules/tailwindcss/dist/lib.js` acepta `not ` e `inline(...)` y expande llaves.
- **Compilación real:** con `@tailwindcss/node` y sin archivos de contenido, `.bg-brand`, `.hover:bg-brand`, `.text-brand-foreground`, `.ring-brand-strong` y `.outline-brand-strong` no se generan sin la directiva y sí se generan con ella.
- **Evidencia:** `docs/evidencia/etapa-3-fe-source-inline.txt`.

QA puede quitar la caída a `var(--color-brand)` del test de marca cuando esto esté aplicado.

Otros cambios de tokens que habrá que llevar a `globals.css` cuando se apruebe:
- `--color-mid-gray: #666666`
- `--color-control-border: #8a8a8a`
- `--radius-pill: 9999px`
- los tokens de movimiento

## 10. Decisiones para el Director

1. **Concepto "La hora manda"** con el talón (tarjeta cortada con muescas) como firma visual en el próximo lugar libre, la confirmación y la gestión del turno.
2. **Voz:** voseo rioplatense, cercana y concreta, con los textos de ejemplo de §1.
3. **Texto secundario `#666666`**, en lugar de `#737373` (aplica tu decisión a): 5,27:1 sobre canvas y 5,74:1 sobre paper.
4. **Borde gris de 1 px (`#8a8a8a`) en campos, chips y botones con borde.** Desvío de DESIGN.md, que los dibuja sin borde. Mejora la legibilidad en el celular.
5. **Botones, chips y badges en píldora real con 44 px o más de alto**, en lugar de 36–40 px con radio de 18 px.
6. **Campos en 16 px** en la página pública (tu decisión b). ¿Aplicamos 16 px también al panel en celular? Propuesta: sí, por el mismo zoom de iOS. En las maquetas el panel quedó en 14 px.
7. **Bloque "Próximo lugar libre" arriba de la página pública**, con botón "Reservar este horario". Necesita un dato nuevo de la API (primer hueco libre); si lo aprobás, lo pido al Líder.
8. **Barra fija "Reservar turno"** al pie de la página pública en el celular.
9. **Selector de días:** los días sin lugar se ven y se pueden tocar (llevan a "sin horarios" con el próximo día disponible). Los días cerrados se ven deshabilitados. La spec dice "solo se muestran días con al menos un hueco"; propongo mostrarlos marcados para que la tira de fechas no salte días.
10. **"N lugares" debajo de cada día.** Necesita que la API devuelva la cantidad por día; si no, se quita.
11. **Estados del turno en neutro** (ícono y palabra, sin colores). El rojo, solo para errores.
12. **`brand-strong` calculado contra el fondo canvas `#f5f5f5`** en lugar de blanco, para que el amarillo y los colores claros lleguen a 3:1 en toda la página (§3). Lo cierra el Líder porque cambia el contrato.
13. **Íconos Lucide (licencia ISC).** WhatsApp e Instagram con íconos genéricos, sin logos de marcas.
14. **"Cualquiera con lugar"** como texto de la opción "cualquier profesional".
15. **Logo por defecto:** sin logo cargado, avatar con iniciales en cuadrado redondeado sobre el color de marca. Profesionales en círculo con inicial.
16. **"Agregar a mi calendario" (.ics) en la confirmación** (era "Podría"). Si no entra en v1, se quita el botón.
17. **Link de gestión visible en la confirmación** con botón "Copiar" y el aviso "Guardalo: es solo tuyo".
18. **Panel:** menú lateral de 40 px en escritorio (excepción al mínimo de 44 px, cumple WCAG 2.2) y barra inferior de 4 secciones en el celular (Agenda, Clientes, Servicios, Más).
19. **Agenda:** línea de "ahora", franjas grises fuera de horario, bloqueos punteados con candado y turnos "fuera de horario" marcados con aviso.
20. **Super-admin:** la prueba vencida se muestra como "Prueba vencida" con la aclaración de que no bloquea; la extensión gratuita se registra siempre como "Cortesía · sin pago". El botón "Suspender" queda visible; su efecto depende de la pregunta K.
21. **Pantallas sin marca** para la dirección inexistente y el link inválido.
22. **Sin 3D, animación mínima** (fundido de 200 ms entre pasos) y movimiento reducido respetado.

## 11. Campanita de avisos: excepción a la paleta monocromática (DIR-16, revisión v1)

**Alcance.** Vale **solo** para la campanita del panel del dueño: el botón, la lista (hoja en celular, panel desplegable en escritorio) y su resumen. El resto del panel y el super-admin siguen neutros (§2). El contador de la campana también es neutro: píldora tinta con texto blanco (18,97:1), no rojo, porque "hay avisos" no es una alarma.

**Regla.** Cada tipo lleva color, ícono propio y una etiqueta escrita ("RESERVA NUEVA", "EMAIL SIN ENVIAR"…). El color nunca es la única señal: si se quitara, el ícono y la etiqueta dicen lo mismo. El rojo es solo para lo negativo o urgente, y esos tres tipos se distinguen entre sí por ícono y texto. El "sin leer" se marca con punto tinta, texto en peso 500 y el texto oculto ", sin leer"; no con color.

**Dónde se usa el color.** Texto de la etiqueta (12 px, 600, mayúsculas) sobre paper, ícono Lucide sobre un cuadrado con el tinte del tipo y el ícono de cada línea del resumen (sobre surface-alt). El texto del aviso va siempre en tinta.

| Tipo | Etiqueta | Ícono Lucide | Color | Tinte | Texto/paper | Texto/surface-alt | Ícono/tinte |
|---|---|---|---|---|---|---|---|
| `turno_reservado` | Reserva nueva | `calendar-plus` | `#15803d` | `#ecfdf3` | 5,02 | 4,81 | 4,76 |
| `turno_reprogramado_cliente` | Cambio de horario | `calendar-clock` | `#b45309` | `#fff7e6` | 5,02 | 4,81 | 4,71 |
| `turno_cancelado_cliente` | Canceló el cliente | `calendar-x-2` | `#c4000a` | `#fff0f0` | 6,27 | 6,00 | 5,66 |
| `email_no_enviado` | Email sin enviar | `mail-x` | `#c4000a` | `#fff0f0` | 6,27 | 6,00 | 5,66 |
| `negocio_suspendido` | Negocio suspendido | `octagon-pause` | `#c4000a` | `#fff0f0` | 6,27 | 6,00 | 5,66 |
| `negocio_reactivado` | Negocio activo | `circle-play` | `#0f766e` | `#e8faf7` | 5,47 | 5,24 | 5,07 |
| `prueba_extendida` | Prueba extendida / Vencimiento extendido | `hourglass` | `#6d28d9` | `#f3efff` | 7,10 | 6,81 | 6,29 |
| `profesional_se_unio` | Equipo | `user-plus` | `#1d4ed8` | `#ecf2ff` | 6,70 | 6,42 | 5,97 |

- Contraste medido con `wcagContrast` de culori 4.0.2 (el paquete del proyecto). Todo pasa AA para texto normal (4,5:1), también el ícono sobre su tinte (para íconos alcanzaba 3:1). Lo comprueba `src/ui/avisos.test.ts` ("paleta de la campanita"), que además verifica que `globals.css` tenga los mismos valores que `TONOS` en `src/ui/avisos.ts`.
- El rojo de la campanita es `#c4000a` (el mismo del hover del botón destructivo), no `#e7000b`: sobre el tinte rosado `#e7000b` daba menos de 4,5:1. Los errores del resto de la app no cambian.
- Los cinco colores no rojos son distintos entre sí y ninguno es rojo; verde = reserva, ámbar = cambio de horario, verde azulado = negocio activo, violeta = extensión, azul = equipo.
- Movimiento: la hoja sube como el detalle del turno; en escritorio el panel aparece con el fundido de 200 ms (`entrar`). Sin movimiento con `prefers-reduced-motion`.
- En escritorio la campana necesita una cabecera: una franja sin fondo arriba del contenido, con la campana sola a la derecha (borde `#8a8a8a` sobre paper, como `.btn--borde`). El profesional no la ve, así que para él no aparece la franja.

Textos y destinos: `src/ui/avisos.ts` (todos **[A CONFIRMAR]**). Capturas a 375 y 1280: `docs/design/capturas-app/campanita-*.png`.
