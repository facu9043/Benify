# BENi — Spec de la etapa 8: agenda del dueño y del profesional

Dueño: Product Owner. Fecha: 2026-12-26. Rama `etapa-8/agenda`.

Completa HU-PAN-01..05 y HU-PRF-01..02 de [v1.md](v1.md). Donde esta spec es más precisa que v1, vale esta.
Las marcas **[PP-n]** son "Propuesta del PO (la más simple), a confirmar por el Director". Se construyen así salvo que el Director diga otra cosa. La lista está en §8.

## 1. Objetivo y contexto

El dueño y el profesional hoy no tienen dónde ver ni manejar los turnos: la agenda del panel figura como "Próximamente" (`docs/qa/invitaciones-duenos.md`). Esta etapa permite, sobre todo desde el celular:

- ver el día y la semana;
- cargar turnos de quien llama o llega sin reservar;
- cancelar, mover y marcar asistencia;
- conocer a cada cliente y su historial.

Ya está construido y se reutiliza: reserva online, emails del turno, link de gestión (etapas 6 y 7), bloqueos, horarios y roles (etapas 4 y 5). El contrato `docs/api/etapa-7.md` §5 deja lista la cancelación por el negocio.

## 2. Alcance y fuera de alcance

### 2.1 Dentro

| Prioridad | Qué |
|---|---|
| Debe | Agenda día y semana; detalle del turno; turno manual; cancelar; mover; Vino / No vino; clientes, ficha, historial y nota; panel del profesional; panel suspendido en solo lectura; emails "no enviado" visibles |
| Debe | Anonimizar un cliente (P15); cancelar en lote los turnos futuros de una ficha |
| Debería [PP-14] | Reenviar un email no enviado |

### 2.2 Fuera

- Pagos, seña y cualquier total de dinero o reporte de ingresos.
- Super-admin, y la pantalla y acción de suspender (etapa 9).
- Defensa contra reservas falsas (verificar teléfono, anti-bots: SEG-E6-05, D-65). La cancelación en lote solo limpia después.
- Cambiar el servicio, la duración o el precio de un turno ya creado (se cancela y se carga otro).
- Unir fichas duplicadas, importar o exportar clientes, turnos recurrentes, lista de espera.
- Arrastrar y soltar en la grilla; notificaciones push; WhatsApp automático.
- DIR-06 (QR), DIR-07 (retención de 6 meses) y DIR-08 (contacto de soporte): van en la misma etapa pero no los define esta spec (`docs/DECISIONES.md`).

## 3. Usuarios, roles y permisos

- **Dueño:** todo su negocio. Puede ser también profesional.
- **Profesional:** tiene login y ve solo su agenda (P12).
- **Cliente final:** no usa el panel. Recibe emails y usa su link.
- **Super-admin:** no ve agenda ni clientes (P30).

"Propio" = turno asignado a ese profesional. "Suspendido" = `suspended` del negocio (pregunta K, D-42).

| Acción | Dueño | Profesional | Suspendido (ambos) |
|---|---|---|---|
| Ver agenda día y semana | Todos | Solo la suya | Sí |
| Ver detalle del turno | Todos | Propios | Sí |
| Crear turno manual | Cualquier profesional | Solo en su agenda | No |
| Saltear anticipación mínima y horario | Sí | Sí, en la suya [PP-3] | No |
| Cargar un turno sobre un bloqueo | Sí, con confirmación [PP-4] | Solo sobre bloqueos que cargó él [PP-4] | No |
| Cancelar un turno | Todos | Propios | No |
| Mover un turno | Todos | No [PP-8] | No |
| Marcar o corregir Vino / No vino | Todos | Propios | No |
| Ver lista y fichas de clientes | Sí | No tiene la sección [PP-12] | Sí |
| Ver datos del cliente dentro del turno | Sí | En sus turnos | Sí |
| Ver historial de un cliente | Completo | Solo sus turnos con ese cliente [PP-12] | Sí |
| Ver y editar la nota interna | Sí | No [PP-12] | Ver sí, editar no |
| Editar nombre, teléfono y email de la ficha | Sí | No | No |
| Cancelar en lote los turnos futuros | Sí | No | No |
| Anonimizar un cliente | Sí | No | No [PP-19] |
| Ver estado de los emails al cliente | Sí | Propios | Sí |
| Reenviar un email | Sí | Propios | No |

