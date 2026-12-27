# Contrato de API — Etapa 9: panel de super-admin (sin pagos)

Dueño: Líder Técnico. Fecha: 2026-12-27. Rama `etapa-9/super-admin`. Spec: [docs/specs/etapa-9.md](../specs/etapa-9.md) (manda en comportamiento y textos). Decisiones: DIR-09, DIR-10, D-71, D-72..D-75.

## 0. Reglas comunes

- Todas las rutas nuevas están bajo `/api/v1/admin/` y empiezan con `requireSuperAdmin(request)` (`src/server/http/guards.ts`): sin sesión, dueño y profesional reciben el **404 general** y se anotan como `admin.access_denied` (como hoy); el super-admin sin 2FA, sin el segundo factor o con sesión de 12 h o más recibe lo que ya devuelve el guard, sin anotarse (PP9-13).
- Las mutaciones (`POST`) siguen las reglas existentes: `Content-Type: application/json` (si no, 415), `Origin` del propio sitio (si no, 403), cuerpo validado con Zod (`src/contracts/admin.ts`, nuevo), errores con el formato `{ error: { code, message, fields? } }`.
- Todas las respuestas de `/api/v1/admin/*` llevan `Cache-Control: private, no-store`.
- **Fechas.** Todo cálculo de días se hace en el servidor en `America/Argentina/Buenos_Aires`. Las fechas de calendario viajan como `YYYY-MM-DD` (fecha argentina); los instantes, como ISO con offset `-03:00`.
- **Datos de clientes finales:** ninguna respuesta de este contrato incluye nombres, teléfonos, emails, comentarios ni notas de clientes, ni ids de turnos (spec 05.7, S-2).
- Motivos: `reason` se recorta en los bordes; 5 a 200 caracteres; se rechazan caracteres de control (D-43). Error: `400 VALIDATION` con `fields.reason`.

## 1. Decisiones técnicas (D-72..D-75, en DECISIONES.md)

- **D-72 Fecha vigente y estado derivado.** `fechaVigente = fechaAR(current_period_end ?? trial_ends_at)`. `diasRestantes = fechaVigente − hoyAR` (días de calendario). Estado en pantalla (`state`):
  - `suspendida` si `subscription.status = 'suspendida'`;
  - si no, con `current_period_end`: `activa` si `diasRestantes ≥ 0`, si no `vencida`;
  - sin `current_period_end`: `prueba` si `diasRestantes ≥ 0`, si no `prueba_vencida`.

  Un único módulo de dominio lo calcula (`src/domain/subscription-state.ts`) y lo usan listado, detalle, filtros, orden y extensión. El `status` guardado solo distingue `suspendida` de no suspendida; ningún proceso lo pasa a `vencida` y **el vencimiento no bloquea** (pregunta K, F-5).
- **D-73 Cómo se guarda una fecha extendida.** La fecha nueva se guarda como el **fin de ese día en hora argentina** (`YYYY-MM-DDT23:59:59.999-03:00`) en la columna vigente (`current_period_end` si existe, si no `trial_ends_at`). Así `fechaAR` devuelve exactamente la fecha mostrada. `free_extension.days = fechaNueva − base` (base = máx(fechaVigente, hoyAR)), y `previous_end`/`new_end` son los instantes guardados antes y después. La fecha nueva máxima es `hoyAR + 3650` días.
- **D-74 Auditoría con negocio.** `writeAudit` recibe `businessId` (opcional) y se llama dentro de la **misma transacción** que el cambio; si falla, el cambio no se hace (08.8). Acciones nuevas: `business.extend`, `business.suspend`, `business.reactivate`. `before`/`after` guardan `{ state, currentEnd }` (y `reason` en `after`). No se guardan IP en los registros nuevos (`ip` sigue existiendo para los anteriores, pero la API no la devuelve, PP9-11).
- **D-75 Idempotencia sin columnas nuevas.** Extender: el cliente manda `expectedCurrentEnd` y `expectedNewEnd` (los de la vista previa). Si la fecha vigente actual es `expectedCurrentEnd` y el cálculo da `expectedNewEnd` → se guarda. Si la fecha vigente actual ya es `expectedNewEnd` y la última extensión de ese negocio la hizo el mismo super-admin hace menos de 10 minutos → `200 { changed: false }` (doble toque o reintento, 06.10). Cualquier otro desajuste → `409 DATES_CHANGED`. Suspender/reactivar ya en ese estado → `200 { changed: false }` (03.10). Las mutaciones bloquean la fila de `subscription` (`FOR UPDATE`).

