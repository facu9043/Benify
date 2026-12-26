# BENi — Auditoría de Seguridad, etapa 6 (más pantallas 4–5 y correcciones D-38..D-46)

Fecha: 2026-12-26. Auditor: agente de Seguridad. Rama `etapa-6/frontend`, alcance `git log 0315cac..a3c50dd`. La auditoría anterior es la re-auditoría `0315cac` de `etapa-4-5/api`.

Entorno, solo local:
- **App:** `npm run build` y `next start -p 3120 -H 127.0.0.1`, con `BETTER_AUTH_URL=http://localhost:3120` (NODE_ENV=production) y `TRUSTED_IP_HEADER=x-real-ip` de `.env.local`.
- **Base:** `beni-fe-db-1` en 127.0.0.1:5435 (proyecto compose `beni-fe`, volumen existente), con `db:migrate` y `db:seed`.
- **Navegador:** Chromium 161 del Playwright del repo, headless. Las visitas a `evil.example` se interceptaron con `page.route` y no salieron a la red.
- **Datos:** cuentas `seg.e6.{a,b,p}@example.com`, negocios `seg-e6-a` (con cargas XSS) y `seg-e6-b`, IP de prueba 198.51.100.0/24. Todo se borró por id al final (runtime §26).

Evidencia versionada (cookies, tokens y contraseñas redactados):
- `docs/evidencia/etapa-6-seg-runtime.txt`: API pública, XSS en el HTML del servidor, color de marca, enumeración, proxy, reservas, límites, honeypot, concurrencia, IDOR, CSRF, D-38..D-44, cabeceras, suspendido, emails y limpieza.
- `docs/evidencia/etapa-6-seg-navegador.txt`: XSS en el navegador (página pública, reserva, panel), el .ics descargado, cookies y open redirect.
- `docs/evidencia/etapa-6-seg-bundle.txt`: secretos en `.next/static` y en los prerenderizados.
- `docs/evidencia/etapa-6-seg-deps.txt`: `npm audit`, licencias, scripts de instalación y secretos en los commits.

## Veredicto (solo sobre el alcance pedido): **Apto con reservas**

No hay hallazgos críticos ni altos. Hay tres medios:
- **SEG-E6-01:** open redirect después de ingresar. Es barato de corregir y **debe estar corregido antes de cualquier despliegue**.
- **SEG-E6-02:** quien conoce un teléfono reescribe la ficha del cliente.
- **SEG-E6-05:** reservas falsas masivas.

02 y 05 dependen de decisiones de producto. Tienen que resolverse, o aceptarse por escrito, antes de la etapa 7: ahí los emails y los links de gestión van a depender de la ficha.

| Severidad | Cantidad | IDs |
|---|---|---|
| Crítica | 0 | — |
| Alta | 0 | — |
| Media | 3 | SEG-E6-01, 02, 05 |
| Baja | 4 | SEG-E6-03, 04, 06, 07 |
| Informativa | 5 | SEG-E6-08 a 12 |

Qué funcionó, verificado en ejecución:
- **Sin XSS almacenado.** Se cargaron payloads en el nombre del negocio, la descripción, la dirección, el servicio, el profesional, el nombre del cliente y el comentario. Resultado:
  - 0 diálogos y 0 `img[src=x]` en `/{slug}`, `/{slug}/reservar`, la confirmación y 10 pantallas del panel;
  - 0 atributos `on*` en el DOM;
  - `<title>` y `<meta description>` escapados;
  - emails en HTML escapado.
- **.ics** sin inyección de líneas: `;`, `,` y `\` escapados, plegado a 75 octetos, sin CR ni LF sueltos. La API rechaza CR y LF en los campos de una línea.
- **Color de marca:** la API rechaza 8 variantes de inyección y la columna es `character(7)`. Ni escribiendo directo en la base entra CSS (runtime §3). En el DOM, `--color-brand` es `#be185d`.
- **Respuestas públicas:** no exponen `contactEmail`, ids de negocio o de usuario, servicios inactivos ni profesionales ocultos. El 201 y el 409 no traen datos de otros clientes.
- **Reservas:**
  - con 8 pedidos simultáneos, un profesional fijo da 1×201 y 7×409; "cualquiera" con 2 profesionales da 2×201 y 6×409;
  - los límites por IP (10/10 min) y por teléfono (5/10 min, con y sin el 9) funcionan;
  - `X-Forwarded-For` no los evade;
  - el honeypot no crea turnos ni emails.
- **IDOR / BOLA:** con ids de otro negocio, los GET por id y el horario dan 404. El profesional ve solo lo suyo (403 o 404) y edita solo su horario (D-41).
- **CSRF:** las mutaciones del panel dan 403 sin `Origin` propio y 415 con `text/plain`. El POST público exige JSON (415 con `text/plain`, urlencoded o multipart) y el preflight no devuelve `Access-Control-Allow-*`.
- **Proxy (D-45/D-45b):** la cabecera `x-beni-slug-inexistente` que manda el cliente se descarta en las 8 rutas y variantes RSC probadas. Los slugs inexistentes, reservados o con formato inválido, `/package.json`, `/.env` y `/a/b/c` dan 404 sin color de marca. El pool es uno solo: 10 conexiones `beni_app`.
- **Bundle:** 0 coincidencias de `BETTER_AUTH_SECRET`, `DATABASE_URL`, `CRON_SECRET`, sus valores reales, `postgres://` o `process.env` en `.next/static` (38 archivos) y en 121 prerenderizados. No hay `.map` ni `NEXT_PUBLIC_*`.
- **Cookie de sesión:** `HttpOnly; SameSite=Lax`, invisible para `document.cookie`.

## Modelo de amenazas breve