Regla general: un botón que el rol no puede usar no se muestra. En suspendido, el servidor rechaza toda escritura (no alcanza con ocultar botones).

## 4. Historias de usuario y criterios de aceptación

Horas siempre en hora de Argentina. "Turno activo" = no cancelado. Estados en pantalla: **Confirmado**, **Vino**, **No vino**, **Canceló el cliente**, **Cancelado por el negocio**. Cada estado lleva ícono y palabra, sin depender del color.

### HU-PAN-01 — Agenda del día y la semana (Debe)

Base: maquetas `panel-agenda-dia.html` y `panel-agenda-semana.html`.

- **01.1** Dado un dueño, cuando entra a Agenda, entonces ve el día de hoy. En escritorio, una columna por profesional. En celular, una lista por hora con un filtro "Todos" y uno por profesional, con su cantidad.
- **01.2** Dado cualquier día, entonces hay "anterior", "siguiente", "Hoy" y "Elegir fecha". Se puede ir a días pasados y futuros. El día que se está viendo se conserva al recargar y al volver del detalle.
- **01.3** Dado un turno, entonces su tarjeta muestra hora de inicio y fin, cliente (nombre guardado en el turno, D-47), servicio, estado y profesional (la columna o el texto bajo la hora). En turnos de 30 minutos o menos la tarjeta puede mostrar solo la hora de inicio y el estado como ícono con nombre accesible.
- **01.4** Dado un día, entonces arriba se lee "N turnos · M cancelados". Si el día es hoy y queda alguno confirmado, se agrega "próximo: HH:MM, {cliente} con {profesional}". N no cuenta los cancelados.
- **01.5** Dado hoy, entonces se marca la hora actual. Los bloqueos, vacaciones, feriados y horas fuera de horario se ven distintos de un turno.
- **01.6** Dado un turno confirmado que quedó fuera del horario del profesional o sobre un bloqueo, entonces se marca "Fuera de horario" o "Sobre un bloqueo" y no se cancela solo.
- **01.7** Dado un turno cancelado cuyo horario está libre, entonces se ve tachado en su lugar. Dado que ese horario ya tiene un turno activo, entonces el cancelado no lo tapa: se ve en una lista "Cancelados del día" [PP-9].
- **01.8** Dado un día sin turnos, entonces se lee "No hay turnos para este día" y hay un botón "Nuevo turno" (sin botón si está suspendido). Con filtro de profesional: "{Nombre} no tiene turnos este día".
- **01.9** Dado un negocio sin servicio activo con profesional asignado, entonces en lugar de "Nuevo turno" se lee "Para cargar turnos, primero creá un servicio y asignale quién lo hace" con link a Servicios.
- **01.10** Dada la vista semana (lunes a domingo), entonces muestra un profesional a la vez (el dueño elige; el profesional ve solo el suyo). En escritorio, siete columnas; cada tarjeta muestra hora, cliente y estado, y el servicio está en el detalle [PP-2]. En celular, una tarjeta por día con la cantidad y los turnos; tocar el día abre la vista día.
- **01.11** Dada la agenda abierta, entonces se actualiza al volver a la pestaña y cada 60 segundos como máximo, sin perder el día, el filtro ni lo que se esté escribiendo [PP-10].

#### Nombre del servicio sin cortes (pedido del Director)

- **01.12** Dados turnos de 15, 30, 45 y 60 minutos con un servicio de 40 caracteres y otro de 80 (máximo), cuando se ve el día a 1280 px (con 1, 3 y 5 profesionales) y a 360 y 375 px, entonces el nombre del servicio se lee completo: sin "…", sin texto recortado, sin superponerse con otra tarjeta y sin scroll horizontal de la página.
- **01.13** Para cumplirlo, el nombre puede ocupar varias líneas y la tarjeta crecer. En la grilla de escritorio, la fila de esa hora se agranda para todos los profesionales, de modo que las horas siguen alineadas y el orden se mantiene [PP-1]. Con muchos profesionales, la grilla se desplaza de costado dentro de su propio marco.
- **01.14** Cada tarjeta mide al menos 44 px de alto y se puede abrir con dedo, mouse y teclado. Lo mismo vale para servicios de 5 minutos.

