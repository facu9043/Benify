# QA: alta de dueños por invitación

Fecha: 2026-12-26. Rama `invitaciones/duenos`, código de app en `c861eed`. Pruebas en `6930439` y `6f27c99`.

## Veredictos por alcance

| Alcance | Veredicto | Motivo |
|---|---|---|
| Invitaciones (HU-INV-01..16) | **APROBADO** | Los criterios de aceptación probados se cumplen. Sin defectos bloqueantes ni altos. Quedan QAI-01 (Baja) y QAI-02 (Media). |
| Guía `docs/PROBAR-EN-TU-PC.md` | **RECHAZADO** | GUIA-01 (Alta): siguiendo el texto al pie de la letra, el link de invitación no funciona. |

QAI-02 incumple una línea de requisitos no funcionales (§5.3, "errores asociados al campo y anunciados"), no un CA. No lo tomé como bloqueante; si el Líder considera §5.3 criterio de salida, el veredicto de invitaciones pasa a Rechazado.

Las reservas de Seguridad (`docs/security/invitaciones-duenos.md`) no se evaluaron.

## Resumen de ejecución

| Suite | Resultado | Evidencia |
|---|---|---|
| `npm run lint` / `typecheck` | exit 0 | `docs/evidencia/invitaciones-qa-suites.txt` |
| `npm test` | 278 de 278 | idem |
| `npm run test:db` | 498 de 498 | idem |
| `npm run test:e2e` (escritorio, Pixel 7, iPhone 13) | 323 pasadas, 157 salteadas, 0 rojas. Incluye QAI-01 y QAI-02 como fallas esperadas (`test.fail`) | `invitaciones-qa-e2e.txt` |
| E2E de Frontend (1280 y 375) | 68 pasadas, 6 salteadas | `invitaciones-qa-e2e-frontend.txt` |

Las salteadas son por proyecto: las pruebas de puro HTTP corren una sola vez, en escritorio.

## Cambios a las pruebas existentes (registro cerrado)

- `support/actor.ts`: `registerVerified` usa `registerOwner`. `signUpInvited` hace el registro real de un profesional con su token.
- `auth.spec.ts`: cada sign-up lleva una invitación de profesional y su token. Las afirmaciones no cambiaron; en el enlace de verificación se agregó `expect(up.status).toBe(200)`.
- `flujo-dueno.spec.ts`: `/me` espera los campos nuevos; los dos profesionales invitados se registran con su token.
- `support/db.ts`: `Tracker.cleanup` borra por id pedidos e invitaciones de dueño.

## Cobertura por criterio

"QA" = `tests/e2e/qa-invitaciones.spec.ts`. "FE" = `tests/e2e/frontend/invitaciones.spec.ts`.

