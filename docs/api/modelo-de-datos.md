# BENi — Modelo de datos (contrato v1)

Dueño: Líder Técnico. Cambios: solo con aprobación del Líder (avisar a Backend y Frontend).
Fuente: `docs/specs/v1.md` §6 y §8, `docs/STACK.md`, `docs/DECISIONES.md`.
Motor: PostgreSQL 16+ (local en Docker, Neon en la nube). ORM: Drizzle. Nombres de tablas y columnas en inglés `snake_case`; valores de estado en español como en la spec.

## Convenciones

- Claves primarias: `id uuid` generado en la base (`gen_random_uuid()`).
- Fechas y horas: `timestamptz` (UTC). Se interpretan en `business.time_zone` (por defecto `America/Argentina/Buenos_Aires`).
- Horas de horario semanal: `time` local del negocio; día de semana `smallint` 0 = domingo … 6 = sábado (igual que `Date.getDay()`).
- Dinero: `integer` en **centavos de ARS** (`price_cents`). Nunca `float`.
- Toda tabla con datos de un negocio tiene `business_id uuid not null` y una restricción `unique (business_id, id)` para permitir **claves foráneas compuestas** `(business_id, x_id)`: así la base impide relacionar filas de negocios distintos (spec §6.4).
- `created_at timestamptz not null default now()`, `updated_at timestamptz not null default now()` en tablas editables.
- Enumeraciones: tipos `enum` de Postgres (Drizzle `pgEnum`).
- Valores de negocio que el Director aún no fijó (precio del plan, texto de cómo pagar) son **datos**, nunca constantes en el código.

## Autenticación (Better Auth)

Las tablas `user`, `session`, `account`, `verification` (y `two_factor` del plugin de 2FA) se generan con la CLI oficial de Better Auth para el adaptador de Drizzle; no se escriben a mano. Campos adicionales en `user`:

| Columna | Tipo | Regla |
|---|---|---|
| `is_super_admin` | boolean not null default false | Solo se activa con `npm run admin:crear` o SQL; nunca por API. |
| `can_own_business` | boolean not null default false | Habilitación de dueño (CA-01.6). La ponen la invitación aceptada y la migración 0010; nunca por API. |

**Registro cerrado (D-61):** un hook de Better Auth solo deja crear usuarios al activar una invitación de dueño o si el email tiene una invitación de profesional vigente.

`session.two_factor_verified boolean`: true solo en las sesiones creadas al verificar el segundo factor; el panel de super-admin la exige.

`session` lleva un campo adicional `active_business_id uuid null` (negocio elegido cuando el usuario tiene varias membresías, decisión 14). El servidor valida en cada request que exista una membresía vigente para ese negocio.

## Tablas

### business
| Columna | Tipo | Regla |
|---|---|---|
| id | uuid pk | |
| slug | text not null | `^[a-z0-9](?:[a-z0-9-]{1,38}[a-z0-9])$` (3–40), sin `--`; índice único sobre `lower(slug)`; no está en la lista de reservadas (ver abajo). No se puede cambiar en v1. |
| name | text not null | 2–80 caracteres |
| category | enum `business_category` | `barberia`, `unas`, `pestanas_cejas`, `estetica`, `peluqueria`, `otro` |
| description | text null | ≤ 500 |
| address | text null | ≤ 200 |
| phone | text null | E.164 normalizado (`+549…`) |
| whatsapp | text null | E.164 normalizado |
| instagram | text null | usuario sin `@`, ≤ 30 |
| contact_email | text null | email del negocio (reply-to) |
| logo_url, cover_url | text null | URL de Vercel Blob |
| brand_color | char(7) not null default `#0a0a0a` | `#rrggbb` minúsculas |
| brand_foreground | char(7) not null default `#ffffff` | calculado por el servidor |
| brand_strong | char(7) not null default `#0a0a0a` | calculado por el servidor (≥ 3:1 sobre blanco) |
| brand_contrast | numeric(4,2) not null | contraste `brand_foreground` sobre `brand_color` |
| time_zone | text not null default `America/Argentina/Buenos_Aires` | |
| slot_interval_min | smallint not null default 30 | ∈ {10,15,20,30,60} |
| buffer_min | smallint not null default 0 | 0–120 |
| min_advance_min | integer not null default 120 | 0–10080 |
| max_advance_days | smallint not null default 30 | 1–365 |
| cancel_limit_hours | smallint not null default 12 | 0–72 |
| reminder_enabled | boolean not null default true | |
| reminder_hours_before | smallint not null default 24 | 1–72 |
| max_future_per_phone | smallint not null default 3 | 1–20 |
| show_prices | boolean not null default true | |
| online_booking_enabled | boolean not null default true | interruptor (decisión 39) |
| published_at | timestamptz null | se publica cuando el dueño verificó su email |
| created_at, updated_at | timestamptz | |

