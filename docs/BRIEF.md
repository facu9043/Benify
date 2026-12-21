# BENi — Brief del Director

Fecha: 2026-12-21. Nombre provisorio: **BENi**.

## Qué es
SaaS de agendas de turnos online para negocios chicos de servicios
(barberías, uñas, pestañas y cejas, estética, peluquerías). Primeros clientes:
negocios de amigos del Director.

## Decisiones del Director
1. **Un solo sistema multi-negocio.** Cada negocio tiene su página pública propia
   con un slug: `dominio.com/barberia-pulgar`.
2. **Modelo de negocio:** SaaS con suscripción mensual. Los primeros meses
   pueden ser gratis para los amigos. El cobro automático de suscripciones NO es
   necesario en la primera versión, pero el modelo de datos tiene que contemplar
   plan, estado de suscripción y vencimiento (fecha de fin de prueba gratis).
3. **Seña con Mercado Pago: NO en la primera versión.** Se agrega después; dejar
   el diseño preparado (estado de pago en la reserva), sin integrarlo.
4. **Diseño:** usar `docs/DESIGN.md` como referencia de estilo (monocromático,
   Geist, tarjetas de radio 24px, botones tipo píldora). **Cada negocio elige su
   color de marca** (y su logo/foto) y su página pública lo usa como color de
   acento en lugar del negro. Validar contraste (WCAG AA) del color elegido.
   Mobile-first: la mayoría de los clientes reserva desde el celular.

## Referencia de producto (solo funciones públicas)
Se tomó como referencia lo que Ágora (agora.red) publica en su web sobre sus
funciones. **Sus términos prohíben ingeniería inversa y herramientas de
automatización sobre su sitio: no analizar su código, su API ni su app.**
No copiar su nombre, textos, marca ni diseño. Código, textos y diseño propios.

Funciones que el mercado espera (de la web pública de Ágora):
- Página del negocio con link para bio de Instagram / WhatsApp: servicios,
  precios, horarios libres.
- Reserva 24 hs por el cliente final sin instalar app ni (idealmente) crear cuenta.
- Agenda por profesional (negocios con equipo).
- Recordatorios automáticos por email (WhatsApp es un adicional pago, para después).
- Reprogramar / cancelar desde un link en el recordatorio.
- Registro de clientes con historial.
- Más adelante: seña con Mercado Pago, cupones, talleres/eventos con cupo,
  packs, Google Calendar, caja y gastos, programa de puntos.

## Primera versión propuesta (a confirmar en las specs)
- Registro del dueño y alta del negocio (slug, nombre, rubro, color, logo).
- Servicios (nombre, duración, precio, descripción).
- Profesionales y sus horarios de atención, bloqueos/días libres.
- Página pública de reservas con horarios disponibles en tiempo real.
- Reserva del cliente (nombre, teléfono, email) con confirmación por email.
- Recordatorio por email antes del turno, con link para cancelar/reprogramar.
- Panel del dueño: agenda del día/semana, turnos, clientes.
- Super-admin (el Director): ver negocios, plan y estado de prueba.

## Reglas de trabajo pedidas por el Director
- Trabajar con el equipo de agentes según `~/.claude/CLAUDE.md`.
- Las decisiones de producto y diseño visibles son del Director: preguntarle.