- **Activos:**
  - datos de clientes finales: nombre, teléfono, email y comentario (Ley 25.326);
  - agenda del negocio y su disponibilidad;
  - ficha del cliente por `phone_key`;
  - cuentas y sesiones;
  - tokens de invitación y de reseteo;
  - reputación del dominio de envío de emails;
  - secretos del servidor.
- **Actores:**
  - visitante anónimo o bot;
  - competidor o atacante que conoce el teléfono de un cliente;
  - dueño malicioso de un negocio, que controla los textos de su página y de los emails;
  - dueño de otro negocio (IDOR);
  - profesional invitado;
  - sitio externo (CSRF, open redirect, phishing).
- **Superficies nuevas:**
  - `/api/v1/public/{slug}`, `/availability` y `POST /appointments`;
  - `GET /invitations/{token}`;
  - los GET por id;
  - `src/proxy.ts` y el rewrite;
  - las páginas `/[slug]` y `/[slug]/reservar`;
  - el .ics generado en el cliente;
  - `?siguiente=` en ingresar, registro y elegir;
  - las pantallas del panel;
  - las notificaciones locales.

## Hallazgos

### SEG-E6-01 — Open redirect después de ingresar: `safeNextPath` acepta `/..//dominio`
- **Severidad**: Media. Sirve para phishing creíble: el usuario ingresa en el dominio real de BENi y termina en una copia que le pide la contraseña "otra vez". La explotación es trivial (un link).
- **Estado**: Confirmado en el navegador (navegador §N3 y N4).
- **Ubicación**:
  - `src/ui/format.ts:65-76` (`safeNextPath`);
  - lo usan `src/app/(cuenta)/ingresar/ingresar-form.tsx:22` y `:43` (`router.replace(siguiente)`);
  - y `src/app/panel/(sin-negocio)/elegir/elegir-negocio.tsx:15` y `:40` (`window.location.assign(siguiente)`);
  - se propaga por `registro-form.tsx:19,42` y `revisa-tu-email.tsx:15,31` (va dentro del `callbackURL` de la verificación).
- **Descripción**: la función rechaza `//` y `/\` en el texto crudo, pero devuelve `url.pathname + url.search` después de que `new URL` resolvió los segmentos `..`. Así, `/..//evil.example/robo` y `/%2e%2e//evil.example/robo` salen como `//evil.example/robo`, una URL relativa al protocolo que el navegador abre en otro dominio. Los controles `//evil.example`, `/\evil.example` y `https://evil.example` sí caen en `/panel`.
- **Reproducción** (local):
  1. Abrir `http://localhost:3120/ingresar?siguiente=%2F..%2F%2Fevil.example%2Frobo`.
  2. Ingresar con una cuenta válida.
  3. La URL final es `http://evil.example/robo`.

  Lo mismo pasa con `/panel/elegir?siguiente=…` al tocar un negocio.
- **Recomendación** (Frontend):
  - validar el resultado **después** de normalizar: si `url.pathname` empieza con `//` o `/\`, devolver el valor por defecto;
  - mejor todavía, aceptar solo una lista de prefijos propios (`/panel`, `/invitacion/`);
  - agregar pruebas unitarias con `/..//x`, `/%2e%2e//x`, `/a/../..//x` y `/.//x`, y un E2E de ingresar.
- **Referencia**: OWASP A01:2021, ASVS V5.1.5; CWE-601.

### SEG-E6-02 — Quien conoce un teléfono reescribe el nombre y el email de la ficha y puede ver un turno ajeno
- **Severidad**: Media. Rompe la integridad de los datos personales que ve el negocio. Además prepara un problema mayor en la etapa 7, si los recordatorios o los links de gestión salen de `client.email`. Para explotarlo basta saber el teléfono.
- **Estado**: Confirmado (runtime §9 y §10).
- **Ubicación**: `src/server/services/booking.ts`:
  - `:155-161`: `update client set name, email` con lo que manda cualquiera;
  - `:123-139`: el "reintento" compara contra el nombre de la ficha.
- **Descripción**:
  - **Qué se reprodujo:**
    1. V reserva con `11 4000-0001`, nombre "Victima Uno" y su email.
    2. Un tercero reserva otro horario con `+54 9 11 4000 0001`, nombre "Atacante" y su email. La única ficha queda "Atacante / seg.e6.atacante@…".
    3. Después, el tercero manda el mismo servicio y la misma hora del turno de V con el nombre "atacante". Recibe **201 con el `appointmentId` del turno de V** y el profesional asignado, sin crear nada.
  - **Por qué pasa:** el reintento de HU-RES-03 compara contra el nombre de la ficha, que el atacante acaba de cambiar.
  - **Impacto hoy:**
    - el negocio ve otro nombre y otro email para el cliente real;
    - se puede confirmar si alguien tiene turno en un horario dado;
    - se obtiene el id interno del turno.
  - **Impacto en la etapa 7 (Potencial):** recordatorios y links de cancelar o reprogramar dirigidos al email del atacante.
- **Recomendación** (PO decide; implementa Backend):
  1. Una reserva anónima no modifica una ficha existente. Guardar el nombre y el email **en el turno** (es lo que pide CL-12 y hoy falta, nota 3 del contrato §5). Los cambios de la ficha, solo desde el panel.
  2. El reintento compara contra el nombre y el email guardados **en ese turno**. Si no coinciden exactamente, que no devuelva el turno existente: que siga como una reserva nueva, con el 409 normal.
  3. En la etapa 7, enviar siempre al email del turno, nunca al de la ficha.
- **Referencia**: OWASP API1/API6:2023; CWE-639, CWE-284.

