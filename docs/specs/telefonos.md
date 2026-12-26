# BENi — Criterios de teléfonos (CA-TEL)

Fuente: Product Owner, consulta del Líder del 2026-12-26 (QA OBS-4 y OBS-9). Implementado según D-38 y D-39.

- CA-TEL-01: `+54 9 11 5555 0000` → `+5491155550000` (celular).
- CA-TEL-02: `+54 11 4555-1234` → `+541145551234` (fijo, sin agregar 9).
- CA-TEL-03: nacional con 15: `011 15 5555-0000` → `+5491155550000`; `0351 15 555-0000` → `+5493515550000`; `02944 15 55-0000` → `+5492944550000`.
- CA-TEL-04: nacional sin 15: `11 5555-0000` u `011 5555-0000` → `+5491155550000` (se asume celular).
- CA-TEL-05: `5555-0000`, `15 5555-0000`, `123`, `abc` → error que pide el código de área; no se guarda nada.
- CA-TEL-06: `+54 9 (11) 5555-0000`, `54 9 11 5555 0000`, `0054 9 11 5555 0000` → `+5491155550000`.
- CA-TEL-07: el mismo número con y sin 9 en el mismo negocio es la misma ficha de cliente; en otro negocio, ficha aparte.
- CA-TEL-08: si la ficha existe como `+549…` y el cliente escribe el número con `+54` sin 9, la ficha conserva `+549…`.
- CA-TEL-09: un fijo en el campo WhatsApp del negocio se rechaza con "WhatsApp necesita un número de celular. Escribilo así: 11 5555-0000 o +54 9 11 5555 0000" y el valor anterior queda igual.
- CA-TEL-10: un cliente con fijo puede reservar; no se le muestra botón de WhatsApp para ese número (etapa 6 y panel).
- CA-TEL-11: la validación de CA-TEL-09 también rige para envíos hechos a mano.
- CA-TEL-12 (DIR-03, solo Argentina): un número que empieza con `+` y no es `+54`, o con `00` y no es `0054` (p. ej. `+1 212 555 0000`, `+34 600 000 000`, `0034 600000000`, `+598 99 123 456`), se rechaza con `422` y el mensaje de campo "Por ahora solo aceptamos teléfonos de Argentina.", en el teléfono del cliente al reservar, el teléfono del negocio y el WhatsApp. No se guarda nada.

Riesgos aceptados: un fijo escrito sin +54 (`011 4555-1234`) se toma como celular; un celular escrito con +54 y sin 9 queda como fijo. Los teléfonos extranjeros no se aceptan (DIR-03, cierra la pregunta abierta).
