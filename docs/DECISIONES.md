# BENi — Decisiones técnicas

Las toma el Líder Técnico (regla 14). Las de producto o visibles son del Director y viven en `docs/BRIEF.md` y en las respuestas a las preguntas de `docs/specs/v1.md`.
Estado "Propuesta" = se aplica cuando el Director apruebe la etapa 1.

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-01 | 2026-12-21 | Una sola app Next.js (App Router) en TypeScript para página pública, panel, admin y API. | Equipo chico, un solo despliegue, render en servidor para la página pública mobile-first. | Front SPA + API separada (dos despliegues, más costo y coordinación). | Vigente |
| D-02 | 2026-12-21 | PostgreSQL: Neon en la nube, Docker en local. | Restricciones de exclusión para evitar turnos solapados; Neon Free no tiene costo y no se borra por inactividad (se apaga y vuelve). | Supabase Free (se pausa tras 1 semana sin uso, 500 MB); SQLite (sin restricciones de rango). | Vigente |
| D-03 | 2026-12-21 | Drizzle ORM + drizzle-kit para esquema y migraciones. | SQL explícito, permite declarar la restricción de exclusión y `timestamptz`; sin binarios. | Prisma (soporte más limitado de restricciones de exclusión). | Vigente |
| D-04 | 2026-12-21 | Better Auth con sesiones en nuestra base; 2FA para super-admin. | Sin costo por usuario, datos en nuestra base, adaptador Drizzle. | Supabase Auth / Clerk (dependencia y costo por usuario). | Vigente |
| D-05 | 2026-12-21 | Multi-tenant por `business_id` en cada tabla, filtrado obligatorio en la capa de repositorio con el negocio de la sesión. | Base única barata; aislamiento verificable por Seguridad con pruebas de IDs manipulados. | Base o esquema por negocio (costo y complejidad de migraciones). | Vigente |
| D-06 | 2026-12-21 | Anti doble reserva con restricción `EXCLUDE USING gist` (extensión `btree_gist`) sobre profesional + rango de tiempo con buffer. | La garantía queda en la base aunque haya carreras entre solicitudes (HU-DIS-06). Verificar disponibilidad de `btree_gist` en Neon en la etapa 2. | Solo chequeo en código (falla bajo concurrencia); bloqueo de fila global (cuello de botella). | Vigente |
| D-07 | 2026-12-21 | Recordatorios: tabla de emails pendientes + endpoint `/api/cron/recordatorios` protegido con secreto, llamado cada 15 min por GitHub Actions programado mientras se use Vercel Hobby; con Vercel Pro, por el cron de Vercel. | El cron de Vercel Hobby corre como máximo 1 vez por día (fuente: vercel.com/docs/cron-jobs/usage-and-pricing). La tabla permite reintentos y cancelar el recordatorio si se cancela el turno. | Envío programado de Resend (no se verificó cuánto adelanto permite); cron diario (impreciso). | Vigente |
| D-08 | 2026-12-21 | Emails con Resend + React Email; en local y QA, modo de prueba sin envío real. | Plan gratis de 3.000/mes (100/día), API simple. | SMTP propio; otros proveedores con más configuración. | Vigente |
| D-09 | 2026-12-21 | Color de marca: el servidor calcula y guarda `brand`, `brand-foreground` y `brand-strong` con `culori.wcagContrast`; se inyectan como variables CSS sobre los tokens de `DESIGN.md`, con valor por defecto = tinta. | El contraste no depende del navegador; el panel sigue monocromático. El comportamiento ante colores que fallan depende de P5/P43 del Director. | Temas CSS precompilados por negocio. | Vigente |
| D-10 | 2026-12-21 | Horas en `timestamptz` (UTC) y cálculo con `@date-fns/tz` en `America/Argentina/Buenos_Aires`. | Spec HU-DIS-05: zona con nombre, sin offset fijo. | Guardar hora local sin zona. | Vigente |
| D-11 | 2026-12-21 | Links de gestión: token aleatorio de 32 bytes, se guarda solo el hash. | Si se filtra la base, los links no sirven. | ID secuencial o UUID visible. | Vigente |
| D-12 | 2026-12-21 | Imágenes en Vercel Blob, máx. 2 MB, redimensionadas. | Mismo proveedor que el hosting. Si se pasa el cupo de Hobby se corta 30 días: medir y pasar a R2 o Pro si hace falta. | Cloudflare R2 (10 GB gratis, otra cuenta más). | Vigente |
| D-13 | 2026-12-21 | Pruebas: Vitest para reglas y API; Playwright para E2E en navegador real (incluido celular emulado). | Lección aprendida: los flujos de navegador no se dan por buenos solo con curl. | — | Vigente |
| D-14 | 2026-12-21 | Node 24 LTS fijado en `.nvmrc` y `engines`. | Es la versión instalada (v24.22.3) y LTS. | — | Vigente |
| D-15 | 2026-12-21 | Puertos por agente: Backend 3100–3109, Frontend 3110–3119, Seguridad 3120–3129, QA 3130–3139; Postgres local 5433 (Backend) y 5434 (QA). | Regla 13: evitar choques entre procesos de agentes. | — | Vigente |

