"use client";

import { Bell, BellOff, CheckCheck, RotateCw, X } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { OwnerNotificationDto, OwnerNotificationListDto, UnreadCountDto } from "@/contracts/owner-notifications";
import { api, ApiError, generalMessage } from "@/ui/api";
import {
  agruparPorDia,
  combinar,
  destinoAviso,
  etiquetaAviso,
  ICONOS,
  marcarLeidos,
  nombreCampana,
  resumenNoLeidos,
  textoAviso,
  textoContador,
  TEXTO_VACIO,
} from "@/ui/avisos";
import { Aviso, Cargando, Estado, Icono } from "@/ui/components";
import { diaDe, horaDe } from "@/ui/reserva";
import { Escribinos } from "@/ui/soporte";
import { useRefresco } from "@/ui/use-refresco";

const BASE = "/api/v1/panel/notifications";

type Lista =
  | { tipo: "sin-pedir" }
  | { tipo: "cargando" }
  | { tipo: "error"; mensaje: string }
  | { tipo: "ok"; items: OwnerNotificationDto[]; hasMore: boolean; unreadByKind: OwnerNotificationListDto["unreadByKind"] };

function aIngresar() {
  const destino = new URL("/ingresar", window.location.origin);
  destino.searchParams.set("siguiente", window.location.pathname + window.location.search);
  window.location.assign(destino.href);
}

/**
 * Avisos del dueño del negocio activo (revisión v1 §A y "A bis"). El shell la monta con `key` = negocio:
 * al cambiar de negocio arranca de cero. Solo el dueño la ve (N-6); con el negocio suspendido también
 * lista y marca (N-7).
 */
function useAvisos() {
  const [noLeidos, setNoLeidos] = useState(0);
  const [lista, setLista] = useState<Lista>({ tipo: "sin-pedir" });
  const [masPendiente, setMasPendiente] = useState(false);
  const pedido = useRef(0);

  const fallo = useCallback((error: unknown) => {
    if (error instanceof ApiError && error.status === 401) aIngresar();
  }, []);

  const pedirConteo = useCallback(async () => {
    try {
      const r = await api.get<UnreadCountDto>(`${BASE}/unread-count`);
      setNoLeidos(r.unread);
    } catch (error) {
      fallo(error);
    }
  }, [fallo]);

  /** Primera página. `silencioso`: refresco con la lista abierta, suma lo nuevo a lo que ya se ve. */
  const pedirPrimera = useCallback(
    async (silencioso: boolean) => {
      const numero = ++pedido.current;
      if (!silencioso) setLista({ tipo: "cargando" });
      try {
        const r = await api.get<OwnerNotificationListDto>(BASE);
        if (numero !== pedido.current) return;
        setNoLeidos(r.unread);
        setLista((actual) =>
          silencioso && actual.tipo === "ok"
            ? { tipo: "ok", items: combinar(actual.items, r.items), hasMore: actual.hasMore, unreadByKind: r.unreadByKind }
            : { tipo: "ok", items: r.items, hasMore: r.hasMore, unreadByKind: r.unreadByKind },
        );
      } catch (error) {
        if (numero !== pedido.current) return;
        fallo(error);
        if (!silencioso) setLista({ tipo: "error", mensaje: generalMessage(error) });
      }
    },
    [fallo],
  );

  const verMas = useCallback(async () => {
    if (lista.tipo !== "ok" || masPendiente) return;
    const ultimo = lista.items.at(-1);
    if (!ultimo) return;
    const numero = ++pedido.current;
    setMasPendiente(true);
    try {
      const r = await api.get<OwnerNotificationListDto>(`${BASE}?before=${encodeURIComponent(ultimo.id)}`);
      if (numero !== pedido.current) return;
      setNoLeidos(r.unread);
      setLista((actual) =>
        actual.tipo === "ok" ? { tipo: "ok", items: combinar(actual.items, r.items), hasMore: r.hasMore, unreadByKind: r.unreadByKind } : actual,
      );
    } catch (error) {
      if (numero !== pedido.current) return;
      if (error instanceof ApiError && error.status === 404) {
        void pedirPrimera(false);
        return;
      }
      fallo(error);
      setLista({ tipo: "error", mensaje: generalMessage(error) });
    } finally {
      setMasPendiente(false);
    }
  }, [lista, masPendiente, pedirPrimera, fallo]);

  const marcar = useCallback(
    async (ids: string[] | "todos") => {
      const ahora = new Date().toISOString();
      setLista((actual) => {
        if (actual.tipo !== "ok") return actual;
        const pendientes = actual.items.filter((a) => a.readAt === null && (ids === "todos" || ids.includes(a.id)));
        const unreadByKind = { ...actual.unreadByKind };
        if (ids === "todos") for (const k of Object.keys(unreadByKind) as (keyof typeof unreadByKind)[]) unreadByKind[k] = 0;
        else for (const a of pendientes) unreadByKind[a.kind] = Math.max(0, unreadByKind[a.kind] - 1);
        return { ...actual, items: marcarLeidos(actual.items, ids === "todos" ? "todos" : new Set(ids), ahora), unreadByKind };
      });
      setNoLeidos((n) => (ids === "todos" ? 0 : Math.max(0, n - ids.length)));
      try {
        const r = await api.post<UnreadCountDto>(`${BASE}/read`, ids === "todos" ? { all: true } : { ids });
        setNoLeidos(r.unread);
      } catch (error) {
        fallo(error);
        void pedirPrimera(true);
      }
    },
    [fallo, pedirPrimera],
  );

  return { noLeidos, lista, masPendiente, pedirConteo, pedirPrimera, verMas, marcar };
}

