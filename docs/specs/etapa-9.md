# BENi — Spec de la etapa 9: panel de super-admin (sin pagos)

Dueño: Product Owner. Fecha: 2026-12-27. Rama `etapa-9/super-admin`. Autorizada por DIR-10 (`docs/DECISIONES.md`).

Completa HU-ADM-01, 02, 03, 05, 06 y 08 de [v1.md](v1.md). Donde esta spec es más precisa que v1, vale esta (las diferencias están en §9).
Las marcas **[PP9-n]** son propuestas del PO a confirmar por el Director. Se construyen así salvo que diga otra cosa. La lista está en §8.

## 1. Objetivo y contexto

El Director hoy puede invitar dueños desde `/admin`, pero no puede ver qué negocios existen, cuánto les queda de prueba, regalarles más tiempo ni suspenderlos. Esta etapa agrega eso y una pantalla para revisar qué se hizo desde la administración. Se usa también desde el celular.

## 2. Alcance y fuera de alcance

### 2.1 Dentro

| Prioridad | Qué |
|---|---|
| Debe | Listado de negocios (HU-ADM-01); detalle (HU-ADM-05); extensión gratuita (HU-ADM-02 y 06); suspender y reactivar (HU-ADM-03); auditoría (HU-ADM-08) |
| No por ahora | Aviso al dueño de los días de prueba [PP9-1] |

### 2.2 Fuera

- Pagos de todo tipo: precio, pago manual (HU-ADM-04), promociones (HU-ADM-07), cambio de plan (HU-ADM-09), "Mi suscripción" y avisos para suscribirse.
- Captcha y publicación.
- Bloquear por vencimiento. Solo bloquea `suspendida` (pregunta K).
- Ver datos de clientes finales, también "por soporte".
- Que el super-admin edite datos, color o logo de un negocio, o entre a su panel.
- Dar de baja o borrar negocios o cuentas; estado `cancelada`.
- Acortar un vencimiento [PP9-7].
- Emails nuevos (al dueño o al Director) [PP9-12].
- Exportar listados o auditoría.
- Los otros pendientes de la etapa que figuran en `docs/ESTADO.md` (tira de días, QA8-06, "Ver ficha", guía): no los define esta spec.

## 3. Usuarios, roles y permisos

Todo lo de esta spec es solo para el **super-admin con 2FA y sesión de menos de 12 horas** (D-64). Se comprueba en el servidor en cada lectura y cada acción.

| Quién | Pantallas de administración | Pedidos a mano al servidor | ¿Se anota como intento denegado? |
|---|---|---|---|
| Sin sesión | Lo manda a ingresar | "No encontrado", sin datos | Sí |
| Dueño (también de un negocio suspendido) | "No encontrado" | "No encontrado", sin datos | Sí |
| Profesional | "No encontrado" | "No encontrado", sin datos | Sí |
| Super-admin sin 2FA configurado | Solo la pantalla para configurarlo | Rechazado, pide 2FA | No [PP9-13] |
| Super-admin sin el segundo factor en esta sesión | Vuelve a ingresar | Rechazado | No |
| Super-admin con sesión de 12 h o más | Vuelve a ingresar | Rechazado | No |
| Super-admin con 2FA y menos de 12 h | Sí | Sí | — |

Es el comportamiento actual de `src/server/http/guards.ts` (`requireSuperAdmin`) y `src/app/admin/_componentes/admin-root.tsx`: las pantallas y acciones nuevas tienen que usar la misma regla.

**Criterios**
- **P-1** Cada pantalla y cada acción nueva cumple la tabla. Se prueba fila por fila, por cada ruta.
- **P-2** Dado un intento denegado, entonces no cambia ningún dato ni se devuelve ningún dato de negocios.
- **P-3** Con 11 h 59 min de sesión funciona; con 12 h 0 min no.
- **P-4** Dada una acción enviada desde otro sitio (petición falsificada), entonces se rechaza (RNF-SEG-08).

## 4. Fechas, días restantes y estados

