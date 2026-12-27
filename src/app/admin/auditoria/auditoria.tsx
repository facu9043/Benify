"use client";

import { ArrowRight, FilterX, ScrollText } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AuditItemDto, AuditListDto, AuditType } from "@/contracts/admin";
import { auditTypes } from "@/contracts/admin";
import { Aviso, Campo, Cargando, Estado, Icono } from "@/ui/components";
import { useAdminGet, Fecha } from "../_componentes/admin-ui";
import { ErrorConReintento, Instantanea, Paginado, quien, textoAccion } from "../_componentes/suscripcion";

const TIPOS: { type: AuditType; label: string }[] = [
  { type: "todos", label: "Todos" },
  { type: "negocios", label: "Negocios" },
  { type: "invitaciones", label: "Invitaciones y pedidos" },
  { type: "denegados", label: "Intentos denegados" },
  { type: "super_admin", label: "Super-admin" },
];

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DIA = /^\d{4}-\d{2}-\d{2}$/;
const REVISA_FECHAS = "Revisá las fechas.";
const DATOS_BORRADOS = "Datos borrados por antigüedad";

interface ParamsAuditoria {
  negocio: string;
  tipo: AuditType;
  desde: string;
  hasta: string;
  pagina: number;
}

function leerParams(search: URLSearchParams): ParamsAuditoria {
  const negocio = search.get("negocio") ?? "";
  const tipo = search.get("tipo");
  const desde = search.get("desde") ?? "";
  const hasta = search.get("hasta") ?? "";
  const pagina = Number(search.get("pagina"));
  return {
    negocio: UUID.test(negocio) ? negocio.toLowerCase() : "",
    tipo: auditTypes.includes(tipo as AuditType) ? (tipo as AuditType) : "todos",
    desde: DIA.test(desde) ? desde : "",
    hasta: DIA.test(hasta) ? hasta : "",
    pagina: Number.isInteger(pagina) && pagina >= 1 && pagina < 1e9 ? pagina : 1,
  };
}

function urlAuditoria(p: ParamsAuditoria): string {
  const search = new URLSearchParams();
  if (p.negocio) search.set("negocio", p.negocio);
  if (p.tipo !== "todos") search.set("tipo", p.tipo);
  if (p.desde) search.set("desde", p.desde);
  if (p.hasta) search.set("hasta", p.hasta);
  if (p.pagina > 1) search.set("pagina", String(p.pagina));
  const texto = search.toString();
  return texto ? `/admin/auditoria?${texto}` : "/admin/auditoria";
}

const cantidadMovimientos = (n: number) => (n === 1 ? "1 movimiento" : `${n} movimientos`);

