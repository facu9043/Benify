# QA etapa 2 (base técnica) - informe

Fecha: 2026-12-21. Rama `etapa-2/base`. Alcance: commits 8b0c68d..HEAD (proyecto base, esquema, migraciones, auth, seed, slug, tokens de marca, página marcador).

## Veredicto por alcance: APROBADO CON RESERVAS
Un defecto Media (QA-DEF-01, Backend), ninguno Bloqueante ni Alto. Regresión en verde salvo el test que documenta ese defecto.

## Resumen
| Suite | Resultado | Evidencia |
|---|---|---|
| Instalación limpia (`npm ci`, migrar, seed x2) | OK | `docs/evidencia/etapa-2-qa-instalacion.txt` |
| `lint`, `typecheck`, `test` (47), `build` | OK | `etapa-2-qa-suites.txt`, `etapa-2-qa-build.txt` |
| `test:db` | 63 OK / 1 falla (QA-DEF-01) de 64 (antes 15; QA agregó 49) | `etapa-2-qa-suites.txt` |
| Playwright (3 proyectos) | 31 OK, 8 omitidos a propósito (auth solo en escritorio), 0 fallos | `etapa-2-qa-e2e.txt` |

## Casos
| ID | Qué | Resultado |
|---|---|---|
| INS-1 | `npm ci`, `db:up`, migrar y seed sobre base vacía (`beni_qa`) | OK |
| INS-2 | Seed idempotente (2.º y 3.er seed: "ya existe, se omite"; conteos iguales) | OK |
| INS-3 | 1 plan (trial_days 30, monthly_price_cents NULL, activo); 2 negocios; 2 suscripciones `prueba`, trial = alta + 30 días; 3 profesionales, 5 servicios, 8 service_professional, 36 tramos, 2 platform_setting, 0 usuarios | OK |
| DB-1 | Rango semiabierto con buffer (10:44 falla, 10:45 pasa); turno previo que invade; contención total; asistio/no_vino no bloquean; otro negocio | OK |
| DB-2 | Reprogramar (UPDATE de starts_at) a hueco ocupado: 23P01 y fila intacta; a hueco libre y solapado con su rango anterior: OK; cambiar de profesional a uno ocupado: 23P01 | OK |
| DB-3 | cancelado -> confirmado sobre hueco ocupado: 23P01; sobre hueco libre: OK | OK |
| DB-4 | appointment_change no mezcla negocios; time_off, membership y weekly_schedule: FK compuestas, unique, weekday 0-6, solape de tramos | OK |
| DB-5 | slug: mayúsculas, `_`, espacio, acento, `-` en extremos, 41 caracteres, `a--b` -> 23514; 3 y 40 válidos; único sin distinguir mayúsculas | OK |
| DB-6 | brand_color/foreground/strong: `#FFFFFF`, `#fff`, `red`, `#12345g`, sin `#`, 8 caracteres -> rechazo (23514 o 22001); NULL -> 23502; defaults del contrato | OK |
| DB-7 | Rangos de business (intervalo, buffer, anticipación, cancelación, recordatorio, máx. por teléfono), E.164 de phone/whatsapp, nombre de 1 carácter | OK |
| DB-8 | price_cents negativo (service, appointment, plan, pago), duration 4/481, textos largos, payment_status por defecto `sin_pago` | OK |
| DB-9 | client unique (business_id, phone_e164) y E.164 | OK |
| DB-10 | Una suscripción por negocio, FK a negocio/plan, trial_ends_at obligatorio, status por defecto `prueba` | OK |
| DB-11 | manage_token: hash de 31/33/0 bytes falla, 32 OK; hash único; no mezcla negocios | OK |
| DB-12 | 10 enums con exactamente los valores y orden del contrato; valor inventado -> 22P02 | OK |
| DB-13 | promotion: percent 0/101, free_months con percent, months 25; free_extension días 0/3651 y motivo vacío; pago con monto/método/período inválidos | OK |
| DB-14 | **promotion `percent_off` con `percent` NULL** | **FALLA (QA-DEF-01)** |
| DB-15 | Slugs reservados: los del contrato están todos en `RESERVED_SLUGS`; la base no los aplica (por contrato, los aplica el código) | OK |
| E2E-1 | `/` 200, `<html lang="es-AR">`, título "BENi", h1 y texto marcador | OK x3 proyectos |
| E2E-2 | Geist cargada (`document.fonts`), `font-family` del body, 0 peticiones a terceros | OK x3 |
| E2E-3 | Fondo computado `rgb(245,245,245)`, texto `rgb(10,10,10)` | OK x3 |
| E2E-4 | Sin scroll horizontal a 375 y 320 px (innerWidth verificado = ancho pedido) | OK x3 |
| E2E-5 | axe-core (wcag2a/aa, 2.1 a/aa, best-practice): 0 violaciones. Control: la misma configuración detecta violaciones en una página mala | OK x3 |
| E2E-6 | 404 de ruta inexistente con layout y lang correctos; foco por teclado visible (outline sólido 2px) | OK x3 |
| E2E-7 | Auth por navegador: registro 200, cookie de sesión HttpOnly + SameSite Lax, no visible en `document.cookie`, get-session, cierre, inicio de sesión; contraseña corta/email inválido 400; credenciales malas 401 sin cookie; `isSuperAdmin` no se puede fijar desde el registro. Usuarios @example.com borrados por id y verificado | OK (escritorio) |
| E2E-8 | Marca: `--color-brand` inyectado en un contenedor cambia el color computado del fondo de marca (`rgb(29,78,216)`), y el elemento fuera del contenedor queda en `rgb(10,10,10)`; tokens por defecto en `:root` | OK x3 |

