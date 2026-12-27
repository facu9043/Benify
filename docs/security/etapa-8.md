# BENi — Auditoría de Seguridad, etapa 8 (agenda, turnos del panel y clientes) y DIR-06..08

Fecha: 2026-12-27. Auditor: agente de Seguridad. Rama `etapa-8/agenda`, alcance `git log main..HEAD` (25 commits, HEAD `66116d0`).

Entorno, solo local:
- **App:** `next build` y `next start -p 3120 -H 127.0.0.1`, con `BETTER_AUTH_URL=http://127.0.0.1:3120`, `TRUSTED_IP_HEADER=x-real-ip`, un `CRON_SECRET` aleatorio de la sesión y `SUPPORT_EMAIL` de prueba (`@example.com`). Para las E2E se volvió a levantar con el stub de HIBP del repo, así no hubo llamadas a servicios de terceros.
- **Base:** `beni-wt-db-1` (5433), base propia `beni_seg_e8` migrada (0000..0012) y con el seed demo. Al terminar se borró entera; solo tenía datos de esta auditoría.
- **Navegador:** Chromium del Playwright del repo (1.66.1), headless.
- **Datos:** cuentas creadas directo en la base (el registro está cerrado). Dueño y dos profesionales en `demo-barberia`, dueño de `demo-unas` y dueño y profesional de `demo-pestanas`, que estuvo suspendido durante las pruebas de permisos. Teléfonos `+54 9 11 0000-8xxx/9xxx` y emails `seg-e8-*@example.com`. No se usó `facu785@gmail.com`.
- Se borraron los 90 emails del outbox escritos por esta sesión. Todos iban a `@example.com`.

No se instaló nada.

Evidencia versionada (los tokens no aparecen):
- `docs/evidencia/etapa-8-seg-dinamico.txt`: permisos e IDOR, turno manual, carreras, `version`, cancelar, mover (D-68 y BE-2), reenviar, D-66, búsqueda, paginado, teléfono duplicado, cancelación en lote, anonimizar (con el volcado de la base y los logs), retención, CSRF y emails del turno manual.
- `docs/evidencia/etapa-8-seg-navegador.txt`: QR del 2FA en el navegador, ingreso con 2FA, XSS y cabeceras del panel, y 72 E2E de regresión.
- `docs/evidencia/etapa-8-seg-deps.txt`: `qrcode-generator`, `npm audit`, firmas y DIR-08.
- `docs/evidencia/etapa-8-seg-scripts.txt`: los scripts usados.

## Veredicto (solo sobre el alcance pedido): **Apto con reservas**

No hay hallazgos críticos, altos ni medios.

La reserva es **SEG-E8-01 (Baja)**: un dueño o un profesional puede mandar, sin límite de cantidad, emails de confirmación a direcciones que elige. Hay que decidir un tope antes de abrir el producto a más dueños.

| Severidad | Cantidad | IDs |
|---|---|---|
| Crítica | 0 | — |
| Alta | 0 | — |
| Media | 0 | — |
| Baja | 1 | SEG-E8-01 |
| Informativa | 3 | SEG-E8-02, 03, 04 |

Preexistente (no cambia el veredicto): SEG-E8-P1 (Informativa) y las 4 vulnerabilidades moderadas de `drizzle-kit`/`esbuild` (herramientas de desarrollo).

### Qué funcionó, verificado en ejecución

**Permisos e IDOR (dinámico §1, 65 casos)**
- **Profesional ajeno** (P2 sobre turnos de P1):
  - ver, cancelar, mover, marcar asistencia y reenviar dan `403 FORBIDDEN`;
  - pedir la agenda con `professionalId` de otro da `403`;
  - crear un turno en la agenda de otro da `403`.
- **Profesional:**
  - no puede mover un turno propio (PP-8);
  - la sección Clientes (lista, ficha, edición, lote y anonimizar) le da `403`;
  - un `client.id` de un cliente sin turnos con él da `404`.
- **Lo que recibe el profesional** (S-3):
  - su agenda de 7 días no trae ids, nombres ni la columna del otro profesional;
  - `client-lookup` no encuentra a los clientes del otro por nombre ni por teléfono en ningún formato;
  - el detalle no trae `internalNote`, `fileName` es `null` y `clientHistory` trae solo sus turnos con ese cliente.