Estas reglas valen para todas las pantallas. Todo se calcula en hora de Argentina y en el servidor, no con el reloj del celular.

### 4.1 Vencimiento y días restantes

- **Fecha de vencimiento vigente:** el vencimiento del período, si existe; si no, el fin de la prueba. Hoy, sin pagos, es el fin de la prueba.
- El día del vencimiento es el **último día incluido**. Recién a las 00:00 del día siguiente está vencido [PP9-2].
- **Días restantes** = fecha de vencimiento menos fecha de hoy, en días de calendario. La hora del día no cuenta.

| Días | Texto |
|---|---|
| 2 o más | "Quedan N días" |
| 1 | "Queda 1 día" |
| 0 | "Vence hoy" |
| -1 | "Venció ayer" |
| -2 o menos | "Venció hace N días" |

- **F-1** Dado un fin de prueba el 31/03, entonces el 21/03 dice "Quedan 10 días"; el 30/03 "Queda 1 día"; el 31/03 a las 23:59 "Vence hoy"; el 01/04 a las 00:00 "Venció ayer".
- **F-2** Dado un negocio creado el 01/03 a las 23:30, entonces su fin de prueba es el 31/03 y ese día dice "Quedan 30 días".
- **F-3** El listado y el detalle muestran el mismo número y el mismo texto.
- **F-4** Con el celular o el servidor en otra zona horaria, el resultado no cambia.

### 4.2 Estados

| Estado en pantalla | Cuándo | ¿Bloquea? |
|---|---|---|
| **En prueba** | No suspendido, sin vencimiento de período y fin de prueba hoy o después | No |
| **Activa** | No suspendido, con vencimiento de período hoy o después | No |
| **Prueba vencida** / **Vencida** | No suspendido y la fecha vigente ya pasó ("Prueba vencida" si es el fin de prueba) | **No** |
| **Suspendida** | El super-admin la suspendió, sin importar las fechas | Sí |

- El estado se deduce de las fechas al momento de mirar: no depende de que alguna tarea lo haya actualizado.
- Sin pagos, ninguna pantalla pone un negocio en "Activa". El estado y el filtro existen para más adelante [PP9-3].
- Junto a "Prueba vencida" o "Vencida" se lee: **"Sigue funcionando: el vencimiento no bloquea."** [PP9-4]
- Cada estado lleva ícono y palabra, sin depender del color.

| Desde | Acción | Queda en |
|---|---|---|
| En prueba / Activa | Pasan las fechas | Prueba vencida / Vencida (sola) |
| En prueba / Activa | Extender | El mismo estado, con fecha nueva |
| Prueba vencida / Vencida | Extender | En prueba / Activa |
| Cualquiera menos Suspendida | Suspender | Suspendida |
| Suspendida | Extender | Sigue Suspendida, con fecha nueva |
| Suspendida | Reactivar | El que corresponda por fechas |

- **F-5** Dado un negocio con "Prueba vencida", entonces acepta reservas online y el dueño puede hacer cambios en su panel como siempre.

## 5. Historias de usuario y criterios de aceptación

### HU-ADM-01 — Listado de negocios (Debe)

Como Director quiero ver todos los negocios y encontrar rápido el que busco.

