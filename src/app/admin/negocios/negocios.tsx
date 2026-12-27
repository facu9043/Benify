"use client";

import { Search, SearchX, Store } from "lucide-react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import type { AdminBusinessItemDto, AdminBusinessListDto, BusinessSort, BusinessStateFilter } from "@/contracts/admin";
import { businessSorts, businessStateFilters } from "@/contracts/admin";
import { Cargando, Estado, Icono } from "@/ui/components";
import { daysLeftText, displayDay } from "@/domain/subscription-state";
import { CATEGORY_LABELS } from "@/ui/labels";
import { useAdminGet } from "../_componentes/admin-ui";
import { diaDe, ErrorConReintento, esVencida, EstadoSuscripcion, NO_BLOQUEA, Paginado, venceTexto } from "../_componentes/suscripcion";

const FILTROS: { state: BusinessStateFilter; label: string }[] = [
  { state: "todos", label: "Todos" },
  { state: "prueba", label: "En prueba" },
  { state: "activa", label: "Activas" },
  { state: "vencida", label: "Vencidas" },
  { state: "suspendida", label: "Suspendidas" },
];

const ORDENES: { sort: BusinessSort; label: string }[] = [
  { sort: "vence", label: "Vence antes" },
  { sort: "nuevos", label: "Más nuevos" },
  { sort: "nombre", label: "Nombre (A a Z)" },
];

/** Última búsqueda del listado: "Volver" desde el detalle vuelve a ella (01.6). */
export const LISTADO_GUARDADO = "beni-admin-negocios";

interface ParamsListado {
  q: string;
  estado: BusinessStateFilter;
  orden: BusinessSort;
  pagina: number;
}

function leerParams(search: URLSearchParams): ParamsListado {
  const estado = search.get("estado");
  const orden = search.get("orden");
  const pagina = Number(search.get("pagina"));
  return {
    q: (search.get("q") ?? "").slice(0, 100),
    estado: businessStateFilters.includes(estado as BusinessStateFilter) ? (estado as BusinessStateFilter) : "todos",
    orden: businessSorts.includes(orden as BusinessSort) ? (orden as BusinessSort) : "vence",
    pagina: Number.isInteger(pagina) && pagina >= 1 && pagina < 1e9 ? pagina : 1,
  };
}

function urlListado(p: ParamsListado): string {
  const search = new URLSearchParams();
  if (p.q) search.set("q", p.q);
  if (p.estado !== "todos") search.set("estado", p.estado);
  if (p.orden !== "vence") search.set("orden", p.orden);
  if (p.pagina > 1) search.set("pagina", String(p.pagina));
  const texto = search.toString();
  return texto ? `/admin/negocios?${texto}` : "/admin/negocios";
}

const cantidadNegocios = (n: number) => (n === 1 ? "1 negocio" : `${n} negocios`);
const turnos30 = (n: number) => (n === 1 ? "1 turno en 30 días" : `${n} turnos en 30 días`);

