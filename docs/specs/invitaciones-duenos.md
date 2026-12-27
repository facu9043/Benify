# BENi — Alta de dueños de negocio por invitación

Fecha: 2026-12-26. Rama: `invitaciones/duenos`. Estado: para revisión del Líder y del Director.

Marcas que usa este documento:
- **[REF]** = Decisión tomada por referencia (CUITTRAK), a confirmar por el Director.
- **[PA-n]** = pregunta abierta número n (sección 8). Lo escrito en la historia es la **propuesta**, no una decisión.

## 1. Objetivo y contexto

Hoy cualquiera crea una cuenta en `/registro`, verifica su email y da de alta un negocio (`src/app/(cuenta)/registro`, `src/server/auth.ts`). El Director quiere decidir quién entra: "tiene que ser a través de mail por invitación".

Aclaración del Director (textual):
1. "es el dueño del negocio amigo de la barbería".
2. "yo desde el panel de administrador, también se puede 'solicitar acceso' y yo lo acepto desde mi panel admin".
3. "lo crea el cliente (mi amigo) cuando acepta la invitación".

Es decir: el Director invita (directo o aprobando un pedido) y **la cuenta se crea recién cuando el invitado acepta**. Antes de eso no existe ninguna cuenta.

Palabras usadas:
- **Pedido de acceso:** datos que deja un interesado. No es una cuenta.
- **Invitación de dueño:** permiso que manda el super-admin por email para crear (o habilitar) una cuenta de dueño.
- **Invitación de profesional:** la que ya existe, del dueño a su equipo (`docs/api/etapa-4-5.md` §4). Es otra cosa.
- **Cuenta habilitada como dueño:** cuenta que puede dar de alta negocios.

Esta spec levanta el bloqueo de DIR-05 (`docs/DECISIONES.md`): el Director ya explicó el funcionamiento. El Líder debe actualizar esa fila.

Reemplaza: el registro libre de HU-NEG-01 (`docs/specs/v1.md` §3.1). El resto de HU-NEG-01 (contraseña, verificación, recuperación) sigue vigente donde aquí no se diga otra cosa.

## 2. Alcance

### 2.1 Dentro
| Prioridad | Qué |
|---|---|
| Debe | HU-INV-01 a 16 |
| Debería | Precargar nombre del negocio y rubro del pedido en el alta [PA-4] |
| Podría | Contador de pedidos nuevos visible en el panel de super-admin |
| No por ahora | Lo de 2.2 |

**Mínimo de la etapa 9 que se adelanta:** ingreso de super-admin con 2FA, la pantalla "Pedidos de acceso" (con sus invitaciones) y el registro de auditoría de estas acciones.

### 2.2 Fuera
- Listado y detalle de negocios, extensión de prueba, suspensión, reactivación y pantalla de consulta de auditoría (HU-ADM-01, 02, 03, 05, 06 y 08): siguen en la etapa 9.
- Pagos y planes (bloque diferido, `docs/specs/v1.md` §8.3).
- Bloquear, dar de baja o borrar cuentas desde el panel.
- Más de un super-admin o gestionar super-admins desde la pantalla.
- Cambios en cómo reserva el cliente final (sigue sin cuenta).
- Cambios en quién puede invitar profesionales o en los permisos del profesional.
- Invitar por WhatsApp o compartir el link a mano: la invitación sale solo por email.
- Invitación masiva o importar listas.

## 3. Usuarios y roles

| Acción | Visitante sin sesión | Profesional | Dueño | Super-admin con 2FA |
|---|---|---|---|---|
| Crear cuenta sin invitación | No | — | — | No |
| Enviar un pedido de acceso | Sí | Sí | Sí | — |
| Ver, invitar o descartar pedidos | No | No | No | Sí |
| Invitar, reenviar o cancelar una invitación de dueño | No | No | No | Sí |
| Aceptar una invitación de dueño | Sí, con link válido | Sí, con link válido y su sesión | — | No |
| Invitar profesionales | No | No | Sí (su negocio) | No |
| Dar de alta un negocio | No | Solo si está habilitado como dueño | Sí (D-35, DIR-01) | Sin cambios |

El super-admin sin 2FA completado no es super-admin para ninguna de estas pantallas ni acciones.

## 4. Historias de usuario