## Aprobación del Director (2026-12-21)

- El Director aprobó la etapa 1: stack y costos (A), empezar en Vercel Hobby y pasar a Pro antes de cobrarle a cualquier negocio (B). Las decisiones D-01 a D-14 pasan de "Propuesta" a "Vigente".
- Dominio (C): pendiente, no bloquea.
- Respuestas de producto: todas las propuestas de `docs/specs/v1.md` aceptadas salvo la 17 (plan único, 30 días de prueba, solo lectura al vencer, avisos en el panel, panel super-admin con renovaciones gratis, promociones y auditoría). Detalle en la spec.

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-16 | 2026-12-21 | Toda acción del super-admin se registra en una tabla `admin_audit_log` de solo inserción (actor, acción, negocio, valores antes/después en JSON, fecha). La aplicación no expone actualización ni borrado de esa tabla. | Pedido del Director: trazabilidad de renovaciones y promos. | Logs de texto del hosting (se pierden a la hora en Hobby). | Vigente |
| D-17 | 2026-12-21 | Promociones como registros `promotion` aplicados a una suscripción (tipo `free_months` o `percent_off`, vigencia, nota). Sin códigos de cupón públicos en v1. | Mínimo que no bloquea, sin cobro automático. | Motor de cupones (fuera de v1). | Vigente |

## Etapa 2 (2026-12-21)

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-18 | 2026-12-21 | Tramos de `weekly_schedule` sin superposición con EXCLUDE gist sobre `(professional_id, weekday, tsrange(...))`; `end_time` máximo 23:59:59. | Garantía en la base, igual que los turnos. | Solo validación en servidor. | Vigente |
| D-19 | 2026-12-21 | Slugs reservados = unión de la lista del contrato y de HU-NEG-02 (agrega `cancelar`, `super-admin`); el slug se normaliza (trim + minúsculas) antes de validar. | Coherencia spec/contrato. | — | Vigente |
| D-20 | 2026-12-21 | `admin_audit_log` sin FK a `user` ni `business`; trigger rechaza UPDATE, DELETE y TRUNCATE. | El registro tiene que sobrevivir a borrados. | FK con cascada (alteraría el historial). | Vigente |
| D-21 | 2026-12-21 | Tablas de Better Auth generadas con la CLI vigente `npx auth@latest generate` (el paquete `@better-auth/cli` está deprecado) y ajustadas a mano: `timestamptz` y `session.active_business_id uuid` con FK a `business` (ON DELETE SET NULL). Si se regeneran, reaplicar ajustes (README). | Contrato: fechas con zona y FK al negocio. | — | Vigente |
| D-22 | 2026-12-21 | `subscription_payment`, `free_extension` y `promotion` no llevan `business_id`: solo se acceden desde rutas de super-admin a través de `subscription`. | Son datos de la plataforma, no del negocio; ninguna ruta de panel los modifica. | Agregar `business_id` (redundante). | Vigente |
| D-23 | 2026-12-21 | `typecheck` = `next typegen && tsc --noEmit`; `@types/node` ^24. | Next 16 genera tipos globales; Vitest 5 y Better Auth piden Node ≥ 22. | — | Vigente |
| D-24 | 2026-12-21 | Tokens en `@theme static` (sin `inline`), escalas por defecto de Tailwind vaciadas (colores, tamaños de texto, radios); espaciado con la base de 4px de Tailwind; `--spacing-section: clamp(3rem, 2rem + 4vw, 5rem)`. | Con `inline` las variables de marca no se pueden cambiar por negocio (probado). Vaciar escalas obliga a usar los tokens de DESIGN.md. | `@theme inline`; declarar `--spacing-4/8/...` (rompía la escala). | Vigente |
| D-25 | 2026-12-21 | Geist servido localmente con el paquete `geist` (no Google Fonts). | El build no depende de la red; licencia OFL-1.1 en `docs/ASSETS.md`. | `next/font/google`. | Vigente |

