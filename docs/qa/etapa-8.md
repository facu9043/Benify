# QA: etapa 8 (agenda, turnos del panel y clientes), DIR-06..08 y guía

Fecha: 2026-12-27 (reloj de la PC). Rama `etapa-8/agenda`, código en `5ac22e2`. No se modificó código de la app.

## Veredicto por alcance

| Alcance | Veredicto | Motivo |
|---|---|---|
| Etapa 8 | **Rechazado** | QA8-01 (Bloqueante): con `npm run dev` el detalle del turno se cierra solo. Criterios sin cumplir: 01.5, 06.5, E8-02 (celular) y E8-15 (formulario). La suite E2E no queda en verde. |
| DIR-06..08 | **Aprobado** | Los tres cumplen en build de producción. |
| Guía `docs/PROBAR-EN-TU-PC.md` | **Rechazado** | El punto 3 y parte del 5 de "La agenda del negocio" no se pueden hacer (QA8-01). |

En build de producción (`npm run build && npm start`) el detalle del turno funciona; QA8-01 aparece solo en el servidor de desarrollo, que es el que usa la guía.

## Ejecución

| Suite | Resultado |
|---|---|
| lint, typecheck | sin errores |
| `npm test` | 301/301 |
| `npm run test:db` | 600/600 |
| `npm run test:e2e` completo, sin `SUPPORT_EMAIL` | 343 pasan, 5 fallan, 157 omitidas, 17 sin correr (serie cortada) |
| `tests/e2e/frontend/` (config principal, con `SUPPORT_EMAIL`, sin `:555` ni "50 turnos") | 132 pasan, 12 omitidas |
| `playwright.frontend.config.ts` completo | 89 pasan, 2 fallan, 6 omitidas, 5 sin correr |
| QA (`qa-etapa-7` y `qa-etapa-8`, escritorio, Pixel 7, iPhone 13) | 85 pasan, 8 fallan (defectos reales), 33 omitidas |

Las 5 fallas de la corrida completa fueron: `agenda.spec.ts:555` en los tres perfiles (QA8-T3), `formularios.spec.ts:55` (QA8-P3) y `gestion.spec.ts:239` (QA8-P2). Evidencia: `docs/evidencia/etapa-8-qa-suites.txt`.

E2E propias ajustadas: `qa-etapa-7.spec.ts` manda `expectedStartsAt` al reprogramar (BE-2). Las aserciones no se aflojaron.

## Defectos de la entrega

### QA8-01. El detalle del turno se cierra solo en `npm run dev`
- Severidad: **Bloqueante**. Dueño: **Frontend**.
- Dónde: `src/app/panel/(app)/agenda/detalle.tsx:97-112`.
- Pasos: (1) `npm run dev`. (2) Ingresar como dueño, ir a Agenda. (3) Tocar un turno, o abrir la URL `?dia=...&turno=<id>`.
- Esperado: se abre el detalle (spec, HU-PAN-03 y 04; guía, agenda punto 3).
- Obtenido: se abre y se cierra en unos 15 ms; la URL vuelve a la agenda. En 1280 y 390 px, por toque y por URL directa. Después de "Guardar turno" tampoco queda el detalle. No se puede mover, cancelar, marcar Vino / No vino ni reenviar.
- Con los mismos datos en build de producción: se abre en los cuatro casos.
- Causa probable (por lectura del código, no la corregí ni la probé): en desarrollo React ejecuta el efecto dos veces. La limpieza llama a `d.close()`, cuyo evento `close` llega en diferido, cuando la segunda ejecución ya registró `alCerrar`; eso llama a `cerrar()`.
- Por qué no lo detectaron las E2E: corren solo contra build de producción.
- Evidencia: `docs/evidencia/etapa-8-qa-guia.txt`, `etapa-8-qa-detalle-en-dev.png`, `etapa-8-qa-detalle-en-produccion.png`. Reproducción: `tests/qa-guia/detalle-en-dev.mjs`.

### QA8-02. Un feriado o bloqueo no se ve en un día sin turnos
- Severidad: **Media**. Dueño: **Frontend**. Dónde: `agenda.tsx`, vista de día.
- Pasos: cargar un feriado en un día sin turnos y abrir ese día.
- Esperado (01.5): bloqueos y feriados se ven. Obtenido: solo "No hay turnos para este día". Escritorio y celular.
- Evidencia: `etapa-8-qa-feriado-oculto.png`; prueba "01.5".

### QA8-03. Suspensión con "Nuevo turno" abierto: la pantalla no pasa a solo lectura
- Severidad: **Baja**. Dueño: **Frontend**. Dónde: `nuevo-turno.tsx`, `enviar()`.
- Pasos: abrir "Nuevo turno", suspender el negocio, tocar "Guardar turno".
- Esperado (E8-15): rechazo con el texto de solo lectura y la pantalla pasa a ese modo. Obtenido: aparece el texto, pero el formulario y "Guardar turno" siguen activos. El servidor rechaza bien y no se guarda nada.
- Evidencia: `etapa-8-qa-suspendido-formulario.png`; prueba "E8-15".