### HU-INV-01 — Registro abierto, cerrado (Debe)
Como Director quiero que nadie cree una cuenta sin invitación.

Las únicas formas de crear una cuenta son: (a) aceptar una invitación de dueño, (b) aceptar una invitación de profesional y (c) el paso local del primer super-admin (HU-INV-15). Las herramientas de datos de prueba locales y las pruebas automáticas deben seguir funcionando sin abrir esa puerta en la app publicada.

- **CA-01.1** Dado un visitante, cuando envía a mano un alta al endpoint de registro de Better Auth (`/api/auth/sign-up/email`) sin invitación válida, entonces se rechaza, no se crea ninguna cuenta y no se envía ningún email.
- **CA-01.2** Dado el mismo intento con un email que ya tiene cuenta y con uno que no, entonces el código y el cuerpo de la respuesta son idénticos.
- **CA-01.3** Dado un intento que agrega a mano campos como "invitado", "dueño", "super-admin" o "email verificado", entonces se rechaza o se ignoran; ninguno concede nada.
- **CA-01.4** Dado un visitante que abre `/registro`, entonces ve "Solicitar acceso" (HU-INV-02) y ningún campo de contraseña.
- **CA-01.5** Dado cualquier enlace que hoy ofrece crear cuenta (`/ingresar` y páginas públicas de BENi), entonces dice "Solicitar acceso".
- **CA-01.6** Dada una cuenta que no está habilitada como dueño, cuando intenta dar de alta un negocio (pantalla o petición a mano), entonces se rechaza con "Para crear un negocio necesitás una invitación." y no se crea nada. Sin esta regla, un profesional invitado saltearía el cierre del registro.

### HU-INV-02 — Solicitar acceso (Debe)
Como dueño de un negocio quiero pedir acceso para usar BENi.

Campos, todos obligatorios:
| Campo | Regla |
|---|---|
| Nombre y apellido | 2 a 80 caracteres |
| Email | formato válido, hasta 254; se guarda sin espacios y en minúsculas |
| Nombre del negocio | 2 a 80 caracteres |
| Rubro | lista cerrada: barbería, uñas, pestañas y cejas, estética, peluquería, otro |

- **CA-02.1** Dado un pedido con datos válidos, cuando lo envío, entonces queda como **Nuevo**, veo la pantalla de éxito y no se crea ninguna cuenta.
- **CA-02.2** Dado un pedido nuevo, uno repetido (ya hay uno Nuevo con ese email) y uno de un email que ya tiene cuenta, entonces la pantalla y la respuesta del servidor son idénticas (mismo código y cuerpo). El tiempo de respuesta no permite distinguirlos (lo verifica Seguridad).
- **CA-02.3** Dado un pedido repetido mientras hay otro Nuevo con el mismo email (aunque cambien mayúsculas), entonces sigue habiendo uno solo y se conservan los datos del primero. [REF]
- **CA-02.4** Dado un email cuyo pedido anterior está Invitado o Descartado y que no tiene cuenta, cuando vuelve a pedir, entonces se crea un pedido Nuevo. [REF]
- **CA-02.5** Dado un email de una cuenta que **ya es dueña de un negocio**, entonces no se guarda ningún pedido. [REF] Dado un email con cuenta que no es dueña (por ejemplo, un profesional), entonces **sí** se guarda. [PA-1]
- **CA-02.6** Dado el campo trampa anti-bots completado, entonces veo el mismo éxito y no se guarda nada. El campo es invisible, no recibe foco y no lo lee un lector de pantalla. [REF]
- **CA-02.7** Dado que ya se guardaron 30 pedidos en los últimos 60 minutos (tope global, como configuración), cuando envío otro, entonces veo "Estamos recibiendo muchos pedidos. Probá de nuevo en un rato." y no se guarda. El tope se evalúa antes de mirar si es repetido o tiene cuenta, para que la respuesta no revele nada. [REF]
- **CA-02.8** Dado 100 envíos simultáneos con emails distintos, entonces quedan como máximo 30 pedidos.
- **CA-02.9** Dado un dato inválido, entonces se marca el campo con su mensaje, se conserva lo escrito y no se guarda.
- **CA-02.10** El envío no manda ningún email, ni al interesado ni al Director: el Director ve los pedidos al entrar al panel. [REF] (ver riesgo en 6.2)