| HU | Qué se probó | Resultado | Dónde |
|---|---|---|---|
| 01 Registro cerrado | Sign-up directo: email nuevo, existente, invitado como dueño, con su token de dueño y con campos extra; respuesta única, sin cuenta ni email. `/registro` sin contraseña. Alta sin habilitación rechazada | Cumple | QA, FE |
| 02 Solicitar acceso | Repetido, mayúsculas y espacios, dueño, profesional, trampa, descartado que vuelve a pedir, 8 inválidos, respuesta idéntica y piso de 400 ms, sin email, doble clic, sin conexión | Cumple | QA, FE |
| 02.8 Pedidos en masa | 100 simultáneos: 30 con 202, 70 con 429, 30 filas | Cumple | QA |
| 03 2FA | Configuración, código, código de respaldo de un solo uso, 5 fallos bloquean aunque el sexto sea bueno, sin segundo factor no hay acceso | Cumple | QA, FE |
| 04 Ver pedidos | Filtros, contadores, "Ya tiene cuenta", vacíos, error con "Reintentar", vacío real en base nueva | Cumple | FE, QA, guía |
| 05 Invitar o descartar | Invitar, descartar (motivo corto), ya resuelto, invitación ya existente deja el pedido Nuevo | Cumple | QA, FE |
| 06 Invitar por email | Con y sin cuenta, repetida, de un dueño, marca el pedido, 4 simultáneos dan 1 invitación y 1 email | Cumple. El aviso de "ya tiene cuenta" sale después de enviar (B14, decisión del Líder) | QA, FE |
| 07 Pendientes | Vencida, No se pudo enviar (falla real de la bandeja), reenviar, 4.º reenvío frenado, solo vale el último link, cancelar, ya no pendiente | Cumple | QA, FE |
| 08 Abrir sin gastar | Vista previa repetida, Continuar y recarga | Cumple | FE, QA |
| 09 Crear cuenta | Una cuenta verificada y habilitada, sin otro email; contraseña corta y filtrada, nombre vacío o de 81; email ajeno ignorado; 3 activaciones simultáneas dan 1 éxito; cancelada, reenviada o vencida con el formulario abierto; otra sesión; atrás; doble clic | Cumple | QA, FE |
| 10 Cuenta existente | Profesional a dueño, "Olvidé mi contraseña" y volver al link, nombre sin cambios, dos membresías | Cumple | QA, FE |
| 11 Link que no sirve | Vencido, cancelado, usado, reemplazado, inventado; bordes 23 h 59 (sirve) y 24 h 1 (no) | Cumple | QA, FE |
| 12 Alta y prueba | 30 días desde el alta, precarga, vuelve al alta, 3 negocios y el 4.º rechazado (429) | Cumple. 12.5 lo cubre `solo-lectura.spec.ts` | QA |
| 13 Profesional invitado | Sin token, token falso, vencido, email ajeno: mismo 403. Con su token crea cuenta no habilitada y sigue verificando email | Cumple | QA, FE |
| 14 Lo existente | Ingreso, recuperación, cuenta sin verificar, reset de email invitado; reserva, reprogramación y cancelación por link | Cumple | QA, suites previas |
| 15 Primer super-admin | Sin TTY se niega; preguntas, validaciones, repetición, segundo intento rechazado; la contraseña no aparece en la salida | Cumple con TTY simulada (ver "No probado") | guía |
| 16 Auditoría | Invitar, pedido a invitado, aceptar e intento no autorizado quedan registrados; sin token, link ni contraseña; no se puede borrar | Cumple | QA, `test:db` |
| Sesión 12 h (D-64) | 11 h 59 entra; 12 h 1 da 401 y lleva a ingresar | Cumple | QA |
| No admin | Visitante y dueño: 404 en las 7 rutas de admin, sin datos | Cumple | QA, FE |

Accesibilidad: axe sin violaciones serias en las pantallas nuevas; teclado completo con foco visible en "Solicitar acceso" y en la invitación; 360 px sin scroll horizontal salvo QAI-01.

Rendimiento: `/admin` con 500 pedidos cargó en 229 a 239 ms (`next start` local, escritorio, sin throttling; `invitaciones-qa-mediciones.txt`). No mide red real ni celular.

## Defectos

### QAI-01: el aviso de invitación enviada desborda la pantalla
- Severidad: Baja. Dueño: Frontend.
- Dónde: `/admin/invitaciones` y `/admin`, aviso "Invitación enviada a {email}."
- Pasos: 1. Ventana de 360 px. 2. Invitar por email a `maria.fernanda.gonzalez.barberia.<sufijo>@gmail.example.com` (59 caracteres). 3. Mirar el aviso.
- Esperado (§5.3): usable a 360 px sin scroll horizontal.
- Obtenido: el email no corta; el documento mide 487 a 490 px. Las filas de la lista sí cortan.
- Evidencia: `docs/evidencia/invitaciones-qa-aviso-360-email-comun.png`, `invitaciones-qa-mediciones.txt`; prueba QAI-01.