### HU-PAN-06 — Detalle del turno (nueva, Debe)

- **06.1** Dado un turno, cuando lo abro, entonces veo: estado, día y hora de inicio y fin, servicio, duración, precio, profesional, cliente, teléfono (con acciones llamar y WhatsApp si es celular), email o "Sin email", comentario del cliente, origen ("Reservó online" o "Cargado a mano") y fecha de carga.
- **06.2** Si fue cancelado: quién, cuándo y el motivo. Si fue movido: la fecha y hora anteriores y quién lo movió.
- **06.3** Si el nombre del turno difiere del de la ficha, el dueño ve además "En la ficha: {nombre}".
- **06.4** Solo aparecen las acciones válidas para el estado, la hora y el rol.
- **06.5** (HU-EML-06) Dado un email al cliente, entonces veo por cada uno (confirmación, recordatorio, cancelación, reprogramación) su tipo, fecha y estado: "Enviado", "Pendiente", o **"No enviado"** (fallido tras los reintentos, o frenado por el tope diario). Un "No enviado" se destaca con ícono y texto. No se muestran errores técnicos ni links. Los emails que se anularon porque el turno cambió no se listan.
- **06.6** Los emails borrados por la retención de 6 meses (DIR-07) no aparecen y no se informa error.
- **06.7** [PP-14] Dado un email "No enviado" que todavía tiene sentido (turno en el mismo estado y horario; recordatorio solo antes del turno), cuando toco "Reenviar", entonces se envía de nuevo al email guardado en el turno, con un link nuevo si lleva link, y veo "Lo estamos enviando". Máximo 3 reenvíos por turno en 24 horas, además del tope de D-54. Doble toque = un solo envío.

### HU-PAN-02 — Turno manual (Debe)

- **02.1** Campos: cliente (existente, buscado por nombre o teléfono, o nuevo), nombre (obligatorio, 2 a 80), teléfono (obligatorio, argentino, DIR-03), email (opcional), comentario (opcional, 300), servicio, profesional, fecha y hora. Si abro el formulario desde un hueco o un día, esos datos vienen cargados.
- **02.2** Solo se ofrecen servicios activos y profesionales activos que hacen ese servicio. Se usan la duración y el precio actuales.
- **02.3** (P20) Dado que ahora son las 10:00 y la anticipación mínima es 2 h, cuando cargo un turno hoy a las 10:15, entonces se crea.
- **02.4** (P20) Dado un horario fuera de la atención del profesional, cuando lo cargo, entonces se me avisa "Está fuera del horario de atención" y, al confirmar, se crea. La hora se elige libremente en múltiplos de 5 minutos [PP-5].
- **02.5** (P20) Dado un horario que se superpone con un turno activo del mismo profesional, incluido el descanso entre turnos, cuando intento crearlo, entonces no se crea, veo con quién choca y no hay forma de forzarlo. Un turno puede empezar justo cuando termina el anterior si el descanso es 0.
- **02.6** Un turno marcado Vino sigue ocupando su horario. Uno No vino o cancelado lo libera (HU-DIS-02).
- **02.7** Se puede cargar desde el inicio del día de hoy en adelante, no en días pasados [PP-6], y hasta 365 días hacia adelante aunque supere la anticipación máxima de la reserva online [PP-7].
- **02.8** Sobre un bloqueo, vacaciones o feriado: el dueño ve "Ese horario está bloqueado" y puede confirmar. El profesional solo puede hacerlo sobre bloqueos que cargó él [PP-4].
- **02.9** Si el teléfono ya es de una ficha (P13, D-39), el turno se asocia a ella, guarda el nombre y email escritos y **no** cambia la ficha. Si no, se crea la ficha.
- **02.10** El límite de turnos futuros por teléfono no se aplica al turno manual [PP-11].
- **02.11** El turno queda con origen "manual" y estado Confirmado. Con email, se envía la confirmación (HU-EML-01) y se agenda el recordatorio con las reglas de HU-EML-02. Sin email, no se envía nada y se lee "Sin email: avisale vos". No se manda aviso al negocio ni al profesional [PP-13].
- **02.12** Dos cargas al mismo hueco a la vez (panel o reserva online) = exactamente un turno; la otra recibe "Ese horario se acaba de ocupar" sin perder lo escrito. Doble toque o reintento tras un corte de red no duplica.
- **02.13** La página pública deja de ofrecer ese horario en la siguiente carga.