## Defecto
### QA-DEF-01 - promotion acepta `percent_off` sin porcentaje
- Severidad: Media. Dueño: Backend.
- Dónde: `drizzle/0000_esquema_inicial.sql`, CHECK `promotion_percent_rule` (y su definición en `src/server/db/schema/`).
- Pasos: 1) crear plan, negocio y suscripción; 2) `insert into promotion (subscription_id, kind, percent, months, starts_at, ends_at, note, created_by) values (<sub>, 'percent_off', NULL, 1, now(), now()+interval '1 day', 'qa', <user>)`.
- Esperado (modelo-de-datos.md, promotion): `percent` 1-100 para `percent_off`. Obtenido: INSERT aceptado (verificado también con psql directo: `percent_off | NULL` devuelto por RETURNING).
- Causa: `percent BETWEEN 1 AND 100` es NULL cuando percent es NULL, y un CHECK con resultado NULL pasa. Falta `percent IS NOT NULL AND`.
- Evidencia: test `QA-DEF-01` en `tests/db/contrato.test.ts` (falla con "expected undefined to be '23514'"), `etapa-2-qa-suites.txt`. No hay pantallas ni endpoints que lo usen todavía, por eso no es Alto.

## Observaciones (no son defectos)
- OBS-1: `.bg-brand` SÍ está en el CSS compilado, pero porque Tailwind v4 detecta el texto `bg-brand` en `docs/STACK.md` (autodetección de fuentes), no porque una pantalla lo use. Si ese texto se borra o ninguna pantalla lo usa, la utilidad desaparece del bundle. La variable `--color-brand` y los otros dos tokens sí se emiten siempre (`@theme static`). El test de marca usa la utilidad si existe y si no cae a `var(--color-brand)` (anotando la observación).
- OBS-2: La lista de reservados del código (`RESERVED_SLUGS`) incluye `cancelar` y `super-admin`, que no figuran en `modelo-de-datos.md`. Es un superconjunto (seguro); conviene actualizar el contrato.
- OBS-3: La base no impide slugs reservados (por diseño: lo hace `domain/slug.ts`); cualquier alta que no pase por `parseSlug` los aceptaría.
- OBS-4: `npm start -- --port 3130` funciona (el último `-p/--port` gana), verificado vía el webServer de Playwright y un arranque manual.
- OBS-5: El rate limit de auth (3 por 10 s con contador compartido por ruta) devolvió 429 a tests legítimos consecutivos; por eso la prueba de auth corre una sola vez (escritorio) y reintenta según `x-retry-after`. Es la consecuencia práctica de SEG-E2-02.
- OBS-6: `npm ci` y `npm audit --omit=dev` informan 4 vulnerabilidades moderadas en dependencias (detalle en `docs/evidencia/etapa-2-seg-npm-audit.txt` de Seguridad; no auditado de nuevo por QA).