### QAI-02: los errores del formulario no se anuncian
- Severidad: Media. Dueño: Frontend.
- Dónde: `/registro`; el componente `Campo` (`src/ui/components.tsx`) también lo usan la invitación y el ingreso.
- Pasos: 1. Abrir `/registro`. 2. Con un lector de pantalla o teclado, activar "Enviar pedido" sin completar.
- Esperado (§5.3): "errores asociados al campo y anunciados".
- Obtenido: quedan asociados (`aria-describedby`, `aria-invalid`), pero no hay región viva y el foco se queda en el botón. No se escucha nada.
- Evidencia: anotación `errores-anunciados` en `invitaciones-qa-mediciones.txt`; prueba QAI-02. Verificado en el árbol del navegador, no con un lector real.

### GUIA-01: la instrucción para copiar el link da un link roto
- Severidad: Alta (traba el paso central de la guía para alguien no técnico). Dueño: Backend.
- Dónde: "Como el amigo que acepta la invitación", paso 2.
- Pasos: 1. Invitar. 2. Abrir el archivo de `.data\outbox`, línea `"text"`. 3. Copiar "desde `http://127.0.0.1:3100/` hasta antes de las comillas". 4. Pegar en incógnito.
- Esperado: "Te invitaron a BENi".
- Obtenido: 404 "No encontramos este negocio". Después del link vienen `\n\nEl link vence en 24 horas...` dentro de las mismas comillas: se copian 184 caracteres en vez de 84.
- Evidencia: `invitaciones-qa-guia.txt`, `invitaciones-qa-guia-link-literal.png`.
- Corrección propuesta: "Copiá el link desde `http://127.0.0.1:3100/` hasta antes de `\n\n` (las barras no van)". Mejor todavía: un comando que imprima el último link.

### GUIA-02: la guía depende de un valor de `.env.local` que no dice
- Severidad: Media, condicionada. Dueño: Líder (revisar) y Backend.
- Obtenido: con `BETTER_AUTH_URL=http://localhost:…` (lo que trae `.env.example`) y la app abierta en `127.0.0.1` como dice la guía, ingresar da 403 `INVALID_ORIGIN` y la pantalla muestra "Algo salió mal. Probá de nuevo.". Además los links de los emails saldrían con `localhost`.
- No verificado en la carpeta del Director (no la leí). **Antes de entregarle la guía:** comprobar que su `.env.local` diga `BETTER_AUTH_URL=http://127.0.0.1:3100`.
- Corrección propuesta: poner `127.0.0.1` en `.env.example`.
- Evidencia: `invitaciones-qa-guia.txt`, bloque "Si .env.local trae localhost".

## Resultado de la guía, paso por paso

Base nueva en un proyecto Docker propio y clon limpio; puerto **3135** en lugar de 3100 (`npm run dev -- -p 3135`).

| Paso | Resultado |
|---|---|
| Rama | El comando funciona en el clon. En la PC del Director, `BENi` está en `integracion/v1` y `invitaciones/duenos` está tomada por el worktree: el Líder tiene que dejarla lista antes (no se puede hacer checkout mientras siga ahí) |
| `npm ci`, `db:up`, `db:migrate`, `db:seed`, `dev`, `cron:local` | Bien |
| `admin:crear` | Bien con TTY simulada |
| Ingreso y 2FA con la clave escrita | Bien, 10 códigos de respaldo |
| Reserva en los 3 demo, cancelar por link, `/no-existe` | Bien (reprogramar lo cubren las E2E) |
| Pedir acceso, Invitar, "Invitar por email" | Bien |
| Copiar el link del outbox | **Falla (GUIA-01)** |
| Continuar, crear cuenta, alta, agenda "Próximamente" | Bien, con el link cortado a mano |
| Servicios, horarios, bloqueos, equipo, color | Las secciones existen; servicio y horario se cargaron por la API de la sesión |
| Reserva en la página propia | Bien |
| `db:down` y `db:up` | Bien, los datos quedan |