- **01.1** Cada negocio muestra: nombre, dirección de su página (`/slug`), rubro, nombre y email del dueño, fecha de alta, "Plan único" (sin precio), estado, fecha de vencimiento, días restantes y turnos de los últimos 30 días.
- **01.2** Buscador por parte del nombre o del slug, sin distinguir mayúsculas ni tildes.
- **01.3** Filtros: **Todos** (por defecto), **En prueba**, **Activas**, **Vencidas** (incluye "Prueba vencida") y **Suspendidas**, cada uno con su cantidad. Las cantidades suman el total de "Todos".
- **01.4** Orden: **"Vence antes"** (por defecto), "Más nuevos" y "Nombre (A a Z)". "Vence antes" pone primero los que vencen de hoy en adelante, del más cercano al más lejano, y después los vencidos, del que venció hace menos al que venció hace más [PP9-5]. Con la misma fecha, por nombre.
- **01.5** De a 25 negocios, con "Anterior", "Siguiente" y "N negocios · página X de Y". Ningún negocio se repite ni falta entre páginas.
- **01.6** Cambiar búsqueda, filtro u orden vuelve a la página 1. Al volver desde el detalle se conservan búsqueda, filtro, orden y página.
- **01.7** Estados vacíos:
  - sin negocios: "Todavía no hay negocios. Aparecen acá cuando un dueño invitado carga el suyo.";
  - búsqueda sin resultados: "No encontramos negocios con «{texto}»." y botón "Borrar búsqueda";
  - filtro vacío: "No hay negocios en este estado.";
  - error de carga: "No pudimos cargar los negocios." y "Reintentar" (nunca una lista vacía).
- **01.8** Tocar un negocio abre su detalle.

### HU-ADM-05 — Detalle de un negocio (Debe)

Como Director quiero ver todo lo de un negocio en una pantalla.

- **05.1** **Negocio:** nombre, link a su página, rubro, dirección, teléfono, WhatsApp, Instagram, fecha de alta. Lo que no cargó dice "Sin cargar".
- **05.2** **Dueño:** nombre y email.
- **05.3** **Suscripción:** "Plan único" (sin precio), estado, fecha de inicio, fin de la prueba, vencimiento vigente y días restantes (§4).
- **05.4** **Actividad:**
  - "Profesionales activos: N";
  - "Turnos en los últimos 30 días: N": turnos no cancelados cuya fecha está entre hace 29 días y hoy [PP9-6];
  - "Último turno cargado: {fecha}": la fecha en que se creó el turno más reciente, sea online o a mano y en cualquier estado; o "Todavía no cargó turnos" [PP9-6].
- **05.5** **Historial:** extensiones, suspensiones y reactivaciones de este negocio, lo más nuevo primero, con fecha y hora, quién, antes, después y motivo. Vacío: "Todavía no hiciste cambios en este negocio."
- **05.6** Acciones: "Extender gratis" y "Suspender" o "Reactivar", según el estado.
- **05.7** No aparece ningún dato de clientes finales (nombre, teléfono, email, comentario, nota, historial), ni en la pantalla ni en la respuesta del servidor (decisión 30). Tampoco turnos sueltos.
- **05.8** Dado un negocio inexistente o una dirección mal escrita, entonces "No encontramos ese negocio." y un link al listado.

### HU-ADM-02 / 06 — Extender gratis (Debe)

Como Director quiero regalar más tiempo de prueba o correr el vencimiento, dejando anotado por qué.

- **06.1** "Extender gratis" ofrece tres formas: **Sumar días** (1 a 365), **Sumar meses** (1 a 24) o **Elegir fecha**.
- **06.2** **Motivo obligatorio**, de 5 a 200 caracteres sin contar los espacios de los bordes. Aviso: "Solo lo ves vos."
- **06.3** Se extiende la fecha vigente (fin de prueba o vencimiento del período, §4.1). No genera ningún pago ni monto.
- **06.4** **Base de la suma:** la fecha vigente; si ya venció, hoy.
  - Vigente: hoy 10/03, vence 20/03, +5 días → 25/03.
  - Vencida: hoy 10/03, venció 01/03, +5 días → 15/03.
  - Vence hoy: hoy 10/03, +1 día → 11/03.
- **06.5** **Meses:** mismo número de día del mes de destino; si no existe, el último día de ese mes. Se calcula de una sola vez desde la base [PP9-8].

| Base | Se suma | Resultado |
|---|---|---|
| 31/01/2027 | +1 mes | 28/02/2027 |
| 31/01/2028 | +1 mes | 29/02/2028 |
| 31/01/2027 | +2 meses | 31/03/2027 |
| 31/03/2027 | +1 mes | 30/04/2027 |
| 28/02/2027 | +1 mes | 28/03/2027 |
| 29/02/2028 | +12 meses | 28/02/2029 |
| 31/12/2026 | +2 meses | 28/02/2027 |