### SEG-E6-03 — `TOO_MANY_FUTURE_APPOINTMENTS` es un oráculo sin efectos de "este teléfono tiene turnos"
- **Severidad**: Baja. Revela que un teléfono tiene `maxFuturePerPhone` o más turnos futuros en ese negocio. Está limitado por IP (10/10 min) y por teléfono (5/10 min).
- **Estado**: Confirmado (runtime §11). Con una hora pasada, el teléfono con 2 turnos da `422 TOO_MANY_FUTURE_APPOINTMENTS` y uno sin turnos da `422 OUTSIDE_BOOKING_WINDOW`. No se crean turnos ni fichas (la transacción se deshace).
- **Ubicación**: `src/server/services/booking.ts:141-153`. El conteo de turnos futuros va antes de `checkStart`.
- **Recomendación** (Backend): validar primero la ventana, el horario y la disponibilidad, y dejar el conteo por teléfono para el final, justo antes de insertar. Así la sonda necesita un horario libre y real, que es mucho más ruidoso. Con SEG-E6-02 resuelto el impacto baja todavía más.
- **Referencia**: CWE-203, CWE-204.

### SEG-E6-04 — La confirmación se envía a cualquier email escrito, con texto que controla el negocio
- **Severidad**: Baja hoy (adaptador local). Pasa a ser un riesgo de reputación cuando se conecte Resend.
- **Estado**: Confirmado (runtime §9 y §25). `seg.e6.atacante@example.com` recibió "Tu turno en <nombre del negocio>" con la dirección y el teléfono que cargó el dueño.
- **Ubicación**: `src/server/services/booking.ts:215-232` y `:301-315`.
- **Descripción**: un dueño malicioso (registrarse cuesta un email) controla el nombre (80 caracteres), la dirección (200) y el servicio (80). Puede mandar desde el dominio de BENi emails a direcciones ajenas con texto de phishing, unas 10 por cada 10 minutos por IP, y rotando IP muchas más. Cada envío deja un turno real en su propio negocio, lo que a él no le cuesta nada. El HTML va escapado, así que no hay inyección. El riesgo es el abuso del canal.
- **Recomendación** (Backend, antes de conectar Resend; junto con SEG-E45-13):
  - un tope diario de emails por negocio y por destinatario;
  - no enviar la confirmación a un email que se dio de baja o rebotó;
  - una alerta al super-admin cuando un negocio nuevo concentra envíos.
- **Referencia**: OWASP API6:2023; CWE-799.

### SEG-E6-05 — Reservas falsas masivas: sin prueba de posesión del teléfono, una IP llena una agenda
- **Severidad**: Media. Sin cuenta, se puede inutilizar la agenda de un negocio chico (y llenar su casilla de avisos). Es un riesgo de diseño de la reserva sin cuenta.
- **Estado**: Confirmado en parte.
  - **Qué se verificó:** el límite por IP permite 10 reservas cada 10 min. Con teléfonos distintos, el límite por teléfono y `maxFuturePerPhone` no frenan (runtime §12 y §14, 8 reservas con 8 teléfonos inventados).
  - **Qué no se ejecutó:** el llenado de una agenda completa (no hace falta para demostrarlo).
- **Ubicación**: `src/app/api/v1/public/[slug]/appointments/route.ts:11` (límite por IP global) y `src/server/services/booking.ts:28-33` (límite por teléfono).
- **Descripción**: con una IP salen unas 1440 reservas por día y, rotando IP, sin techo. Cada reserva genera un aviso por email al negocio y al profesional. Hoy no hay CAPTCHA, ni tope por negocio, ni verificación del teléfono o del email.
- **Recomendación** (PO/Director deciden; Backend y Frontend implementan):
  - un tope por negocio e IP por día, por ejemplo 3;
  - un desafío progresivo (Cloudflare Turnstile o similar) a partir de N reservas por IP o por negocio;
  - una alerta al dueño ante ráfagas;
  - cancelación en lote en la agenda (etapa 8);
  - a futuro, confirmar por email o WhatsApp como opción del negocio.
- **Referencia**: OWASP API6:2023 (flujos de negocio sensibles), OWASP Automated Threats OAT-021 (Denial of Inventory); CWE-799.

### SEG-E6-06 — El proxy consulta la base por cada slug desconocido, sin límite de tasa, y su caché se puede vaciar
- **Severidad**: Baja. Los slugs son públicos por diseño, así que enumerarlos tiene poco impacto. El costo es una consulta indexada por pedido.
- **Estado**: Confirmado (runtime §4). Fueron 300 slugs inexistentes en 568 ms, 20 en paralelo desde la misma IP, todos 404 y ninguno 429; la página real siguió en 4 ms. En la API pública, en cambio, el límite corta en 120/min (120×404 y luego 429).
- **Ubicación**: `src/proxy.ts:29-47` y `src/server/slug-cache.ts:14-31`.
- **Descripción**:
  - **Cómo funciona la caché:** es FIFO con un tope de 5000 entradas, guarda los negativos 10 s y los positivos 60 s, y es por proceso.
  - **Por qué se puede vaciar:** unos 5000 slugs aleatorios en unos 10 s desalojan los positivos, y desde ahí cada visita real vuelve a ir a la base. Con `max: 10` conexiones, una ráfaga sostenida compite con las reservas por el pool.
  - **Lo que está bien:**
    - la caché solo guarda sí o no;
    - un error de base no se cachea y deja pasar el pedido a la página;
    - la marca del cliente se descarta.
  - **Datos viejos:** quedan como máximo 60 s, más los 60–300 s de `use cache` de la página. Tras borrar el negocio de prueba, la página y la API dieron 404 enseguida (§26), pero no se probó dentro de la ventana de 60 s.
- **Recomendación** (Backend, antes de desplegar):
  - no cachear los negativos, o guardarlos en un mapa aparte con su propio tope, para que no desalojen a los positivos;
  - pasar a LRU;
  - poner un límite de tasa por IP para los 404 del proxy (en memoria o con la regla de WAF del proveedor). Anotarlo en DECISIONES.md.