- **Otro negocio:** las 15 operaciones probadas dan `404`. Son detalle, cancelar, mover, asistencia, reenviar, ficha, edición, lote, anonimizar, agenda con un profesional ajeno, y altas con un profesional, un servicio o un `client.id` de otro negocio. También da `404` un lote que mezcla un turno propio con uno ajeno. Un cursor de otro negocio devuelve una lista vacía.
- **Negocio suspendido:** las 8 escrituras dan `403 READ_ONLY` para el dueño. Para el profesional, las 4 que le corresponden también dan `READ_ONLY`; las 4 que son solo del dueño dan `403 FORBIDDEN` (ver SEG-E8-04). Las lecturas responden 200 y todos los `can*` vienen en `false`.
- **Sin cambios tras los rechazos:** después de todos los rechazos, la base tiene los mismos turnos (solo cambió el que P1 marcó a propósito), ninguna nota escrita y los emails `fallido` siguen igual.
- **`can*` coherente con el servidor:**
  - `attendance=true` en un turno pasado y el servidor lo acepta;
  - `attendance=false` en uno futuro da `409`;
  - `move=false` y `cancel=false` en uno terminado dan `409`;
  - el profesional recibe `move=false` en lo propio.

**Turno manual (dinámico §2)**
- **Bloqueos (PP-4):**
  - el profesional pasa por encima de su propio bloqueo con `allowOverTimeOff`;
  - sobre un bloqueo cargado por el dueño o de todo el negocio recibe `409 OVER_TIME_OFF` con `canConfirm:false`, aunque mande el flag;
  - el dueño pasa por encima de cualquiera.
- **Horario y ventana:**
  - fuera de horario sin confirmar da `409 OUTSIDE_WORKING_HOURS`, y con el flag se crea;
  - una superposición no se puede forzar con ningún flag (`SLOT_TAKEN`);
  - un día pasado o a 366 días da `422`;
  - un minuto que no es múltiplo de 5 da `400`.
- **Validación de entrada:** los campos extra (`source`, `priceCents`, `status`) y los caracteres de control dan `400`.
- **Carrera:** 6 reservas online y 6 altas del panel al mismo hueco, simultáneas, dejan exactamente 1 turno; las otras 11 reciben `409 SLOT_TAKEN`.
- **`version` vieja o basura:** `409 APPOINTMENT_CHANGED`.

**Cancelar por el negocio (dinámico §3)**
- El turno queda `cancelado_por_negocio`. El motivo queda en el panel y no va en el email (verificado en el outbox).
- Se manda un solo email de cancelación. Cancelar dos veces da `200 changed:false`, sin emails nuevos.
- El link del cliente muestra el estado sin acciones.
- La disponibilidad pública vuelve a ofrecer el hueco en el pedido siguiente.

**Mover con D-68 y BE-2**
- El link viejo sigue vivo y muestra el horario nuevo. Los 3 `manage_token` del turno pasan a vencer según el horario nuevo.
- **Reprogramar desde el link:**
  - sin `expectedStartsAt`: `400`;
  - con la pantalla vieja: `409 APPOINTMENT_CHANGED`, y el horario de la base no cambia;
  - con la pantalla nueva: funciona.
- **Carrera** (el dueño mueve mientras el cliente cancela por link): quedan en serie, el estado final es coherente y no hay emails cruzados.

**Reenviar**
- Un `toEmail` extra da `400`; el destinatario es siempre el del turno.
- Tres toques simultáneos producen un solo envío y el contador sube a 1.
- **Tope por turno:** el 2.º y el 3.º reenvío funcionan y el 4.º da `429`.
- **D-54:** con 10 emails enviados hoy a esa dirección, el reenvío queda `no_enviado` (`cancelado`/`tope_destinatario`) y no sale.

**D-66 (dinámico §4)**
- Con un turno "Vino" en curso:
  - la disponibilidad no ofrece horarios encimados;
  - la reserva online encima da `409 SLOT_TAKEN`, igual que el turno manual;
  - un `INSERT` directo en la base choca con `appointment_no_overlap` (`23P01`).