### QA8-04. En celular no se rotula "Inactivo" al profesional desactivado
- Severidad: **Baja**. Dueño: **Frontend**. Dónde: chips de filtro de la agenda en celular.
- Esperado (E8-02). Obtenido: en escritorio se rotula; en Pixel 7 e iPhone 13 no.
- Evidencia: `etapa-8-qa-inactivo-celular.png`; prueba "01.6, 01.9, 01.10 y E8-02".

### QA8-05. Un email "No enviado" no muestra la fecha
- Severidad: **Baja**. Dueño: **Frontend**. Dónde: `detalle.tsx:432`.
- Esperado (06.5): tipo, fecha y estado por cada email. Obtenido: "No enviado: {tipo}." sin fecha.
- Evidencia: lectura del código (línea citada). No tiene prueba automática.

## Defectos de las pruebas (dejan la suite en rojo)

### QA8-T1. `agenda.spec.ts:555` intermitente: causa
- Severidad: **Media**. Dueño: **Frontend**. No edité el archivo.
- Causa: la prueba toca "Cerrar" y enseguida hace `page.goto` a la ficha. Cerrar ejecuta `router.back()` (`agenda.tsx`, `cerrar()`), que es asíncrono. El registro muestra la URL todavía con `turno=` tras el clic, después la ficha y 7 ms más tarde la vuelta atrás a `/panel/agenda`, que pisa la ficha. Según el instante sale `net::ERR_ABORTED` o "element(s) not found".
- Prueba de la causa, `--repeat-each=12`: original 15 ok y 9 fallas; con `await expect(page).not.toHaveURL(/turno=/)` antes del `goto`, 15 ok y 0 fallas.
- Arreglo sugerido: esa línea. No es un defecto de la app.
- Evidencia: `etapa-8-qa-flaky.txt`.

### QA8-T2. "50 turnos en un día" falla siempre con el archivo completo
- Severidad: **Media**. Dueño: **Frontend**. Dónde: `agenda.spec.ts:586`.
- El negocio se comparte entre las pruebas del archivo; las anteriores ya cargaron turnos a mano y al sumar 50 se llega al tope de D-70 (429). Sin `:555`, falla en los dos perfiles; sola, pasa. Hoy queda tapado cuando `:555` falla y corta la serie.
- Sugerido: un negocio propio para esa prueba.

### QA8-T3. `:555` falla siempre con `npm run test:e2e`
- Severidad: **Media**. Dueño: **Frontend**.
- Espera un `mailto:` `@example.com`, pero `playwright.config.ts` no define `SUPPORT_EMAIL` (la config de Frontend sí) y sale el contacto provisorio.

## Guía

Clon limpio, proyecto Docker propio con base vacía, puertos 3135 y 5437. Recorrido: `tests/qa-guia/guia-etapa-8.mjs`; evidencia `etapa-8-qa-guia.txt`.

| Paso | Resultado |
|---|---|
| `npm ci`, `db:up`, `db:migrate`, `db:seed`, `npm run dev`, `cron:local` | Bien, salvo QA8-P1 en volumen nuevo |
| `admin:crear` e ingreso con dos pasos | Bien (terminal simulada) |
| Cliente que reserva, pedido de acceso, invitación, `ultimo-link`, alta y panel | Bien |
| Agenda 1 (día, semana, días que se deslizan en celular) | Bien |
| Agenda 2 (nuevo turno, cliente nuevo y existente) | Se guarda; el detalle no queda abierto (QA8-01) |
| Agenda 3 (detalle: cancelar, mover, Vino / No vino) | **No se puede** (QA8-01) |
| Agenda 4 (clientes: buscar, nota, cancelar futuros, borrar) | Bien |
| Agenda 5 (marca "Email no enviado" y Reenviar) | La marca se ve (falla simulada en la base); Reenviar **no se puede** (QA8-01) |
| Profesional invitado ve solo su agenda | Bien ("Crear mi cuenta", verificación por email, aceptar) |
| `Ctrl + C` y `db:down` | `db:down` bien; los procesos los terminé por PID |

## Cobertura por criterio

"Producción" significa probado contra build de producción.