Textos:
- Título: "Solicitar acceso". Bajada: "BENi funciona por invitación. Dejá tus datos y, si te habilitamos, te llega un email para crear tu cuenta."
- Botón: "Enviar pedido" (mientras envía: "Enviando…").
- Aviso bajo el formulario [PA-7]: "Usamos estos datos solo para responder tu pedido de acceso."
- Éxito: "Recibimos tu pedido. Si te habilitamos, te va a llegar una invitación a {email}."
- Pie: "¿Ya tenés cuenta? Ingresar".

### HU-INV-03 — Ingreso del super-admin con 2FA (Debe)
- **CA-03.1** Dado el super-admin sin 2FA configurado, cuando ingresa con email y contraseña, entonces solo ve la pantalla para configurarlo (código QR o clave para la app de autenticación y campo de 6 dígitos) y no puede abrir nada más del panel de super-admin.
- **CA-03.2** Dado el super-admin con 2FA, cuando ingresa, entonces se le pide el código de 6 dígitos; con código correcto entra a "Pedidos de acceso".
- **CA-03.3** Dado un código incorrecto, entonces no entra. Tras 5 fallos en 10 minutos se frena temporalmente. [REF]
- **CA-03.4** Dado un visitante, dueño o profesional que pide una pantalla o acción de super-admin, entonces recibe "no encontrado" y no ve ningún dato.
- **CA-03.5** Dado el super-admin con contraseña correcta pero sin el segundo factor completado, cuando llama a mano a una acción de super-admin, entonces se rechaza.
- **CA-03.6** Al configurar el 2FA se muestran códigos de respaldo de un solo uso, que sirven si se pierde el celular [PA-5].

### HU-INV-04 — Ver pedidos de acceso (Debe)
- **CA-04.1** Pantalla "Pedidos de acceso" con filtros **Nuevos** (por defecto), **Invitados** y **Descartados**, cada uno con su cantidad, del más reciente al más viejo.
- **CA-04.2** Cada pedido muestra: nombre, email, nombre del negocio, rubro, fecha y hora (Argentina) y estado. Invitado: cuándo, y estado de su invitación (pendiente, vencida, aceptada, cancelada). Descartado: cuándo y motivo.
- **CA-04.3** Estados vacíos: Nuevos "No hay pedidos nuevos. Cuando alguien complete el formulario, lo vas a ver acá."; Invitados "Todavía no invitaste a nadie desde un pedido."; Descartados "No descartaste ningún pedido."
- **CA-04.4** Dado un pedido de un email que ya tiene cuenta, entonces la fila lo indica: "Ya tiene cuenta". Solo el super-admin lo ve.
- **CA-04.5** Si la lista no se puede cargar, se muestra "No pudimos cargar los pedidos." con botón "Reintentar", no una lista vacía.

### HU-INV-05 — Invitar o descartar un pedido (Debe)
- **CA-05.1** Dado un pedido Nuevo, cuando toco "Invitar" y confirmo, entonces se manda la invitación al email y nombre del pedido (no editables en esa ventana), el pedido pasa a Invitado y veo "Invitación enviada a {email}." [REF]
- **CA-05.2** Dado un pedido Nuevo, cuando toco "Descartar" y escribo un motivo de 5 a 1000 caracteres, entonces pasa a Descartado. [REF]
- **CA-05.3** Dado un motivo de menos de 5 caracteres (sin contar espacios de los bordes), entonces no se descarta. [REF]
- **CA-05.4** Al descartar no se le avisa nada al interesado; la ventana lo dice: "No le avisamos nada." [REF]
- **CA-05.5** Dado un pedido ya resuelto (por ejemplo, en otra pestaña), cuando intento invitarlo o descartarlo, entonces veo "Ese pedido ya se resolvió." y no se envía nada. [REF]
- **CA-05.6** Dado un pedido de un email con invitación pendiente o vencida sin aceptar, o de una cuenta ya dueña, cuando toco "Invitar", entonces aplica CA-06.3 o CA-06.4 y el pedido sigue Nuevo.

