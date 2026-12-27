"use client";

import { ChevronRight, Search, Users } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ClientListDto, ClientSummaryDto } from "@/contracts/clients";
import { api, generalMessage } from "@/ui/api";
import { Cargando, ErrorCarga, Estado, Icono } from "@/ui/components";
import { formatArPhone } from "@/ui/format";
import { Encabezado, SoloDueno } from "../../_componentes/panel-shell";

type Lista = { estado: "cargando" } | { estado: "error"; mensaje: string } | { estado: "ok"; q: string; clientes: ClientSummaryDto[]; siguiente: string | null };

/** Lista de clientes (HU-PAN-05, 05.1 y 05.2): orden alfabético, búsqueda por nombre o teléfono, de a 50. */
export function Clientes() {
  return (
    <SoloDueno>
      <ListaClientes />
    </SoloDueno>
  );
}

function ListaClientes() {
  const [texto, setTexto] = useState("");
  const [lista, setLista] = useState<Lista>({ estado: "cargando" });
  const [masPendiente, setMasPendiente] = useState(false);
  const [intento, setIntento] = useState(0);
  const ultimo = useRef(0);
  const q = texto.trim();

  useEffect(() => {
    const numero = ++ultimo.current;
    const reloj = window.setTimeout(
      () => {
        api
          .get<ClientListDto>(`/api/v1/panel/clients${q ? `?${new URLSearchParams({ q })}` : ""}`)
          .then((r) => numero === ultimo.current && setLista({ estado: "ok", q, clientes: r.clients, siguiente: r.nextCursor }))
          .catch((e) => numero === ultimo.current && setLista({ estado: "error", mensaje: generalMessage(e) }));
      },
      q ? 250 : 0,
    );
    return () => window.clearTimeout(reloj);
  }, [q, intento]);

  const verMas = async () => {
    if (lista.estado !== "ok" || !lista.siguiente || masPendiente) return;
    setMasPendiente(true);
    try {
      const query = new URLSearchParams({ cursor: lista.siguiente, ...(lista.q ? { q: lista.q } : {}) });
      const r = await api.get<ClientListDto>(`/api/v1/panel/clients?${query}`);
      setLista({ ...lista, clientes: [...lista.clientes, ...r.clients], siguiente: r.nextCursor });
    } catch (e) {
      setLista({ estado: "error", mensaje: generalMessage(e) });
    } finally {
      setMasPendiente(false);
    }
  };

  return (
    <>
      <Encabezado titulo="Clientes" bajada="Todos los que reservaron o a quienes les cargaste un turno." />
      <div className="campos-16 mb-4 max-w-xl">
        <label className="etiqueta mb-1.5 block" htmlFor="buscar-cliente">
          Buscar por nombre o teléfono
        </label>
        <div className="buscador">
          <Icono icon={Search} />
          <input
            id="buscar-cliente"
            className="control"
            type="search"
            autoComplete="off"
            maxLength={80}
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
          />
        </div>
      </div>
      {lista.estado === "cargando" ? (
        <Cargando texto="Cargando clientes…" />
      ) : lista.estado === "error" ? (
        <ErrorCarga
          mensaje={lista.mensaje}
          onRetry={() => {
            setLista({ estado: "cargando" });
            setIntento((n) => n + 1);
          }}
        />
      ) : lista.clientes.length === 0 ? (
        <div className="tarjeta" aria-live="polite">
          <Estado icon={Users} titulo={lista.q ? `No encontramos a nadie con «${lista.q}»` : "Todavía no tenés clientes"}>
            {lista.q ? null : "Aparecen acá cuando alguien reserva o cuando cargás un turno."}
          </Estado>
        </div>
      ) : (
        <>
          <p className="sr-only" aria-live="polite">
            {lista.clientes.length === 1 ? "1 cliente" : `${lista.clientes.length} clientes`}
          </p>
          <ul className="tarjeta tarjeta--lista lista-filas max-w-3xl">
            {lista.clientes.map((c) => (
              <li key={c.id}>
                <Link className="fila-cliente" href={`/panel/clientes/${c.id}`}>
                  <span className="min-w-0">
                    <b className="block">{c.name}</b>
                    <span className="t-muted num">{formatArPhone(c.phone)}</span>
                    {c.email ? <span className="t-muted block text-small">{c.email}</span> : null}
                  </span>
                  <Icono icon={ChevronRight} className="t-muted" />
                </Link>
              </li>
            ))}
          </ul>
          {lista.siguiente ? (
            <button type="button" className="btn btn--borde mt-4" disabled={masPendiente} aria-busy={masPendiente || undefined} onClick={() => void verMas()}>
              {masPendiente ? "Cargando…" : "Ver más"}
            </button>
          ) : null}
        </>
      )}
    </>
  );
}