## Decisiones del Director (2026-12-26)

1. Acepta las reservas de Seguridad SEG-E2-01..04 con las fechas de corrección de `docs/PLAN.md`. Merge de `etapa-2/base` a `main` autorizado (merge `ae9b4a7`).
2. El gris del texto secundario se oscurece hasta cumplir AA (4,5:1) también sobre canvas `#f5f5f5`.
3. Los campos de la página pública de reservas van en 16px.
4. Se aprueba el plugin haveIBeenPwned de Better Auth (consulta un servicio externo por k-anonimato).
5. La IP y el user-agent de las sesiones se conservan 30 días como máximo.
6. Pagos postergados sin fecha: precio, cómo paga el negocio, pagos manuales, promociones, "Mi suscripción" y seña del cliente final. Preguntas A, B, D, E, F y G diferidas con ese bloque; H, I y J según la propuesta del PO; C (dominio) sigue pendiente.

Interpretación del Líder (no del Director; informada al Director): sin forma de pagar, el vencimiento de la prueba no bloquea a ningún negocio. Se difieren también los avisos de suscripción y el modo solo lectura (HU-SUS-02..05). Se conservan `trial_ends_at` y, para la etapa 9, el super-admin sin pagos (listado, detalle, días de prueba, extensión gratuita, auditoría). Las tablas `subscription_payment` y `promotion` se conservan en el esquema, sin endpoints.

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-26 | 2026-12-26 | Si haveIBeenPwned no responde (timeout o error), el registro y el cambio de contraseña SIGUEN si cumplen el largo mínimo (fail-open); se registra un aviso en el log del servidor sin la contraseña ni su hash. | Un servicio externo caído no debe impedir que un negocio se registre; la verificación es una capa extra sobre el largo mínimo y el límite de intentos. | Fail-closed (bloquea registros cuando el servicio falla). | Vigente |
| D-27 | 2026-12-26 | Emails y almacenamiento de imágenes con adaptadores intercambiables: en local, el email se guarda en una bandeja de salida (`.data/outbox/`, ignorada por git) y las imágenes en `.data/uploads/` servidas por una ruta de la app; Resend y Vercel Blob se conectan cuando haya cuentas. | Sin cuentas externas en esta etapa; el resto del código no depende del proveedor. | Conectar Resend/Blob ya (requiere cuentas). | Vigente |
| D-28 | 2026-12-26 | Trabajo en paralelo: Frontend (dirección de arte) en el checkout principal, rama `etapa-3/direccion-de-arte`, temporales con prefijo `fe-`; Backend (API etapas 4–5) en el worktree `C:\Users\facundo\Desktop\tiendas web\BENi-wt-backend`, rama `etapa-4-5/api`, temporales con prefijo `be-`, dependencias instaladas en el worktree. | Regla de frentes paralelos; no tocan los mismos archivos. | — | Vigente |

## Etapas 4–5 (2026-12-26)

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-29 | 2026-12-26 | `brandStrong` debe llegar a ≥ 3:1 sobre `#ffffff` Y sobre canvas `#f5f5f5` (se calcula contra el más exigente, el canvas). | Frontend midió que `#a19500` da 2,83:1 sobre canvas: el foco y los bordes de la página pública (fondo gris) no cumplían. Corrige el contrato §2. | Calcular solo contra blanco. | Vigente |
| D-30 | 2026-12-26 | `brandForeground`: si ni `#ffffff` ni `#0a0a0a` llegan a 4,5:1 (franja ~`#777777`), se usa `#000000`. | Matemáticamente imposible con `#0a0a0a` en esa franja (medido por Backend). | — | Vigente |
| D-31 | 2026-12-26 | Slugs reservados: se suman `media` e `invitacion`. | Chocan con rutas de la app. | — | Vigente |
| D-32 | 2026-12-26 | Largos de texto: rige el contrato y la base (nombre de negocio 80, descripción de negocio 500, descripción de servicio 300) sobre los valores de la spec. | Una sola fuente; diferencias menores. Se avisa al PO. | — | Vigente |
| D-33 | 2026-12-26 | `published_at` se fija al crear el negocio (el alta ya exige email verificado). | Modelo: se publica cuando el dueño verificó su email. | Dejarlo en null. | Vigente |
| D-34 | 2026-12-26 | haveIBeenPwned envuelto: timeout 3 s y fail-open (el plugin oficial es fail-closed). Bloqueo por cuenta propio con tabla `login_attempt`. | D-26; Better Auth no trae bloqueo por cuenta para email y contraseña. | — | Vigente |
| D-35 | 2026-12-26 | Límite de altas de negocio: 3 por usuario cada 24 h. | Evitar el acaparamiento de slugs (riesgo informado por Backend). | Sin límite. | Vigente |