### HU-INV-06 — Invitar directo por email (Debe)
- **CA-06.1** Dado un email válido y un nombre opcional (hasta 80), cuando toco "Invitar" y envío, entonces se crea la invitación pendiente, sale el email y no se crea ninguna cuenta. [REF: nombre opcional]
- **CA-06.2** Dado un email inválido, entonces "Ingresá un email válido." y no se envía. [REF]
- **CA-06.3** Dado un email con una invitación sin aceptar y sin cancelar (vigente o vencida), cuando lo invito de nuevo, entonces no se crea otra y veo "Ya hay una invitación para ese email. Podés reenviarla desde Invitaciones pendientes." [REF] Compara sin distinguir mayúsculas.
- **CA-06.4** Dado un email de una cuenta que ya es dueña de un negocio, entonces no se envía y veo "Ya hay una cuenta con ese email." [REF]
- **CA-06.5** Dado un email de una cuenta que no es dueña, entonces se puede invitar y la ventana avisa: "Ese email ya tiene una cuenta. Va a aceptar ingresando con su contraseña." [PA-2]
- **CA-06.6** Dado un email con invitación cancelada, entonces se puede invitar como nueva.
- **CA-06.7** Dado que hay un pedido Nuevo con ese email, cuando invito directo, entonces ese pedido pasa a Invitado. [PA-3]
- **CA-06.8** Dado dos envíos simultáneos para el mismo email (doble clic o dos pestañas), entonces queda una sola invitación y sale un solo email.

La ventana dice: "Le llega un email para crear su cuenta. El link vence en 24 horas."

### HU-INV-07 — Invitaciones pendientes: reenviar y cancelar (Debe)
- **CA-07.1** Lista "Invitaciones pendientes": email, nombre, fecha del último envío, y estado **Pendiente** (con fecha y hora de vencimiento), **Vencida** o **No se pudo enviar**. Vacía: "No hay invitaciones pendientes."
- **CA-07.2** Dado que toco "Reenviar", entonces sale un email con un link nuevo con 24 h de vigencia y **el link anterior deja de funcionar en ese momento**. Aplica a pendientes y vencidas.
- **CA-07.3** Dado 3 reenvíos de la misma invitación en una hora, cuando intento el cuarto, entonces veo "Ya enviamos un email hace poco. Esperá unos minutos para reenviar." y el último link sigue valiendo. [REF]
- **CA-07.4** Dado que toco "Cancelar", escribo un motivo de 5 a 1000 caracteres y confirmo, entonces la invitación sale de la lista y su link deja de funcionar en ese momento. [REF: motivo obligatorio]
- **CA-07.5** Dado una invitación ya aceptada o cancelada (pantalla desactualizada), cuando toco "Reenviar" o "Cancelar", entonces veo "Esa invitación ya no está pendiente." y nada cambia.
- **CA-07.6** Dado que el email no sale, entonces veo "No pudimos enviar el email. Probá reenviar." y la invitación queda como "No se pudo enviar". Nunca se informa "Invitación enviada" si no salió.

### HU-INV-08 — Abrir el link sin consumirlo (Debe)
- **CA-08.1** Dado un link vigente, cuando se abre (por una persona, un antivirus o una vista previa), entonces se muestra una página con "Te invitaron a BENi", el texto "Tocá Continuar para crear tu cuenta." y el botón **Continuar**; la invitación sigue igual. [REF]
- **CA-08.2** Dado que el link se abre 10 veces sin completar nada, entonces sigue vigente.
- **CA-08.3** Dado que toco Continuar, entonces veo el formulario (HU-INV-09) o el ingreso (HU-INV-10).
- **CA-08.4** Dado que toqué Continuar y cerré sin terminar, cuando vuelvo a abrir el link dentro de las 24 h, entonces puedo continuar. La invitación queda "usada" recién cuando la cuenta se crea o se habilita. [PA-6]

### HU-INV-09 — Crear mi cuenta desde la invitación (Debe)
Pantalla: título "Creá tu cuenta"; bajada "Después vas a cargar los datos de tu negocio. Tenés 30 días de prueba gratis desde que lo crees."; campos Email (fijo, no editable), Nombre y apellido (precargado si el Director lo escribió o vino del pedido), "Elegí una contraseña" y "Repetí la contraseña"; botón "Activar mi cuenta" (mientras: "Activando…").

