import { AtSign, CalendarX, ClipboardList, Clock, MapPin, Phone } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound, permanentRedirect } from "next/navigation";
import type { PublicBusinessDto } from "@/contracts/public";
import { brandStyle } from "@/ui/brand";
import { formatArPhone, formatDuration, formatPrice } from "@/ui/format";
import { Icono } from "@/ui/icono";
import { CATEGORY_LABELS } from "@/ui/labels";
import { CATEGORY_ICONS } from "@/ui/rubro";
import { estadoDeHoy, filasHorario } from "@/ui/publica";
import { BotonesContacto, LogoNegocio, Talon, TalonCerrado } from "@/ui/publica-componentes";
import { diaDe, diaRelativo, enlaceInstagram, horaDe, hrefReserva, serviciosReservables } from "@/ui/reserva";
import { cargarPagina } from "./datos";

/** La página depende del slug: se arma por pedido (con los datos en caché 60 s) y no por adelantado. */
export const instant = false;

export async function generateMetadata({ params }: PageProps<"/[slug]">): Promise<Metadata> {
  const { slug } = await params;
  const datos = await cargarPagina(slug);
  if (!datos) return { title: "No encontramos este negocio · BENi", robots: { index: false, follow: false } };
  const { negocio } = datos;
  const title = `${negocio.name} · Reservá tu turno`;
  const description = descripcionCorta(negocio);
  const imagen = negocio.logoUrl ?? negocio.coverUrl;
  return {
    title,
    description,
    alternates: { canonical: `/${negocio.slug}` },
    openGraph: {
      type: "website",
      locale: "es_AR",
      siteName: "BENi",
      title,
      description,
      url: `/${negocio.slug}`,
      ...(imagen ? { images: [{ url: imagen, alt: negocio.name }] } : {}),
    },
    twitter: { card: "summary", title, description },
  };
}

function descripcionCorta(negocio: PublicBusinessDto): string {
  if (negocio.description) return negocio.description.replace(/\s+/g, " ").slice(0, 160);
  const rubro = CATEGORY_LABELS[negocio.category];
  return negocio.address
    ? `${rubro} en ${negocio.address}. Reservá tu turno online, sin llamar.`
    : `${rubro}. Reservá tu turno online, sin llamar.`;
}