- **Referencia**: OWASP API4:2023; CWE-770.

### SEG-E6-07 — La CSP sigue sin `script-src`, `style-src`, `img-src` ni `connect-src`
- **Severidad**: Baja. No se encontró XSS: React escapa todo lo probado. Pero no hay segunda barrera, y la etapa 6 era la acordada para la CSP completa (SEG-E45-10 y el comentario de `next.config.ts:3`).
- **Estado**: Confirmado (runtime §23). Todas las páginas nuevas envían solo `frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'`. El resto de las cabeceras está bien: XFO DENY, nosniff, HSTS, Referrer-Policy, Permissions-Policy y sin `X-Powered-By`.
- **Ubicación**: `next.config.ts:4-13`.
- **Recomendación** (Líder decide; Frontend con Backend):
  - **Mínimo sin nonces**, compatible con `cacheComponents` y PPR: `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'`. Bloquea scripts externos y la exfiltración por `fetch` o imágenes a otros dominios.
  - **Más adelante:** evaluar nonces desde `proxy.ts` (obliga a renderizar en dinámico) o hashes.
  - Verificar en un navegador real que la reserva, el .ics (blob:) y la subida de logo siguen funcionando.
- **Referencia**: OWASP A05:2021, ASVS V14.4.3; CWE-1021, CWE-79 (mitigación).

### SEG-E6-08 (Info) — `escaparIcs` no escapa un CR suelto
- `src/ui/reserva.ts:196-198` usa `/\r?\n/`. Si un `\r` solo llegara a un dato, quedaría crudo en el .ics: navegador §N4 lo muestra con una llamada directa a la función.
- No es explotable hoy: la API rechaza todo `\p{Cc}` en los campos de una línea (runtime §22: CRLF en la dirección y salto de línea en el servicio dan 400), y el .ics real no tuvo CR ni LF sueltos (navegador §N1).
- Recomendación (Frontend): usar `/\r\n|\r|\n/g`.

### SEG-E6-09 (Info) — El honeypot se puede distinguir
- Con `website` lleno, la respuesta es 201 incluso para una hora pasada, donde una reserva real daría 422, y acepta cualquier tipo (runtime §13).
- Un bot atento puede detectarlo. Es aceptable como filtro barato, pero no reemplaza lo que propone SEG-E6-05.
- Si se quiere, Backend puede aplicar las validaciones de ventana y horario antes de responder el 201 falso.

### SEG-E6-10 (Info) — El reseteo acepta `redirectTo: "/..//evil.example/x"`, pero queda en el mismo origen
- Qué se verificó (runtime §22):
  - Better Auth rechaza `http://evil.example`, `//evil.example` y `/\evil.example` (403);
  - acepta `/..//evil.example/x`, y el link responde `302 Location: http://localhost:3120//evil.example/x?token=…`, que es el **mismo origen** (un 404 de BENi);
  - sin `redirectTo` usa `/ingresar/restablecer` (D-44 verificado).
- No es un open redirect. Recomendación (Backend, opcional): en el hook de `src/server/auth.ts:113-114`, fijar siempre `redirectTo` a `/ingresar/restablecer` e ignorar lo que mande el cliente.

### SEG-E6-11 (Info) — Ids en las respuestas públicas
- Lo que se expone:
  - `services[].id`, `professionals[].id` y `slots[].professionalIds`: los necesita el flujo de reserva;
  - `appointmentId` en el 201: el .ics lo usa como UID. No hay ningún endpoint público que lo acepte.
- Un profesional activo sin servicios no aparece, pero su uuid da 400 en lugar de 404 (runtime §16). Para aprovecharlo hay que adivinar un uuid. Sin acción.

### SEG-E6-12 (Info) — `GET /api/v1/invitations/{token}`
- Sin sesión devuelve `businessName`, `professionalName`, `expiresAt` y `emailHint` enmascarado (`s***@example.com`), sin ids. Un token inexistente o con traversal da 404, y el límite es 30 cada 15 min por IP (el 31.º da 429).
- La página `/invitacion/<token>` no carga scripts externos, no muestra el token en el HTML y usa `Referrer-Policy: strict-origin-when-cross-origin` (runtime §17).
- Correcto. Nota: `businessName` sale sin escapar en el JSON, como corresponde; quien lo pinte tiene que hacerlo como texto (hoy la pantalla no lo usa).

## Riesgos señalados por Backend: evaluación

| Riesgo | Evaluación |
|---|---|
| Quien conoce un teléfono cambia el nombre y el email de la ficha | **Confirmado y más grave de lo descrito**: combinado con el reintento, entrega el turno de la víctima. SEG-E6-02, Media. |
| `TOO_MANY_FUTURE_APPOINTMENTS` revela que el teléfono tiene turnos | Confirmado, y sin efectos secundarios. SEG-E6-03, Baja. |
| Confirmaciones a emails ajenos | Confirmado. SEG-E6-04, Baja (sube al conectar Resend). |
| Slugs inexistentes sin límite de consultas al proxy | Confirmado. SEG-E6-06, Baja. |
| La caché del proxy | Es correcta en integridad (solo guarda sí o no, la marca del cliente se descarta y los errores no se cachean). Se puede vaciar por ser FIFO con negativos compartidos: SEG-E6-06. |

## Correcciones de QA D-38..D-44 (y D-45, D-46)