- **Al marcar "No vino":**
  - el hueco vuelve a ofrecerse y la reserva online entra (`201`);
  - corregir a "Vino" o quitar la marca con el hueco ocupado da `409 SLOT_TAKEN` (04.4);
  - la restricción cubre solo `confirmado` y `asistio`.

**Clientes (dinámico §5)**
- **Búsqueda e inyección:**
  - `%`, `_`, `\` y `'` se buscan como texto literal;
  - `' OR '1'='1` y `%' OR 1=1 --` no devuelven nada;
  - funciona sin tildes y sin mayúsculas (`ZZÑANDU` y `agil` encuentran a "Zzñandú Ágil");
  - el teléfono se encuentra en cualquier formato;
  - `\u0000`, más de 80 caracteres, parámetros extra y un cursor que no es uuid dan `400`.
- **Paginado:** 60 fichas salen en 50 + 10, en orden, sin repetir ni saltear.
- **Teléfono duplicado:**
  - el mismo número escrito de 4 formas da `409 PHONE_TAKEN` con el id de la otra ficha (del mismo negocio);
  - el teléfono de una ficha de otro negocio se acepta (05.7);
  - dos fichas llevadas al mismo teléfono a la vez dan `200` y `409`.
- **Cancelación en lote:**
  - 201 elementos dan `400`;
  - un turno de otra ficha anula el pedido entero (`404`, sin cambios);
  - un turno con la `version` vieja y uno ya cancelado se saltean ("changed"), y el desmarcado queda intacto;
  - se manda un email por cada turno cancelado, al email de ese turno;
  - el 11.º pedido en la hora da `429` (los pedidos inválidos no cuentan).

**Anonimizar, D-67 (dinámico §6)**
- **Antes de borrar:** con un turno futuro da `409 HAS_FUTURE_APPOINTMENTS`, y sin `confirm` da `400`.
- **Lo que queda en la base:**
  - la ficha queda "Cliente eliminado", sin teléfono, `phone_key`, email ni nota, y con `anonymized_by` (solo el id de quien lo hizo);
  - los turnos quedan sin nombre real, email, comentario ni motivo, y conservan estado, precio y duración;
  - en `notification`, el `to_email` de los emails al cliente queda vacío y se borra `last_error` (había un email);
  - se borran todos los `manage_token`.
- **Búsqueda en toda la base:** un `pg_dump --data-only` de la base entera no tiene el email, el nombre, el comentario, el motivo ni la nota.
- **Lo que no tiene datos personales:** los dos logs del servidor, las claves de `app_rate_limit` y `admin_audit_log`.
- **Links y reintentos:**
  - el link viejo da el `404` único ("Este link no es válido"), también al cancelar;
  - repetir el borrado da 200 con la misma fecha;
  - después de borrar, editar da `409` y un alta con ese `client.id` da `404`.
- **Si vuelve a reservar:**
  - la misma persona con el mismo teléfono genera una ficha nueva;
  - una reserva simultánea al borrado también va a una ficha nueva (el candado del negocio los pone en fila).
- **Lo que ve el negocio:** el detalle del turno muestra "Cliente eliminado", sin teléfono, admite Vino / No vino y no admite reenviar (E8-16).
- **No se puede deshacer:** no hay ninguna ruta para revertirlo y los datos no quedan en ninguna tabla.

**DIR-06, QR del 2FA (navegador §1)**
- El QR es un SVG de React. Su trazo es igual al que da `qrcode-generator` para el `totpURI` (lo comparé en Node).
- La página no tiene `<img>` ni contacta otro host que `127.0.0.1:3120`.
- **Por dónde no pasa la clave:**
  - ningún pedido lleva `otpauth` ni la clave, ni en la URL ni en el cuerpo;
  - solo la trae la respuesta de `/api/auth/two-factor/enable`;
  - no está en `localStorage`, `sessionStorage`, el HTML de `/admin`, `.next` ni el log del servidor.
- **Ingreso de nuevo:** un código erróneo no deja pasar y el correcto entra a `/admin`.
- **Librería** (`qrcode-generator` 2.0.4):
  - licencia MIT, sin dependencias de producción ni scripts de instalación;
  - integridad del lockfile igual a la del registro, y `npm audit signatures` verifica las 424 firmas;
  - su código no tiene `fetch`, `eval`, `new Function`, `innerHTML` ni `document.write`;
  - es el único paquete que la rama agrega al lockfile;
  - `npm audit` da las mismas 4 moderadas que en la etapa 7.