### HU-PAN-03 — Cancelar y mover (Debe)

**Cancelar**
- **03.1** Dado un turno Confirmado que todavía no terminó, cuando toco "Cancelar turno", entonces veo una confirmación con cliente, fecha y hora y un motivo opcional (200). El negocio no tiene límite de horas.
- **03.2** Al confirmar, el turno queda "Cancelado por el negocio", se anula el recordatorio y, si tiene email, el cliente recibe el email de cancelación (HU-EML-03). No se manda aviso al negocio. El motivo queda en el panel y no se envía al cliente [PP-15].
- **03.3** La página pública vuelve a ofrecer el hueco en la siguiente carga (si cumple las reglas de reserva online).
- **03.4** El link del cliente muestra "Cancelado por el negocio", sin acciones.
- **03.5** Un turno terminado, Vino o No vino no se puede cancelar. Cancelar dos veces no duplica emails ni muestra error.
- **03.6** Si el email no sale, la cancelación vale igual y se ve "No enviado".

**Mover (solo dueño)**
- **03.7** Dado un turno Confirmado que todavía no empezó, cuando toco "Mover", entonces elijo fecha, hora y profesional (que haga ese servicio). Rigen las mismas reglas que el turno manual: 02.4 a 02.8.
- **03.8** Se conservan cliente, servicio, duración y precio del turno. El propio turno no cuenta como ocupado.
- **03.9** Antes de guardar veo "De {anterior} a {nuevo}". Al guardar, el cliente con email recibe la reprogramación con la fecha anterior, la nueva y un link nuevo (HU-EML-04); los links anteriores dejan de servir; el recordatorio viejo se anula y se agenda el nuevo. No se manda aviso al negocio.
- **03.10** Si el destino está ocupado, el turno original queda intacto y no sale ningún email. Elegir el mismo horario y profesional no hace nada.
- **03.11** Sin email, veo "Avisale vos del cambio". El link anterior que el cliente tenga deja de servir [PP-16].

### HU-PAN-04 — Vino / No vino (Debe)

- **04.1** Dado un turno activo cuya hora de inicio ya pasó, entonces puedo marcar "Vino" o "No vino" con un toque desde el detalle.
- **04.2** Dado un turno futuro, entonces no hay esas acciones y el servidor las rechaza.
- **04.3** La marca se puede cambiar entre Vino y No vino, o quitar (vuelve a Confirmado) [PP-17].
- **04.4** Si al corregir un No vino el horario ya fue ocupado por otro turno, se rechaza con "En ese horario ya cargaste otro turno".
- **04.5** La marca se refleja en la ficha. No tiene ninguna otra consecuencia (P11): no bloquea, no avisa y el cliente no la ve.
- **04.6** Un turno pasado sin marcar queda Confirmado; no se marca solo.

### HU-PAN-05 — Clientes, ficha e historial (Debe)

