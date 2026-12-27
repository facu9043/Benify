# Contrato — Revisión v1, fase 1: campanita del dueño, auditoría (DIR-14) y plural

Dueño: Líder Técnico. Fecha: 2026-12-27. Rama `revision/v1` (desde main `d3b1b30`). Decisiones: DIR-11..DIR-15, D-77..D-79.
Spec: este documento hace de spec y contrato (cambio chico, pedido explícito del Director). Lo visible y dudoso se construye con la propuesta marcada **[A CONFIRMAR]**.

## A. Campanita de avisos del dueño (DIR-12)

### A.1 Comportamiento (criterios)
- **N-1** En el panel del dueño hay un botón con ícono de campana en la cabecera (celular y escritorio), con contador de no leídos (oculto si es 0; "9+" desde 10). Nombre accesible: "Avisos" / "Avisos, N sin leer".
- **N-2** Al tocarlo se abre una lista (hoja en celular, panel desplegable en escritorio), lo más nuevo primero, de a 20 con "Ver más". Cada aviso: ícono, texto, fecha y hora (hora argentina) y marca de no leído (punto + texto oculto "sin leer"; no solo color).
- **N-3** Tipos y textos **[A CONFIRMAR]**:
  - `negocio_suspendido`: "Tu negocio quedó suspendido. La página no toma reservas nuevas y el panel queda solo para ver. Los turnos ya reservados siguen en pie." + "Si tenés dudas, escribinos." (link `mailto:` con `supportEmail()`).
  - `negocio_reactivado`: "Tu negocio volvió a estar activo: ya toma reservas y podés hacer cambios en el panel."
  - `prueba_extendida`: "Te extendimos la prueba gratis hasta el {dd/mm/aaaa}." (fecha nueva vigente, D-73).
  - Estado vacío: "No tenés avisos."
- **N-4** El **motivo** interno (extender/suspender/reactivar) **nunca** se guarda en el aviso ni viaja en ninguna respuesta del panel. Tampoco quién lo hizo.
- **N-5** "Marcar todos como leídos" y, al abrir la lista, los avisos visibles **no** se marcan solos: se marca uno al tocarlo, o todos con el botón **[A CONFIRMAR]**. El contador se actualiza al momento y al recargar.
- **N-6** Solo para el **dueño** del negocio activo. El profesional no ve la campana y la API le responde `403 FORBIDDEN`. Aislado por negocio: un dueño de dos negocios ve solo los del negocio activo; ids de otro negocio → `404`.
- **N-7** **Excepción explícita a READ_ONLY:** con el negocio suspendido, el dueño puede listar y marcar como leídos (es la única escritura permitida en solo lectura). Test explícito.
- **N-8** El contador se refresca al cargar el panel y cada 60 s mientras la pestaña está visible (mismo ritmo que la agenda).
- **N-9** Varios dueños de un mismo negocio comparten el estado de leído (por negocio) **[A CONFIRMAR]**.

### A.2 Datos (D-77)
Tabla `owner_notification`:
- `id uuid pk`, `business_id uuid not null` FK `business` (on delete cascade), `kind text not null` con CHECK en (`negocio_suspendido`, `negocio_reactivado`, `prueba_extendida`) — sumar un tipo = migración que amplía el CHECK y un texto; `data jsonb not null default '{}'` (lista blanca por tipo: `prueba_extendida` → `{ "newEnd": "YYYY-MM-DD" }`; los demás `{}`), `source_key text not null`, `created_at timestamptz default now()`, `read_at timestamptz null`.
- `UNIQUE (business_id, source_key)`: `source_key` = `audit:{admin_audit_log.id}` del cambio que lo originó. Se inserta **en la misma transacción** que extender/suspender/reactivar, después de la auditoría, con `ON CONFLICT DO NOTHING`. Un `changed:false` (idempotencia D-75) no crea aviso.
- Índice `(business_id, created_at desc)` y parcial `(business_id) where read_at is null`.
- **Retención (DIR-07):** el mantenimiento borra avisos con `created_at` de más de 6 meses (leídos o no), con los mismos bordes y tests que la retención de emails.

