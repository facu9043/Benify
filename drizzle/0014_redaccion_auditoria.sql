-- DIR-14 / D-78: excepción mínima a D-16 y D-20. Al borrar por antigüedad un pedido de acceso
-- descartado se quitan de su auditoría los datos de la persona. beni_app sigue sin UPDATE, DELETE ni
-- TRUNCATE: lo único que puede hacerlo es redact_access_request_audit(), y el trigger solo deja pasar
-- exactamente ese cambio.

-- Qué queda de un before/after redactado: las claves, "status", y la marca. Todo lo demás en null
-- (lista blanca: un campo nuevo se borra sin tener que acordarse de sumarlo acá).
CREATE FUNCTION public.admin_audit_log_redacted(snapshot jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, pg_temp AS $$
  SELECT CASE
    WHEN snapshot IS NULL THEN NULL
    ELSE COALESCE(
      (SELECT jsonb_object_agg(f.key, CASE WHEN f.key = 'status' THEN f.value ELSE 'null'::jsonb END)
         FROM jsonb_each(CASE WHEN jsonb_typeof(snapshot) = 'object' THEN snapshot ELSE '{}'::jsonb END) AS f),
      '{}'::jsonb
    ) || '{"redacted": true}'::jsonb
  END
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.admin_audit_log_reject_change() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  -- El IF va anidado: en TRUNCATE no hay OLD ni NEW.
  IF TG_OP = 'UPDATE' AND current_setting('beni.audit_redaction', true) = 'on' THEN
    IF OLD.target_table = 'access_request'
      AND (to_jsonb(NEW) - 'before' - 'after') = (to_jsonb(OLD) - 'before' - 'after')
      AND NEW.before IS NOT DISTINCT FROM public.admin_audit_log_redacted(OLD.before)
      AND NEW.after IS NOT DISTINCT FROM public.admin_audit_log_redacted(OLD.after)
      AND (NEW.before ->> 'redacted' = 'true' OR NEW.after ->> 'redacted' = 'true')
    THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'admin_audit_log es de solo insercion (% rechazado)', TG_OP
    USING ERRCODE = 'restrict_violation';
END;
$$;
--> statement-breakpoint
-- Devuelve cuántos registros redactó. Si el pedido todavía existe no toca nada (0): solo se redacta lo
-- que ya se borró, y el mantenimiento la llama después del DELETE, en la misma transacción.
CREATE FUNCTION public.redact_access_request_audit(request_id uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public, pg_temp AS $$
DECLARE
  redacted integer;
BEGIN
  IF EXISTS (SELECT 1 FROM public.access_request r WHERE r.id = request_id) THEN
    RETURN 0;
  END IF;
  PERFORM set_config('beni.audit_redaction', 'on', true);
  UPDATE public.admin_audit_log a
     SET before = public.admin_audit_log_redacted(a.before),
         after = public.admin_audit_log_redacted(a.after)
   WHERE a.target_table = 'access_request'
     AND a.target_id = request_id::text
     AND (a.before IS NOT NULL OR a.after IS NOT NULL);
  GET DIAGNOSTICS redacted = ROW_COUNT;
  PERFORM set_config('beni.audit_redaction', 'off', true);
  RETURN redacted;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.redact_access_request_audit(uuid) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.redact_access_request_audit(uuid) TO beni_app;