- **CA-09.1** Dado datos válidos y link vigente, cuando activo, entonces se crea **una** cuenta con el email invitado, con el email verificado y habilitada como dueño; la invitación queda aceptada; quedo con sesión iniciada y paso al alta del negocio. No se pide ningún otro email de verificación.
- **CA-09.2** Nombre: 1 a 80 caracteres (regla actual, `src/server/auth.ts`). Contraseña: mínimo 10 caracteres y no filtrada (RNF-SEG-12, D-26). Si no coinciden: "Las contraseñas no coinciden." En cualquier error, la invitación sigue vigente.
- **CA-09.3** Dado que mando a mano otro email distinto del invitado, entonces se ignora o se rechaza: nunca se crea una cuenta con otro email.
- **CA-09.4** Dado dos envíos simultáneos del mismo link, entonces se crea una sola cuenta y el otro envío ve la pantalla de HU-INV-11.
- **CA-09.5** Dado que mientras completo el formulario la invitación vence, se cancela o se reenvía, cuando activo, entonces no se crea nada y veo HU-INV-11.
- **CA-09.6** Dado que abro el link con la sesión de **otra** cuenta abierta, entonces veo "Esta invitación es para otro email." con el botón "Cerrar sesión y continuar". No se vincula nada a la cuenta abierta.

### HU-INV-10 — Aceptar con una cuenta que ya existe (Debe) [PA-2]
Caso: un profesional que ahora quiere su propio negocio.
- **CA-10.1** Dado un email invitado que ya tiene cuenta, cuando toco Continuar sin sesión, entonces se me pide ingresar ("Ya tenés una cuenta con este email. Ingresá para aceptar la invitación."), sin crear contraseña nueva, y después vuelvo a la invitación.
- **CA-10.2** Dado que ingresé con el email invitado, cuando toco "Aceptar invitación", entonces mi cuenta queda habilitada como dueño, con el email verificado, y paso al alta del negocio. Mi contraseña, mi nombre y mi lugar como profesional no cambian.
- **CA-10.3** Dado que olvidé la contraseña, entonces puedo usar "Olvidé mi contraseña" y luego abrir de nuevo el link (si sigue vigente).
- **CA-10.4** Dado que ingresé con otro email, entonces aplica CA-09.6 y el servidor rechaza la aceptación.
- **CA-10.5** Dado que la cuenta se creó **después** de enviada la invitación (por ejemplo, aceptando una de profesional), entonces también sigue este camino.
- **CA-10.6** Con dos negocios (donde soy profesional y el propio), el cambio entre ellos es explícito (decisión 14, `docs/specs/v1.md` §8.1).

### HU-INV-11 — Link que no sirve (Debe)
- **CA-11.1** Dado un link vencido, cancelado, ya usado, reemplazado por un reenvío, incompleto o inventado, entonces veo una misma pantalla, sin datos de la persona ni de la causa: [REF]
  - Título: "Esta invitación venció o ya se usó."
  - "Pedile a quien te invitó que te mande una nueva."
  - "Las invitaciones duran 24 horas y sirven una sola vez. Si ya activaste tu cuenta, ingresá con tu email y tu contraseña."
  - Botón "Ir a ingresar".
- **CA-11.2** Bordes: a las 23 h 59 min del último envío funciona; a las 24 h 1 min no.

### HU-INV-12 — Alta del negocio y prueba gratis (Debe)
- **CA-12.1** Dado un invitado que acepta el día 1 y crea su negocio el día 5, entonces la prueba termina 30 días después del **día 5** (HU-SUS-01).
- **CA-12.2** Dado que acepté y cerré sin crear el negocio, cuando ingreso más tarde, entonces llego al alta. La habilitación no vence.
- **CA-12.3** El alta es la que ya existe (slug, nombre, rubro, etc.). Si vine de un pedido, nombre del negocio y rubro aparecen precargados y editables [PA-4] (Debería).
- **CA-12.4** Un dueño habilitado puede crear más negocios después, sin nueva invitación, con máximo 3 en 24 h (D-35).
- **CA-12.5** Un dueño con un negocio suspendido no puede crear otro (DIR-01).
- **CA-12.6** Como el fin de prueba no bloquea (§8.3 de v1), no cambia nada más.