**DIR-07, retención (dinámico §7)**
- **Bordes de `notification`:**
  - se borran los emails `enviado`, `fallido` y `cancelado` de 6 meses + 1 día de turnos terminados o sin turno;
  - se conservan los de 6 meses − 1 día;
  - se conserva el de 6 meses + 1 día de un turno futuro;
  - se conserva un `pendiente` viejo;
  - se conserva el de 2 años de un turno en curso.
- **Bordes de `access_request`:** se borra el `descartado` de 6 meses + 1 día; se conservan el de 6 meses − 1 día y un `invitado` de 2 años.
- **Auditoría:** el código no la toca. La base de prueba no tenía filas, así que en ejecución solo se vio que el conteo no cambió.
- **Acceso al cron:** sin el secreto o con otro, `401`.

**DIR-08**
- El email está en un solo lugar, `src/config/support.ts`. Se usa solo en `SoporteServidor` y en su prueba (que lo reemplaza por un `@example.com`).
- El remitente sale de `fromName` (`{negocio} por BENi`) y el `replyTo` es el del negocio. Ninguno usa el de soporte.
- El valor por defecto no está en `.next/static` (navegador): solo en un chunk del servidor.
- De los 90 emails de la sesión, ninguno fue al soporte ni a `facu785`.

**Panel en navegador (navegador §2)**
- Un nombre `<img src=x onerror=alert(1)>` y un comentario `<script>` se muestran como texto en el detalle y en la ficha: 0 elementos inyectados y 0 diálogos.
- El panel no muestra ni entrega links de gestión (detalle, alta, agenda).
- **Cabeceras:** `/panel/*` responde `private, no-cache, no-store`; la API, `no-store`; todo con CSP.
- No se guardan datos de clientes en el almacenamiento del navegador.

**CSRF (dinámico §8)**
- En las 6 acciones nuevas probadas, sin `Origin` o con uno ajeno da `403`, y `text/plain` o un formulario dan `415`. No cambió nada.

**Logs (S-5)**
- Después de todas las pruebas, los logs no tienen emails, teléfonos, nombres, motivos, notas, `otpauth` ni rutas con token.
- `describeError` deja de los errores de la base solo el código y la restricción.

**Regresión en navegador real**
- Corrí 72 E2E de Frontend en 1280 y en 375: reserva, gestión por link, invitaciones con 2FA y QR, y agenda.
- La primera corrida tuvo 3 fallos:
  - 2 los causé yo: `demo-pestanas` seguía suspendido;
  - 1 es una carrera conocida de la prueba de gestión en móvil.
- Con el negocio reactivado, la segunda corrida pasó entera: 72 de 72.

## Hallazgos

### SEG-E8-01 — El turno manual permite mandar emails a direcciones arbitrarias sin límite de cantidad
- **Severidad:** Baja. El impacto es medio: emails no pedidos desde el dominio de BENi, con riesgo para su reputación de envío. Es poco probable: hace falta una cuenta de dueño invitada por el Director, o la de un profesional en su agenda.
- **Estado:** Confirmado.
- **Ubicación:** `POST /api/v1/panel/appointments` (`src/server/services/panel-appointments.ts`, `createPanelAppointment`).
- **Qué pasa:**
  - Cada alta con email manda una confirmación (con link de gestión) a la dirección que se escribió.
  - Por usuario, por negocio y por hora no hay ningún límite. Solo rige D-54: 10 emails por destinatario y por día.
  - Con direcciones distintas, la cantidad no tiene techo. Cancelar en lote suma hasta 200 × 10 emails por hora, pero solo a direcciones que ya estaban en los turnos.
  - El contenido lo pone el negocio (nombre, dirección y teléfono del negocio). El nombre del cliente no va en el email.
- **Cómo reproducirlo (local):** con la sesión del dueño, 15 altas seguidas con 15 emails distintos dan 15 × `201` y 15 `confirmacion` `enviado` en 2,4 s (dinámico §8).
- **Recomendación:**
  - Backend agrega un tope de altas manuales con email por usuario y hora (p. ej. 60) y/o un tope diario de emails al cliente por negocio, con `429` y el texto de siempre.
  - El Líder fija los valores junto con SEG-E6-04 (emails a terceros), que ya está abierto con el Director.