| Criterios | Qué se probó | Resultado |
|---|---|---|
| 01.1, 01.2, 01.4, 01.7, 01.11, E8-01, E8-08, E8-12 | Navegación, "Hoy", zona horaria, cancelados aparte, vacío, error, medianoche, refresco a los 60 s sin perder lo escrito | Cumple |
| 01.5 | Feriado en día sin turnos | **No cumple** (QA8-02) |
| 01.6, 01.9, 01.10 | Marcas, sin servicios, semana | Cumple |
| 01.12 a 01.14, PP-1 | 5/15/30/45/60 min, nombres de 40 y 80 caracteres, 1 y 3 profesionales, 360/375/1280 px | Cumple: 0 cortes, 0 scroll horizontal |
| HU-PAN-02, P20, PP-3, 5, 6, 7, 11, 22 | Turno manual, concurrencia, tope de 60 (el 61 da 429) | Cumple. Ver observación 1 |
| HU-PAN-03, 04, D-66, D-68, E8-05, E8-06 | Cancelar (email sin el motivo, página pública invalidada), mover (email de reprogramación), Vino / No vino y corrección, 409 con hueco tomado | Cumple en servidor y en producción; en `dev`, QA8-01 |
| 06.5 a 06.7 | Reenvío, tope 3, doble toque | Cumple salvo la fecha (QA8-05) |
| HU-PAN-05, 07, 08, PP-18, D-67 | Búsqueda, conteos, nota, teléfono duplicado, lote, anonimizar (30 tablas revisadas: sin datos personales) | Cumple |
| Paginación | 50 clientes y 20 de historial | Cumple |
| HU-PRF-01, 02 | Profesional, dueño, suspendido, otro negocio | Cumple |
| E8-02 | Profesional desactivado | **No cumple en celular** (QA8-04) |
| E8-13 | Reintento sin red no duplica | Cumple |
| E8-15 | Suspensión con pantalla abierta | **No cumple en el formulario** (QA8-03) |
| BE-2 | Gestión con turno cambiado | Cumple |
| Accesibilidad | axe en día, detalle, cancelar, semana y turno manual; teclado completo; foco visible | Cumple (producción) |
| DIR-06 | QR decodificado = URI del enrolamiento; secreto igual a la clave manual; nada sale a otro origen; `no-store` | Cumple |
| DIR-07 | Cron con secreto malo 401; bordes de 6 meses; auditoría intacta | Cumple |
| DIR-08 | `mailto:` de "Escribinos" con `SUPPORT_EMAIL` sobrescrito | Cumple |
| QAI-03 | Márgenes del diálogo | Cumple |

### Rendimiento (D-69)
50 turnos y 5 profesionales, desde la navegación hasta 50 tarjetas visibles, mediana de 5: escritorio 159 ms (peor 183), Pixel 7 emulado 138 ms (peor 420). Semana de un profesional: 179 y 130 ms. Búsqueda entre más de 2.000 clientes: 310 a 342 ms (incluye 250 ms de espera propia). Con CPU x4 y red limitada (medición de la prueba de Frontend): unos 2,5 s.
Cubre: build de producción local, Chromium, caché ya caliente salvo la primera vuelta. No cubre: celular real, servidor remoto, carga concurrente.

## Ya existía (no cambia los veredictos)

- **QA8-P1** (Media, Backend): en un volumen nuevo, `db:up` da por lista la base mientras todavía arranca y `db:migrate` falla con `57P03` (3 de 5 intentos). Repetirlo funciona. Sugerido: que el healthcheck de `docker-compose.yml` use TCP (`pg_isready -h 127.0.0.1`). En la PC del Director el volumen ya existe.
- **QA8-P2** (Baja, Frontend): `gestion.spec.ts:239` intermitente en celular (línea 254, "Element is not visible"): 1 vez en la corrida completa y 1 en la repetición; 12/12 después.
- **QA8-P3** (Baja, Frontend): `formularios.spec.ts:55`, axe `target-size` en `.wordmark`: una vez en la corrida completa; no se repitió.

## Observaciones para Product Owner o Líder

1. 02.12: en la carga simultánea la segunda recibe "Ese horario se pisa con el turno de X..." y no "Ese horario se acaba de ocupar".
2. 02.1: no hay forma de abrir el formulario desde un hueco de la grilla (las maquetas tampoco la tienen).
3. Vista semanal en escritorio: un turno que cruza la medianoche no se continúa en la columna del día siguiente.
4. La búsqueda trata la ñ como letra distinta ("zuniga" no encuentra "Zúñiga").

## No probado

- Celular real, Safari y Firefox reales (el perfil iPhone es emulación).
- `admin:crear` en una terminal real de Windows y `Ctrl + C`.
- 08.8 (todo o nada): no provoqué una falla a mitad de la anonimización.
- Texto de pantalla del tope de D-70 (429): lo probé por API, no en pantalla.
- Comparación visual píxel a píxel con las maquetas.
- Resto de la guía fuera de lo recorrido por el script (por ejemplo, "Abrir en la app" del autenticador).
- Reservas de Seguridad.

## Cómo reproducir

```
docker compose --profile test up -d --wait db db-test
# base propia en 5433, con db:migrate y db:seed
E2E_DATABASE_URL=postgres://beni_app:beni_app_dev_only@localhost:5433/<base> \
SUPPORT_EMAIL=soporte-qa@example.com npx playwright test qa-etapa-7 qa-etapa-8/
```
DIR-06 necesita además `QA_JSQR=<ruta a jsqr@1.4.0 instalado fuera del repo>`; sin eso se omite. Guía: clon limpio, app en 3135, `tests/qa-guia/admin-crear.mjs`, `guia-etapa-8.mjs <repo> <copia> <capturas>` y `detalle-en-dev.mjs <repo>`.

## Riesgos

- Las E2E corren solo contra build de producción y la guía usa `npm run dev`: conviene al menos una prueba de humo en desarrollo para diálogos.
- Tres fallas de la suite son de las pruebas y pueden tapar fallas reales detrás de la serie cortada.