Sugerencia informativa: si la base del Director ya tiene una cuenta con su email, `admin:crear` la rechaza (CA-15.4, leído en `src/server/admin-bootstrap.ts`, no reproducido). Conviene que la guía diga que use un email sin cuenta.

## Preexistente (no cambia el veredicto)

| Qué | Severidad |
|---|---|
| `Campo` no anuncia errores en ningún formulario del panel (viene de `67f5ac8`); las pantallas nuevas lo heredan (QAI-02) | Media |
| `.env.example` usa `localhost` y las guías `127.0.0.1` (GUIA-02) | Media |
| `npm ci` informa 4 vulnerabilidades moderadas (ya revisadas por Seguridad en la etapa 7) | Para Seguridad |
| `next build` chequea los tipos de `tests/`: un error en una prueba rompe el build | Baja, Líder |
| El `.env.local` del worktree conserva `SEED_ADMIN_*`, que ya no se usan | Informativa |

## No probado

- Emails reales ni el criterio de "sale en menos de 1 minuto" con un proveedor (no hay proveedor).
- `admin:crear` en una terminal real de Windows: que la contraseña no se vea al teclear. Lo probé con una TTY simulada (`tests/qa-guia/`).
- Lector de pantalla real, Safari/WebKit, Firefox y celulares físicos (iPhone 13 es emulado en Chromium).
- Aplicación de la migración 0010 sobre los datos del Director (el backfill lo cubre `test:db`).
- CA-02.2: del tiempo parejo solo comprobé el piso de 400 ms; el análisis es de Seguridad.

## Riesgos

- El recorrido real del amigo depende de conectar emails y publicar: hoy no le llega nada.
- Los códigos de respaldo son la única recuperación del único super-admin.
- La corrida de la guía consultó haveibeenpwned (solo el prefijo de 5 caracteres de contraseñas ficticias); las E2E usan el doble local.

## Cómo reproducir

```bash
docker compose --profile test up -d --wait db db-test
docker compose exec db psql -U beni -d postgres -c "create database beni_qa_inv owner beni_owner"
DATABASE_URL_OWNER=postgres://beni_owner:beni_owner_dev_only@localhost:5433/beni_qa_inv npm run db:migrate
DATABASE_URL=postgres://beni_app:beni_app_dev_only@localhost:5433/beni_qa_inv npm run db:seed
npm run lint && npm run typecheck && npm test && npm run test:db
export E2E_DATABASE_URL=postgres://beni_app:beni_app_dev_only@localhost:5433/beni_qa_inv
npm run test:e2e
npx playwright test -c playwright.frontend.config.ts
```

Guía (app ya levantada en 3135 y `admin:crear` hecho): `node tests/qa-guia/admin-crear.mjs <carpeta> <respuestas.json>` y `node tests/qa-guia/guia.mjs <repo> <carpeta> <carpeta-de-capturas>`.

Las pruebas de QA reinician el contador del tope de pedidos (`app_rate_limit`) y cambian fechas solo de filas propias: usar siempre una base de pruebas.

## Re-test 2026-12-26

Código de app en `05ab6d1` (correcciones `60aa0ee`, `b59c352`, `69aa38b`, `0581370`, `52c1131`). Evidencia: `docs/evidencia/invitaciones-qa-retest.txt`.

### Veredictos por alcance

| Alcance | Veredicto | Motivo |
|---|---|---|
| Invitaciones (HU-INV-01..16, §5.3) | **APROBADO** | QAI-01 y QAI-02 corregidos; suites en verde. |
| Regresión de formularios (`Formulario` común) | **APROBADO** | Reserva, gestión, panel, cuenta y administración sin fallas en las suites ni en el recorrido con teclado. |
| Guía `docs/PROBAR-EN-TU-PC.md` | **APROBADA** | Recorrida en un clon limpio con base vacía: todos los pasos funcionan. Requiere la preparación de "Antes de entregarla". |

### Resultados

