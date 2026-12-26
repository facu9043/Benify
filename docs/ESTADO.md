# BENi — Estado

Actualizado: 2026-12-21 por el Líder Técnico.

## Paso actual
Etapa 2 TERMINADA en la rama `etapa-2/base` (sin merge). Seguridad: "Apto con reservas" (SEG-E2-01..04 medias, diferidas a la etapa 4 / antes del primer despliegue, ver PLAN.md). QA: "Aprobado" tras re-test (QA-DEF-01 corregido en b048a29). Esperando que el Director acepte las reservas de Seguridad para mergear a `main`; después, etapa 3 (dirección de arte).
Todos los procesos y contenedores beni-* parados (verificado por el Líder: `docker ps -a` sin beni-*, puertos 3100–3139 libres).

## Hecho y verificado
- Etapa 1 aprobada por el Director y mergeada a `main` (merge `06bfa39`). Specs con decisiones del Director (§8) y preguntas abiertas A–J que no bloquean.
- Contratos de la etapa 2: `docs/api/README.md` (endpoints, errores) y `docs/api/modelo-de-datos.md` (tablas, anti-solapamiento).
- Herramientas en la máquina: Node v24.22.3, npm 11.19.1, Docker 29.9.2. Python NO está instalado.

## Plan de la etapa 2
1. Backend: proyecto Next.js + Drizzle + Docker Postgres + esquema + migraciones + seed + Vitest + pruebas de la restricción anti-solapamiento.
2. Frontend: tokens de `DESIGN.md` en Tailwind v4, Geist, variables de color de marca. Sin pantallas.
3. Seguridad: auditoría del alcance de la etapa 2.
4. QA: Playwright instalado y pruebas del alcance de la etapa 2.

## Puertos asignados (D-15)
| Agente | App | Postgres |
|---|---|---|
| Backend | 3100–3109 | 5433 |
| Frontend | 3110–3119 | usa el de Backend en 5433 si lo necesita; no lo para |
| Seguridad | 3120–3129 | — |
| QA | 3130–3139 | 5434 |

## Procesos levantados
- Backend (corrección QA-DEF-01): `beni-db-test-1` (5434) levantado y parado con stop + rm; volúmenes conservados.
- Backend (2026-12-21): Docker Desktop abierto por Backend (app de usuario, sin instalar nada). Contenedores `beni-db-1` (Postgres 16, 5433, volumen `beni_pgdata`) y `beni-db-test-1` (5434, volumen `beni_pgdata_test`): parados al terminar con `docker compose --profile test down` (volúmenes conservados). Servidor `next start` en 3100 (PID 4716): parado.
- Frontend (2026-12-21): `next start --port 3110` (PID 10700, padre 17744) para curl y capturas de verificación: parado con `taskkill /PID 10700 /T /F`; puerto 3110 libre.
- Seguridad (2026-12-21): `beni-db-1` (127.0.0.1:5433, volumen `beni_pgdata`) levantado con `npm run db:up`; parado y removido con `docker compose stop db` + `docker compose rm -f db` (volumen conservado; `beni-db-test-1` y `supabase_*` sin tocar). `next start --port 3120` (PID 16712): parado con `taskkill /PID 16712 /T /F`; puerto 3120 libre.

- QA (2026-12-21): `beni-db-1` (5433) y `beni-db-test-1` (5434) levantados con `npm run db:up` / `npm run db:test:up`; paro con `docker compose stop db db-test` + `docker compose rm -f db db-test` (volúmenes conservados; `supabase_*` sin tocar). Base temporal `beni_qa` en 5433 creada y borrada por QA. `next start` en 3130 (lo levanta y para Playwright) y uno manual en 3131 (PID 21344, parado con `taskkill /PID 21344 /T /F`). Puertos 3130–3139 libres. Cuentas `@example.com` creadas y borradas por id/email.

## Hallazgos / riesgos abiertos
- QA etapa 2 (`docs/qa/etapa-2.md`): QA-DEF-01 CERRADO (b048a29, re-test b0e6649). Observaciones OBS-1..6 abiertas (OBS-1: asegurar utilidades `bg-brand` con `@source inline` en la etapa 3).
- Seguridad etapa 2 (`docs/security/etapa-2.md`): Apto con reservas. Medias abiertas: SEG-E2-01 (enumeración en registro), SEG-E2-02 (rate limit), SEG-E2-03 (rol de base superusuario / trigger de auditoría salteable), SEG-E2-04 (cabeceras). Bajas: SEG-E2-05..08.
- Sin verificar: uso comercial de Vercel Hobby (se pasa a Pro antes de cobrar, decisión B), `btree_gist` en Neon (se verifica cuando exista la cuenta en la nube; en local se verifica en la etapa 2), costo del dominio.
- Preguntas abiertas A–J de la spec: las tiene el Director.
- Para la etapa 3 (Director): `mid-gray #737373` sobre `canvas #f5f5f5` da ~4,35:1 (no llega a AA 4,5:1); inputs de 14px hacen zoom en iOS (proponer 16px en la página pública).
- QA re-test (2026-12-21): `beni-db-1` (5433) y `beni-db-test-1` (5434) levantados y luego parados con `docker compose stop db db-test` + `docker compose rm -f db db-test` (volúmenes conservados; `supabase_*` sin tocar). QA-DEF-01 cerrado; veredicto QA etapa 2: Aprobado.