- **06.6** **Elegir fecha:** tiene que ser posterior a hoy **y** posterior a la fecha vigente [PP9-7], y como máximo 10 años adelante. Si no: "Elegí una fecha posterior al {fecha}." No se aceptan 0, negativos, decimales ni campos vacíos.
- **06.7** Antes de guardar se lee: "Va a pasar de {fecha anterior} a {fecha nueva} ({texto de días restantes})." La fecha guardada es exactamente la mostrada.
- **06.8** Si entre que se abrió la ventana y se confirmó cambió la fecha vigente (otra pestaña) o cambió el día y con eso el resultado, no se guarda: "Las fechas cambiaron. Revisá y confirmá de nuevo."
- **06.9** Al guardar: "Listo: ahora vence el {fecha}." El listado, el detalle y el historial lo muestran en la siguiente carga.
- **06.10** Doble toque o reintento tras un corte = una sola extensión.
- **06.11** Se puede extender un negocio suspendido; sigue suspendido y la ventana avisa: "Sigue suspendido: extender no lo reactiva."
- **06.12** Sin límite de cantidad de extensiones; quedan todas en el historial.

### HU-ADM-03 — Suspender y reactivar (Debe)

Como Director quiero pausar un negocio y volver a activarlo.

**Suspender**
- **03.1** "Suspender" abre una confirmación que muestra, antes de hacer nada:
  - "La página de {negocio} sigue visible, pero no toma reservas nuevas."
  - "El dueño y su equipo pueden ver el panel, pero no hacer cambios."
  - "Los turnos ya reservados siguen en pie ({N} confirmados de hoy en adelante) y salen sus recordatorios."
  - "Los clientes pueden cancelar con su link, pero no cambiar el horario."
  - "El dueño no va a poder crear otro negocio."
  - "No le mandamos ningún aviso por email."
- **03.2** **Motivo obligatorio**, 5 a 200 caracteres [PP9-9]. "Solo lo ves vos": no aparece en la página pública ni en el panel del dueño.
- **03.3** Botones "Suspender negocio" y "Volver". "Volver" o la tecla Escape no cambian nada.
- **03.4** Dado que confirmo, entonces el estado pasa a Suspendida y, **en la siguiente carga y en menos de 1 minuto como máximo**:
  - la página pública muestra los datos del negocio sin opción de reservar, con el mensaje neutro que ya existe (no dice "suspendido" ni el motivo);
  - una reserva que un cliente tenía a medio hacer se rechaza al confirmar y no se crea el turno;
  - toda escritura del dueño y del profesional se rechaza en el servidor y el panel muestra el aviso de solo lectura que ya existe;
  - no se cancela ni se modifica ningún turno.
- **03.5** Siguen valiendo D-55 (link del cliente) y DIR-01 (no crear otro negocio).

**Reactivar**
- **03.6** "Reactivar" pide confirmación: "{Negocio} vuelve a tomar reservas y el panel vuelve a la normalidad. Estado: {estado por fechas}, {texto de días}." Motivo opcional, hasta 200.
- **03.7** El estado queda según las fechas (§4.2). Los días no se congelan mientras está suspendido [PP9-10].
  - Suspendido el 01/03 con prueba hasta el 31/03: si se reactiva el 10/03 queda "En prueba, quedan 21 días"; el 31/03 "En prueba, vence hoy"; el 01/04 "Prueba vencida" y **sí toma reservas**.
- **03.8** La página pública vuelve a ofrecer reservas en la siguiente carga, en menos de 1 minuto. Si el dueño había pausado las reservas online, siguen pausadas.