## Confirmación de hallazgos de Seguridad (sin pruebas de ataque)
- SEG-E2-01 existe: segundo registro del mismo email -> `422 USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL`, el primero `200` con token.
- SEG-E2-04 existe: la respuesta de `/` no trae CSP, X-Frame-Options ni X-Content-Type-Options y sí `X-Powered-By: Next.js`.
- SEG-E2-02 se manifestó como 429 en pruebas consecutivas (OBS-5).
- SEG-E2-03 no se verificó (requiere rol de base; fuera de QA).
No cambian el veredicto.

## Preexistente / fuera de alcance
Los hallazgos SEG-E2-01..08 anteriores. Ningún otro problema preexistente observado.

## Qué NO se probó
Firefox/WebKit (solo Chromium: escritorio, Pixel 7 y iPhone 13 emulado con Chromium); rendimiento/Lighthouse; regresión visual con capturas (una sola pantalla marcador); endpoints y pantallas de negocio (no existen); `btree_gist` en Neon; despliegue en Vercel; 2FA (configurado, sin flujo); carga y concurrencia más allá de las 20 inserciones ya cubiertas.

## Cómo reproducir
```
npm ci
npm run db:up && npm run db:test:up
docker exec beni-db-1 psql -U beni -d postgres -c "CREATE DATABASE beni_qa"
npm run test:db                      # usa 5434 (recrea beni_test)
npm test && npm run lint && npm run typecheck
npm run test:e2e                     # compila y arranca en 127.0.0.1:3130; usa la base beni_qa de 5433
                                     # (E2E_DATABASE_URL para cambiarla); migrar antes: DATABASE_URL=.../beni_qa npm run db:migrate
```
Archivos de prueba: `tests/db/contrato.test.ts`, `tests/e2e/{base,marca,auth}.spec.ts`, `playwright.config.ts`.

## Riesgos
Ver QA-DEF-01; el CSS de marca depende de que alguna pantalla use la utilidad (OBS-1); el auth E2E es sensible al rate limit.

## Re-test 2026-12-21
Corrección de QA-DEF-01: commit `b048a29` (migración `drizzle/0002_promocion_percent_no_nulo.sql`: `percent IS NOT NULL AND percent BETWEEN 1 AND 100` para `percent_off`). Evidencia: `docs/evidencia/etapa-2-qa-retest.txt`.
- Diff revisado: solo reemplaza el CHECK; esquema Drizzle, journal y snapshot coinciden. Sin otros cambios de comportamiento.
- `npm run test:db` (5434): 64/64, incluido `QA-DEF-01` (no se modificó el test). `npm test`: 47/47.
- Migración 0002 sobre la base de desarrollo (5433, ya con 0000 y 0001, 2 negocios de demo): migraciones 2 -> 3, negocios 2 -> 2 (datos intactos), definición del CHECK actualizada, segundo `db:migrate` sin errores.
- QA-DEF-01: CERRADO.

### Veredicto final por alcance: APROBADO
Sin defectos abiertos de esta etapa. Quedan solo las observaciones OBS-1 a OBS-6 y los hallazgos de Seguridad SEG-E2-01..08 diferidos, que no cambian el veredicto.