export default async function PaginaNegocio({ params }: PageProps<"/[slug]">) {
  const { slug } = await params;
  const datos = await cargarPagina(slug);
  if (!datos) notFound();
  const { negocio, calculado } = datos;
  if (negocio.slug !== slug) permanentRedirect(`/${negocio.slug}`);

  const ahora = new Date(calculado);
  const reservables = serviciosReservables(negocio);
  const reservable = negocio.bookingOpen && reservables.length > 0;
  const hoyTexto = estadoDeHoy(negocio.weeklySummary, ahora);
  const tieneContacto = negocio.whatsapp || negocio.phone || negocio.instagram || negocio.address;

  return (
    <div className="publica" style={brandStyle({ brand: negocio.brand.brandColor, brandForeground: negocio.brand.brandForeground, brandStrong: negocio.brand.brandStrong })}>
      <a className="saltar" href="#servicios">
        Saltar a los servicios
      </a>
      <main className="publica-contenedor">
        <header className="cabecera-negocio">
          <LogoNegocio negocio={negocio} />
          <h1 className="text-heading-lg nombre-negocio">{negocio.name}</h1>
          <p className="meta-negocio">
            <span>
              <Icono icon={CATEGORY_ICONS[negocio.category]} small />
              {CATEGORY_LABELS[negocio.category]}
            </span>
            {negocio.address ? (
              <span>
                <Icono icon={MapPin} small />
                {negocio.address}
              </span>
            ) : null}
          </p>
          {negocio.description ? <p className="descripcion-negocio">{negocio.description}</p> : null}
          {hoyTexto ? (
            <p className="estado-hoy">
              <span className="punto" aria-hidden="true" />
              {hoyTexto}
            </p>
          ) : null}
        </header>

        {!negocio.bookingOpen ? (
          <TalonCerrado negocio={negocio} />
        ) : reservables.length === 0 ? (
          <div className="tarjeta estado">
            <div className="estado__icono">
              <Icono icon={ClipboardList} />
            </div>
            <h2 className="text-subheading font-medium">Este negocio todavía no tiene turnos disponibles</h2>
            {negocio.whatsapp || negocio.phone ? (
              <>
                <p>Mientras tanto, podés escribirle directamente.</p>
                <div className="mt-5">
                  <BotonesContacto negocio={negocio} />
                </div>
              </>
            ) : null}
          </div>
        ) : (
          <ProximoLugar negocio={negocio} hoy={diaDe(ahora)} />
        )}

        <section id="servicios" className="seccion" aria-labelledby="servicios-titulo" tabIndex={-1}>
          <div className="seccion__titulo">
            <h2 id="servicios-titulo" className="t-caption">
              Servicios
            </h2>
            <span className="t-caption" aria-hidden="true">
              {negocio.services.length}
            </span>
          </div>
          {negocio.services.length === 0 ? (
            <p className="tarjeta t-muted">Todavía no hay servicios cargados.</p>
          ) : (
            <ul className="tarjeta tarjeta--lista lista-servicios">
              {negocio.services.map((servicio) => {
                const contenido = (
                  <>
                    <span className="nombre-serv">{servicio.name}</span>
                    {servicio.priceCents !== null ? <span className="precio">{formatPrice(servicio.priceCents)}</span> : <span />}
                    <span className="detalle">
                      <span className="duracion">
                        <Icono icon={Clock} small />
                        {formatDuration(servicio.durationMin)}
                      </span>
                      {servicio.description ? ` · ${servicio.description}` : null}
                      {reservable && servicio.professionalIds.length === 0 ? " · Consultá por mensaje" : null}
                    </span>
                  </>
                );
                return (
                  <li key={servicio.id}>
                    {reservable && servicio.professionalIds.length > 0 ? (
                      <Link className="servicio-fila servicio-fila--link" href={hrefReserva(negocio.slug, { servicio: servicio.id })}>
                        {contenido}
                      </Link>
                    ) : (
                      <div className="servicio-fila">{contenido}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {negocio.professionals.length > 0 ? (
          <section className="seccion" aria-labelledby="equipo-titulo">
            <div className="seccion__titulo">
              <h2 id="equipo-titulo" className="t-caption">
                Quiénes atienden
              </h2>
            </div>
            <ul className="equipo">
              {negocio.professionals.map((pro) => (
                <li key={pro.id}>
                  <span className="avatar" aria-hidden="true">
                    {pro.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={pro.photoUrl} alt="" width={40} height={40} />
                    ) : (
                      pro.displayName.trim().charAt(0).toUpperCase()
                    )}
                  </span>
                  {pro.displayName}
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {negocio.weeklySummary.length > 0 ? (
          <section className="seccion" aria-labelledby="horario-titulo">
            <div className="seccion__titulo">
              <h2 id="horario-titulo" className="t-caption">
                Horario de atención
              </h2>
            </div>
            <div className="tarjeta tarjeta--horario">
              <table className="horarios">
                <caption className="sr-only">Horario de atención de la semana, en hora de Argentina</caption>
                <tbody>
                  {filasHorario(negocio.weeklySummary, ahora).map((fila) => (
                    <tr key={fila.weekday} className={fila.hoy ? "hoy" : undefined}>
                      <th scope="row">
                        {fila.nombre}
                        {fila.hoy ? <span className="badge badge--suave ml-2">hoy</span> : null}
                      </th>
                      <td className={fila.texto ? undefined : "cerrado"}>{fila.texto ?? "Cerrado"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}

        {tieneContacto ? (
          <section className="seccion" aria-labelledby="contacto-titulo">
            <div className="seccion__titulo">
              <h2 id="contacto-titulo" className="t-caption">
                Contacto
              </h2>
            </div>
            <div className="tarjeta pila">
              {negocio.whatsapp ? <BotonesContacto negocio={{ whatsapp: negocio.whatsapp, phone: null }} /> : null}
              <ul>
                {negocio.phone ? (
                  <li className="dato">
                    <Icono icon={Phone} />
                    <div>
                      <p className="dato__et">Teléfono</p>
                      <a className="dato__val num enlace-dato" href={`tel:${negocio.phone}`}>
                        {formatArPhone(negocio.phone)}
                      </a>
                    </div>
                  </li>
                ) : null}
                {negocio.instagram ? (
                  <li className="dato">
                    <Icono icon={AtSign} />
                    <div>
                      <p className="dato__et">Instagram</p>
                      <a className="dato__val enlace-dato" href={enlaceInstagram(negocio.instagram)} rel="noopener noreferrer" target="_blank">
                        @{negocio.instagram}
                      </a>
                    </div>
                  </li>
                ) : null}
                {negocio.address ? (
                  <li className="dato">
                    <Icono icon={MapPin} />
                    <div>
                      <p className="dato__et">Dirección</p>
                      <p className="dato__val">{negocio.address}</p>
                    </div>
                  </li>
                ) : null}
              </ul>
            </div>
          </section>
        ) : null}

        <p className="pie-publico">Turnos online con BENi</p>
      </main>

      {reservable ? (
        <aside className="barra-reserva" aria-label="Reservar">
          <div className="interior">
            <Link className="btn btn--marca btn--grande" href={hrefReserva(negocio.slug, {})}>
              Reservar turno
            </Link>
          </div>
        </aside>
      ) : null}
    </div>
  );
}

/** "Próximo lugar libre" (decisión 7), sin el punto decorativo que parecía un control (pedido del Director). */
function ProximoLugar({ negocio, hoy }: { negocio: PublicBusinessDto; hoy: string }) {
  const slot = negocio.nextFreeSlot;
  if (!slot) {
    return (
      <Talon
        tituloId="proximo-titulo"
        arriba={
          <>
            <h2 id="proximo-titulo" className="fila font-medium text-body-lg">
              <Icono icon={CalendarX} />
              No quedan lugares en las próximas dos semanas
            </h2>
            <p className="t-muted mt-1.5">Mirá las fechas siguientes o escribinos.</p>
          </>
        }
        abajo={
          <Link className="btn btn--marca btn--grande btn--bloque" href={hrefReserva(negocio.slug, {})}>
            Ver días y horarios
          </Link>
        }
      />
    );
  }
  const servicio = negocio.services.find((s) => s.id === slot.serviceId);
  const pro = negocio.professionals.find((p) => p.id === slot.professionalId);
  const dia = diaDe(slot.startsAt);
  const hora = horaDe(slot.startsAt);
  const cuando = diaRelativo(dia, hoy);
  return (
    <Talon
      tituloId="proximo-titulo"
      arriba={
        <>
          <h2 id="proximo-titulo" className="t-caption">
            Próximo lugar libre
          </h2>
          <p className="talon__hora mt-2">
            <time dateTime={slot.startsAt}>{hora}</time>
          </p>
          <p className="text-body-lg mt-1.5">
            {cuando.charAt(0).toUpperCase() + cuando.slice(1)}
            {servicio ? ` · ${servicio.name} · ${formatDuration(servicio.durationMin)}` : null}
          </p>
          <p className="t-muted text-small">{pro ? `Con ${pro.displayName} · hora de Argentina` : "Hora de Argentina"}</p>
        </>
      }
      abajo={
        <div className="pila">
          <Link
            className="btn btn--marca btn--grande btn--bloque"
            href={hrefReserva(negocio.slug, { servicio: slot.serviceId, profesional: slot.professionalId, dia, hora })}
          >
            Reservar este horario
          </Link>
          <Link className="btn btn--sec btn--bloque" href={hrefReserva(negocio.slug, {})}>
            Ver otros días y horarios
          </Link>
        </div>
      }
    />
  );
}