### HU-INV-13 — El profesional invitado sigue pudiendo crear su cuenta (Debe)
La invitación del dueño a su equipo no cambia (7 días, `docs/api/etapa-4-5.md` §4); solo cambia cómo crea la cuenta quien no la tiene.
- **CA-13.1** Dado un profesional sin cuenta con invitación vigente, cuando elige crear cuenta desde `/invitacion/[token]`, entonces puede crearla con ese email aunque el registro esté cerrado.
- **CA-13.2** Dado que el email que escribe no es el invitado, o la invitación venció, se usó o no existe, entonces no se crea ninguna cuenta, ni siquiera llamando a mano al servidor.
- **CA-13.3** La verificación de email y la aceptación funcionan como hoy (email verificado y coincidente) [PA-8].
- **CA-13.4** La cuenta creada así **no** está habilitada como dueño (CA-01.6).
- **CA-13.5** Dado un profesional con cuenta, "Ingresar" y aceptar funcionan como hoy.

### HU-INV-14 — Lo existente sigue funcionando (Debe)
- **CA-14.1** Las cuentas existentes ingresan, cierran sesión y recuperan contraseña como hoy.
- **CA-14.2** Las cuentas existentes al activarse este cambio quedan habilitadas como dueño (hoy ya pueden crear negocios) [PA-9].
- **CA-14.3** Una cuenta creada antes pero sin verificar puede verificarse y entrar.
- **CA-14.4** Recuperar contraseña con un email invitado que todavía no aceptó responde igual que siempre y no crea la cuenta ni revela la invitación.
- **CA-14.5** El cliente final reserva, cancela y reprograma sin cuenta, igual que hoy.

### HU-INV-15 — Primer super-admin (Debe)
Como Director quiero crear mi usuario en mi PC sin escribir mi contraseña en un archivo ni en el chat.
- **CA-15.1** Dado el proyecto andando en mi PC, cuando ejecuto **un solo paso** documentado en `docs/PROBAR-EN-TU-PC.md`, entonces me pide email, nombre y contraseña dos veces; lo escrito de la contraseña no se ve.
- **CA-15.2** La contraseña no queda en el repositorio, en archivos de configuración, en el historial de comandos ni en la salida o los registros.
- **CA-15.3** Cumple las reglas de CA-09.2; si no, explica por qué y vuelve a pedir.
- **CA-15.4** Dado un email que ya tiene cuenta, entonces no se le dan permisos ni se le cambia la contraseña, y lo informa (criterio actual SEG-E2-05, `scripts/seed.ts`).
- **CA-15.5** Dado que ya existe un super-admin, entonces avisa y no crea otro.
- **CA-15.6** Al terminar dice a qué dirección entrar; el primer ingreso obliga a configurar el 2FA (CA-03.1).
- **CA-15.7** No se puede hacer desde la web. No existe ninguna página que convierta a alguien en super-admin.
- Cómo crear el primer super-admin en el entorno publicado se define antes de desplegar (lo ve el Líder; nadie usa credenciales de producción).

### HU-INV-16 — Auditoría (Debe)
- **CA-16.1** Queda un registro por cada: invitar (desde pedido o directo), reenviar, cancelar (con motivo), descartar (con motivo), pedido que pasa a Invitado y creación del primer super-admin. Cada uno con quién, qué, cuándo, email afectado y estado anterior y nuevo.
- **CA-16.2** La aceptación de una invitación queda registrada con fecha y cuenta resultante.
- **CA-16.3** Un intento de acción de super-admin por quien no lo es se rechaza y se registra (HU-ADM-08).
- **CA-16.4** Los registros no se pueden editar ni borrar (D-16, D-20). No contienen links, tokens ni contraseñas.
- La pantalla para consultarlos es de la etapa 9.

### Email nuevo: invitación de dueño
El email de invitación de profesional y el de verificación no cambian.

| Parte | Contenido mínimo |
|---|---|
| Asunto | "Te invitaron a BENi" [REF] |
| Saludo | "Hola {nombre}," o "Hola," si no hay nombre |
| Cuerpo (email sin cuenta) | "Te invitamos a usar BENi para los turnos de tu negocio. Tocá el botón para crear tu cuenta." |
| Cuerpo (email con cuenta) [PA-2] | "Te habilitamos para crear tu negocio en BENi. Tocá el botón e ingresá con tu contraseña de siempre." |
| Botón | "Aceptar la invitación" [REF] |
| Pie | "El link vence en 24 horas y se puede usar una sola vez. Si no lo esperabas, ignorá este mensaje." [REF] |