**Comunes**
- **03.9** La página pública guardada se invalida al suspender y al reactivar. Se prueba abriéndola antes y después, sin esperar ni reiniciar.
- **03.10** Suspender algo ya suspendido, o reactivar algo no suspendido (otra pestaña o doble toque), no cambia nada ni duplica registros: "Este negocio ya estaba suspendido." / "Este negocio no está suspendido."
- **03.11** Si la acción falla, el estado no cambia y se ve "No pudimos guardar. Probá de nuevo."

### HU-ADM-08 — Auditoría (Debe)

Como Director quiero revisar qué se hizo desde la administración y quién intentó entrar sin permiso.

- **08.1** Pantalla "Auditoría": lo más nuevo primero, de a 50.
- **08.2** Cada registro muestra: fecha y hora, quién, qué, sobre qué (negocio o email), antes, después y motivo si hubo. "Quién" es el nombre o email de la cuenta, o "Sin sesión".
- **08.3** Se muestran con estos textos, sin códigos internos:

| Texto | Estado actual |
|---|---|
| "Extendió el vencimiento" | Nuevo |
| "Suspendió un negocio" | Nuevo |
| "Reactivó un negocio" | Nuevo |
| "Invitó a un dueño" | Ya se registra |
| "Reenvió una invitación" | Ya se registra |
| "Canceló una invitación" | Ya se registra |
| "Aceptó una invitación" | Ya se registra (lo hace el invitado) |
| "Invitó desde un pedido" | Ya se registra |
| "Descartó un pedido" | Ya se registra |
| "Creó el super-admin" | Ya se registra |
| "Intento denegado" | Ya se registra; muestra qué se intentó |

- **08.4** Los registros anteriores a esta etapa también aparecen. Un tipo desconocido se muestra como "Otra acción", no rompe la pantalla.
- **08.5** Filtros combinables: **Negocio**, **Tipo** (Todos, Negocios, Invitaciones y pedidos, Intentos denegados, Super-admin) y **Desde / Hasta** (fechas inclusivas, hora de Argentina). Un registro de las 23:59 entra en ese día; uno de las 00:00, en el siguiente. Si "Desde" es posterior a "Hasta": "Revisá las fechas."
- **08.6** Vacío: "Todavía no hay movimientos." Con filtros sin resultados: "No hay movimientos con esos filtros." y "Borrar filtros". Error: "No pudimos cargar la auditoría." y "Reintentar".
- **08.7** Desde el detalle del negocio, "Ver en auditoría" abre la pantalla filtrada por ese negocio.
- **08.8** Cada extensión, suspensión y reactivación crea **exactamente un** registro con valores anterior y nuevo correctos. Si el registro no se puede guardar, la acción no se hace. Una acción rechazada por datos inválidos no crea registro de cambio.
- **08.9** Dado 5 acciones distintas, entonces aparecen 5 registros correctos.
- **08.10** No se pueden editar ni borrar (D-16, D-20). No hay botón ni pedido al servidor que lo permita.
- **08.11** La pantalla no muestra links, tokens, contraseñas, datos de clientes finales ni direcciones IP [PP9-11].
- **08.12** Los intentos denegados tienen un tope de registros por hora (20 por origen y 200 en total, `guards.ts`): pasado el tope se sigue rechazando aunque no se anote. La pantalla lo aclara al filtrar por ellos: "Si hay muchos intentos seguidos, no se anotan todos."

### Aviso de días de prueba al dueño (No por ahora) [PP9-1]

Se propone **no** mostrarlo. Sin forma de pagar, al vencer no pasa nada: una cuenta regresiva solo genera dudas ("¿me van a cortar?").

- **A-1** Dado un dueño o profesional con la prueba por vencer, vencida o extendida, entonces su panel no muestra ningún aviso, contador ni fecha de prueba, y no recibe emails por eso.

Si el Director lo quiere, texto sugerido (solo dueño, en el inicio del panel, sin botón): "Estás en período de prueba: te quedan N días. Si termina, tu negocio sigue funcionando igual."

## 6. Pantallas (propuesta)