- **Referencia:** OWASP API4:2023 (consumo de recursos sin restricción), CWE-770.

### SEG-E8-02 — D-68: el link de gestión sigue vivo después de que el negocio mueve el turno
- **Severidad:** Informativa (es una decisión aceptada, pendiente de que la confirme el Director).
- **Estado:** Confirmado.
- **Ubicación:** `moveAppointment` (D-68 y BE-12).
- **Qué pasa:**
  - Al mover, ningún link se revoca y todos pasan a vencer según el horario nuevo, que puede estar a hasta 365 días.
  - Gracias a BE-2, el cliente no puede pisar el cambio del negocio (verificado).
  - El costo: un link reenviado o filtrado sigue sirviendo para ver, cancelar o reprogramar ese turno hasta su nuevo vencimiento. Con PP-16 dejaría de servir.
- **Recomendación:** el Director confirma D-68 sabiendo esto. Dueño: Líder/Director. No hace falta código.
- **Referencia:** OWASP ASVS V3 (vida útil de tokens), CWE-613.

### SEG-E8-03 — Anonimizar no alcanza las copias fuera de la base
- **Severidad:** Informativa.
- **Estado:** Confirmado (la base). Para el proveedor es Potencial: no se probó, porque en local no hay proveedor.
- **Ubicación:** HU-PAN-08 / D-67.
- **Qué pasa:** la base queda limpia, pero los datos siguen:
  - en los emails ya enviados (08.9 lo avisa);
  - en los registros del proveedor de email (Resend) durante su retención;
  - en las copias de respaldo hasta que rotan (S-9);
  - en local, en `.data/outbox` (solo desarrollo).
- **Recomendación:** el Líder lo lleva al texto legal o de privacidad (Ley 25.326), con la retención del proveedor de email y de los respaldos, antes de publicar. No hace falta código.
- **Referencia:** OWASP Top 10 Privacy Risks P4, CWE-212.

### SEG-E8-04 — Un profesional de un negocio suspendido recibe `403 FORBIDDEN` y no `READ_ONLY` en las rutas del dueño
- **Severidad:** Informativa.
- **Estado:** Confirmado.
- **Ubicación:**
  - `requireMembership` (`src/server/http/guards.ts`) controla el rol antes que la suspensión;
  - rutas `move`, `PATCH /clients/{id}`, `cancel-future` y `anonymize`.
- **Qué pasa:**
  - El profesional suspendido recibe "no tenés permiso" en vez del texto de solo lectura.
  - No cambia nada y la pantalla no le muestra esos botones, así que no hay impacto de seguridad.
  - Lo anoto porque la tarea pedía `READ_ONLY` en cada escritura.
- **Recomendación:** ninguna obligatoria. Si se quiere el texto de solo lectura también ahí, Backend invierte el orden de las dos comprobaciones.
- **Referencia:** —

## Fuera de alcance / preexistente

- **SEG-E8-P1 (Informativa, Backend):** `POST /api/auth/two-factor/enable` (Better Auth, desde la etapa de invitaciones) devuelve `totpURI` y los códigos de respaldo sin `Cache-Control: no-store`.
  - Por ser un POST, ni el navegador ni un proxy la guardan sin una indicación explícita, así que el riesgo es mínimo. ASVS V8.2.1 igual pide `no-store` para datos sensibles.
  - Recomendación: agregar `no-store` a las respuestas de `/api/auth/*` en `src/app/api/auth/[...all]/route.ts`.
  - Evidencia: navegador §1.
- **`npm audit`:** 4 moderadas en `drizzle-kit` → `@esbuild-kit` → `esbuild` (servidor de desarrollo de esbuild). Iguales a las de la etapa 7. No llegan a producción.
- **Siguen abiertas sin cambios:** SEG-E6-04/05/13 (con el Director) y los pendientes de despliegue de `ESTADO.md`.

## Qué se revisó y qué no