Slugs reservados (no se permiten): `admin`, `api`, `panel`, `login`, `logout`, `registro`, `signup`, `ingresar`, `gestion`, `turno`, `turnos`, `reservar`, `ayuda`, `soporte`, `precios`, `planes`, `terminos`, `privacidad`, `legal`, `static`, `public`, `assets`, `_next`, `favicon.ico`, `robots.txt`, `sitemap.xml`, `beni`, `www`, `mail`, `app`, `dashboard`, `cuenta`, `config`, `auth`. La lista vive en el código (`domain/slug.ts`) y se exporta para pruebas.

### membership
| Columna | Tipo | Regla |
|---|---|---|
| id | uuid pk | |
| business_id | uuid fk business | |
| user_id | text fk user | tipo igual al id de `user` de Better Auth |
| role | enum `membership_role` | `dueno`, `profesional` |
| professional_id | uuid null | fk compuesta `(business_id, professional_id)` → professional |
| created_at | timestamptz | |
| | | unique `(business_id, user_id)` |

### professional
| id uuid pk · business_id · display_name text not null (≤ 60) · photo_url text null · active boolean default true · sort_order smallint default 0 · created_at, updated_at · unique (business_id, id) |

### service
| id · business_id · name (≤ 80) · description (≤ 300) null · duration_min smallint not null (5–480) · price_cents integer not null ≥ 0 (0 = "Consultar") · active boolean default true · sort_order · created_at, updated_at · unique (business_id, id) |

### service_professional
| business_id · service_id · professional_id · pk (service_id, professional_id) · fk compuestas a service y professional con el mismo business_id |

### weekly_schedule
| id · business_id · professional_id (fk compuesta) · weekday smallint 0–6 · start_time time · end_time time · check `start_time < end_time` |
Tramos del mismo profesional y día no se superponen: restricción de exclusión o validación en servidor + prueba (Backend decide y lo anota).

### time_off (bloqueos)
| id · business_id · professional_id uuid null (null = todo el negocio) · starts_at timestamptz · ends_at timestamptz · kind enum `time_off_kind` (`bloqueo`, `vacaciones`, `feriado`) · reason text null (≤ 120) · created_by text null (fk `user`, `on delete set null`; DIR-02: quién lo cargó; null en los bloqueos anteriores, que solo borra el dueño) · check `starts_at < ends_at` |

### client
| id · business_id · name (≤ 80) · phone_e164 text null · phone_key (columna generada: 10 dígitos área+número, sin 54 ni 9; D-39; null si no hay teléfono) · email text null · internal_note text null (≤ 500) · anonymized_at timestamptz null · anonymized_by text null · check: `anonymized_at is not null or phone_e164 is not null` (D-67) · created_at, updated_at · unique (business_id, phone_e164) · unique (business_id, phone_key) · unique (business_id, id) |

### appointment
| Columna | Tipo | Regla |
|---|---|---|
| id | uuid pk | |
| business_id | uuid | |
| client_id, professional_id, service_id | uuid | fk compuestas con `business_id` |
| client_name | text not null | ≤ 80. Nombre usado en ESTE turno (D-47, CL-12); no se toma de la ficha para avisos ni reintentos |
| client_email | text null | Email usado en este turno; ahí va la confirmación (y en la etapa 7, recordatorios y links). Migración 0007: los turnos anteriores copian los de su ficha. Anonimizar la ficha (D-67) limpia también estas dos columnas (`client_name` pasa a "Cliente eliminado") |
| starts_at, ends_at | timestamptz | `ends_at = starts_at + duración` |
| occupied_until | timestamptz not null | `ends_at + buffer` vigente al reservar |
| duration_min, price_cents | snapshot del servicio al reservar | |
| status | enum `appointment_status` | `confirmado`, `cancelado_por_cliente`, `cancelado_por_negocio`, `asistio`, `no_vino` |
| payment_status | enum `payment_status` | `sin_pago`, `pendiente`, `senado`, `pagado`, `reintegrado`; en v1 solo `sin_pago` (default) |
| source | enum `appointment_source` | `online`, `manual` |
| client_comment | text null | ≤ 300 |
| professional_auto | boolean not null default false | `true` si la reserva fue con "cualquiera" (D-56) |
| cancelled_at | timestamptz null | |
| cancelled_by | text null | `cliente` / `negocio` (check) |
| cancel_reason | text null | ≤ 200 |
| created_at, updated_at | timestamptz | |

**Anti-solapamiento (D-06)**, en migración SQL propia:
```sql
CREATE EXTENSION IF NOT EXISTS btree_gist;
ALTER TABLE appointment ADD CONSTRAINT appointment_no_overlap
  EXCLUDE USING gist (
    professional_id WITH =,
    tstzrange(starts_at, occupied_until, '[)') WITH &&
  ) WHERE (status IN ('confirmado', 'asistio'));  -- D-66, migración 0012 (no_vino libera el horario)
```
Los estados que ocupan son los de `OCCUPYING_STATUSES` (`src/domain/appointment-status.ts`); una prueba compara la restricción con esa lista.
El fin de un turno puede coincidir con el inicio del siguiente (rango semiabierto). La violación (`SQLSTATE 23P01`) se traduce al error `SLOT_TAKEN`.
Checks: `starts_at < ends_at`, `ends_at <= occupied_until`.