export function Campanita() {
  const avisos = useAvisos();
  const { noLeidos, pedirConteo, pedirPrimera } = avisos;
  const [abierta, setAbierta] = useState(false);
  const campana = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    void pedirConteo();
  }, [pedirConteo]);

  useRefresco(useCallback(() => void (abierta ? pedirPrimera(true) : pedirConteo()), [abierta, pedirPrimera, pedirConteo]));

  const contador = textoContador(noLeidos);
  return (
    <>
      <button
        ref={campana}
        type="button"
        className="btn btn--icono btn--sec campana"
        aria-label={nombreCampana(noLeidos)}
        aria-haspopup="dialog"
        aria-expanded={abierta}
        onClick={() => {
          setAbierta(true);
          void pedirPrimera(false);
        }}
      >
        <Icono icon={Bell} />
        {contador ? (
          <span className="campana__contador num" aria-hidden="true" data-contador="">
            {contador}
          </span>
        ) : null}
      </button>
      {abierta
        ? createPortal(
            <PanelAvisos
              avisos={avisos}
              onCerrar={() => {
                setAbierta(false);
                campana.current?.focus();
              }}
            />,
            document.body,
          )
        : null}
    </>
  );
}

function PanelAvisos({ avisos, onCerrar }: { avisos: ReturnType<typeof useAvisos>; onCerrar: () => void }) {
  const { lista, noLeidos, masPendiente, verMas, marcar, pedirPrimera } = avisos;
  const dialogo = useRef<HTMLDialogElement>(null);
  const titulo = useRef<HTMLHeadingElement>(null);
  const cerrarRef = useRef(onCerrar);
  useEffect(() => {
    cerrarRef.current = onCerrar;
  }, [onCerrar]);

  useLayoutEffect(() => {
    const d = dialogo.current;
    if (!d) return;
    if (!d.open) d.showModal();
    titulo.current?.focus();
    const alCerrar = () => {
      if (d.open) return;
      cerrarRef.current();
    };
    const fuera = (e: MouseEvent) => {
      if (e.target === d) d.close();
    };
    d.addEventListener("close", alCerrar);
    d.addEventListener("click", fuera);
    return () => {
      d.removeEventListener("close", alCerrar);
      d.removeEventListener("click", fuera);
      if (d.open) d.close();
    };
  }, []);

  const cerrar = () => dialogo.current?.close();
  const hoy = diaDe(new Date());

  return (
    <dialog ref={dialogo} className="hoja avisos" aria-labelledby="avisos-titulo">
      <div className="hoja__cab">
        <h2 id="avisos-titulo" ref={titulo} tabIndex={-1} className="outline-none">
          Avisos
        </h2>
        {noLeidos > 0 && lista.tipo === "ok" ? (
          <button type="button" className="btn btn--borde avisos__todos" onClick={() => void marcar("todos")}>
            <Icono icon={CheckCheck} />
            Marcar todo como leído
          </button>
        ) : null}
        <button type="button" className="btn btn--icono btn--sec" aria-label="Cerrar avisos" onClick={cerrar}>
          <Icono icon={X} />
        </button>
      </div>
      <div className="avisos__cuerpo">
        <p className="sr-only" role="status">
          {noLeidos > 0 ? `${noLeidos} sin leer` : "Todo leído"}
        </p>
        {lista.tipo === "ok" ? (
          lista.items.length === 0 ? (
            <Estado icon={BellOff} titulo={TEXTO_VACIO} tituloNivel={3} />
          ) : (
            <>
              <Resumen lista={{ unread: noLeidos, unreadByKind: lista.unreadByKind }} />
              {agruparPorDia(lista.items, hoy).map((grupo) => (
                <section key={grupo.dia} className="avisos__dia" aria-labelledby={`avisos-dia-${grupo.dia}`}>
                  <h3 id={`avisos-dia-${grupo.dia}`} className="t-caption">
                    {grupo.titulo}
                  </h3>
                  <ul className="avisos__lista">
                    {grupo.avisos.map((a) => (
                      <ItemAviso key={a.id} aviso={a} onTocar={() => (a.readAt === null ? void marcar([a.id]) : undefined)} onIr={cerrar} />
                    ))}
                  </ul>
                </section>
              ))}
              {lista.hasMore ? (
                <button type="button" className="btn btn--borde btn--bloque" aria-busy={masPendiente || undefined} disabled={masPendiente} onClick={() => void verMas()}>
                  {masPendiente ? "Cargando…" : "Ver más"}
                </button>
              ) : null}
            </>
          )
        ) : lista.tipo === "error" ? (
          <Aviso
            tipo="error"
            role="alert"
            titulo="No pudimos cargar los avisos"
            accion={
              <button type="button" className="btn btn--borde" onClick={() => void pedirPrimera(false)}>
                <Icono icon={RotateCw} />
                Reintentar
              </button>
            }
          >
            {lista.mensaje}
          </Aviso>
        ) : (
          <Cargando texto="Cargando avisos…" filas={3} />
        )}
      </div>
    </dialog>
  );
}