/** HU-ADM-08: lo más nuevo primero, de a 50, con filtros combinables que viven en la URL. */
export function Auditoria() {
  const router = useRouter();
  const search = useSearchParams();
  const params = leerParams(new URLSearchParams(search.toString()));
  const fechasMal = params.desde !== "" && params.hasta !== "" && params.desde > params.hasta;
  const apiQuery = new URLSearchParams({ type: params.tipo, page: String(params.pagina) });
  if (params.negocio) apiQuery.set("businessId", params.negocio);
  if (params.desde) apiQuery.set("from", params.desde);
  if (params.hasta) apiQuery.set("to", params.hasta);
  const apiPath = `/api/v1/admin/audit?${apiQuery.toString()}`;
  const { load, reload } = useAdminGet<AuditListDto>(fechasMal ? "/api/v1/admin/audit?type=todos" : apiPath);
  const actual = !fechasMal && load.status !== "loading" && load.path === apiPath ? load : null;
  const [negocios, setNegocios] = useState<{ id: string; name: string }[]>([]);
  const filtrado = params.negocio !== "" || params.tipo !== "todos" || params.desde !== "" || params.hasta !== "";

  useEffect(() => {
    // La lista del filtro "Negocio" se conserva aunque falle una carga.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (load.status === "ready") setNegocios(load.data.businesses);
  }, [load]);

  useEffect(() => {
    if (actual?.status === "ready" && actual.data.pages >= 1 && actual.data.page !== params.pagina) {
      router.replace(urlAuditoria({ ...params, pagina: actual.data.page }), { scroll: false });
    }
  });

  const pendiente = useRef<{ desde: string; params: ParamsAuditoria } | null>(null);
  const clave = search.toString();

  function ir(cambio: Partial<ParamsAuditoria>) {
    // Dos cambios seguidos antes de que la URL se actualice se suman, no se pisan.
    const base = pendiente.current?.desde === clave ? pendiente.current.params : params;
    const siguiente = { ...base, pagina: 1, ...cambio };
    pendiente.current = { desde: clave, params: siguiente };
    router.replace(urlAuditoria(siguiente), { scroll: false });
  }

  const opcionesNegocio =
    params.negocio && !negocios.some((n) => n.id === params.negocio) ? [...negocios, { id: params.negocio, name: "Negocio elegido" }] : negocios;

  return (
    <>
      <div className="mb-5">
        <h1 className="text-heading-sm">Auditoría</h1>
        <p className="t-muted mt-1">Lo que se hizo desde la administración y los intentos de entrar sin permiso.</p>
      </div>

      <div className="tarjeta mb-4">
        <div className="filtros-auditoria" role="group" aria-label="Filtros">
          <Campo label="Negocio">
            {(f) => (
              <select {...f} className="control" value={params.negocio} onChange={(e) => ir({ negocio: e.target.value })}>
                <option value="">Todos los negocios</option>
                {opcionesNegocio.map((n) => (
                  <option key={n.id} value={n.id}>
                    {n.name}
                  </option>
                ))}
              </select>
            )}
          </Campo>
          <Campo label="Tipo">
            {(f) => (
              <select {...f} className="control" value={params.tipo} onChange={(e) => ir({ tipo: e.target.value as AuditType })}>
                {TIPOS.map((t) => (
                  <option key={t.type} value={t.type}>
                    {t.label}
                  </option>
                ))}
              </select>
            )}
          </Campo>
          <Campo label="Desde">
            {(f) => <input {...f} className="control" type="date" value={params.desde} onChange={(e) => ir({ desde: e.target.value })} />}
          </Campo>
          <Campo label="Hasta" error={fechasMal ? REVISA_FECHAS : null}>
            {(f) => <input {...f} className="control" type="date" value={params.hasta} onChange={(e) => ir({ hasta: e.target.value })} />}
          </Campo>
        </div>
        {filtrado ? (
          <div className="mt-3">
            <button type="button" className="btn btn--borde" onClick={() => router.replace("/admin/auditoria", { scroll: false })}>
              <Icono icon={FilterX} />
              Borrar filtros
            </button>
          </div>
        ) : null}
      </div>

      {params.tipo === "denegados" ? (
        <div className="mb-4">
          <Aviso tipo="info" role="note">
            Si hay muchos intentos seguidos, no se anotan todos.
          </Aviso>
        </div>
      ) : null}

      <div aria-live="polite" aria-busy={(!fechasMal && actual === null) || undefined}>
        {fechasMal ? null : actual === null ? (
          <Cargando texto="Cargando la auditoría…" />
        ) : actual.status === "error" ? (
          <ErrorConReintento titulo="No pudimos cargar la auditoría." onRetry={() => reload()} />
        ) : actual.data.items.length === 0 ? (
          <div className="tarjeta">
            {filtrado ? (
              <Estado
                icon={FilterX}
                titulo="No hay movimientos con esos filtros."
                acciones={
                  <button type="button" className="btn btn--borde" onClick={() => router.replace("/admin/auditoria", { scroll: false })}>
                    Borrar filtros
                  </button>
                }
              />
            ) : (
              <Estado icon={ScrollText} titulo="Todavía no hay movimientos." />
            )}
          </div>
        ) : (
          <>
            <ul className="tarjeta tarjeta--lista lista-filas" aria-label="Movimientos">
              {actual.data.items.map((item) => (
                <Movimiento key={item.id} item={item} />
              ))}
            </ul>
            <Paginado
              resumen={`${cantidadMovimientos(actual.data.total)} · página ${actual.data.page} de ${Math.max(1, actual.data.pages)}`}
              page={actual.data.page}
              pages={actual.data.pages}
              onPage={(pagina) => {
                router.replace(urlAuditoria({ ...params, pagina }), { scroll: false });
                window.scrollTo({ top: 0 });
              }}
            />
          </>
        )}
      </div>
    </>
  );
}

function Movimiento({ item }: { item: AuditItemDto }) {
  const sobre = item.business?.name ?? item.target;
  // En un intento denegado el servidor ya resume método y ruta en `target`: no se repite.
  const cambio = (item.before || item.after) && !(item.target && item.after?.path && !item.before);
  return (
    <li className="movimiento">
      <p className="text-small t-muted">
        <Fecha iso={item.at} />
      </p>
      <div className="min-w-0">
        <p className="movimiento__que">{textoAccion(item.action)}</p>
        <p className="text-small [overflow-wrap:anywhere]">{quien(item.actor)}</p>
        {sobre ? <p className="text-small t-muted [overflow-wrap:anywhere]">Sobre: {sobre}</p> : null}
        {item.redacted ? <p className="text-small t-muted">{DATOS_BORRADOS}</p> : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        {cambio ? (
          <p className="cambio">
            {item.before ? (
              <>
                <Instantanea valor={item.before} />
                <Icono icon={ArrowRight} />
                <span className="sr-only">pasó a</span>
              </>
            ) : null}
            <Instantanea valor={item.after} />
          </p>
        ) : null}
        {item.reason ? <p className="movimiento__motivo text-small">Motivo: {item.reason}</p> : null}
      </div>
    </li>
  );
}