## Decisiones del Director (2026-12-26, segunda tanda)

- Dirección de arte APROBADA ("apruebo el diseño, sigamos"): las 22 decisiones de `docs/design/direccion-de-arte.md` §10 con sus propuestas, incluidos 16px en el panel en celular (6), "próximo lugar libre" (7) y cantidad de lugares por día (10), que se agregan al contrato de disponibilidad de la etapa 6. Merge de `etapa-3/direccion-de-arte` a `main` autorizado.
- Observaciones del Director sobre las capturas, a resolver en las pantallas reales: quitar o darle sentido al ícono tipo radio de la tarjeta "Próximo lugar libre"; en la agenda de escritorio el nombre del servicio no puede quedar cortado (probar turnos de 15, 30, 45 y 60 min).
- Pregunta K APROBADA según la propuesta: un negocio `suspendida` no recibe reservas nuevas y el panel del dueño queda en solo lectura (bloqueado también en el servidor); los turnos existentes se mantienen. Solo aplica a `suspendida`; el fin de prueba no bloquea. Pantalla y acción de suspender: etapa 9. La API pública de reservas (etapa 6) y las escrituras del panel deben rechazar desde ya, con pruebas.
- El merge del backend 4–5 a `main` requiere los veredictos y el OK del Director; mientras tanto se integra en una rama de integración.

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-36 | 2026-12-26 | En producción la app no arranca sin `TRUSTED_IP_HEADER` (SEG-E45-01); en desarrollo, aviso. | Sin IP confiable un atacante bloquea login y registro de toda la plataforma. | Solo aviso en el log. | Vigente |
| D-37 | 2026-12-26 | Logger de Better Auth que solo registra código de Postgres y restricción (SEG-E45-02); `verification.storeIdentifier: "hashed"` (SEG-E45-03); `name` de usuario 1–80 (SEG-E45-04); aviso por email al bloquearse una cuenta, con link a restablecer contraseña (SEG-E45-05); clave de `login_attempt` con HMAC (SEG-E45 informativo 09). | Hallazgos bajos de Seguridad, baratos de corregir ahora. | Diferir. | Vigente |

## Correcciones de QA de las etapas 4–5 (2026-12-26)

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-38 | 2026-12-26 | Teléfonos argentinos según CA-TEL-01..11 del PO (consultado el 2026-12-26): `+54 9` → celular; `+54` sin 9 → fijo (sin agregar 9); nacional con 15 → celular; nacional sin 15 → celular; sin código de área → rechazo. Campo `whatsapp` del negocio: un fijo se rechaza ("WhatsApp necesita un número de celular. Escribilo así: 11 5555-0000 o +54 9 11 5555 0000"); campo `phone`: acepta fijos. | QA OBS-4: los fijos con +54 quedaban convertidos en celulares inexistentes. | Agregar siempre el 9. | Vigente |
| D-39 | 2026-12-26 | Identidad del cliente: nueva columna `client.phone_key` (los 10 dígitos de área+número, sin 54 ni 9) con único `(business_id, phone_key)`; la búsqueda/unificación usa `phone_key`. Si el cliente ya existe como celular (`+549…`) se conserva el `+549…`. | Evita dos fichas para el mismo número escrito con y sin 9 (CA-TEL-07/08). | Unificar por `phone_e164`. | Vigente |
| D-40 | 2026-12-26 | Las mutaciones JSON de `/api/v1` exigen `Content-Type: application/json` (si no, `415 UNSUPPORTED_MEDIA_TYPE`); las subidas exigen `multipart/form-data`. | QA OBS-3: defensa extra contra CSRF con formularios simples. | Aceptar cualquier tipo. | Vigente |
| D-41 | 2026-12-26 | Matriz 2.1 de la spec (aprobada) rige sobre el contrato: el profesional con login puede leer y editar SU horario semanal (`GET/PUT /professionals/{suId}/schedule`); sobre otro profesional, 403 (mismo negocio) o 404. | QA OBS-1. | — | Vigente |
| D-42 | 2026-12-26 | Campo `suspended: boolean` en `GET /panel/me` (por membresía) y en `BusinessDto`. | El panel tiene que avisar el modo solo lectura antes de que el usuario intente escribir. | — | Vigente |
| D-43 | 2026-12-26 | Caracteres de control (incluido NUL `\u0000`) en cualquier texto de entrada → `400 VALIDATION_ERROR` en el borde (esquemas Zod comunes), nunca 500. | QA-E45-01. | — | Vigente |
| D-44 | 2026-12-26 | `request-password-reset` sin `redirectTo` usa por defecto `/ingresar/restablecer`; un `redirectTo` ajeno al origen de la app se rechaza. | QA-E45-02. | Exigir el campo. | Vigente |

