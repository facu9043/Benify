# BENi — Stack y arquitectura

Estado: PROPUESTA del Líder Técnico (2026-12-21), pendiente de aprobación del Director.
Fuentes: `docs/BRIEF.md`, `docs/DESIGN.md`, `docs/specs/v1.md`.

## Resumen

| Capa | Elección | Versión verificada (npm, 2026-12-21) | Por qué |
|---|---|---|---|
| Lenguaje | TypeScript | — | Un solo lenguaje en front y back; tipos compartidos para contratos. |
| Framework web | Next.js (App Router) | `next` 16.5.3, `react` 19.3.1 | Páginas públicas renderizadas en servidor (rápidas en celular, buen SEO del link de Instagram), panel y API en una sola app. |
| Estilos | Tailwind CSS v4 + tokens de `DESIGN.md` | `tailwindcss` 4.3.5 | `DESIGN.md` ya trae el bloque `@theme` de Tailwind v4. |
| Tipografía | Geist (paquete oficial) | `geist` 1.10.0 | Es la fuente de `DESIGN.md`; se sirve desde la propia app (sin Google Fonts). |
| Base de datos | PostgreSQL (Neon en la nube, Docker en local) | Docker 29.9.2 instalado en la máquina | Relacional, transacciones y restricciones para impedir turnos solapados. |
| ORM / migraciones | Drizzle ORM + drizzle-kit, driver `postgres` | `drizzle-orm` 0.45.4, `drizzle-kit` 0.31.11, `postgres` 4.3.0 | SQL explícito, migraciones versionadas, sin motor binario. |
| Autenticación | Better Auth (email + contraseña, sesiones en Postgres; 2FA para super-admin) | `better-auth` 1.7.31 | Los datos quedan en nuestra base, sin costo por usuario, adaptador para Drizzle. |
| Validación | Zod | `zod` 4.6.7 | Misma validación en formularios y en el servidor. |
| Fechas / zona horaria | date-fns + @date-fns/tz | `date-fns` 4.4.0, `@date-fns/tz` 1.5.0 | Zona con nombre `America/Argentina/Buenos_Aires` (spec HU-DIS-05), sin offset fijo. |
| Contraste de color | culori (`wcagContrast`) | `culori` 4.0.2 | Cálculo WCAG 2.x del color de marca, en servidor y en la vista previa. |
| Emails | Resend + React Email | `resend` 6.50.0, `@react-email/components` 1.0.12 | Plan gratis, API simple, plantillas en React. |
| Imágenes (logo/portada) | Vercel Blob | `@vercel/blob` 3.0.0 | Mismo proveedor que el hosting; logos chicos. Alternativa: Cloudflare R2. |
| Hosting | Vercel | — | Despliegue de Next.js sin configuración; previews por rama. |
| Tareas programadas (recordatorios) | Endpoint protegido `/api/cron/...` + planificador externo (ver D-07) | — | El cron de Vercel Hobby corre como máximo 1 vez por día. |
| QR del 2FA (DIR-06) | qrcode-generator, generado en el navegador | `qrcode-generator` 2.0.4 (npm, 2026-12-26: licencia MIT, sin dependencias, última versión 2025-08-07, unas 11,9 M descargas por semana, tipos y ESM incluidos) | Agregado por Frontend en la etapa 8. Arma la matriz del QR en el navegador y la pantalla la dibuja como SVG de React: el `otpauth://` no sale de la página ni pasa por HTML armado como texto. Se descartaron `qrcode` (trae `yargs`, `pngjs` y `dijkstrajs`) y `uqr` (última versión anterior de 2023, una sola publicación desde entonces) |
| Pruebas | Vitest (unidad/integración) + Playwright (E2E en navegador real) | `vitest` 5.1.2, `@playwright/test` 1.66.1 | Lección aprendida: los flujos de navegador se verifican con E2E real. |
| Node.js | 24 LTS | `node` v24.22.3, `npm` 11.19.1 en la máquina | Se fija en `.nvmrc` y `package.json#engines`. |

Las versiones exactas se fijan con `package-lock.json` al crear el proyecto (etapa 2).

## Arquitectura

Una sola aplicación Next.js (monolito modular), un solo despliegue, una base.

```
src/
  app/
    [slug]/              página pública del negocio y reserva (RSC, mobile-first)
    gestion/[token]/     cancelar / reprogramar por link (cliente sin cuenta)
    panel/               panel del dueño y del profesional (requiere sesión)
    admin/               super-admin (requiere sesión + 2FA + rol)
    api/v1/              API JSON (contratos en docs/api/)
    api/cron/            tareas programadas (protegidas con secreto)
  domain/                reglas puras: disponibilidad, grilla, buffer, contraste, estados
  server/                acceso a datos (Drizzle), servicios, envío de emails
  emails/                plantillas React Email
  ui/                    componentes con tokens de DESIGN.md
```