- **05.1** La sección Clientes (solo dueño) lista en orden alfabético, con búsqueda por parte del nombre o del teléfono, sin distinguir mayúsculas ni tildes; muestra de a 50.
- **05.2** Sin clientes: "Todavía no tenés clientes. Aparecen acá cuando alguien reserva o cuando cargás un turno." Sin resultados: "No encontramos a nadie con «{texto}»".
- **05.3** La ficha muestra nombre, teléfono, email, fecha de alta, y los contadores: turnos (todos), vino, no vino, canceló el cliente, cancelados por el negocio. Luego "Próximos" (más cercano primero) e "Historial" (más reciente primero, de a 20), con fecha, servicio, profesional y estado.
- **05.4** Nota interna: hasta 500 caracteres, se guarda y se borra; no aparece en emails, en el link del cliente ni para el profesional.
- **05.5** El dueño edita nombre, teléfono y email. Los turnos ya cargados conservan su nombre y email (D-47), y los emails de esos turnos siguen yendo al anterior [PP-18].
- **05.6** Si el teléfono nuevo es de otra ficha: "Ya hay un cliente con ese teléfono", con link a ella, y no se guarda nada.
- **05.7** Dos negocios con el mismo teléfono tienen fichas separadas. No se puede borrar una ficha; solo anonimizar (HU-PAN-08).

Nota: CL-12 de v1 dice que la ficha conserva el nombre más reciente; D-47 lo cambió. Vale D-47.

### HU-PAN-07 — Cancelar en lote los turnos futuros de una ficha (nueva, Debe)

Caso: reservas falsas hechas con el teléfono de alguien.

- **07.1** Dada una ficha con turnos Confirmados que no empezaron, cuando toco "Cancelar turnos futuros", entonces veo la lista con fecha, hora, servicio, profesional, nombre y email usados en cada uno, todos marcados. Puedo desmarcar los legítimos. Sin turnos futuros, el botón no aparece.
- **07.2** Confirmo con "Cancelar N turnos" y un motivo opcional común.
- **07.3** Cada turno marcado sigue 03.2 a 03.4, con un email por turno al email de ese turno (rige el tope de D-54).
- **07.4** Si alguno cambió mientras tanto (ya cancelado, empezó), se saltea y se informa "Cancelamos N de M" con cuáles no. Los demás se cancelan igual.
- **07.5** Los desmarcados quedan intactos.

### HU-PAN-08 — Anonimizar un cliente a pedido del negocio (nueva, Debe; P15)

- **08.1** Dado un cliente con turnos futuros o en curso, cuando toco "Borrar datos del cliente", entonces no se puede: se lee "Primero cancelá sus turnos futuros" con acceso a HU-PAN-07 (un turno en curso se resuelve cuando termina) [PP-20].
- **08.2** Sin turnos futuros, veo qué se borra, qué se conserva y "No se puede deshacer", y confirmo marcando "Entiendo que no se puede deshacer" [PP-21].
- **08.3** Se borra:

| Dónde | Qué se borra |
|---|---|
| Ficha | Nombre, teléfono, email y nota interna. Queda "Cliente eliminado" y la fecha |
| Todos sus turnos | Nombre y email del turno (`client_name`, `client_email`), comentario del cliente y motivo de cancelación |
| Emails guardados | Dirección del destinatario en los emails al cliente. Los pendientes se anulan |
| Links de gestión | Todos dejan de servir: muestran "Este link no es válido" |

- **08.4** Se conserva: cada turno con fecha, hora, servicio, profesional, duración, precio, estado y origen; los cambios de horario; los totales. Los turnos se ven como "Cliente eliminado", sin teléfono ni acciones de contacto.
- **08.5** La ficha ya no aparece en la lista ni en las búsquedas. Desde un turno viejo se puede abrir y solo dice "Datos borrados el {fecha}".
- **08.6** Si la misma persona vuelve a reservar con ese teléfono, se crea una ficha nueva sin relación con la anterior.
- **08.7** No hay forma de deshacer desde la aplicación. Queda registrado quién lo hizo y cuándo, sin ningún dato del cliente.
- **08.8** Es todo o nada: si algo falla, no se borra nada y se puede reintentar. Repetirlo no da error.
- **08.9** La pantalla avisa: "Los emails que ya se enviaron siguen en las casillas de quienes los recibieron".

### HU-PRF-01 — Mi agenda (Debe)