Abiertas para el Director (no cambiar el comportamiento actual hasta que conteste): SEG-E45-12 (dueño suspendido creando otro negocio) y si un profesional puede borrar bloqueos de su agenda creados por el dueño. Pregunta nueva, no bloquea: ¿se aceptan teléfonos extranjeros de clientes? Hoy solo se aceptan argentinos. Diferido con pagos: QA OBS-2 (estado `cancelada`).

## Etapa 6 (2026-12-26)

| ID | Fecha | Decisión | Motivo | Alternativas descartadas | Estado |
|---|---|---|---|---|---|
| D-45 | 2026-12-26 | `src/proxy.ts` (Next 16) limitado a `/:slug` y `/:slug/reservar`: si el slug no cumple el formato de `parseSlug`, es reservado o no existe un negocio con ese slug, responde 404 antes de renderizar. La existencia se consulta con un servicio liviano (`slugExists`) con caché en memoria corta (60 s para positivos, 10 s para negativos). | Con `cacheComponents` la página ya envió 200 antes de `notFound()`; un slug inexistente o rutas como `/package.json` deben dar 404 real (tests de QA y RNF-SEG-07). Es la opción que propone la documentación de Next 16. | Aceptar 200 + noindex; desactivar `cacheComponents`. | Vigente |
| D-46 | 2026-12-26 | Anticipación máxima: el último día reservable es hoy + `maxAdvanceDays − 1` (contrato), aunque HU-DIS-04/CL-04 admitirían hoy + N. | Contrato vigente; diferencia de un día, anotada para el PO. | — | Vigente (a revisar con el PO) |
| D-45b | 2026-12-26 | Mecanismo final de D-45: el proxy marca el pedido con `x-beni-slug-inexistente` (descartando la que mande el cliente) y `next.config.ts` lo reescribe a una ruta inexistente, de modo que Next responde 404 con `src/app/not-found.tsx` (texto en español, sin color de marca). | `NextResponse.rewrite` entraba en bucle con `-H 127.0.0.1` y `next({status:404})` era pisado por el render (probado por Backend). Volver a probar al actualizar Next y en el primer preview. | — | Vigente |
| D-47 | 2026-12-26 | SEG-E6-02: una reserva anónima NO modifica la ficha del cliente existente (nombre/email). El turno guarda `client_name` y `client_email` usados en esa reserva (CL-12); confirmaciones y el reintento idempotente usan los datos del turno. Migración nueva. | Quien conoce un teléfono podía reescribir la ficha y obtener el `appointmentId` de la víctima. | Actualizar la ficha (contrato anterior). | Vigente |
| D-48 | 2026-12-26 | SEG-E6-03: el chequeo de `maxFuturePerPhone` va después de validar horario y anticipación. SEG-E6-06: caché del proxy separada para negativos, con LRU, y límite por IP para respuestas 404 del proxy (60/min). | Menos enumeración y menos carga en la base. | — | Vigente |
| D-49 | 2026-12-26 | SEG-E6-07 (CSP completa con `script-src` y nonces compatible con PPR) se difiere a "antes del primer despliegue", junto con las demás tareas de despliegue. | Requiere probar nonces con `cacheComponents`; sin despliegue no hay exposición. | Hacerla ahora. | Vigente |
| D-50 | 2026-12-26 | SEG-E6-14 (el 429 del proxy corta negocios reales detrás de una IP compartida): antes del primer despliegue, el proxy consulta un conjunto en memoria de slugs existentes refrescado cada 60 s, y el límite por IP solo se aplica a slugs que no están en ese conjunto. | Que un vecino de CGNAT no deje sin página a un negocio real. | Dejarlo como está. | Pendiente (antes de desplegar) |

