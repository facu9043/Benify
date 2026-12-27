# Etapa 9: implementación del servidor (Backend)

Contrato: [etapa-9.md](etapa-9.md). Spec: [../specs/etapa-9.md](../specs/etapa-9.md). Evidencia: [../evidencia/etapa-9-backend.txt](../evidencia/etapa-9-backend.txt).

Sin migración (no hizo falta la 0013).

## Endpoints

Todos: super-admin con 2FA y sesión de menos de 12 h. Cualquier otro: 404 general (anotado); sin 2FA: 403 `TWO_FACTOR_REQUIRED`; sin segundo factor o con 12 h: 401. Todas las respuestas: `Cache-Control: private, no-store`. Los POST exigen `Origin` propio (403) y `application/json` (415).

| Método y ruta (`/api/v1/admin`) | Entrada | 200 | Errores |
|---|---|---|---|
| `GET /businesses` | `q`, `state`, `sort`, `page` | `AdminBusinessListDto` | 400 |
| `GET /businesses/{id}` | — | `AdminBusinessDetailDto` | 404 |
| `GET /businesses/{id}/extension-preview` | `mode` + `value` o `date` | `ExtensionPreviewDto` | 400, 404 |
| `POST /businesses/{id}/extend` | `mode`, `value` o `date`, `reason`, `expectedCurrentEnd`, `expectedNewEnd` | `SubscriptionChangeDto` | 400, 404, 409 `DATES_CHANGED` |
| `POST /businesses/{id}/suspend` | `reason` | `SuspendResultDto` | 400, 404 |
| `POST /businesses/{id}/reactivate` | `reason` opcional (`{}` vale) | `ReactivateResultDto` | 400, 404 |
| `GET /audit` | `businessId`, `type`, `from`, `to`, `page` | `AuditListDto` | 400 |

Tipos y esquemas: `src/contracts/admin.ts`. `PUT`, `PATCH` y `DELETE` sobre `/audit` dan 405 (lo hace Next).

## Diferencias y precisiones respecto del contrato

| # | Qué | Motivo |
|---|---|---|
| 1 | El código de validación es `VALIDATION_ERROR` (el contrato dice `VALIDATION`) | Es el que ya usa toda la API |
| 2 | La IP se deja de guardar solo en `business.*`. Invitaciones, pedidos e intentos denegados la siguen guardando; la API nunca la devuelve | "Registros nuevos" de D-74 se leyó como las acciones nuevas. A confirmar |
| 3 | `reason` admite saltos de línea; los demás caracteres de control se rechazan | Igual que los motivos que ya existen |
| 4 | La entrada es estricta: un parámetro o campo de más da 400. Con `mode=days` o `months` se manda solo `value`; con `date`, solo `date` | Convención de la API |
| 5 | `state` de la vista previa es el que queda después de extender (un suspendido da `suspendida`) | El contrato no lo precisaba; coincide con su ejemplo |
| 6 | En `/audit`, `target` es `null` cuando hay `business`; en los denegados, `after` es `{ method, path }`; `page` de más devuelve la última, como en el listado; `from`/`to` van de 2000 a 2999 | Precisiones |
| 7 | El listado se filtra y ordena en memoria | Una sola definición de estado (D-72); con 50 negocios, mediana de 18 ms |
| 8 | Las rutas de admin anteriores también responden `private, no-store` (antes `no-store`) | §0: "todas las respuestas" |
| 9 | `next dev` ya no registra las URL de admin con parámetros | Spec S-3: las búsquedas no van a registros técnicos |

## Textos nuevos (no están en la spec; a confirmar)

- "Ingresá un número entero de 1 a 365." / "de 1 a 24."
- "La fecha no puede pasar del dd/mm/aaaa." (tope de hoy + 3650 días)
- "Elegí una fecha." (fecha vacía o imposible)
- "El motivo puede tener hasta 200 caracteres." ("Escribí el motivo (5 caracteres o más)." ya existía)
- "Página inválida."

"Elegí una fecha posterior al {fecha}." sale en `error.message` y en `fields.date` (o `fields.value`).

## Para Frontend

- Estado y días vienen calculados (`state`, `currentEnd`, `daysLeft`): no recalcular en el navegador. El texto de los días (§4.1) está en `daysLeftText` de `src/domain/subscription-state.ts`; `displayDay` pasa `AAAA-MM-DD` a `dd/mm/aaaa`.
- `state` posible: `prueba`, `activa`, `prueba_vencida`, `vencida`, `suspendida`. El filtro `vencida` trae las dos vencidas.
- Extender: pedir la vista previa y mandar `expectedCurrentEnd = currentEnd` y `expectedNewEnd = newEnd`. Ante 409, volver a pedirla. `changed: false` se muestra como éxito.
- `reactivate` sin cambios devuelve solo `changed` y `message`.
- `page` de la respuesta puede ser menor que la pedida. Sin resultados: `pages: 0`, `page: 1`.
- `owner.name` puede venir `""`; `actor` es `null` en intentos sin sesión.
- En la auditoría las acciones que no estén en la tabla 08.3 se muestran como "Otra acción".

## Ejemplos reales

Servidor de producción local (`next start`), datos ficticios. Salida completa en la evidencia.