### A.3 API
Todas con `requireMembership(request, OWNER)` en una variante que **no** aplica READ_ONLY (nombre explícito, p. ej. `{ allowSuspended: true }`), `Cache-Control: private, no-store`.
- `GET /api/v1/panel/notifications?before={id}` → `200 { "items": [{ "id", "kind", "createdAt", "readAt", "data" }], "unread": n, "hasMore": bool }` (20 por página, orden `created_at desc, id desc`; `before` = cursor).
- `GET /api/v1/panel/notifications/unread-count` → `200 { "unread": n }`.
- `POST /api/v1/panel/notifications/read` cuerpo `{ "ids": [uuid, …] }` (1..50) **o** `{ "all": true }` → `200 { "unread": n }`. Ids ajenos o inexistentes se ignoran sin error (no revela existencia). Idempotente. Reglas habituales de POST (Origin, Content-Type).
- `GET /api/v1/panel/me` **no** cambia.

### A.4 Pruebas obligatorias
Creación en la misma transacción (forzar falla del aviso → la acción no se guarda, y viceversa); sin duplicados al repetir; motivo ausente en todas las respuestas (buscar un motivo único); aislamiento entre negocios; profesional 403; sin sesión 401; dueño suspendido lista y marca (y cualquier otra escritura sigue `READ_ONLY`); retención con bordes; E2E: el super-admin suspende → el dueño ve el contador y el aviso; marcar leído; celular 375 y escritorio; axe; teclado (Escape cierra y el foco vuelve a la campana).

## B. Auditoría: quitar datos personales de pedidos descartados (DIR-14, D-78)

- Cuando el mantenimiento borra un `access_request` descartado por la retención de 6 meses, en **la misma transacción** se redactan los registros de `admin_audit_log` con `target_table = 'access_request'` y `target_id = ese id`: en `before` y `after` se reemplazan los valores de datos personales (email, nombre, teléfono, nombre del negocio propuesto, mensaje y cualquier texto libre de esa persona) por `null` y se agrega `"redacted": true`. Se conservan `id`, `actor_user_id`, `action`, `business_id`, `target_table`, `target_id`, `created_at`.
- Backend revisa además si algún otro registro guarda el email de esa persona (p. ej. `admin.access_denied` no debería) y lo informa; no amplía el alcance sin avisar.
- **Excepción mínima a D-16/D-20:**
  - `beni_app` sigue **sin** permiso de UPDATE/DELETE/TRUNCATE sobre `admin_audit_log`.
  - Una función `SECURITY DEFINER` (p. ej. `redact_access_request_audit(request_id uuid)`), propiedad del dueño del esquema, con `search_path` fijo, es lo único que puede hacerlo; `GRANT EXECUTE` a `beni_app`. Activa una marca local a la transacción (`set_config('beni.audit_redaction','on', true)`).
  - El trigger `admin_audit_log_reject_change` permite un UPDATE solo si esa marca está activa **y** cambian únicamente `before`/`after` **y** `target_table = 'access_request'` **y** el resultado tiene `redacted = true`. DELETE y TRUNCATE siguen rechazados siempre.
  - Solo la llama el servicio de mantenimiento.
- La pantalla de auditoría del super-admin muestra un registro redactado como "Datos borrados por antigüedad" en lugar del email **[A CONFIRMAR]**.
- Tests: redacción con bordes de 6 meses ±1 día; pedidos invitados o pendientes no se tocan; UPDATE directo desde `beni_app` rechazado; UPDATE con la marca pero cambiando otra columna o en otra tabla destino rechazado; llamar a la función con un pedido no borrado no redacta nada (o se rechaza: elegir y documentar); DELETE/TRUNCATE siguen rechazados.
- **Seguridad la revisa en especial** en la fase 2.

## C. Plural en la ventana Suspender
"Los turnos ya reservados siguen en pie (1 confirmado de hoy en adelante)…" / "(N confirmados …)" / con 0: "(no hay turnos confirmados de hoy en adelante)". Test.