Mismo marco del `/admin` actual: cabecera "BENi · Administración", "Cerrar sesión" y la barra de secciones. Estilo de `docs/DESIGN.md`, sin color de marca de ningún negocio. Frontend reutiliza las insignias, ventanas y fechas de `admin-ui.tsx`.

- **Secciones:** "Pedidos de acceso" (sigue siendo la entrada) · "Invitaciones" · **"Negocios"** · **"Auditoría"** [PP9-14]. En celular entran las cuatro sin scroll horizontal de la página.
- **Negocios:** buscador, filtros con cantidad, orden y lista. En celular, una tarjeta por negocio: nombre y estado arriba; "Vence el {fecha} · Quedan N días"; dueño; "N turnos en 30 días". En escritorio puede ser tabla.
- **Detalle:** bloques "Suscripción" (primero, con los botones), "Actividad", "Negocio", "Dueño", "Historial".
- **Extender / Suspender / Reactivar:** ventanas como las que ya usa Invitaciones.
- **Auditoría:** filtros arriba; en celular cada registro es una tarjeta.

## 7. Requisitos no funcionales y casos límite

### 7.1 Seguridad y privacidad (para la revisión final, D-71)
- **S-1** Permisos según §3, en el servidor, en cada ruta.
- **S-2** Las respuestas de administración no traen datos de clientes finales, ni ocultos (05.7). Se prueba cargando un cliente con un nombre y teléfono únicos y buscándolos en todas las respuestas.
- **S-3** Las respuestas con datos personales del dueño no se guardan en caché compartida. Emails, nombres, motivos y búsquedas no van a los registros técnicos.
- **S-4** Motivos y nombres se muestran escapados; se rechazan caracteres de control (D-43).
- **S-5** El motivo de suspensión o extensión nunca llega al dueño, al profesional ni al público.

### 7.2 Rendimiento
| Qué | Meta propuesta | Condición |
|---|---|---|
| Listado de negocios (con búsqueda y filtros) | hasta 2 s | 50 negocios, 1.000 turnos por día en total (P34). Línea base: a medir por el Líder |
| Detalle | hasta 2 s | Negocio con 5.000 turnos. Línea base: a medir por el Líder |
| Auditoría (una página) | hasta 2 s | 10.000 registros. Línea base: a medir por el Líder |

### 7.3 Accesibilidad y celular
WCAG 2.2 AA. Usable a 360 px sin scroll horizontal; botones de 44 x 44 px como mínimo; campos de 16 px; todo con teclado; foco visible; al cerrar una ventana el foco vuelve al botón que la abrió; errores junto al campo y anunciados; el resultado de cada acción se anuncia.

### 7.4 Casos límite
| # | Situación | Resultado |
|---|---|---|
| E9-01 | 23:59 y 00:00 | F-1 |
| E9-02 | +N meses al 31, febrero y bisiesto | 06.5 |
| E9-03 | Extender vencida o vigente | 06.4 |
| E9-04 | Dos pestañas o doble toque | 06.8, 06.10, 03.10 |
| E9-05 | La sesión de admin vence con una ventana abierta | Vuelve a ingresar; no se guarda nada a medias |
| E9-06 | Suspender mientras un cliente reserva o el dueño edita | 03.4 |
| E9-07 | Dueño con dos negocios, uno suspendido | Solo ese queda en solo lectura; no puede crear un tercero (DIR-01) |
| E9-08 | Nombre o email muy largo, o con emojis | Se ve completo o envuelto, sin romper la tarjeta |
| E9-09 | Negocio sin profesionales, servicios ni turnos | 0 y "Todavía no cargó turnos", sin error |
| E9-10 | Sin conexión al guardar | Se conserva lo escrito; reintentar no duplica |
| E9-11 | La última página queda vacía tras un cambio | Muestra la última página que exista |

### 7.5 Cómo verificar (D-71)
Sin auditoría ni QA en esta etapa: cada constructor deja probado lo suyo (permisos de §3 por ruta, fechas con reloj fijo, 05.7, 08.8), typecheck, lint, regresión y un recorrido en navegador real a 360 px y en escritorio. Datos: al menos 26 negocios para el paginado, en distintos estados.