- **01.1** Dado un profesional que inicia sesión, entonces ve la agenda día y semana solo con sus turnos y sus bloqueos (más los del negocio), sin columnas ni filtros de otros. Rigen HU-PAN-01 (incluido 01.12) y HU-PAN-06.
- **01.2** De cada turno propio ve nombre, teléfono, email y comentario del cliente, y "Turnos de este cliente con vos". No ve la nota interna.
- **01.3** No ve lista de clientes, agenda ajena, suscripción ni totales de dinero.
- **01.4** Sin turnos: "No tenés turnos este día".

### HU-PRF-02 — Qué puede hacer (Debe)

- **02.1** Puede: marcar Vino / No vino, bloquear sus horas y días (ya construido, DIR-02), crear turno manual en su agenda (HU-PAN-02) y cancelar un turno propio (HU-PAN-03).
- **02.2** En el formulario de turno manual, la búsqueda de clientes solo encuentra a quienes tienen turnos con él. Si escribe el teléfono de otro cliente del negocio, el turno se asocia a esa ficha sin mostrarle ningún dato de ella.
- **02.3** Dada una petición sobre un turno de otro profesional del mismo negocio (ver, cancelar, marcar, mover, reenviar), entonces responde 403 y no cambia nada. Sobre algo de otro negocio o inexistente, "no encontrado".
- **02.4** Dado un pedido enviado a mano para crear un turno en agenda ajena, mover, editar o anonimizar un cliente, o cancelar en lote, entonces 403.

## 5. Requisitos no funcionales

### 5.1 Seguridad y privacidad (para auditar)

- **S-1** Rol y negocio se toman de la sesión y se validan en el servidor en cada lectura y escritura, según §3.
- **S-2** Pruebas de IDs cruzados sobre turno, ficha, historial, nota, emails y cada acción: otro negocio y otro profesional.
- **S-3** Las listas, contadores, búsquedas y respuestas al profesional no traen datos de turnos o clientes ajenos, ni siquiera ocultos en la respuesta.
- **S-4** Suspendido: toda escritura de §3 se rechaza en el servidor sin cambiar datos ni mandar emails. El cliente puede seguir cancelando por su link (D-55).
- **S-5** Nombres, teléfonos, emails, notas, comentarios, motivos y textos de búsqueda no quedan en logs. Las respuestas del panel con datos personales no se guardan en caché compartida.
- **S-6** El panel nunca muestra ni entrega el link de gestión de un cliente.
- **S-7** Todo texto se muestra escapado; se rechazan caracteres de control (D-43).
- **S-8** Protección contra peticiones falsificadas en toda acción (RNF-SEG-08) y límite de pedidos en reenviar y cancelar en lote (valores: Seguridad y Líder).
- **S-9** Después de anonimizar, ninguna pantalla, búsqueda ni respuesta del sistema devuelve los datos borrados. Las copias de respaldo los conservan hasta que rotan (avisar en el texto legal).

### 5.2 Rendimiento

| Qué | Meta | Condición |
|---|---|---|
| Ver un día con 50 turnos, desde que se pide hasta que se ven las tarjetas | menos de 2 s | 5 profesionales; escritorio y celular. Línea base y entorno: a medir por el Líder |
| Ver la semana de un profesional | menos de 2 s [propuesta] | Línea base: a medir por el Líder |
| Buscar clientes | menos de 1 s [propuesta] | 2.000 clientes. Línea base: a medir por el Líder |

### 5.3 Accesibilidad y celular

WCAG 2.2 AA. Usable a 360 px sin scroll horizontal; objetivos de 44 px; campos de 16 px; todo con teclado; foco visible; al cerrar un diálogo el foco vuelve a quien lo abrió; errores anunciados; estados con ícono y palabra. La grilla se entiende con lector de pantalla (cada tarjeta dice hora, cliente, servicio, profesional y estado).

## 6. Casos límite y errores