| Decisión | Resultado | Evidencia |
|---|---|---|
| D-38 teléfonos | WhatsApp fijo → 400 con el mensaje acordado. Teléfono extranjero en la reserva → 400 | runtime §22 y §15 |
| D-39 `phone_key` | `11 4000-0001` y `+54 9 11 4000 0001` caen en **una** ficha; la columna es generada y única por negocio (migración 0006). Ver SEG-E6-02 sobre la actualización de nombre y email | runtime §9 |
| D-40 `Content-Type` | Sin cabecera o con `text/plain` → 415; subida con JSON → 415; POST público sin JSON → 415 | runtime §7, §21 y §22 |
| D-41 horario del profesional | El propio → 200; el de otro → 403; con el negocio suspendido → 403 `READ_ONLY` | runtime §20 y §24 |
| D-42 `suspended` | `/me` → `true` con `suspendida`. Público: `bookingOpen:false`, `availability` y `POST` → 423 | runtime §24 |
| D-43 caracteres de control | NUL en el nombre del negocio, CRLF en la dirección y salto en el servicio → 400. En la reserva, NUL o CRLF en el nombre y CRLF en el email → 400; el comentario admite saltos. U+2028 se acepta (no es Cc); en el .ics no rompe líneas | runtime §15 y §22 |
| D-44 `redirectTo` | Por defecto `/ingresar/restablecer`; externos → 403 (ver Info 10) | runtime §22 |
| D-45/45b proxy | Ver resumen y SEG-E6-06 | runtime §4 y §5 |
| D-46 | Sin impacto de seguridad | — |

## Qué se revisó y qué NO

**Revisado**:
- código de las rutas públicas, `booking.ts`, `public-business.ts`, `repos/public.ts`, `clients.ts`, `invitations.ts`, `proxy.ts`, `slug-cache.ts`, `next.config.ts`, `route.ts`, contratos (`public.ts`, `common.ts`, `business.ts`, `services.ts`, `professionals.ts`) y plantillas de email;
- búsqueda de sumideros peligrosos en todo `src` (`dangerouslySetInnerHTML`, `innerHTML`, `href`, `location`, `router.push/replace`, `style`);
- `safeNextPath`, `brandStyle`, los enlaces de WhatsApp, teléfono e Instagram, y `generarIcs`;
- pruebas en ejecución y en el navegador de todo lo pedido.

**NO revisado**:
- la corrección funcional del motor de disponibilidad (QA);
- rendimiento;
- la subida de logo (ya auditada en 4–5; el `<img src>` usa la URL del servidor);
- adaptadores reales (Resend, Vercel Blob);
- despliegue (Vercel, Neon, encabezado de IP real, cookie `Secure`);
- Safari y Firefox;
- etapas 7 a 9;
- la revisión línea por línea de las 1519 líneas de `reserva.tsx` y de cada pantalla del panel: se cubrieron con la búsqueda de sumideros y las pruebas en el navegador.

**Herramientas**:
- no hay semgrep, gitleaks, trufflehog ni osv-scanner, y **no se instaló nada**;
- red externa: las consultas k-anónimas a haveIBeenPwned que hace la propia app al registrar (3 cuentas) y `npm audit` contra el registro de npm.

## Fuera de alcance / preexistente (no cambian el veredicto)

- **SEG-E2-08 (Baja):** `npm audit` sigue con 4 moderadas por `esbuild` ≤0.24.2 vía `drizzle-kit` (herramienta de desarrollo), igual con `--omit=dev`. 0 altas y 0 críticas. No usar `--force` (instalaría drizzle-kit 0.18.1).
- **Dependencia nueva `lucide-react` 1.96.0:** ISC, sin dependencias ni scripts de instalación, del registro oficial con `integrity`. Ningún paquete del lockfile se resuelve fuera de `registry.npmjs.org`. Los paquetes con scripts de instalación son los ya conocidos (esbuild y fsevents).
- **SEG-E2-07 (Baja, despliegue):** la cookie sale sin `Secure` por `http` (en el navegador, `secure:false`). Recordatorio de preview y producción.
- **SEG-E45-01 (despliegue):** el encabezado de IP del proveedor. Todos los límites de la etapa 6 dependen de él.
- **SEG-E45-12 (Baja):** sigue abierto, pendiente del Director.
- **SEG-E45-13 (Info):** cuota de emails. SEG-E6-04 y 05 la agravan: cada reserva manda 1 a 3 emails.
- **Info:** `next start` avisa que ignoró un `package-lock.json` en `C:\Users\facundo` (fuera del repo). No afecta la seguridad. Conviene fijar `outputFileTracingRoot` o quitar ese archivo, según decida el Líder.
- **Secretos:** no hay secretos en los commits del tramo (8 patrones) y solo `.env.example` está versionado. La evidencia y los tests del tramo no contienen tokens de sesión, de invitación ni de reseteo.

## Próximos pasos recomendados

1. **Frontend, antes de desplegar:** SEG-E6-01 con pruebas unitarias y E2E. Después, re-auditoría.
2. **PO / Director:**
   - decidir SEG-E6-02 (no tocar la ficha desde la reserva y guardar nombre y email en el turno);
   - decidir SEG-E6-05 (tope por negocio, desafío o confirmación).
   Las dos, antes de la etapa 7.
3. **Backend:**
   - SEG-E6-03 (orden de los controles);
   - SEG-E6-06 (negativos separados, LRU, límite de los 404);
   - SEG-E6-04 junto con SEG-E45-13, antes de Resend.
4. **Líder + Frontend:** la CSP mínima (SEG-E6-07), verificada en un navegador real.
5. **Frontend:** SEG-E6-08, de una línea.