**Revisado**
- **Código:**
  - las 12 rutas nuevas de `/api/v1/panel`;
  - `panel-agenda`, `panel-appointments`, `panel-clients`, `panel-emails` y `panel-permissions`;
  - las migraciones 0011 y 0012;
  - los cambios en `cancellation`, `manage` (BE-2), `notification-queue`, `maintenance`, `guards`, `rate-limit`, `public` y `availability`;
  - `qr.ts`, `codigo-qr.tsx`, `dos-pasos.tsx`, `support.ts` y `soporte*.tsx`;
  - en `src/app/panel`, `src/ui` y `src/app/admin`: búsqueda de `dangerouslySetInnerHTML`, `innerHTML`, almacenamiento del navegador y `console`.
- **En ejecución:** todo lo listado arriba, con build de producción.

**No revisado**
- La lista de profesionales y servicios para el formulario (`GET /panel/services` y `/panel/professionals`): ya existían.
- El rendimiento (D-69).
- La accesibilidad.
- Los E8-02/03 (profesional inactivo con login) y el E8-17 (dos negocios) de forma dinámica.
- Anular emails `pendiente` al anonimizar: no hubo ninguno en el momento de la prueba. Se revisó solo en el código (`anonymizeClient` y `obsolete`, que descarta los de un cliente anonimizado).
- El proveedor real de email y el hosting.
- `npm run test:db` (lo corrió Backend: 599/599).

## Próximos pasos recomendados

1. **Líder:** decidir el tope de SEG-E8-01 junto con SEG-E6-04. Backend lo implementa y Seguridad re-audita ese punto.
2. **Director:** confirmar D-68 sabiendo lo de SEG-E8-02.
3. **Líder:** llevar SEG-E8-03 al texto de privacidad antes de publicar.
4. **Opcional, Backend:** SEG-E8-04 y SEG-E8-P1.
5. **QA:** ya puede probar la etapa.

## Re-auditoría (2026-12-27): D-70

Alcance: SEG-E8-01 y SEG-E8-P1, corregidos en `05972aa` y `c4c2031` (HEAD `4f9c855`). Entorno local: `next build` y `next start` en 127.0.0.1:3120 con `TRUSTED_IP_HEADER=x-real-ip`, base propia `beni_seg_r8` en 5433 (borrada al terminar), cuentas `seg-r8-*@example.com`. No se instaló nada. Evidencia: `docs/evidencia/etapa-8-seg-reaudit.txt` (§1 a §5, con los scripts).

### Veredicto (solo sobre el alcance pedido): **Apto**

| ID | Antes | Ahora |
|---|---|---|
| SEG-E8-01 | Baja, abierto | **Cerrado** (verificado en ejecución) |
| SEG-E8-P1 | Informativa, preexistente | **Cerrado** (verificado en ejecución) |
| SEG-E8-05 | — | Nuevo, Informativa (no bloquea) |

Siguen como estaban, sin cambiar el veredicto: SEG-E8-02 (decide el Director), SEG-E8-03 (texto de privacidad) y SEG-E8-04 (aceptado en D-70).

### SEG-E8-01: cerrado
Verificado en ejecución (evidencia §1):
- **Tope:** la alta número 61 de la hora da `429 RATE_LIMITED`. Trae `Retry-After` (3590 s), `Cache-Control: no-store` y el texto de D-70.
- **Rechazos sin email:** con el tope alcanzado se probaron 8 altas rechazadas. Después de ellas no hubo emails nuevos en el outbox, ni turnos nuevos, ni notificaciones nuevas. El contador quedó en 60 y `window_start` no cambió, porque la transacción deshace la cuenta.
- **Qué no suma al contador:** los rechazos 409, 403, 404 y 400 y el reintento del mismo pedido. Tampoco mandan email.
- **El cupo no se puede saltear.** Es uno solo por negocio y lo comparten:
  - el dueño, sea cual sea el profesional en el que cargue;
  - los profesionales, cada uno en su agenda;
  - otra IP, una sesión nueva o una cuenta nueva del mismo negocio;
  - un profesional al que se le cambió el rol a dueño;
  - altas sin email, con `client.id` existente o con otro servicio.
  
  Otro negocio tiene su propio contador (control).