function Resumen({ lista }: { lista: Pick<OwnerNotificationListDto, "unread" | "unreadByKind"> }) {
  const lineas = resumenNoLeidos(lista);
  if (lineas.length === 0) return null;
  return (
    <section className="avisos__resumen" aria-labelledby="avisos-resumen">
      <h3 id="avisos-resumen" className="t-caption">
        {lista.unread} sin leer
      </h3>
      <ul>
        {lineas.map((l) => (
          <li key={l.kind} className={`aviso-tipo aviso-tipo--${l.kind}`}>
            <Icono icon={ICONOS[l.kind]} small />
            {l.texto}
          </li>
        ))}
      </ul>
    </section>
  );
}

function ItemAviso({ aviso, onTocar, onIr }: { aviso: OwnerNotificationDto; onTocar: () => void; onIr: () => void }) {
  const nuevo = aviso.readAt === null;
  const destino = destinoAviso(aviso);
  const contenido: ReactNode = (
    <>
      <span className="aviso-item__icono">
        <Icono icon={ICONOS[aviso.kind]} />
      </span>
      <span className="aviso-item__cuerpo">
        <span className="aviso-item__tipo">{etiquetaAviso(aviso)}</span>
        <span className="aviso-item__texto">{textoAviso(aviso)}</span>
        <time className="aviso-item__hora num" dateTime={aviso.createdAt}>
          {horaDe(aviso.createdAt)}
        </time>
      </span>
      {nuevo ? (
        <>
          <span className="aviso-item__punto" aria-hidden="true" />
          <span className="sr-only">, sin leer</span>
        </>
      ) : null}
    </>
  );
  const clase = `aviso-item aviso-tipo--${aviso.kind}${nuevo ? " aviso-item--nuevo" : ""}`;
  return (
    <li className={clase} data-aviso={aviso.kind}>
      {destino ? (
        <Link
          className="aviso-item__accion"
          href={destino}
          onClick={() => {
            onTocar();
            onIr();
          }}
        >
          {contenido}
        </Link>
      ) : nuevo ? (
        <button type="button" className="aviso-item__accion" onClick={onTocar}>
          {contenido}
          <span className="sr-only"> (marcar como leído)</span>
        </button>
      ) : (
        <div className="aviso-item__accion">{contenido}</div>
      )}
      {aviso.kind === "negocio_suspendido" ? (
        <p className="aviso-item__extra">
          Si tenés dudas, <Escribinos>escribinos</Escribinos>.
        </p>
      ) : null}
    </li>
  );
}