## Procesos levantados por Seguridad
- **`beni-fe-db-1` (127.0.0.1:5435):** se levantó con `COMPOSE_PROJECT_NAME=beni-fe DB_PORT=5435 docker compose up -d --wait db`, con `db:migrate` y `db:seed`. Al final, `docker compose stop db` y `rm -f db`. Se conservaron los volúmenes `beni-fe_beni_pgdata` y `beni-fe_beni_pgdata_test`.
- **`next start` en 127.0.0.1:3120:** PID 19312 (hijo de 17732), parado con `taskkill /T`. El puerto quedó libre y el padre ya no existe.
- **`.next/`:** se regeneró con `npm run build`.
- **Datos:** 3 usuarios, 2 negocios y sus filas (6 turnos, 5 fichas, 8 notificaciones y demás) se borraron por id. También 78 contadores de límite de tasa de las IP y teléfonos de prueba (las claves por teléfono se calcularon con su HMAC) y 14 emails de prueba de `.data/outbox`. Detalle en runtime §26. No se vació ninguna tabla. Quedan las filas de `verification` de los 2 reseteos de prueba: su identificador es un hash, vencen en 1 h y no tienen usuario. También pueden quedar filas transitorias de `login_attempt` con clave HMAC, que se purgan en 1 día.
- **Sin tocar:** `supabase_*` y el worktree `BENi-wt-backend`.

---

## Re-auditoría (2026-12-26)

Alcance: las correcciones de `76865e1` (Frontend, SEG-E6-01) y de `c2fe8ff`, `c2a04dd`, `8f3900c` y `f0da1ee` (Backend, D-47 y D-48: SEG-E6-02, 03, 06, 08 y 09), más regresiones de lo que ya estaba bien. Se leyeron D-47..D-49 en `docs/DECISIONES.md`. SEG-E6-07 está diferido por D-49. SEG-E6-04 y SEG-E6-05 esperan la decisión del Director y no se re-auditan.

Entorno, solo local:
- **App:** `npm run build` sobre `f0da1ee` y `next start -p 3120 -H 127.0.0.1`, con `BETTER_AUTH_URL=http://localhost:3120`, NODE_ENV=production y `TRUSTED_IP_HEADER=x-real-ip`.
- **Base:** `beni-fe-db-1` en 127.0.0.1:5435, con `db:migrate` (8 migraciones, incluida la 0007) y `db:seed`.
- **Navegador:** Chromium del Playwright del repo, headless. Los pedidos a `evil.example` se interceptaron y se abortaron.
- **Datos:** negocios `seg-r6-*` y cuentas `seg.r6.*@example.com`. Se borraron por id al final.

Evidencia: `docs/evidencia/etapa-6-seg-reaudit.txt`. Las secciones R, P, I, N, G, U, D y L se citan abajo.

### Veredicto de la re-auditoría (solo sobre el alcance pedido): **Apto con reservas**

- Las seis correcciones están verificadas en ejecución. No hay hallazgos críticos ni altos.
- Las reservas son estas:
  - SEG-E6-05 (Media) sigue abierto y espera la decisión del Director **antes de la etapa 7**;
  - SEG-E6-04 (Baja) se resuelve antes de conectar Resend;
  - SEG-E6-07 (Baja) queda para antes del primer despliegue (D-49);
  - aparecieron dos hallazgos Baja nuevos: SEG-E6-13 y SEG-E6-14.

| ID | Severidad original | Estado tras la re-auditoría | Evidencia |
|---|---|---|---|
| SEG-E6-01 | Media | **Cerrado** | N1, N2, N3, U |
| SEG-E6-02 | Media | **Cerrado** (residual aceptable, ver abajo) | R2 1–15 |
| SEG-E6-03 | Baja | **Cerrado** | R3 |
| SEG-E6-04 | Baja | Abierto, lo decide el Director (sin cambios) | — |
| SEG-E6-05 | Media | Abierto, lo decide el Director (sin cambios). Ver SEG-E6-13 | — |
| SEG-E6-06 | Baja | **Cerrado** (ver SEG-E6-14) | P1–P6, P1b, P5b |
| SEG-E6-07 | Baja | Diferido por D-49: antes del primer despliegue | G6 |
| SEG-E6-08 | Info | **Cerrado** | I, N4, U |
| SEG-E6-09 | Info | **Cerrado** (residual aceptable) | R9 |
| SEG-E6-10 a 12 | Info | Sin cambios | — |
| **SEG-E6-13** | **Baja (nuevo)** | Abierto | R2.15 |
| **SEG-E6-14** | **Baja (nuevo)** | Abierto | P2, P5b |

### Verificación de cada corrección

**SEG-E6-01: cerrado.** `safeNextPath` ahora valida la ruta después de normalizarla, contra una lista de prefijos.
- **`/ingresar` (N1):** se ingresó de verdad con 19 payloads. Entre ellos:
  - los del informe (`/..//evil.example/robo`, `/%2e%2e//…`);
  - las variantes `/%2E%2E/%2F…`, `/.%2e//…`, `/a/../..//…`, `/.//…`, `/panel/../..//…`, `/panel/%2e%2e/%2e%2e//…`, `/invitacion/../..//…`, `/invitacion/x/..%2f..%2f%2f…`, `/%5C%5C…` y `/\…`;
  - un tab, `//`, `///`, `https://…`, barras de ancho completo (`／／`), `/panel/..;/..//…` y `/panel/%2F%2F…`.

  Resultado: **0 pedidos a evil.example** y todos terminan en `/panel…`. `/panel/..;/..//evil.example` queda en `/panel/evil.example`, que es el mismo origen.
- **Controles:** `/invitacion/x` vuelve a `/invitacion/x`, y `/panel/horarios` se conserva (pasa por `/panel/elegir` porque la cuenta tiene 2 negocios).
- **`/panel/elegir` (N2):** con los mismos 19 payloads y tocando un negocio, hay 0 salidas y todos terminan en `/panel/agenda`.
- **`/registro` (N3):** con `/..//evil.example/robo`, el `callbackURL` que se envía y el del link del email son `/ingresar?verificado=1&siguiente=%2Fpanel`. Al abrir el link se queda en BENi.
- **Unitarias (U):** 68 pruebas pasan.

