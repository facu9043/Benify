import { CirclePause, MessageCircle, Phone } from "lucide-react";
import type { ReactNode } from "react";
import type { PublicBusinessDto } from "@/contracts/public";
import { formatArPhone, initials } from "./format";
import { Icono } from "./icono";
import { enlaceTelefono, enlaceWhatsapp } from "./reserva";

/** Logo del negocio o, sin logo, sus iniciales sobre el color de marca (decisión 15). */
export function LogoNegocio({ negocio, chico = false }: { negocio: Pick<PublicBusinessDto, "name" | "logoUrl">; chico?: boolean }) {
  const clase = chico ? "avatar avatar--cuadrado avatar--chico" : "avatar avatar--xl";
  return (
    <span className={clase} aria-hidden="true">
      {negocio.logoUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={negocio.logoUrl} alt="" width={chico ? 28 : 64} height={chico ? 28 : 64} />
      ) : (
        initials(negocio.name)
      )}
    </span>
  );
}

/** Talón: la firma visual (dirección de arte §1). Arriba el cuándo, abajo el qué o las acciones. */
export function Talon({
  arriba,
  abajo,
  etiqueta,
  tituloId,
  como: Como = "section",
}: {
  arriba: ReactNode;
  abajo: ReactNode;
  etiqueta?: string;
  tituloId?: string;
  como?: "section" | "article" | "div";
}) {
  return (
    <Como className="talon" aria-label={etiqueta} aria-labelledby={tituloId}>
      <div className="talon__arriba">{arriba}</div>
      {abajo ? (
        <>
          <div className="talon__corte" aria-hidden="true" />
          <div className="talon__abajo">{abajo}</div>
        </>
      ) : null}
    </Como>
  );
}

/** Botones de contacto. WhatsApp solo si la API lo trae (CA-TEL-10: un fijo no lleva botón). */
export function BotonesContacto({
  negocio,
  principal = false,
}: {
  negocio: Pick<PublicBusinessDto, "whatsapp" | "phone">;
  principal?: boolean;
}) {
  if (!negocio.whatsapp && !negocio.phone) return null;
  return (
    <div className="pila">
      {negocio.whatsapp ? (
        <a className={`btn btn--bloque ${principal ? "btn--marca" : "btn--borde"}`} href={enlaceWhatsapp(negocio.whatsapp)} rel="noopener noreferrer" target="_blank">
          <Icono icon={MessageCircle} />
          Escribir por WhatsApp
        </a>
      ) : null}
      {negocio.phone ? (
        <a
          className={`btn btn--bloque num ${principal && !negocio.whatsapp ? "btn--marca" : "btn--sec"}`}
          href={enlaceTelefono(negocio.phone)}
          aria-label={`Llamar al ${formatArPhone(negocio.phone)}`}
        >
          <Icono icon={Phone} />
          {formatArPhone(negocio.phone)}
        </a>
      ) : null}
    </div>
  );
}

/** Reservas cerradas: pausadas por el negocio o no disponibles (sin publicar o suspendido, sin decir por qué). */
export function TalonCerrado({
  negocio,
  como = "section",
  tituloNivel = 2,
}: {
  negocio: Pick<PublicBusinessDto, "whatsapp" | "phone" | "bookingClosedReason">;
  como?: "section" | "div";
  tituloNivel?: 1 | 2;
}) {
  const H = `h${tituloNivel}` as "h1" | "h2";
  const pausado = negocio.bookingClosedReason === "paused";
  const contacto = negocio.whatsapp || negocio.phone;
  return (
    <Talon
      como={como}
      tituloId="cerrado-titulo"
      arriba={
        <>
          <H id="cerrado-titulo" className="fila font-medium text-body-lg">
            <Icono icon={CirclePause} />
            {pausado ? "Por ahora no tomamos turnos online" : "Los turnos online no están disponibles"}
          </H>
          <p className="t-muted mt-1.5">
            {contacto
              ? pausado
                ? "Escribinos y coordinamos por mensaje."
                : "Podés comunicarte directamente con el negocio."
              : "Volvé a intentar más adelante."}
          </p>
        </>
      }
      abajo={contacto ? <BotonesContacto negocio={negocio} principal /> : null}
    />
  );
}