| Suite | Resultado |
|---|---|
| `npm run lint` / `typecheck` | exit 0 |
| `npm test` | 283 de 283 |
| `npm run test:db` | 498 de 498 |
| `npm run test:e2e` (escritorio, Pixel 7, iPhone 13) | 335 pasadas, 157 salteadas (por proyecto), 0 rojas. QAI-01 y QAI-02 sin `test.fail` |
| E2E de Frontend (1280 y 375) | 76 pasadas, 6 salteadas |

### Defectos anteriores

| ID | Estado | Comprobación |
|---|---|---|
| QAI-01 | Cerrado | 360 px: emails de 59 y 116 caracteres, desde Invitaciones y desde Pedidos, 360 de 360 px (`invitaciones-qa-retest-qai01.png`) |
| QAI-02 | Cerrado | Con teclado, foco en el primer campo inválido y anuncio "Hay N campos para revisar." en `/registro`, diálogo de invitar, Equipo, Servicios, Bloqueos y Configuración. En la reserva, el error sale con `role=alert`. Verificado en el árbol del navegador, no con un lector real |
| GUIA-01 | Cerrado | `npm run ultimo-link -- amigo@example.com` en PowerShell da una sola línea `http://` de 84 caracteres; pegada tal cual abre "Te invitaron a BENi" (`invitaciones-qa-retest-guia-invitacion.png`) |
| GUIA-02 | Cerrado | `.env.example` con `127.0.0.1`; el ingreso funciona. El `.env.local` del Director lo verificó el Líder (no lo leí) |

### Antes de entregarle la guía al Director

- Su carpeta `BENi` está hoy en `integracion/v1` (`git worktree list`) y `invitaciones/duenos` está tomada por el worktree: el paso 3 mostraría otra rama. El Líder tiene que dejarla lista.
- Su `npm run dev` en 3100 tiene que estar detenido antes de `npm ci`.
- Si ya tiene una cuenta con su email, `admin:crear` la rechaza (CA-15.4): conviene avisarle que use un email sin cuenta. No reproducido.

### Preexistente (no cambia el veredicto)

**QAI-03: la tarjeta "¿Quiénes lo hacen?" no tiene margen interior.**
- Severidad: Baja. Dueño: Frontend.
- Dónde: `/panel/servicios/nuevo` y la edición de un servicio.
- Pasos: 1. Ingresar como dueño. 2. Abrir Servicios, "Nuevo servicio", en escritorio. 3. Mirar la tarjeta de la derecha.
- Esperado: el mismo margen interior que las demás tarjetas. Obtenido: el título y las casillas tocan el borde.
- Causa probable: `.grupo-campos { padding: 0; border: 0 }` (`src/app/globals.css`) pisa a `.tarjeta`.
- Ya estaba en `main` (viene de `67f5ac8`). Evidencia: `invitaciones-qa-retest-teclado-servicio.png`.

Informativo: en la guía, el párrafo sobre `ultimo-link` quedó entre los pasos 3 y 4 de "Como el amigo que acepta la invitación"; se entiende, pero corta la lista. Después de aceptar, `ultimo-link -- <email del amigo>` puede responder que el último email no tiene links (aviso de reserva nueva); es el comportamiento esperado.

### No probado en el re-test

- Lector de pantalla real, Safari/WebKit, Firefox y celulares físicos.
- El foco al error no lo comprobé a mano en cada uno de los formularios; revisé los de la tabla y el resto lo cubren las suites.
- `admin:crear` en una terminal real y `Ctrl + C` (usé una TTY simulada y terminé los procesos por PID).
- La guía sobre la carpeta y la base reales del Director (con datos previos).

### Cómo reproducir la guía y el teclado

Con la copia levantada en 3135 y `admin:crear` hecho: `node tests/qa-guia/guia.mjs <repo> <copia> <capturas>` y después `node tests/qa-guia/teclado.mjs <repo> <capturas>` (el segundo exige que el super-admin no tenga segundo factor: borrar su fila de `two_factor` y poner `two_factor_enabled=false`, solo en la base de la copia).