## Decisiones del Director (2026-12-26, tercera tanda)
| ID | Fecha | Decisión | Motivo | Alternativas | Estado |
|---|---|---|---|---|---|
| DIR-01 | 2026-12-26 | Un dueño con un negocio `suspendida` NO puede crear otro negocio (servidor y pantalla). Responde SEG-E45-12. | Decisión del Director. | Permitirlo (comportamiento anterior). | Vigente |
| DIR-02 | 2026-12-26 | Un profesional solo puede borrar los bloqueos de su agenda que cargó él mismo; no los que cargó el dueño. Se guarda quién creó cada bloqueo; los bloqueos viejos sin autor se tratan como no borrables por el profesional (el dueño sí puede). | Decisión del Director. | Permitirlo (comportamiento anterior). | Vigente |
| DIR-03 | 2026-12-26 | Solo teléfonos argentinos por ahora (clientes, negocio y WhatsApp). | Decisión del Director; cierra la pregunta abierta de `docs/specs/telefonos.md`. | Aceptar internacionales. | Vigente |
| DIR-04 | 2026-12-26 | Un ícono distinto por rubro (barbería, uñas, pestañas y cejas, estética, peluquería, otro). | Decisión del Director (antes: tijera para todos). | — | Vigente |
| DIR-05 | 2026-12-26 | Alta de dueños de negocio solo por invitación por email (el Director lo explicó: "es el dueño del negocio amigo"; también "solicitar acceso" que el Director acepta desde su panel admin; la cuenta la crea el invitado al aceptar). Spec: `docs/specs/invitaciones-duenos.md`. Se construye con las propuestas del PO y las marcas [REF] (CUITTRAK), a confirmar por el Director. | Palabras del Director: "tiene que ser a través de mail por invitación. Cuando lleguemos a esa parte, avísame". | — | Vigente (en construcción) |

## Etapa 7 (2026-12-26)
| ID | Fecha | Decisión | Motivo | Alternativas | Estado |
|---|---|---|---|---|---|
| D-51 | 2026-12-26 | Link de gestión: token de 32 bytes aleatorios (base64url, 43 caracteres), en la base solo su SHA-256 (D-11). Un turno puede tener varios tokens vigentes (uno por email enviado y el de la pantalla de confirmación); solo reprogramar revoca los demás (el usado en el pedido sigue válido) y emite uno nuevo; cancelar no revoca: el link queda de solo lectura (ajuste por la revisión de Backend, B1/B9). Vence a `ends_at` + 7 días (P27). | El token guardado con hash no se puede volver a poner en un recordatorio; emitir uno por email evita guardar tokens en claro. | Guardar el token cifrado. | Vigente |
| D-52 | 2026-12-26 | El reintento idempotente de `POST /appointments` (D-47) NO devuelve link de gestión (`manageUrl: null`). | Quien conoce los datos exactos de la víctima en esos 10 minutos podría cancelarle el turno. | Emitir un token nuevo en el reintento. | Vigente |
| D-53 | 2026-12-26 | Cola de emails: tabla `notification`; los inmediatos se intentan al terminar la operación y los pendientes o fallidos los procesa `POST /api/cron/notifications` (Bearer `CRON_SECRET`, `FOR UPDATE SKIP LOCKED`, lotes de 50). 1 envío + 3 reintentos (esperas de 1, 5 y 30 min) con reclamo por arriendo (`next_attempt_at`) compartido por envío inmediato y cron; después queda `fallido` (HU-EML-06). Garantía "al menos una vez". En local, un script corre el cron cada minuto. | Encolado inmediato y recordatorios sin servicio externo. | Cola externa (requiere cuenta). | Vigente; el programador del cron en producción se define antes de desplegar (Vercel Hobby solo permite cron diario) |
| D-54 | 2026-12-26 | Límites de emails que no cambian la experiencia (para no agrandar SEG-E6-04): los emails de la etapa 7 van solo al email guardado en el turno o a los destinatarios del negocio; dedupe por evento; tope de 10 emails al cliente por dirección y negocio cada 24 h (el excedente queda `cancelado` con motivo `tope_destinatario`); acciones por link limitadas a 10 por token por hora y 30 por IP por minuto. | Que un tercero no use cancelaciones o reprogramaciones para mandar emails en masa. | — | Vigente |
| D-55 | 2026-12-26 | Con un negocio `suspendida` (pregunta H/K) o con las reservas online pausadas, el link de gestión permite cancelar pero no reprogramar. | Reprogramar ocupa un hueco nuevo, como una reserva. Lo de "pausada" es interpretación del Líder: se informa al Director. | Permitir reprogramar con pausa. | Vigente (a confirmar por el Director) |
| D-56 | 2026-12-26 | El turno guarda si el profesional lo eligió el sistema (`professional_auto`), para que al reprogramar el cliente vuelva a ver "cualquiera" (HU-GES-03). | La spec lo pide y el dato no existía. | — | Vigente |
| D-57 | 2026-12-26 | Además del límite por token, las acciones por link se limitan a 10 por turno por hora (clave: id del turno), y los avisos al negocio por turno a 10 cada 24 h. | Reprogramar entrega un link nuevo y permitía encadenar links para saltear el límite por token (informe de Backend). | Solo límite por IP. | Vigente |
| D-58 | 2026-12-26 | SEG-E7-01 aceptado: el link usado para reprogramar sigue válido (D-51/F10). La URL vieja queda en el historial del mismo navegador, que ya tiene la nueva; revocarla en el primer uso del link nuevo agrega estado y casos de borde sin bajar el riesgo real. SEG-E7-02 y SEG-E7-05 aceptados como informativos. SEG-E7-03 (largo mínimo de `CRON_SECRET`) y SEG-E7-04 (remitente y "responder a") pasan a la lista de antes de desplegar. | Informe `docs/security/etapa-7.md`. | Revocar el link usado (opción b). | Vigente |
| D-59 | 2026-12-26 | Las 4 vulnerabilidades moderadas de `npm audit` (GHSA-67mh-4wv8-2f99, `esbuild` 0.18.20 vía `drizzle-kit` → `@esbuild-kit/*`) se aceptan: solo afectan al servidor de desarrollo de esbuild, que BENi no usa, y no llegan al build de producción. No usar `npm audit fix --force` (baja drizzle-kit a 0.18.1). Revisar con drizzle-kit 1.0 estable. | Análisis de Seguridad, `docs/evidencia/etapa-7-seg-npm-audit.txt`. | Override de esbuild. | Vigente |