- **Carrera:** se mandaron 6 altas en paralelo con el contador en 58. Resultado: exactamente 2 × `201` y 4 × `429`.
- **Borde entre ventanas (con el reloj real):**
  - a 5 s y a 2 s del final de la ventana, la respuesta es `429` con `Retry-After` de 5 y de 2;
  - pasado el final, responde `201` y arranca una ventana nueva con el contador en 1;
  - con `window_start` exactamente 3600 s atrás, la ventana ya está vencida.
- **Revisión de código:** los otros caminos que mandan emails al cliente no permiten elegir una dirección nueva:
  - reenviar: va a `turn.clientEmail`, con tope de 3 por turno cada 24 h;
  - mover y cancelar en lote: van a las direcciones que ya tienen los turnos;
  - `PATCH /clients/{id}`: cambia la ficha, no el email de los turnos ya creados.

### SEG-E8-P1: cerrado
Verificado en ejecución (evidencia §2):
- Todas las respuestas de `/api/auth/two-factor/*` llevan una sola cabecera `Cache-Control: no-store`. Se probaron `enable`, `get-totp-uri`, `verify-totp`, `generate-backup-codes`, `verify-backup-code`, `disable`, un método no permitido y una ruta inexistente.
- Lo mismo vale con éxito (200, con `totpURI` y los 10 códigos de respaldo) y con error (400, 401 y 404).
- Fuera de `two-factor` no cambió nada.

### SEG-E8-05: el tope usa una ventana fija y en el borde admite hasta 120 altas seguidas
- **Severidad:** Informativa. La cantidad de emails sigue teniendo techo: como mucho 120 en unos minutos y 60 por hora en promedio. D-54 sigue rigiendo por destinatario.
- **Estado:** Confirmado. La ventana vuelve a 1 al pasar el borde (evidencia §1, sección 7). Las 120 altas seguidas no se cargaron: salen de cómo funciona la ventana fija.
- **Ubicación:** `enforceRateLimit` (`src/server/security/rate-limit.ts`), que también usan los demás topes.
- **Qué pasa:** se pueden cargar 60 altas al final de una ventana y otras 60 al principio de la siguiente.
- **Recomendación:** ninguna obligatoria; es el comportamiento esperado de una ventana fija. Si el Líder quiere un techo estricto de 60 en cualquier hora, Backend puede pasar a una ventana deslizante.
- **Referencia:** OWASP API4:2023, CWE-770.

### Regresión rápida (evidencia §3)
- `npm test` pasó: 301/301.
- `npm run test:db -- tests/integration/panel.test.ts` pasó: 42/42.
- E2E en Chromium contra el build en 3120, `agenda.spec.ts` e `invitaciones.spec.ts`:
  - **Corrida completa:** 31 pasaron, 2 fallaron y 5 no corrieron.
  - **Las dos fallidas, repetidas tres veces:**
    - `agenda.spec.ts:586` (50 turnos) pasó en las repeticiones.
    - `agenda.spec.ts:555` (negocio suspendido) falló de forma intermitente en los dos perfiles. Dio `net::ERR_ABORTED` en un `page.goto` en una vuelta y "element(s) not found" en otra. En la tercera vuelta pasaron las 4.
  - **Por qué no lo atribuyo a D-70:** esa prueba carga un solo turno por negocio y no usa `two-factor`. Además, el diff desde la auditoría solo toca `next.config.ts` (+2) y `panel-appointments.ts` (+24).
  - Lo reporto como prueba inestable para QA y Frontend.
  - Las 5 que no corrieron no se identificaron en la salida resumida y quedan sin verificar.
- En `invitaciones.spec.ts`, que incluye 2FA en el navegador, no falló ninguna.

### Fuera de alcance / preexistente
- **Informativa, Backend:** `POST /api/auth/sign-in/email` devuelve `token` en el cuerpo sin `no-store` (evidencia §2).
  - Por ser un POST sin indicaciones de frescura, ni el navegador ni un proxy lo guardan.
  - Para cerrarlo, se puede extender la regla de `next.config.ts` a `/api/auth/:path*`, como se recomendaba en SEG-E8-P1.

### Qué no se revisó
- El texto del 429 en la pantalla de Nuevo turno (eso es de QA).
- El proveedor real de email.
- Las 5 E2E que no corrieron en la corrida completa.
- `npm run test:db` completo (lo corrió Backend: 600/600).