```

### GET businesses?q=perf-10
200 · Cache-Control: private, no-store
{"items":[{"id":"d1a42113-f9f7-47ee-8262-e838084a3840","name":"Negocio Perf 10","slug":"perf-10","category":"barberia","owner":{"name":"Dueño Perf 10","email":"dueno-perf-10@example.com"},"createdAt":"2026-03-12T12:27:59.867-03:00","plan":"Plan único","state":"prueba","currentEnd":"2026-12-31","daysLeft":4,"appointmentsLast30Days":600}],"counts":{"todos":1,"prueba":1,"activa":0,"vencida":0,"suspendida":0},"total":1,"page":1,"pageSize":25,"pages":1}

### GET extension-preview?mode=months&value=1
200 · Cache-Control: private, no-store
{"currentEnd":"2026-12-31","base":"2026-12-31","newEnd":"2027-01-31","newDaysLeft":35,"state":"prueba","suspended":false}

Cuerpo de extend: {"mode":"days","value":15,"reason":"Le regalo quince días","expectedCurrentEnd":"2026-12-31","expectedNewEnd":"2027-01-15"}

### POST extend
200 · Cache-Control: private, no-store
{"changed":true,"state":"prueba","currentEnd":"2027-01-15","daysLeft":19}

### POST extend repetido
200 · Cache-Control: private, no-store
{"changed":false,"state":"prueba","currentEnd":"2027-01-15","daysLeft":19}

### POST extend con fechas viejas
409 · Cache-Control: private, no-store
{"error":{"code":"DATES_CHANGED","message":"Las fechas cambiaron. Revisá y confirmá de nuevo."}}

### POST extend inválido
400 · Cache-Control: private, no-store
{"error":{"code":"VALIDATION_ERROR","message":"Revisá los datos ingresados.","fields":{"value":"Ingresá un número entero de 1 a 365.","reason":"Escribí el motivo (5 caracteres o más).","expectedCurrentEnd":"Usá el formato AAAA-MM-DD","expectedNewEnd":"Usá el formato AAAA-MM-DD"}}}

### GET extension-preview con fecha pasada
400 · Cache-Control: private, no-store
{"error":{"code":"VALIDATION_ERROR","message":"Elegí una fecha posterior al 15/01/2027.","fields":{"date":"Elegí una fecha posterior al 15/01/2027."}}}

## Página pública real /perf-10 (next start, con su caché)
antes: cerrada=false motivo_visible=false | cerrada=false motivo_visible=false

### POST suspend
200 · Cache-Control: private, no-store
{"changed":true,"state":"suspendida"}

suspendido, siguiente carga: cerrada=true motivo_visible=false

### POST suspend repetido
200 · Cache-Control: private, no-store
{"changed":false,"state":"suspendida","message":"Este negocio ya estaba suspendido."}

### POST reactivate
200 · Cache-Control: private, no-store
{"changed":true,"state":"prueba","currentEnd":"2027-01-15","daysLeft":19}

reactivado, siguiente carga: cerrada=false motivo_visible=false

### POST reactivate repetido
200 · Cache-Control: private, no-store
{"changed":false,"message":"Este negocio no está suspendido."}

### GET detalle
200 · Cache-Control: private, no-store
{"business":{"id":"d1a42113-f9f7-47ee-8262-e838084a3840","name":"Negocio Perf 10","slug":"perf-10","publicUrl":"/perf-10","category":"barberia","address":null,"phone":null,"whatsapp":null,"instagram":null,"createdAt":"2026-03-12T12:27:59.867-03:00"},"owner":{"name":"Dueño Perf 10","email":"dueno-perf-10@example.com"},"subscription":{"plan":"Plan único","state":"prueba","startedAt":"2026-12-27T12:27:59.889-03:00","trialEndsOn":"2027-01-15","periodEndsOn":null,"currentEnd":"2027-01-15","daysLeft":19},"activity":{"activeProfessionals":1,"appointmentsLast30Days":600,"lastAppointmentCreatedAt":"2026-12-27T12:28:07.755-03:00","upcomingConfirmed":11},"history":[{"id":10003,"action":"business.reac …(cortado)

### GET audit?businessId=…&type=negocios (recortado)
{"items":[{"id":10003,"action":"business.reactivate","at":"2026-12-27T12:28:23.070-03:00","actor":{"name":"Director de Prueba","email":"director-perf@example.com"},"before":{"state":"suspendida","currentEnd":"2027-01-15"},"after":{"state":"prueba","currentEnd":"2027-01-15"},"reason":null,"business":{"id":"d1a42113-f9f7-47ee-8262-e838084a3840","name":"Negocio Perf 10"},"target":null},{"id":10002,"action":"business.suspend","at":"2026-12-27T12:28:22.945-03:00","actor":{"name":"Director de Prueba","email":"director-perf@example.com"},"before":{"state":"prueba","currentEnd":"2027-01-15"},"after":{"state":"suspendida","currentEnd":"2027-01-15"},"reason":"Motivo de la suspensión de prueba","busin …(cortado)

## Rechazos en el servidor real
PUT /audit -> 405
PATCH /audit -> 405
DELETE /audit -> 405
POST suspend con Origin ajeno -> 403 {"error":{"code":"FORBIDDEN","message":"Origen no permitido."}}

### GET detalle inexistente
404 · Cache-Control: private, no-store
{"error":{"code":"NOT_FOUND","message":"No encontramos ese negocio."}}

### GET businesses sin sesión
404 · Cache-Control: private, no-store
{"error":{"code":"NOT_FOUND","message":"No encontramos lo que buscás."}}
```