Con versión de texto plano además de HTML y el link visible completo. Sale en menos de 1 minuto desde que el Director toca el botón (criterio de encolado de `docs/specs/v1.md` §3.7). No hay email de "pedido recibido", de descarte, de cancelación ni aviso al Director. [REF]

## 5. Requisitos no funcionales

### 5.1 Seguridad (para auditar)
| ID | Requisito | Se verifica con |
|---|---|---|
| RNF-INV-01 | El cierre del registro se aplica en el servidor, en todas las vías que puedan crear una cuenta. | CA-01.1 a 01.3; revisión de endpoints de autenticación |
| RNF-INV-02 | Permiso de dueño controlado en el servidor en cada alta de negocio. | CA-01.6 |
| RNF-INV-03 | Links aleatorios, no adivinables, guardados de forma que no se puedan leer desde la base; un solo uso; 24 h; reenviar y cancelar invalidan al instante. | HU-INV-07, 09, 11 |
| RNF-INV-04 | Los links no aparecen en registros, auditoría ni se envían a terceros (referrer). | Revisión de logs y cabeceras |
| RNF-INV-05 | Panel y acciones de super-admin: rol y 2FA comprobados en el servidor en cada operación. | CA-03.4, 03.5 |
| RNF-INV-06 | Límites: pedido público (30/h global, más un límite por origen que fije Seguridad), abrir y aceptar invitación, código 2FA, reenvío. | CA-02.7, 02.8, 03.3, 07.3 |
| RNF-INV-07 | El formulario público y la recuperación de contraseña no revelan si un email tiene cuenta, pedido o invitación. | CA-02.2, 14.4 |
| RNF-INV-08 | Los datos escritos por el público se muestran escapados en el panel y en emails; se rechazan caracteres de control (D-43). El nombre del interesado no puede alterar el email (por ejemplo, agregar links con formato). | Pruebas con etiquetas y saltos de línea |
| RNF-INV-09 | Protección contra peticiones falsificadas en aceptar invitación y en acciones de super-admin (RNF-SEG-08, D-40). | Petición desde otro origen |
| RNF-INV-10 | Datos personales de pedidos e invitaciones visibles solo para el super-admin. | Matriz de la sección 3 |

### 5.2 Rendimiento
- Enviar un pedido, aceptar una invitación y cargar "Pedidos de acceso" con 500 pedidos: respuesta en 2 segundos o menos (propuesta). Línea base: a medir por el Líder.

### 5.3 Accesibilidad y diseño
- WCAG 2.2 AA en formulario público, pantallas de invitación y panel: operable por teclado, foco visible, etiquetas, errores asociados al campo y anunciados, estados con texto y no solo color.
- Usable a 360 px sin scroll horizontal; botones de 44 x 44 px como mínimo; campos de 16 px en formulario público y pantallas de invitación.
- Estilo de `docs/DESIGN.md`, sin color de marca de ningún negocio.
- Los textos de esta spec son propuestas visibles: el Director los puede cambiar.

## 6. Casos límite y errores

### 6.1 Casos
| # | Situación | Resultado |
|---|---|---|
| CL-I01 | Email distinto al invitado | CA-09.3, 09.6, 10.4, 13.2 |
| CL-I02 | Link reutilizado | HU-INV-11 |
| CL-I03 | Invitar un email con cuenta | Dueño: CA-06.4. No dueño: CA-06.5 y HU-INV-10 |
| CL-I04 | Invitar dos veces | CA-06.3, 06.8 |
| CL-I05 | Pedido repetido | CA-02.3, 02.4 |
| CL-I06 | Pedidos en masa | CA-02.6 a 02.8, RNF-INV-06 |
| CL-I07 | Más de un negocio después | CA-12.4, 12.5 |
| CL-I08 | Mayúsculas o espacios en el email | Siempre se comparan sin ellos: pedido, invitación, ingreso y aceptación. `Juan@X.com` y `juan@x.com` son el mismo |
| CL-I09 | Reenviar | CA-07.2: solo vale el último link |
| CL-I10 | Email mal escrito por el Director | Cancelar e invitar al correcto |
| CL-I11 | El email no llega (spam, rebote) | El Director reenvía (HU-INV-07) |
| CL-I12 | Sin conexión o error al activar | Mensaje "No pudimos completar la acción. Probá de nuevo."; no queda una cuenta a medias: o se creó completa (puede ingresar) o la invitación sigue vigente |
| CL-I13 | Email invitado a la vez como profesional y como dueño | Son independientes; la segunda que acepte usa la cuenta ya creada |
| CL-I14 | El dueño deja de ser el responsable del negocio | Fuera de alcance |