## Alta de dueños por invitación (2026-12-26)
| ID | Fecha | Decisión | Motivo | Alternativas | Estado |
|---|---|---|---|---|---|
| D-60 | 2026-12-26 | PA-6: el link de invitación se gasta al crear o habilitar la cuenta, no al tocar "Continuar". "Continuar" solo muestra el formulario. | Cumple el objetivo pedido (que un antivirus o vista previa no lo gaste) sin dejar invitaciones trabadas si la persona abandona el formulario (problema real documentado en la referencia). Se aparta del texto de la consigna ("recién ahí se usa"): se informa al Director. | Gastarlo en "Continuar" con sesión de formulario de 1 h. | Vigente (a confirmar por el Director) |
| D-61 | 2026-12-26 | Cierre del registro en el servidor con un hook de Better Auth (`databaseHooks.user.create.before`): solo se crea una cuenta si (a) la crea el propio servidor al activar una invitación de dueño, o (b) el email tiene una invitación de profesional vigente (HU-INV-13). Habilitación de dueño en `user.can_own_business`; las cuentas existentes al migrar quedan habilitadas salvo las que solo son profesionales (PA-9). | Una sola regla, en el dueño de la creación de usuarios, cubre `/api/auth/sign-up/email` y cualquier otra vía. | Bloquear solo la ruta HTTP. | Vigente |
| D-62 | 2026-12-26 | B12: crear la cuenta de un profesional exige el token de su invitación además del email. B13: el tope global de pedidos de acceso cuenta todos los pedidos válidos procesados, no solo los guardados. | Evitar que alguien que conoce el email invitado cree la cuenta antes y que el tope revele si un email se guardó. | Solo email; contar guardados. | Vigente |
| D-63 | 2026-12-26 | El tope global de pedidos de acceso usa una ventana fija de 1 hora (como los demás límites), no "los últimos 60 minutos" de CA-02.7: en el borde entre dos ventanas pueden entrar hasta 60. Cuenta todo pedido válido procesado (D-62). | Reutiliza el mecanismo de rate limit existente; diferencia sin impacto real. | Ventana deslizante con marca por pedido. | Vigente |
| D-64 | 2026-12-26 | Auditoría de invitaciones: SEG-INV-01, la trampa no cuenta en el tope global y el límite por IP pasa a ser por red (/24 IPv4, /64 IPv6), 5 por hora. SEG-INV-02, `requireSuperAdmin` exige sesión de menos de 12 h. SEG-INV-04, `/ingresar` con `Referrer-Policy: no-referrer` y `no-store`; el token en la URL del hosting queda con I15 (antes de desplegar). SEG-INV-05, el backfill de la 0010 no habilita al super-admin y `createBlockedReason` lo contempla. SEG-INV-06, `/admin` no muestra títulos a quien no es admin. SEG-INV-07, tope global de auditoría de rechazos. SEG-INV-03, la guía indica configurar el 2FA apenas se crea el admin. | Informe `docs/security/invitaciones-duenos.md`. | Aceptar los riesgos. | Vigente |
| D-65 | 2026-12-26 | SEG-INV-01 residual (el tope global de "Solicitar acceso" se puede agotar con 6 redes por hora): riesgo aceptado por el Líder hasta que el Director decida la defensa anti-bots junto con SEG-E6-05 (no expone datos; el Director puede invitar directo). SEG-INV-08 (`/admin` sin sesión redirige a ingresar) aceptado. `/ingresar/restablecer` con cabeceras privadas pasa a la lista de antes de desplegar (I15). | Re-auditoría `docs/security/invitaciones-duenos.md`. | Subir el tope con desafío anti-bots (decisión del Director). | Vigente (a revisar con el Director) |