## 2. Datos

Sin migración prevista. Si Backend necesita un índice (búsqueda por nombre/slug sin acentos, orden por fecha vigente), puede agregar la migración `0013` y avisarlo.

## 3. Lecturas

### `GET /api/v1/admin/businesses`
Query: `q` (0 a 100 caracteres, nombre o slug, sin distinguir mayúsculas ni tildes, `%` y `_` como texto), `state` = `todos` (defecto) | `prueba` | `activa` | `vencida` (incluye `prueba_vencida`) | `suspendida`, `sort` = `vence` (defecto) | `nuevos` | `nombre`, `page` (≥1, defecto 1). Tamaño fijo 25.

Orden `vence` (PP9-5): primero `diasRestantes ≥ 0` ascendente, después los vencidos con `diasRestantes` descendente; desempate por nombre y por id. `nuevos`: `createdAt` desc, id. `nombre`: nombre (colación sin acentos), id. Las suspendidas se ordenan por su fecha como las demás.

`200`:
```json
{
  "items": [{
    "id": "uuid", "name": "Barbería Pulgar", "slug": "barberia-pulgar", "category": "barberia",
    "owner": { "name": "Juan", "email": "juan@example.com" },
    "createdAt": "2026-12-01T10:00:00.000-03:00",
    "plan": "Plan único",
    "state": "prueba", "currentEnd": "2026-12-31", "daysLeft": 4,
    "appointmentsLast30Days": 120
  }],
  "counts": { "todos": 31, "prueba": 25, "activa": 0, "vencida": 4, "suspendida": 2 },
  "total": 25, "page": 1, "pageSize": 25, "pages": 1
}
```
- `counts` responde a `q` pero no a `state` (las cantidades de cada filtro con la búsqueda aplicada); `counts.todos` = suma del resto.
- `total`/`pages` son los del filtro elegido. Si `page > pages` (y `pages ≥ 1`), se devuelve la última página y `page` dice cuál es (E9-11).
- `appointmentsLast30Days`: turnos no cancelados con inicio entre `hoyAR − 29` y fin de `hoyAR` (PP9-6). Si hay un dueño sin nombre se manda `""`.
- `400 VALIDATION` con `fields` para parámetros inválidos.

### `GET /api/v1/admin/businesses/{id}`
`id` no UUID o inexistente → `404 NOT_FOUND` ("No encontramos ese negocio.").

`200`:
```json
{
  "business": {
    "id": "uuid", "name": "…", "slug": "…", "publicUrl": "/barberia-pulgar", "category": "barberia",
    "address": null, "phone": "+5491122334455", "whatsapp": null, "instagram": null,
    "createdAt": "…"
  },
  "owner": { "name": "…", "email": "…" },
  "subscription": {
    "plan": "Plan único", "state": "prueba", "startedAt": "…",
    "trialEndsOn": "2026-12-31", "periodEndsOn": null,
    "currentEnd": "2026-12-31", "daysLeft": 4
  },
  "activity": {
    "activeProfessionals": 2, "appointmentsLast30Days": 120,
    "lastAppointmentCreatedAt": "…|null", "upcomingConfirmed": 14
  },
  "history": [{
    "id": 123, "action": "business.extend", "at": "…", "actor": { "name": "…", "email": "…" },
    "before": { "state": "prueba_vencida", "currentEnd": "2026-12-20" },
    "after": { "state": "prueba", "currentEnd": "2027-01-20" },
    "reason": "Le regalo un mes"
  }]
}
```
- `phone`, `address`, etc. son datos **del negocio** (no de clientes). Lo no cargado va `null`.
- `upcomingConfirmed`: turnos `confirmado` con inicio desde ahora (para el texto 03.1).
- `history`: solo `business.extend|suspend|reactivate` de ese negocio, lo más nuevo primero, hasta 100.