- **Reglas de disponibilidad** en `domain/` como funciones puras sin base ni red: se prueban con Vitest con los casos de la spec (HU-DIS-01..07).
- **Multi-tenant** (spec MT): base compartida; toda tabla de datos del negocio lleva `business_id`. El acceso pasa por una capa de repositorio que exige el `business_id` de la membresía de la sesión, nunca el que manda el navegador. Seguridad lo audita con pruebas de IDs manipulados (IDOR).
- **Sin doble reserva** (HU-DIS-06): restricción de exclusión de Postgres (`btree_gist`, `EXCLUDE USING gist (professional_id WITH =, tstzrange(start, end_with_buffer) WITH &&) WHERE status activo`) más transacción. La base garantiza la regla aunque el código falle. A verificar en etapa 2 que `btree_gist` está disponible en Neon y en la imagen local.
- **Horas**: se guardan en `timestamptz` (UTC); se calculan y muestran en `America/Argentina/Buenos_Aires`.
- **Links de gestión** (GES): token aleatorio de 32 bytes; en la base se guarda solo su hash; vence según P27.
- **Estado de pago previsto** (BRIEF 3): columna `payment_status` en el turno con valor `no_aplica` en v1; sin integración de Mercado Pago.
- **Suscripción** (SUS): tablas `plan` y `subscription` (estado, `trial_ends_at`, `current_period_end`); el super-admin las edita a mano. Sin cobro automático.

## Color de marca sobre los tokens de DESIGN.md

`DESIGN.md` es acromático. La excepción (BRIEF 4) es el color del negocio, y solo como acento.

1. Al guardar, el servidor valida `#RRGGBB` y calcula con `culori.wcagContrast`:
   - `brand`: el color elegido (rellenos: botón principal, badge sólido, selección de horario).
   - `brand-foreground`: `#ffffff` o `#0a0a0a`, el que dé más contraste sobre `brand` (texto del botón, objetivo 4.5:1).
   - `brand-strong`: si `brand` no llega a 3:1 sobre `#ffffff`, una versión oscurecida en OKLCH (bajando la luminosidad) hasta llegar a 3:1. Se usa en bordes, foco, íconos y texto de acento sobre fondo claro. El comportamiento final depende de P5 y P43.
   - Se guardan los tres valores y el contraste medido. No se confía en lo que calcula el navegador.
2. La página pública inyecta esos valores como variables CSS en el contenedor raíz del negocio:
   `style="--color-brand:#1d4ed8; --color-brand-foreground:#ffffff; --color-brand-strong:#1d4ed8"`.
3. En Tailwind v4 se declaran en `@theme` con valores por defecto iguales a la tinta de `DESIGN.md` (`--color-brand: var(--color-ink)`), así el panel y cualquier pantalla sin negocio quedan monocromáticos como dice `DESIGN.md`.
4. Los componentes usan `bg-brand text-brand-foreground` (botón principal) y `ring-brand-strong` / `text-brand-strong` (foco, acentos). Radios, superficies, tipografía y sombras no cambian.
5. El rojo `--color-ember` sigue reservado a errores; los errores también llevan ícono y texto.
6. Los emails usan los mismos tres valores en estilos en línea.

## Entornos y procesos

- **Local**: Postgres en Docker (`docker compose`), datos de prueba, emails a un modo de prueba (sin envío real). Nada de credenciales reales.
- **Preview**: despliegue por rama en Vercel con base de Neon de prueba (rama de Neon).
- **Producción**: solo con autorización del Director.
- Puertos locales por agente (los asigna el Líder en cada delegación): Backend 3100–3109, Frontend 3110–3119, Seguridad 3120–3129, QA 3130–3139, Postgres local 5433 (Backend) y 5434 (QA).
- Secretos: solo en `.env.local` (ignorado por git) y en las variables del proveedor; se versiona `.env.example` sin valores.

## Costos estimados (US$, precios consultados el 2026-12-21 en las páginas oficiales)

| Servicio | Fase amigos / pruebas | Fase comercial (cobrando) | Fuente |
|---|---|---|---|
| Vercel | Hobby US$0 (ver riesgo de uso comercial) | Pro US$20/mes (incluye US$20 de uso) | vercel.com/pricing |
| Neon Postgres | Free US$0: 1 GB por proyecto, 100 CU-hora/mes, se apaga a los 5 min sin uso | Launch: pago por uso (US$0,106/CU-hora, US$0,35/GB-mes); Neon estima ~US$26/mes para un SaaS chico | neon.com/pricing |
| Resend | Free US$0: 3.000 emails/mes, **100 por día**, 3 dominios | Pro US$20/mes: 50.000 emails, sin límite diario | resend.com/pricing |
| Vercel Blob | Hobby: 1 GB, 10.000 operaciones simples/mes (si se pasa, se corta 30 días) | Pro: desde US$0,023/GB | vercel.com/docs/vercel-blob/usage-and-pricing |
| Planificador de recordatorios | GitHub Actions programado (gratis dentro de los minutos del plan) | Cron de Vercel Pro (cada minuto) incluido | vercel.com/docs/cron-jobs/usage-and-pricing |
| Dominio | Opcional en pruebas (subdominio `*.vercel.app`) | Un `.com` o `.com.ar`: costo anual a consultar (no verificado) | — |
| **Total** | **US$0/mes** | **~US$40–70/mes** (Vercel Pro + Neon por uso + Resend Pro cuando se pasen 100 emails/día) | |

Riesgos de costo:
- Vercel: las páginas consultadas no dicen si Hobby admite uso comercial; los Términos de Vercel no se consultaron. Antes de cobrar a un negocio hay que revisarlos (y probablemente pasar a Pro).
- Resend Free: 100 emails/día alcanza para unos pocos negocios (cada turno genera 2–3 emails). Con más de ~30 turnos/día en total hace falta Pro.
- Neon Free: al llegar a 100 CU-hora en el mes, la base se suspende hasta el mes siguiente. Hay que medirlo en la fase de amigos.