### appointment_change
Historial de reprogramaciones: `id · business_id · appointment_id · old_starts_at · new_starts_at · old_professional_id · new_professional_id · changed_by text (`cliente` / `negocio`, check) · changed_at`.

### manage_token
| id · business_id · appointment_id · token_hash bytea not null unique (SHA-256 del token de 32 bytes aleatorios, D-11) · expires_at timestamptz · last_used_at null · revoked_at null · created_at |

### notification
| id · business_id · appointment_id null · kind enum (`confirmacion`, `recordatorio`, `cancelacion`, `reprogramacion`, `aviso_negocio_nueva`, `aviso_negocio_cancelacion`, `aviso_vencimiento_7d`, `aviso_vencimiento_1d`, `aviso_negocio_reprogramacion`) · to_email · status enum (`pendiente`, `enviado`, `fallido`, `cancelado`) · scheduled_for timestamptz · sent_at null · attempts smallint default 0 · last_error text null · provider_message_id null · dedupe_key text unique · next_attempt_at null (próximo intento y vencimiento del arriendo) · cancel_reason text null · appointment_change_id uuid null (fk compuesta) · appointment_starts_at null · created_at |

**Retención (DIR-07):** el cron de mantenimiento borra las filas `enviado`/`fallido`/`cancelado` con `created_at` de más de 6 meses cuyo turno ya terminó (o sin turno), y los `access_request` `descartado` con `resolved_at` de más de 6 meses.

`scheduled_for` es la hora prevista (solo la cambia un reenvío desde el panel); entre reintentos el estado sigue `pendiente` (etapa 7, migración 0009).

### plan
| id · name text · monthly_price_cents integer null (null = "precio a confirmar", pregunta abierta A) · trial_days smallint default 30 · active boolean · created_at |
El seed crea un único plan activo.

### subscription
| Columna | Tipo | Regla |
|---|---|---|
| id | uuid pk | |
| business_id | uuid unique | una por negocio |
| plan_id | uuid fk plan | |
| status | enum `subscription_status` | `prueba`, `activa`, `vencida`, `suspendida`, `cancelada` |
| trial_ends_at | timestamptz | alta + `plan.trial_days` |
| current_period_end | timestamptz null | vencimiento del período pagado o extendido |
| suspended_reason | text null | |
| notes | text null | |
| created_at, updated_at | | |

Estado efectivo: `vencida` se calcula también al leer (si `now() >` fin vigente y no está suspendida/cancelada), para no depender solo de una tarea programada.

### subscription_payment (pagos manuales)
| id · subscription_id · paid_at · amount_cents · method text (≤ 60) · period_start · period_end · recorded_by (user id) · note |

### free_extension
| id · subscription_id · days smallint (1–3650) · reason text not null (p. ej. "cortesía") · previous_end · new_end · granted_by · created_at |

### promotion (D-17)
| id · subscription_id · kind enum (`free_months`, `percent_off`) · percent smallint null (1–100, solo `percent_off`) · months smallint (1–24) · starts_at · ends_at · note · created_by · created_at · revoked_at null |
Una sola promoción vigente por suscripción (propuesta E): índice único parcial `WHERE revoked_at IS NULL AND ends_at > now()` no es posible con `now()`; se valida en servidor dentro de una transacción con bloqueo de la fila de `subscription`.

### platform_setting
`key text pk · value jsonb · updated_by · updated_at`. Claves v1: `payment_instructions` (texto de cómo pagar, pregunta abierta B), `support_whatsapp`.

### admin_audit_log (D-16)
| id bigserial pk · actor_user_id · action text (p. ej. `subscription.extend`) · business_id null · target_table text · target_id text · before jsonb null · after jsonb null · ip text null · created_at |
Solo inserción: el rol de base de la app no recibe `UPDATE`/`DELETE` sobre esta tabla cuando haya roles separados; mientras tanto la app no expone esas operaciones y un trigger rechaza `UPDATE` y `DELETE`.

### access_request (pedidos de acceso)
`id · name · email (minúsculas) · business_name · category · status (nuevo|invitado|descartado) · discard_reason · resolved_by · resolved_at · owner_invitation_id · created_at`. Único parcial `(email) WHERE status = 'nuevo'`. No es una cuenta.

### owner_invitation (invitaciones de dueño)
`id · email (minúsculas) · name · business_name · category · token_hash (SHA-256, único) · status (pendiente|aceptada|cancelada) · send_status (enviado|fallido) · expires_at · last_sent_at · created_by · created_at · accepted_at · accepted_user_id · cancelled_at · cancel_reason`. Único parcial `(email) WHERE status = 'pendiente'`. "Vencida" = pendiente con `expires_at` pasado.

## Índices mínimos
- `appointment (business_id, starts_at)`, `appointment (professional_id, starts_at)`.
- `client (business_id, lower(name))`.
- `notification (status, scheduled_for)` y `notification (next_attempt_at) WHERE status = 'pendiente'`.
- `time_off (professional_id, starts_at)`, `time_off (business_id, starts_at)`.