### `GET /api/v1/admin/businesses/{id}/extension-preview`
Query: `mode` = `days` (1..365) | `months` (1..24) | `date`; `value` (entero, para days/months) o `date` (`YYYY-MM-DD`).
`200 { "currentEnd": "2026-12-20", "base": "2026-12-27", "newEnd": "2027-01-27", "newDaysLeft": 31, "state": "prueba", "suspended": false }`.
`400 VALIDATION` (`fields.value` / `fields.date`): 0, negativo, decimal, vacío, fuera de rango, fecha no posterior a hoy ni a `currentEnd` (mensaje "Elegí una fecha posterior al {dd/mm/aaaa}.", donde la fecha es la mayor de hoy y `currentEnd`), o más allá de `hoy + 3650`.

Meses (06.5): desde `base`, mismo día del mes destino o el último día si no existe, sumando de una sola vez.

## 4. Acciones

### `POST /api/v1/admin/businesses/{id}/extend`
Cuerpo: `{ "mode": "days"|"months"|"date", "value"?: int, "date"?: "YYYY-MM-DD", "reason": "…", "expectedCurrentEnd": "YYYY-MM-DD", "expectedNewEnd": "YYYY-MM-DD" }`.
- `200 { "changed": true, "currentEnd": "…", "daysLeft": n, "state": "…" }`; `200 { "changed": false, … }` (D-75).
- `400 VALIDATION` como la vista previa más `fields.reason`.
- `409 DATES_CHANGED` "Las fechas cambiaron. Revisá y confirmá de nuevo."
- `404 NOT_FOUND`.
- Efecto: actualiza la columna vigente (D-73), inserta `free_extension` (`grantedBy` = super-admin) y la auditoría `business.extend`, todo en una transacción. **No** cambia `status` (un suspendido sigue suspendido, 06.11). No invalida la página pública (no cambia nada visible ahí) y no manda emails (PP9-12).

### `POST /api/v1/admin/businesses/{id}/suspend`
Cuerpo: `{ "reason": "…" }` (obligatorio, 5..200).
- `200 { "changed": true, "state": "suspendida" }`; ya suspendido → `200 { "changed": false, "state": "suspendida", "message": "Este negocio ya estaba suspendido." }`.
- Efecto: `status = 'suspendida'`, `suspended_reason = reason`, auditoría `business.suspend`, en una transacción; **después del commit** `invalidatePublicPage(id)`. No toca turnos. Sin emails.

### `POST /api/v1/admin/businesses/{id}/reactivate`
Cuerpo: `{ "reason"?: "…" }` (opcional; si viene, 5..200; vacío = sin motivo).
- `200 { "changed": true, "state": "<según fechas>", "currentEnd": "…", "daysLeft": n }`; no suspendido → `200 { "changed": false, "message": "Este negocio no está suspendido." }`.
- Efecto: `status = current_period_end ? 'activa' : 'prueba'` (el estado en pantalla sale de D-72), `suspended_reason = null`, auditoría `business.reactivate`, transacción; después `invalidatePublicPage(id)`. No toca `online_booking` pausado del dueño (03.8).

El efecto de solo lectura y sin reservas ya existe para `suspendida` (guards `READ_ONLY`, `public-business.ts`, DIR-01, D-55): **no** se duplica; se prueba que se activa y se desactiva.

## 5. Auditoría