**SEG-E6-02: cerrado (D-47).** Se repitió el ataque de punta a punta (R2):
- **La ficha:** la reserva del atacante con `+54 9 11 4000 0001` no la modifica (sigue "Victima Uno" con su email). Cada turno guarda su propio `client_name` y `client_email`.
- **El ataque original (paso 3):** el mismo turno de V con el nombre "atacante" da **409 SLOT_TAKEN, sin el id de V**. También dan 409 sin el id:
  - el nombre exacto de V con otro email o sin email;
  - el nombre en minúsculas;
  - el email en mayúsculas;
  - `professionalId: "any"`.
- **El reintento legítimo** de V devuelve 201 con el mismo id y no duplica el turno. Pasados 10 minutos da 409 (paso 11).
- **Emails:** el aviso al negocio dice "Cliente: Victima Uno" en el turno de V y "Cliente: Atacante" en el del atacante. Cada confirmación va al email guardado en su turno (paso 14).
- **Concurrencia:** con 8 pedidos idénticos simultáneos se crea 1 solo turno; los 5 que pasan el límite de tasa devuelven ese id y los 3 restantes dan 429 (G2).
- **Residual aceptado (Info):** quien conoce el teléfono, el nombre **y** el email exactos de V, el servicio y la hora obtiene el id del turno de V, pero solo en los 10 minutos siguientes a la reserva (paso 13). Es la condición del reintento de HU-RES-03. Con esos datos la persona ya sabe todo lo que el id revela, y hoy ningún endpoint público acepta ese id. **Para la etapa 7:** los links de gestión no deben depender solo del `appointmentId` (usar `manage_token`).

**SEG-E6-03: cerrado (D-48).** P es un teléfono con 2 turnos futuros (el tope es 2) y F, uno nuevo. Para una hora pasada, una más allá de la anticipación máxima, una fuera de horario y un horario tomado, P y F reciben **la misma respuesta** (422, 422, 422 y 409). Solo en un horario libre y válido difieren: P da 422 y F da 201, y **crea un turno real**. Así, la sonda necesita un hueco libre y deja un turno visible en la agenda por cada teléfono probado. No se creó nada para P (R3).

**SEG-E6-06: cerrado (D-48).**
- **Límite por IP:** de 70 slugs inexistentes desde una IP, 60 dan 404 y 10 dan 429 con `Retry-After`, `no-store` y las cabeceras de seguridad. Los 60 primeros hicieron **60 consultas** a `business`; los 50 siguientes, ya con el cupo agotado, **0 consultas** (P1b).
- **Caché:** un barrido de 6000 slugs inventados desde 100 IP en unos 7 s **no desaloja** al negocio visitado: sigue en la caché de positivos y pasa aunque la IP esté sobre el cupo (P5b).
- **Visitas reales:** los negocios existentes no gastan cupo (70 visitas, todas 200; P3). Pasado `Retry-After`, la IP vuelve a ver 404 (P6).
- **Otras rutas:** `/ingresar`, `/registro`, `/panel`, `/favicon.ico` y la API no se ven afectados por el 429 del proxy (P2).
- **¿El 429 sirve para enumerar?** No. Con el cupo agotado, un negocio que existe y no está en caché (`/seg-r6-c`, `/demo-unas`) da el **mismo 429** que uno inexistente, y sin consultar la base. Ver SEG-E6-14 sobre lo que sí revela.
- **Sin IP confiable:** sin `x-real-ip`, o solo con `X-Forwarded-For`, no hay límite (70×404, P4). Es lo que decidió D-48. Depende del encabezado del proveedor (SEG-E45-01).

**SEG-E6-08: cerrado.** `generarIcs` se probó con CR suelto, LF, CRLF, LF+CR, CR+CR+LF, U+2028, U+2029 y U+0085: 0 CR o LF crudos y solo las propiedades esperadas. Un `\rEND:VEVENT\rBEGIN:VEVENT` queda dentro de SUMMARY como `\n` (I). El .ics que se descarga en el navegador tras una reserva real (N4) no tiene CR ni LF sueltos ni líneas de más de 75 octetos.

**SEG-E6-09: cerrado.**
- **Mismas respuestas que una reserva real:** con `website` lleno, el honeypot responde 422 (hora pasada o fuera de horario), 409 (horario tomado) y 201 (horario libre).
- **Sin efectos:** no crea turnos, fichas, notificaciones ni emails.
- **Límite de tasa:** cuenta para el límite por IP (11.º pedido → 429).
- **Residual (Info):** solo se distingue con un teléfono que ya está en el tope (honeypot 201, reserva real 422; R9). Hace falta conocer un teléfono así, así que no vale la pena cerrarlo.

### Regresiones (G): sin regresiones
- **Concurrencia:** 8 reservas simultáneas al mismo horario dan 1×201 y 7×409.
- **El 409:** no trae nombres, emails ni teléfonos de otros clientes.
- **Content-Type:** el POST público da 415 con `text/plain` y con urlencoded.
- **`X-Forwarded-For`** no evade el límite por IP (el 11.º pedido → 429).
- **Cabeceras:** CSP mínima, XFO DENY, nosniff, HSTS y Referrer-Policy, sin `X-Powered-By`.
- **Proxy:** la marca `x-beni-slug-inexistente` que manda el cliente se ignora (200).
- **Negocio suspendido:** POST y `availability` dan 423.
- **GET público:** no expone `client_name`, `client_email` ni datos de clientes.
- **Código:** no hay dependencias nuevas ni secretos en `b8ea19f..f0da1ee` (D).

### Hallazgos nuevos

