# Probar BENi en tu PC

Esta guía es para el Director. Todo corre en tu computadora, con datos inventados. No se publica nada en internet, no se crean cuentas en ningún servicio y no sale ningún email de verdad: los emails quedan guardados en una carpeta.

Si en algún paso aparece un error, podés pedirle al agente: "seguí docs/PROBAR-EN-TU-PC.md y levantá BENi".

## Antes de empezar (una sola vez)

1. Abrí **Docker Desktop** y esperá a que diga que está corriendo.
2. Abrí una terminal (PowerShell) en la carpeta `C:\Users\facundo\Desktop\tiendas web\BENi`.
3. Fijate de estar en la rama correcta. Este comando tiene que mostrar `integracion/v1`:
   ```
   git branch --show-current
   ```

## Levantar la app

Escribí estos comandos de a uno y esperá a que termine cada uno:

```
npm ci
npm run db:up
npm run db:migrate
npm run db:seed
npm run dev
```

`npm run db:migrate` puede mostrar mensajes `NOTICE`: son avisos normales, no errores.

Cuando aparezca `Ready`, abrí en el navegador: **http://127.0.0.1:3100**

> La configuración local (`.env` y `.env.local`) ya está preparada en esta PC. Si la app no arranca o dice que falta algo, avisale al Líder: no hace falta que la toques vos.

## Qué probar

### Como cliente que reserva (sin cuenta)
- http://127.0.0.1:3100/demo-barberia (azul)
- http://127.0.0.1:3100/demo-unas (magenta)
- http://127.0.0.1:3100/demo-pestanas (amarillo: el color difícil)

Elegí un servicio, un día y una hora, completá tus datos (podés usar un teléfono inventado, por ejemplo `11 5555-1234`, y un email `@example.com`) y confirmá. Para verla como en un celular, apretá F12 y tocá el ícono de celular (el servidor solo escucha en esta PC, así que desde un celular real no se puede abrir).

Una dirección que no existe, por ejemplo http://127.0.0.1:3100/no-existe, muestra "No encontramos este negocio".

### Tu usuario de administración (una sola vez)
Las cuentas ahora son solo por invitación. Primero creá la tuya, en la terminal:
```
npm run admin:crear
```
Te pide email, nombre y la contraseña dos veces (no se ve al escribirla; no la mandes por el chat). La primera vez que ingreses vas a configurar la verificación en dos pasos con una app de autenticación del celular; guardá los códigos de respaldo.

### Como dueño de un negocio
1. Desde tu panel de administración, invitá un email inventado, por ejemplo `yo@example.com`.
2. El email de invitación no se manda de verdad: queda en la carpeta `C:\Users\facundo\Desktop\tiendas web\BENi\.data\outbox`. Abrí el archivo más nuevo con el Bloc de notas, buscá la línea que empieza con `"text"` y copiá el link desde `http://127.0.0.1:3100/` hasta antes de las comillas. Pegalo en el navegador. (No uses el link de la línea `"html"`: trae `&amp;` y no funciona.)
3. Ingresá y da de alta tu negocio. Después probá cargar servicios, el horario, bloqueos, el equipo y el color de tu página (en "Mi página y color").
4. Abrí tu página pública en `http://127.0.0.1:3100/<la-direccion-que-elegiste>` y hacé una reserva.

La agenda del panel todavía dice "Próximamente": es de la etapa 8.

## Apagar

1. En la terminal donde corre la app, apretá `Ctrl + C`.
2. Después escribí:
   ```
   npm run db:down
   ```
   Los datos quedan guardados para la próxima vez.

## Qué todavía no está
- Cancelar o reprogramar un turno desde un link (etapa 7).
- Recordatorios por email (etapa 7).
- La agenda del dueño (etapa 8).
- El resto del panel de super-admin: negocios, extensiones y auditoría (etapa 9).
- Todo lo relacionado con pagos (postergado por decisión tuya).