/** HU-ADM-01: listado con búsqueda, filtros con cantidad, orden y páginas de 25. Todo vive en la URL. */
export function Negocios() {
  const router = useRouter();
  const search = useSearchParams();
  const params = leerParams(new URLSearchParams(search.toString()));
  const apiQuery = new URLSearchParams({ q: params.q, state: params.estado, sort: params.orden, page: String(params.pagina) });
  if (!params.q) apiQuery.delete("q");
  const apiPath = `/api/v1/admin/businesses?${apiQuery.toString()}`;
  const { load, reload } = useAdminGet<AdminBusinessListDto>(apiPath);
  const [texto, setTexto] = useState(params.q);
  const actual = load.status !== "loading" && load.path === apiPath ? load : null;
  const datos = load.status === "ready" ? load.data : null;

  useEffect(() => {
    sessionStorage.setItem(LISTADO_GUARDADO, urlListado(params));
  });

  useEffect(() => {
    // La búsqueda escrita sigue a la URL (volver atrás, "Borrar búsqueda").
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setTexto(params.q);
  }, [params.q]);

  const pendiente = useRef<{ desde: string; params: ParamsListado } | null>(null);
  const clave = search.toString();

  function ir(cambio: Partial<ParamsListado>) {
    // Dos cambios seguidos antes de que la URL se actualice se suman, no se pisan.
    const base = pendiente.current?.desde === clave ? pendiente.current.params : params;
    const siguiente = { ...base, pagina: 1, ...cambio };
    pendiente.current = { desde: clave, params: siguiente };
    router.replace(urlListado(siguiente), { scroll: false });
  }

  useEffect(() => {
    // E9-11: si la página pedida ya no existe, el servidor devuelve la última; la URL la acompaña.
    if (actual?.status === "ready" && actual.data.pages >= 1 && actual.data.page !== params.pagina) {
      router.replace(urlListado({ ...params, pagina: actual.data.page }), { scroll: false });
    }
  });

  function buscar(event: FormEvent) {
    event.preventDefault();
    ir({ q: texto.trim() });
  }

  const vacio = (() => {
    if (actual?.status !== "ready" || actual.data.items.length > 0) return null;
    const d = actual.data;
    if (params.q && d.counts.todos === 0) {
      return (
        <Estado
          icon={SearchX}
          titulo={`No encontramos negocios con «${params.q}».`}
          acciones={
            <button type="button" className="btn btn--borde" onClick={() => ir({ q: "" })}>
              Borrar búsqueda
            </button>
          }
        />
      );
    }
    if (d.counts.todos === 0) {
      return <Estado icon={Store} titulo="Todavía no hay negocios. Aparecen acá cuando un dueño invitado carga el suyo." />;
    }
    return <Estado icon={Store} titulo="No hay negocios en este estado." />;
  })();

  return (
    <>
      <div className="mb-5">
        <h1 className="text-heading-sm">Negocios</h1>
        <p className="t-muted mt-1">Todos los negocios de BENi, con su prueba y su actividad.</p>
      </div>

      <form role="search" className="barra-busqueda mb-4" onSubmit={buscar}>
        <div className="campo">
          <label htmlFor="buscar-negocio">Buscar por nombre o dirección de la página</label>
          <div className="buscador">
            <Icono icon={Search} />
            <input
              id="buscar-negocio"
              className="control"
              type="search"
              name="q"
              enterKeyHint="search"
              autoComplete="off"
              maxLength={100}
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
            />
          </div>
        </div>
        <button type="submit" className="btn btn--tinta">
          Buscar
        </button>
        <div className="campo orden-negocios">
          <label htmlFor="orden-negocios">Ordenar por</label>
          <select id="orden-negocios" className="control" value={params.orden} onChange={(e) => ir({ orden: e.target.value as BusinessSort })}>
            {ORDENES.map((o) => (
              <option key={o.sort} value={o.sort}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      </form>

      <div className="chips-filtro mb-4" role="group" aria-label="Filtrar por estado">
        {FILTROS.map((f) => (
          <button key={f.state} type="button" className="chip-filtro" aria-pressed={params.estado === f.state} onClick={() => ir({ estado: f.state })}>
            {f.label}
            {datos ? <span className="chip-cuenta contador-filtro">{datos.counts[f.state]}</span> : null}
          </button>
        ))}
      </div>

      <div aria-live="polite" aria-busy={actual === null || undefined}>
        {actual === null ? (
          <Cargando texto="Cargando negocios…" />
        ) : actual.status === "error" ? (
          <ErrorConReintento titulo="No pudimos cargar los negocios." onRetry={() => reload()} />
        ) : vacio ? (
          <div className="tarjeta">{vacio}</div>
        ) : (
          <>
            <ul className="tarjetas-negocio solo-movil" aria-label="Negocios">
              {actual.data.items.map((n) => (
                <li key={n.id}>
                  <TarjetaNegocio negocio={n} />
                </li>
              ))}
            </ul>
            <div className="tarjeta tarjeta--lista solo-escritorio">
              <TablaNegocios items={actual.data.items} orden={params.orden} />
            </div>
            <Paginado
              resumen={`${cantidadNegocios(actual.data.total)} · página ${actual.data.page} de ${Math.max(1, actual.data.pages)}`}
              page={actual.data.page}
              pages={actual.data.pages}
              onPage={(pagina) => {
                router.replace(urlListado({ ...params, pagina }), { scroll: false });
                document.getElementById("contenido")?.focus({ preventScroll: true });
                window.scrollTo({ top: 0 });
              }}
            />
          </>
        )}
      </div>
    </>
  );
}

/** Los negocios de demo no tienen dueño: el servidor manda nombre y email vacíos. */
function Dueno({ owner }: { owner: AdminBusinessItemDto["owner"] }) {
  if (!owner.email) return <span className="sin-cargar">Sin dueño</span>;
  return (
    <span className="flex min-w-0 flex-col">
      <span className="[overflow-wrap:anywhere]">{owner.name || <span className="sin-cargar">Sin nombre</span>}</span>
      <span className="dato-chico">{owner.email}</span>
    </span>
  );
}

function TarjetaNegocio({ negocio: n }: { negocio: AdminBusinessItemDto }) {
  return (
    <Link className="tarjeta-negocio" href={`/admin/negocios/${n.id}`}>
      <span className="tarjeta-negocio__cab">
        <span className="tarjeta-negocio__nombre">{n.name}</span>
        <EstadoSuscripcion state={n.state} />
      </span>
      <span className="dato-chico">
        /{n.slug} · {CATEGORY_LABELS[n.category]}
      </span>
      <span className="tarjeta-negocio__vence">{venceTexto(n.currentEnd, n.daysLeft)}</span>
      {esVencida(n.state) ? <span className="dato-chico">{NO_BLOQUEA}</span> : null}
      <span className="flex min-w-0 flex-col">
        <Dueno owner={n.owner} />
      </span>
      <span className="dato-chico">
        {turnos30(n.appointmentsLast30Days)} · Alta {diaDe(n.createdAt)} · {n.plan}
      </span>
    </Link>
  );
}

function TablaNegocios({ items, orden }: { items: AdminBusinessItemDto[]; orden: BusinessSort }) {
  return (
    <table className="tabla-negocios">
      <caption className="sr-only">Negocios</caption>
      <thead>
        <tr>
          <th scope="col" aria-sort={orden === "nombre" ? "ascending" : undefined}>
            Negocio
          </th>
          <th scope="col">Dueño</th>
          <th scope="col">Estado</th>
          <th scope="col" aria-sort={orden === "vence" ? "ascending" : undefined}>
            Vencimiento
          </th>
          <th scope="col" className="num-celda">
            Turnos 30 días
          </th>
          <th scope="col" aria-sort={orden === "nuevos" ? "descending" : undefined}>
            Alta
          </th>
        </tr>
      </thead>
      <tbody>
        {items.map((n) => (
          <tr key={n.id}>
            <td>
              <Link className="enlace-fila" href={`/admin/negocios/${n.id}`}>
                {n.name}
              </Link>
              <p className="dato-chico">
                /{n.slug} · {CATEGORY_LABELS[n.category]}
              </p>
            </td>
            <td>
              <Dueno owner={n.owner} />
            </td>
            <td>
              <EstadoSuscripcion state={n.state} />
              <p className="dato-chico">{n.plan}</p>
            </td>
            <td>
              <p className="whitespace-nowrap">{displayDay(n.currentEnd)}</p>
              <p className="dato-chico">{daysLeftText(n.daysLeft)}</p>
              {esVencida(n.state) ? <p className="dato-chico max-w-[14rem]">{NO_BLOQUEA}</p> : null}
            </td>
            <td className="num-celda">{n.appointmentsLast30Days}</td>
            <td className="whitespace-nowrap">{diaDe(n.createdAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