| # | Situación | Comportamiento esperado |
|---|---|---|
| E8-01 | Turno manual que cruza la medianoche (23:30, 60 min) | Se permite. Aparece el día que empieza como "23:30 – 00:30 (día siguiente)" y al día siguiente como "Viene de ayer, hasta 00:30". Cuenta una sola vez, en el día de inicio. Bloquea el solapamiento en ambos días |
| E8-02 | Profesional desactivado con turnos futuros | Los turnos se mantienen y salen sus recordatorios. Su columna aparece, rotulada "Inactivo", en los días con turnos. No admite turnos nuevos. El dueño puede moverlos a otro, cancelarlos o marcarlos |
| E8-03 | Ese profesional inactivo tiene login | Ve su agenda; no puede crear turnos [PP-22] |
| E8-04 | Servicio desactivado con turnos futuros | Se ven, se cancelan y se marcan. Para mover, el dueño elige un profesional que lo haga (aunque esté inactivo para reservar) |
| E8-05 | El cliente reprograma o cancela mientras el dueño mira el turno | La acción del dueño se rechaza: "Este turno cambió mientras lo mirabas", se muestran los datos nuevos y no se manda email. Vale para cancelar, mover, marcar y reenviar |
| E8-06 | El dueño mueve o cancela mientras el cliente está en su link | El cliente recibe el estado nuevo o "Este link no es válido", nunca pisa el cambio |
| E8-07 | Dos personas del negocio actúan sobre el mismo turno | Igual que E8-05 |
| E8-08 | Celular en otra zona horaria | Fechas, horas, "hoy" y la línea de ahora siguen la hora de Argentina |
| E8-09 | A las 23:50 en Argentina | "Hoy" es el día argentino |
| E8-10 | Cambio de horario de verano | No aplica hoy en Argentina; no se fija el desfasaje a mano (HU-DIS-05) |
| E8-11 | Nombre muy largo o con emojis | Se ve completo o envuelto, sin romper la tarjeta |
| E8-12 | Sin conexión o error al cargar | "No pudimos cargar la agenda" y "Reintentar"; no se muestra "no hay turnos" |
| E8-13 | Sin conexión al guardar | Se conserva lo escrito; reintentar no duplica turnos ni emails |
| E8-14 | La sesión venció | Vuelve a ingresar y no se guarda nada a medias |
| E8-15 | Se suspende el negocio con el panel abierto | La siguiente acción se rechaza con el texto de solo lectura y la pantalla pasa a ese modo |
| E8-16 | Turno de cliente eliminado | Se ve "Cliente eliminado"; admite Vino / No vino; no admite reenviar |
| E8-17 | Usuario con dos negocios (P14) | Solo ve el negocio activo; al cambiar, no queda nada del anterior |

## 7. Textos clave y referencias

### 7.1 Textos

| Situación | Texto |
|---|---|
| Día sin turnos | "No hay turnos para este día" · botón "Nuevo turno" |
| Superposición | "Ese horario se pisa con el turno de {cliente}, de {desde} a {hasta}. Elegí otro." |
| Hueco tomado al guardar | "Ese horario se acaba de ocupar. Elegí otro: tus datos quedaron guardados." |
| Fuera de horario | "Está fuera del horario de atención de {profesional}. ¿Cargarlo igual?" |
| Bloqueado | "Ese horario está bloqueado. ¿Cargarlo igual?" |
| Cancelar | "¿Cancelar el turno de {cliente} del {fecha} a las {hora}?" · "Motivo (opcional, solo lo ve tu equipo)" · "Cancelar turno" / "Volver" |
| Cancelado sin email | "Turno cancelado. No tiene email: avisale vos." |
| Mover | "Mover de {anterior} a {nuevo}" · "Guardar cambio" |
| Turno cambiado | "Este turno cambió mientras lo mirabas. Revisá los datos y probá de nuevo." |
| Email fallido | "No enviado: {tipo}. Avisale al cliente por teléfono o WhatsApp." · "Reenviar" |
| Solo lectura | "Tu negocio está suspendido: podés ver la agenda y los clientes, pero no hacer cambios. Escribinos." (contacto de DIR-08) |
| Cancelar en lote | "Cancelar {n} turnos" · "Cada cliente recibe un email por cada turno cancelado." |
| Borrar datos | "Borrar datos del cliente" · "Se borran su nombre, teléfono, email, nota y comentarios. Los turnos quedan sin datos personales para tus estadísticas. No se puede deshacer." |
| Error general | "No pudimos guardar. Probá de nuevo." |

