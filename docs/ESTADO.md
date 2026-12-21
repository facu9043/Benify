# BENi — Estado

Actualizado: 2026-12-21 por el Líder Técnico.

## Paso actual
Etapa 2 (contratos y proyecto base) en la rama `etapa-2/base`. Paso 2.1: Backend crea el proyecto base y el esquema.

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
Ninguno por ahora. Cada agente anota acá lo que levanta (puerto, PID o contenedor) y lo para al terminar.

## Hallazgos / riesgos abiertos
- Sin verificar: uso comercial de Vercel Hobby (se pasa a Pro antes de cobrar, decisión B), `btree_gist` en Neon (se verifica cuando exista la cuenta en la nube; en local se verifica en la etapa 2), costo del dominio.
- Preguntas abiertas A–J de la spec: las tiene el Director.