### 6.2 Riesgos conocidos
- **Emails reales:** hoy en local los emails quedan en una bandeja de salida y no se envían (D-27). Hasta conectar un proveedor y publicar la app, el amigo del Director no recibe nada.
- **Tope global de 30/h:** un atacante puede agotarlo e impedir pedidos legítimos durante una hora. El Director igual puede invitar directo.
- **Sin aviso al Director:** un pedido puede quedar días sin verse.
- **Pruebas existentes:** las que crean cuentas por el registro abierto (incluidas E2E) y el seed (`scripts/seed.ts`) van a necesitar ajuste.

## 7. Referencias

CUITTRAK (proyecto del Director, usado solo como referencia de comportamiento): pedido público sin crear cuenta, panel de pedidos con invitar y descartar, invitación directa, reenvío y cancelación, clic intermedio "Continuar", pantalla única de link vencido y 24 h de vigencia.

Diferencias a propósito:
- En CUITTRAK la cuenta se crea al invitar; en BENi la crea el invitado al aceptar (aclaración 3 del Director).
- CUITTRAK consume el link al tocar "Continuar" y tuvo un caso real de invitaciones trabadas sin terminar el alta (su `docs/specs/hotfix-reinvitar.md`); por eso BENi propone consumirlo al activar la cuenta [PA-6].

## 8. Preguntas abiertas para el Director

| # | Pregunta | Propuesta |
|---|---|---|
| PA-1 | Un profesional que ya tiene cuenta usa "Solicitar acceso" para su propio negocio: ¿te llega el pedido? (CUITTRAK no guarda pedidos de emails con cuenta.) | Sí, si todavía no es dueño de ningún negocio; la pantalla responde igual en todos los casos. |
| PA-2 | ¿Cómo acepta alguien que ya tiene cuenta? (CUITTRAK no permite invitarlo, y acá dejaría sin camino al profesional que quiere su negocio.) | Ingresa con su contraseña y toca "Aceptar invitación". No crea otra cuenta. |
| PA-3 | Si invitás directo a un email con un pedido Nuevo, ¿el pedido se marca solo como Invitado? | Sí. |
| PA-4 | ¿El nombre del negocio y el rubro del pedido aparecen ya cargados en el alta? | Sí, y se pueden cambiar. |
| PA-5 | Si perdés el celular del 2FA, ¿cómo volvés a entrar? (En CUITTRAK lo resetea otro admin; acá hay uno solo.) | Códigos de respaldo que guardás al configurarlo. |
| PA-6 | ¿El link se gasta al tocar "Continuar" o recién al terminar de crear la cuenta? | Al terminar: si tu amigo se distrae, vuelve a abrir el mismo link. Un antivirus tampoco lo gasta. |
| PA-7 | ¿Alcanza con el aviso de privacidad breve del formulario, y cuánto se guardan los pedidos descartados? | Aviso breve; borrar los descartados a los 12 meses (como los datos de bajas, decisión 15). Consultar con asesoría legal. |
| PA-8 | El profesional que crea su cuenta desde la invitación hoy además verifica su email. ¿Se lo sacamos, como al dueño? | Dejarlo como está en esta entrega. |
| PA-9 | Las cuentas creadas antes del cambio que todavía no tienen negocio, ¿pueden crearlo sin invitación? | Sí: hoy no hay app publicada, son cuentas de prueba. |

Las marcas **[REF]** del documento también esperan tu confirmación: pedido repetido y reingreso, campo trampa y tope de 30 por hora, sin emails automáticos, motivo obligatorio al descartar y cancelar, una sola invitación por email, 3 reenvíos por hora, pantalla única de link vencido y textos del email.