#### SEG-E6-13 — Bloqueo dirigido de un cliente: con su teléfono, un tercero agota su cupo de turnos futuros
- **Severidad**: Baja. Un tercero que conoce el teléfono de alguien le impide reservar online en ese negocio. Cada turno falso ocupa un hueco real y queda en la ficha del cliente, lo que confunde al negocio. Para explotarlo basta el teléfono y `maxFuturePerPhone` reservas (3 por defecto).
- **Estado**: Confirmado (R2.15). V tenía 1 turno y el atacante reservó otro con `+54 9 11 4000 0001`, que cae en la misma ficha. Con el tope en 2, cuando V intentó reservar otra vez recibió **422 TOO_MANY_FUTURE_APPOINTMENTS**.
- **Ubicación**: `src/server/services/booking.ts`, conteo de turnos futuros `ofClient` (después de `freeProfessionals`).
- **Descripción**: no es una regresión de D-47. Antes ya pasaba lo mismo, y además el atacante cambiaba la ficha. Es otra cara de que la reserva no prueba la posesión del teléfono (SEG-E6-05).
- **Recomendación** (lo decide el PO o el Director, junto con SEG-E6-05; implementa Backend):
  - verificar el teléfono o el email como opción del negocio;
  - o que el 422 ofrezca contactar al negocio (WhatsApp o teléfono) para que lo resuelva una persona;
  - que el panel permita ver y cancelar en lote los turnos de una ficha (etapa 8).
- **Referencia**: OWASP API6:2023; CWE-799, CWE-400.

#### SEG-E6-14 — El 429 del proxy también corta negocios reales que no están en caché, para todos los que comparten esa IP
- **Severidad**: Baja.
  - **Disponibilidad:** detrás de una IP compartida (CGNAT móvil, wifi de un local o una oficina), un solo cliente que genere 60 direcciones inexistentes por minuto hace que los demás vean "Demasiados intentos" en la página de cualquier negocio que nadie visitó en los últimos 60 s.
  - **Confidencialidad, mínima:** con el cupo agotado, 200 contra 429 revela si alguien visitó ese negocio en el último minuto.
- **Estado**: Confirmado (P2 y P5b). Con el cupo agotado, `/demo-unas` y `/seg-r6-c` (existen y no estaban en caché) dan 429, y `/seg-r6-a` (visitado hace 7 s) da 200.
- **Ubicación**: `src/proxy.ts`, en `if (slug === null || !slugIsKnown(slug))`, y `src/server/security/miss-limit.ts`.
- **Recomendación** (decide el Líder e implementa Backend, antes de desplegar):
  - mantener en memoria el conjunto completo de slugs existentes y refrescarlo cada 60 s (hoy son pocos), para que saber si un negocio existe no consulte la base y el límite por IP se aplique solo a lo que no existe;
  - o, con el cupo agotado, dejar pasar las direcciones con formato de slug válido bajo un tope global de consultas.
  - Anotarlo en DECISIONES.md.
- **Referencia**: OWASP API4:2023; CWE-770, CWE-203.

### Qué se revisó y qué NO
- **Revisado:**
  - el diff de los 5 commits (`safeNextPath`, `booking.ts`, migración 0007, `proxy.ts`, `slug-cache.ts`, `miss-limit.ts`, `slug-exists.ts` y `reserva.ts`);
  - el ataque de SEG-E6-02 de punta a punta, el oráculo, el honeypot, la caché y el 429 (incluida la enumeración), y el .ics;
  - el open redirect en el navegador;
  - las regresiones G.
- **NO revisado:**
  - SEG-E6-04, 05 y 07 (decisión o diferido);
  - el panel de turnos y fichas que va a mostrar `client_name` (todavía no existe: etapa 8);
  - Safari y Firefox;
  - el despliegue (encabezado de IP del proveedor, varias instancias: la caché y el límite del proxy son por proceso);
  - rendimiento.

  La suite E2E de QA no se corrió. Según `docs/evidencia/etapa-6-backend-seg.txt`, `tests/e2e/flujo-dueno.spec.ts:407` falla por el `NOT NULL` de `client_name`: lo corrige QA, no es de seguridad.
- **Herramientas:** curl o fetch de Node, Playwright y `psql`. No se instaló nada. La única red externa fueron las consultas k-anónimas a haveIBeenPwned que hace la propia app al registrar (4 cuentas de prueba).

### Próximos pasos
1. **Director / PO:** decidir SEG-E6-05 y SEG-E6-13 antes de la etapa 7.
2. **Backend:**
   - SEG-E6-14 y SEG-E6-07 (D-49), antes del primer despliegue;
   - SEG-E6-04 junto con SEG-E45-13, antes de Resend;
   - en la etapa 7, los links de gestión con `manage_token` y no con `appointmentId` (residual de SEG-E6-02).
3. **QA:** ajustar `flujo-dueno.spec.ts:407` a la migración 0007.

### Procesos levantados por Seguridad en la re-auditoría
- **`beni-fe-db-1` (127.0.0.1:5435):** levantado, migrado y sembrado. Al final, `docker compose stop db` y `rm -f db`; los volúmenes `beni-fe_beni_pgdata` y `beni-fe_beni_pgdata_test` se conservaron.
- **`next start` en 127.0.0.1:3120:** PID 20372, hijo de cmd 20760. Se paró con `taskkill /PID 20760 /T /F` y el puerto quedó libre.
- **Datos:** en la limpieza final se borraron por id 6 negocios, 4 usuarios y sus filas (6 turnos, 5 fichas, 9 notificaciones, 50 sesiones y demás), los contadores de límite de las IP y los teléfonos de prueba, y 15 emails de `.data/outbox`. Antes, en una limpieza intermedia de la primera corrida, se borraron 2 negocios, 2 turnos, 1 ficha, 4 notificaciones y 2 emails. Detalle en L.
- **Sin tocar:** `supabase_*` y `BENi-wt-backend`.