### `GET /api/v1/admin/audit`
Query: `businessId` (UUID, opcional), `type` = `todos` | `negocios` (`business.*`) | `invitaciones` (`owner_invitation.*`, `access_request.*`) | `denegados` (`admin.access_denied`) | `super_admin` (`super_admin.*`), `from`/`to` (`YYYY-MM-DD`, inclusivas en hora argentina; `from > to` → `400 VALIDATION` "Revisá las fechas."), `page` (de a 50).
`200`:
```json
{
  "items": [{
    "id": 1, "at": "…", "action": "business.suspend",
    "actor": { "name": "…", "email": "…" } ,
    "business": { "id": "uuid", "name": "…" },
    "target": "texto corto o null",
    "before": {}, "after": {}, "reason": "…|null"
  }],
  "total": 10, "page": 1, "pageSize": 50, "pages": 1,
  "businesses": [{ "id": "uuid", "name": "…" }]
}
```
- `actor` es `null` para intentos sin sesión ("Sin sesión" en pantalla).
- **Nunca** se devuelven `ip`, tokens, links ni contraseñas: `before`/`after` pasan por una lista blanca por acción (para invitaciones y pedidos: email invitado y estado; para denegados: método y ruta intentados). Una acción desconocida se devuelve con `before`/`after` en `null` y la pantalla dice "Otra acción" (08.4).
- `businesses`: lista corta (id, nombre) para el filtro "Negocio".
- No hay `PUT`, `PATCH` ni `DELETE` sobre auditoría (`405` si se intenta, sin efecto).

## 6. Pantallas (Frontend)

- `/admin/negocios` (listado; estado de búsqueda/filtro/orden/página en la URL para conservarlo al volver), `/admin/negocios/[id]` (detalle con ventanas Extender, Suspender, Reactivar), `/admin/auditoria`. Menú: "Pedidos de acceso" · "Invitaciones" · "Negocios" · "Auditoría" (PP9-14).
- Textos y estados vacíos: spec §5 y §6. Reutilizar `admin-ui.tsx`, `Formulario` y las ventanas de Invitaciones.
- La vista previa de la extensión se pide a `extension-preview` (no se calcula en el navegador) y se manda a `extend` con `expectedCurrentEnd`/`expectedNewEnd`.
- Sin aviso de días de prueba en el panel del dueño (PP9-1).

## 7. Pruebas obligatorias (D-71, cada constructor)

- **Permisos**, por **cada** ruta nueva: sin sesión, dueño, profesional, dueño de negocio suspendido → 404 general y `admin.access_denied`; super-admin sin 2FA / sin segundo factor / sesión ≥ 12 h → rechazado sin registro; super-admin válido → OK. Más `Origin` ajeno (403) y `Content-Type` incorrecto (415) en los POST.
- **Fechas con reloj fijo** (hora argentina, también con `TZ` del proceso distinta): F-1, F-2, tabla 06.4, tabla 06.5 completa, `hoy + 3650`, fecha igual a la vigente (rechazo).
- **Auditoría en la misma transacción**: forzar que falle la inserción de la auditoría y comprobar que el cambio no se guardó; 5 acciones → 5 registros con before/after correctos.
- **Privacidad**: cliente con nombre/teléfono/email únicos; buscar esos valores en todas las respuestas de `/api/v1/admin/*` (05.7, S-2).
- **Suspender/reactivar**: página pública sin reservas y con reservas en la siguiente carga (sin reiniciar), `READ_ONLY` del dueño y del profesional, turnos intactos; idempotencia; carrera de dos suspensiones (un solo registro).
- **Listado**: 26+ negocios en distintos estados, `counts`, paginado sin repetidos ni faltantes, `page > pages`, búsqueda con tildes y `%`.
- **Rendimiento (línea base, D-69/regla 17)**: listado con 50 negocios y 1.000 turnos/día, detalle con 5.000 turnos, auditoría con 10.000 registros: medir y anotar mediana y p95 de la API, diciendo qué cubre.
