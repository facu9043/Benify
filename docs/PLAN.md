# BENi — Plan de implementación

Propuesta del Líder (2026-12-21). Cada etapa: rama propia, Seguridad -> QA -> merge con aprobación. Nadie despliega a producción sin autorización del Director.
Las etapas 2 en adelante empiezan recién cuando el Director apruebe specs, stack y respuestas a las preguntas.

| Etapa | Objetivo | Backend | Frontend | Seguridad | QA | Aprobación del Director |
|---|---|---|---|---|---|---|
| 1. Documentos (actual) | Specs v1, stack, decisiones, plan | — | — | — | — | Specs + preguntas + stack |
| 2. Contratos y base | Líder escribe `docs/api/` (endpoints, errores, modelo de datos). Proyecto Next.js, Docker Postgres, esquema y migraciones, restricción anti-solapamiento, datos de prueba | Esquema Drizzle, migraciones, seed, `btree_gist` verificado | Esqueleto de app, tokens de `DESIGN.md` en Tailwind, Geist | Revisión de esquema y manejo de secretos | Arnés de pruebas (Vitest + Playwright) y CI local | — |
| 3. Dirección de arte | Propuesta visual: página pública con color de marca, flujo de reserva en celular, panel | — | `docs/design/direccion-de-arte.md` + maquetas estáticas | — | — | **Dirección de arte (obligatoria)** |
| 4. Cuentas y negocio | Registro/login del dueño, alta del negocio, slug, color de marca con contraste, logo | Auth (Better Auth), API de negocio, cálculo de contraste, subida a Blob | Registro, onboarding, editor de marca con vista previa | Auth, sesiones, IDOR entre negocios, subida de archivos | HU-NEG, HU-COL, HU-MT | Hallazgos aceptados (si hay) |
| 5. Catálogo y horarios | Servicios, profesionales, horarios, bloqueos | API de servicios, profesionales, horarios, bloqueos | Pantallas del panel | Permisos por rol | HU-SRV, HU-PRO | — |
| 6. Motor de disponibilidad y reserva | Huecos libres, reserva pública, concurrencia, zona horaria | `domain/` de disponibilidad + API pública de huecos y reservas | Página pública `/[slug]` y flujo de reserva mobile-first | Abuso (límites de intentos), validación en servidor | HU-DIS (incl. 20 reservas simultáneas), HU-RES, E2E en celular | — |
| 7. Emails y gestión por link | Confirmación, recordatorio, cancelación, reprogramación, avisos al negocio | Plantillas, cola de pendientes, `/api/cron`, tokens de gestión | Pantallas `/gestion/[token]` | Tokens, enumeración, contenido de emails | HU-EML, HU-GES | — |
| 8. Panel del dueño y profesional | Agenda día/semana, turno manual, asistió/no vino, clientes e historial | API de agenda y clientes | Agenda y fichas | Aislamiento de datos personales | HU-PAN, HU-PRF | — |
| 9. Suscripción y super-admin | Planes, prueba gratis, vencimiento, bloqueo de reservas, avisos | Modelo de suscripción, tareas de vencimiento | Pantallas de admin | 2FA y rol de super-admin | HU-SUS, HU-ADM | — |
| 10. Release v1 | Build verificado, notas de versión, plan de vuelta atrás, medición de rendimiento en celular | Ajustes | Ajustes de rendimiento y accesibilidad | Auditoría completa | Regresión completa + WCAG 2.2 AA | **Salida a producción** |

Notas:
- Backend y Frontend trabajan en paralelo solo con contrato de API ya escrito y en worktrees separados.
- Mediciones (regla 17): la línea base de rendimiento se mide en la etapa 6, en la página pública real, con Playwright y Lighthouse en celular emulado; antes no hay código que medir.
- Pendientes de Seguridad de la etapa 2 (`docs/security/etapa-2.md`), asignados:
  - Etapa 3/4 (Frontend + Backend): SEG-E2-04 cabeceras de seguridad y `poweredByHeader: false`, verificado con E2E.
  - Etapa 4 (Backend): SEG-E2-01 registro con respuesta genérica (`requireEmailVerification`), SEG-E2-02 rate limit en almacenamiento compartido + IP confiable + límite por cuenta, SEG-E2-05 seed, SEG-E2-06 contraseñas comunes (requiere aprobación del Director si usa un servicio externo), SEG-E2-12 normalizar color a minúsculas.
  - Antes del primer despliegue (Backend + Líder): SEG-E2-03 rol de base de la app separado del dueño del esquema, sin UPDATE/DELETE en `admin_audit_log`; SEG-E2-07 cookie `Secure` verificada en preview; `next start` con `-H 127.0.0.1` en local (SEG-E2-11).
- Mercado Pago, WhatsApp, cupones, Google Calendar y demás quedan fuera de v1 (spec §1.3).

## Ajustes del 2026-12-26 (decisiones del Director)
- Bloque pagos DIFERIDO sin fecha: precio, pagos manuales, promociones, "Mi suscripción", seña. La etapa 9 queda en: super-admin sin pagos (listado, detalle, días de prueba, extensión gratuita, suspensión, auditoría). HU-SUS-02..05 diferidas (interpretación del Líder: sin forma de pagar, el fin de prueba no bloquea).
- Etapa 3 (Frontend, rama `etapa-3/direccion-de-arte`) y etapas 4–5 solo backend (worktree `BENi-wt-backend`, rama `etapa-4-5/api`) en paralelo. Contrato: `docs/api/etapa-4-5.md`. Los pendientes de Seguridad de la etapa 4 (SEG-E2-01, 02, 05, 06, 12) y SEG-E2-03, 04 (parte backend) y 11 se adelantan a este tramo.
- Las pantallas de las etapas 4–5 se construyen después de aprobar la dirección de arte.
