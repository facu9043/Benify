-- D-39: identidad del cliente por área + número. La columna es generada: agregarla completa las
-- filas existentes. Si hay fichas repetidas (mismo número con y sin 9) se corta acá, sin borrar nada.
ALTER TABLE "client" ADD COLUMN "phone_key" text GENERATED ALWAYS AS (CASE WHEN phone_e164 ~ '^\+549?[0-9]{10}$' THEN right(phone_e164, 10) ELSE phone_e164 END) STORED NOT NULL;--> statement-breakpoint
DO $$
DECLARE
  repetidos text;
BEGIN
  -- Solo ids: el teléfono es un dato personal y no va a los logs.
  SELECT string_agg(format('negocio %s: clientes %s', business_id, ids), '; ') INTO repetidos
  FROM (
    SELECT business_id, string_agg(id::text, ', ' ORDER BY created_at) AS ids
    FROM client
    GROUP BY business_id, phone_key
    HAVING count(*) > 1
  ) AS grupos;
  IF repetidos IS NOT NULL THEN
    RAISE EXCEPTION 'Hay clientes repetidos por teléfono (con y sin 9). Unificalos a mano y volvé a migrar. No se borró nada. %', repetidos;
  END IF;
END
$$;--> statement-breakpoint
ALTER TABLE "client" ADD CONSTRAINT "client_business_phone_key_uk" UNIQUE("business_id","phone_key");