## Decisiones del Director (2026-12-26, cuarta tanda)
| ID | Fecha | Decisión | Motivo | Alternativas | Estado |
|---|---|---|---|---|---|
| DIR-06 | 2026-12-26 | QR al configurar la verificación en dos pasos del super-admin, manteniendo la clave para escribir a mano. Se autoriza la librería necesaria (verificar existencia, licencia y mantenimiento); el QR se genera localmente y el secreto nunca va a un servicio externo ni a logs. | Decisión del Director. | Solo clave manual. | Vigente |
| DIR-07 | 2026-12-26 | Retención de 6 meses para emails enviados (`notification`) y pedidos de acceso descartados; después se borran con el mantenimiento existente. No se borra nada que necesiten turnos vigentes ni la auditoría. | Decisión del Director (cierra PA-7 / B16). | 12 meses. | Vigente |
| DIR-08 | 2026-12-26 | Contacto de soporte provisorio: `facu785@gmail.com`, donde un texto dice "Escribinos". Definido en un solo lugar configurable (cambia antes de publicar). No se usa como remitente, cuenta ni dato de prueba, y no se le envía nada. | Decisión del Director. | — | Vigente (provisorio) |

## Etapa 8 (2026-12-26)
| ID | Fecha | Decisión | Motivo | Alternativas | Estado |
|---|---|---|---|---|---|
| D-66 | 2026-12-26 | Los turnos `asistio` siguen ocupando su horario; `no_vino` lo libera (spec 02.6 y 04.4, ajuste por BE-1): la restricción de exclusión y el motor de disponibilidad usan `confirmado` y `asistio` (una sola constante). | Riesgo 1 de la spec de la etapa 8: marcar "Vino" un turno en curso liberaba el hueco. | Solo `confirmado`. | Vigente |
| D-67 | 2026-12-26 | Anonimizar cliente: `client.phone_e164` nullable con `anonymized_at` (CHECK), datos personales borrados de ficha, turnos, emails y links; se conservan fecha, servicio, profesional, precio y estado; exige cancelar antes los turnos futuros. | P15 y riesgo 2 de la spec. | Borrar filas (pierde estadísticas). | Vigente |
| D-68 | 2026-12-26 | Mover un turno desde el panel no revoca los links del cliente (el link siempre muestra el estado actual); si tiene email, recibe la reprogramación con link nuevo. Se aparta de PP-16. | Que un cliente sin email no pierda el acceso a su turno. | Revocar (PP-16). | Vigente (a confirmar por el Director) |
| D-69 | 2026-12-27 | Meta de HU-PAN-01 (día con 50 turnos en menos de 2 s): se mide con el build de producción en local, Chromium, sin limitar red ni CPU, desde la navegación hasta las 50 tarjetas (cumple: mediana 134–213 ms), y el tramo pedido-de-agenda→tarjetas también con CPU ×4 y red lenta (~0,34 s). La carga completa con red lenta (~2,4 s, dominada por el JS del panel y la fuente, y `/me` y `/agenda` en serie) queda para la etapa 10 (rendimiento). | Regla 17: condiciones de medición explícitas. | Optimizar ahora. | Vigente |