### 7.6 Referencias
`docs/specs/invitaciones-duenos.md` (panel `/admin` actual) y `docs/DESIGN.md`. No se hizo investigación de mercado.

## 8. Propuestas a confirmar (PP9)

Ninguna bloquea: se construye con la propuesta.

| # | Propuesta del PO |
|---|---|
| PP9-1 | El dueño no ve ningún aviso de días de prueba |
| PP9-2 | El día del vencimiento todavía cuenta: ese día dice "Vence hoy" y vence a las 00:00 del siguiente |
| PP9-3 | "Activa" y su filtro se muestran aunque hoy queden en 0 |
| PP9-4 | Al vencer se muestra "Prueba vencida" con la aclaración "Sigue funcionando: el vencimiento no bloquea" |
| PP9-5 | "Vence antes" muestra primero lo que está por vencer y después lo vencido |
| PP9-6 | "Turnos del último mes" = últimos 30 días, sin cancelados. "Último turno" = cuándo se cargó el más reciente |
| PP9-7 | Solo se puede extender, nunca acortar. Una extensión equivocada no se deshace; para frenar un negocio está "Suspender" |
| PP9-8 | +1 mes al 31 da el último día del mes siguiente; de 28/02 da 28/03 |
| PP9-9 | Suspender pide motivo obligatorio; reactivar, opcional |
| PP9-10 | La suspensión no congela los días de prueba |
| PP9-11 | La pantalla de auditoría no muestra direcciones IP |
| PP9-12 | No se le manda email al dueño al suspender, reactivar ni extender; se lo avisa el Director |
| PP9-13 | No se anotan como "denegados" los intentos del propio super-admin sin 2FA o con la sesión vencida |
| PP9-14 | La entrada de `/admin` sigue siendo "Pedidos de acceso"; "Negocios" y "Auditoría" se suman al menú |

## 9. Diferencias con lo vigente

| Qué dice lo anterior | Qué vale ahora |
|---|---|
| HU-ADM-02 y 06 (v1): motivo opcional | Obligatorio (pedido del Director para esta etapa; la base ya lo exige en `free_extension`) |
| HU-ADM-02 y 06 (v1): la fecha nueva solo tiene que ser posterior a hoy | También posterior a la fecha vigente [PP9-7] |
| HU-ADM-05 (v1): "negativo/0 se muestra «venció hace N días»" | 0 es "Vence hoy" [PP9-2] |
| HU-ADM-05 (v1): promoción vigente e historial de pagos | No se muestran (diferidos) |
| HU-ADM-06 (v1): extender un negocio suspendido por vencimiento lo reactiva | No hay suspensión por vencimiento; extender no reactiva |
| HU-ADM-08 (v1): registra pagos, promos, plan, soporte y cambios de datos | No existen esas acciones en esta etapa |
| Matriz 2.1 y decisión 30 (v1): el super-admin puede editar datos del negocio y ver clientes como soporte auditado | Fuera: no hay acceso de soporte ni edición |

## 10. Riesgos para el Líder

- Hoy nada cambia solo el estado guardado a `vencida`: el estado de §4.2 tiene que salir de las fechas.
- El alta guarda el fin de prueba como "ahora + 30 días" con hora (`src/server/repos/business.ts`): los días se cuentan por fecha argentina, no por bloques de 24 horas.
- El registro de extensiones guarda días (`free_extension.days`, 1 a 3650): sumar meses o elegir fecha hay que traducirlo a días sin cambiar la fecha resultante.
- El registro de auditoría tiene columna de negocio, pero la función actual que escribe (`src/server/repos/audit.ts`) no la recibe: sin eso no anda el filtro por negocio.
- La auditoría guarda emails de pedidos descartados para siempre, mientras DIR-07 borra el pedido a los 6 meses. Revisar con el texto de privacidad.
- La pantalla de invitación promete "30 días de prueba gratis"; no dice qué pasa después.