### 7.2 Referencias

- Maquetas aprobadas: `docs/design/maquetas/panel-agenda-dia.html` y `panel-agenda-semana.html`; componentes y estados en `docs/design/direccion-de-arte.md` §5 y §6.
- No hay maquetas de Clientes, ficha, detalle del turno ni formulario de turno manual: Frontend las propone con los mismos componentes y el Director las aprueba (regla 14).
- No se hizo investigación de mercado nueva; no se analiza Ágora (BRIEF).

### 7.3 Orden sugerido para QA

Cada criterio numerado es una prueba. Citar como HU-PAN-02 / 02.5. Probar con dos negocios con datos parecidos (mismo teléfono y mismo nombre de servicio), un dueño, dos profesionales y un negocio suspendido.

## 8. Preguntas abiertas para el Director

Ninguna bloquea: se construye con la propuesta.

| # | Propuesta del PO (la más simple), a confirmar por el Director |
|---|---|
| PP-1 | Para no cortar el nombre del servicio, la grilla del día agranda las horas con turnos cortos (se ven más altas que las demás) |
| PP-2 | La vista semana no escribe el servicio en la tarjeta, como la maqueta aprobada; está en el detalle. Si lo querés también ahí, la semana queda bastante más alta |
| PP-3 | El profesional también puede saltear anticipación mínima y horario en su agenda |
| PP-4 | Sobre un bloqueo se puede cargar un turno con confirmación: el dueño en cualquiera, el profesional solo en los suyos |
| PP-5 | El turno manual y el movido pueden empezar en cualquier múltiplo de 5 minutos, no solo en la grilla |
| PP-6 | No se cargan turnos en días anteriores a hoy |
| PP-7 | El turno manual no respeta la anticipación máxima online (hasta 365 días) |
| PP-8 | El profesional no mueve turnos: cancela y carga otro |
| PP-9 | Los cancelados cuyo horario se volvió a ocupar van a una lista aparte |
| PP-10 | La agenda se actualiza sola cada 60 segundos |
| PP-11 | El límite de turnos futuros por teléfono no frena al turno manual |
| PP-12 | El profesional no tiene sección Clientes ni ve la nota; ve el historial propio desde el turno |
| PP-13 | No se avisa al profesional cuando el dueño le carga, mueve o cancela un turno |
| PP-14 | Se agrega "Reenviar" para emails no enviados, al mismo email (si estaba mal escrito, hay que avisarle por teléfono) |
| PP-15 | El motivo de cancelación no se le manda al cliente |
| PP-16 | Al mover un turno sin email, el link viejo del cliente deja de servir |
| PP-17 | La marca Vino / No vino se puede quitar |
| PP-18 | Editar el email o nombre de la ficha no cambia los turnos ya cargados |
| PP-19 | Con el negocio suspendido tampoco se pueden borrar datos de un cliente (lo pide por soporte). Validar con asesoría legal (Ley 25.326) |
| PP-20 | Para borrar un cliente hay que cancelar antes sus turnos futuros |
| PP-21 | El borrado no se puede deshacer y se confirma con una casilla |
| PP-22 | Un profesional desactivado sigue viendo su agenda pero no crea turnos |

### Riesgos para el Líder

- La base hoy impide superposiciones solo entre turnos `confirmado`, y la reserva online solo mira esos (D-06, `src/server/services/booking.ts`). 02.6 pide que un turno Vino siga ocupando su horario, también para la reserva online y para mover por link.
- La ficha exige teléfono (`docs/api/modelo-de-datos.md`, `client`): anonimizar requiere definir cómo queda ese campo sin chocar con la unicidad.
- La cancelación existente permite cancelar un turno en curso; 03.1 lo mantiene.
- Cancelar en lote reservas falsas manda emails a las direcciones que puso quien reservó, que pueden ser de terceros (tope D-54).
