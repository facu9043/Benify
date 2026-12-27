# Probar BENi en tu PC

Esta guía es para el Director. Todo corre en tu computadora, con datos inventados. No se publica nada en internet, no se crean cuentas en ningún servicio y no sale ningún email de verdad: los emails quedan guardados en una carpeta.

Si algún paso da error, podés pedirle al agente: "seguí docs/PROBAR-EN-TU-PC.md y levantá BENi".

## Antes de empezar (una sola vez)

1. Abrí **Docker Desktop** y esperá a que diga que está corriendo.
2. Abrí una terminal (PowerShell) en la carpeta `C:\Users\facundo\Desktop\tiendas web\BENi`.
3. Revisá que estés en la rama correcta. Este comando tiene que mostrar `etapa-8/agenda`. Si muestra otra, pedile al Líder que la prepare:
   ```
   git branch --show-current
   ```

## Levantar la app

Escribí estos comandos de a uno y esperá a que termine cada uno antes de pasar al siguiente:

```
npm ci
npm run db:up
npm run db:migrate
npm run db:seed
npm run dev
```

`npm run db:migrate` puede mostrar mensajes `NOTICE`. Son avisos normales, no errores.

Cuando aparezca `Ready`, abrí esta dirección en el navegador: **http://127.0.0.1:3100**

> La configuración local (`.env` y `.env.local`) ya está preparada en esta PC. Si la app no arranca o dice que falta algo, avisale al Líder. No hace falta que la toques vos.

Para recibir los recordatorios y los reintentos de emails, abrí **otra** terminal en la misma carpeta y dejá corriendo:
```
npm run cron:local
```

## Tu usuario de administración (una sola vez)

Ahora las cuentas de dueño se crean solo por invitación, y las invitaciones las mandás vos desde tu panel. Primero creá tu usuario. Con la app corriendo, abrí otra terminal en la misma carpeta y escribí:
```
npm run admin:crear
```
Te pide email, nombre y la contraseña dos veces. Usá un email que todavía no tenga cuenta en tu BENi local. Mientras la escribís no se ve nada en pantalla. No la mandes por el chat ni la guardes en un archivo.

**Apenas termine, ingresá en http://127.0.0.1:3100/ingresar.** El primer ingreso te pide configurar la verificación en dos pasos con una app de autenticación del celular, por ejemplo Google Authenticator. Escribís a mano la clave que te muestra la pantalla; desde el celular también podés tocar "Abrir en la app". Guardá los códigos de respaldo: si perdés el celular, son la única forma de volver a entrar.

## Qué probar

### Como cliente que reserva (sin cuenta)
Abrí estos negocios de demo:
- http://127.0.0.1:3100/demo-barberia (azul)
- http://127.0.0.1:3100/demo-unas (magenta)
- http://127.0.0.1:3100/demo-pestanas (amarillo: el color difícil)

1. Elegí un servicio, un día y una hora.
2. Completá tus datos. Podés inventar un teléfono, por ejemplo `11 5555-1234`, y un email que termine en `@example.com`.
3. Confirmá. En la confirmación aparece el link para ver, cancelar o reprogramar el turno. Probalo.

Para ver la página como en un celular, apretá F12 y tocá el ícono de celular. Desde un celular real no se puede abrir, porque el servidor solo escucha en esta PC.

Si abrís una dirección que no existe, por ejemplo http://127.0.0.1:3100/no-existe, aparece "No encontramos este negocio".

### Como un amigo que pide acceso
1. Cerrá sesión, o usá una ventana de incógnito, y entrá a http://127.0.0.1:3100/registro. Ahí aparece "Solicitar acceso".
2. Completá el formulario con un email inventado, por ejemplo `amigo@example.com`.
3. Volvé a tu cuenta de administración. El pedido aparece en "Pedidos de acceso". Tocá **Invitar**.

También podés invitar directo desde "Invitaciones" → "Invitar por email".

### Como el amigo que acepta la invitación
1. El email de invitación no sale de verdad: queda guardado en la PC. Para ver el link, abrí una terminal en la carpeta del proyecto y escribí (con el email que invitaste):
   ```
   npm run ultimo-link -- amigo@example.com
   ```
2. Copiá la línea que empieza con `http://`.
3. Pegala en una ventana de incógnito del navegador.

El mismo comando sirve para cualquier email de la app (confirmación de turno, recordatorio, etc.): `npm run ultimo-link` muestra los links del último email guardado.
4. Tocá **Continuar**, elegí nombre y contraseña, y vas a llegar al alta del negocio.
5. Cargá servicios, horarios, bloqueos, el equipo y el color de tu página (en "Mi página y color").
6. Abrí tu página pública en `http://127.0.0.1:3100/<la-direccion-que-elegiste>` y hacé una reserva.

### La agenda del negocio (etapa 8)
Con tu cuenta de dueño (la del amigo que aceptó la invitación), entrá a **Agenda** en el panel:
1. Mirá el día y la semana; con el celular (F12 → ícono de celular) los días se deslizan.
2. Tocá **Nuevo turno** para cargar el de alguien que llamó por teléfono: buscás o creás el cliente, elegís servicio, profesional y hora.
3. Tocá un turno para ver el detalle: cancelarlo (con motivo), moverlo a otro horario o marcar **Vino** / **No vino** cuando ya empezó.
4. En **Clientes** buscá por nombre o teléfono, abrí una ficha, escribí una nota, cancelá sus turnos futuros o borrá sus datos (pide confirmar con una casilla y no se puede deshacer).
5. Si un email no salió, el turno lo marca como "Email no enviado" y en el detalle podés **Reenviar**.

Si invitás a un profesional (en **Equipo**), primero crea su cuenta y confirma su email; al ingresar ve solo su agenda. El link de su invitación lo ves con `npm run ultimo-link -- email-del-profesional@example.com`.

## Apagar

1. En cada terminal donde corre algo (la app y `cron:local`), apretá `Ctrl + C`.
2. Después escribí:
   ```
   npm run db:down
   ```
   Los datos quedan guardados para la próxima vez.

## Qué todavía no está
- El resto del panel de super-admin: negocios, extensiones y auditoría (etapa 9).
- Emails de verdad: se conectan antes de publicar.
- Todo lo relacionado con pagos, que quedó postergado por decisión tuya.
