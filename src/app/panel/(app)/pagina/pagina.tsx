"use client";

import { Check, Clock, TriangleAlert } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { BusinessDto } from "@/contracts/business";
import type { BrandColors } from "@/domain/brand-color";
import { api, ApiError, generalMessage } from "@/ui/api";
import { brandStyle } from "@/ui/brand";
import { Aviso, Cargando, ErrorCarga, Icono, MensajeError, MensajeOk } from "@/ui/components";
import { initials } from "@/ui/format";
import { ImageUpload } from "@/ui/image-upload";
import { useResource } from "@/ui/use-resource";
import { usePanel } from "../../_componentes/panel-context";
import { Encabezado } from "../../_componentes/panel-shell";

const HEX = /^#[0-9a-fA-F]{6}$/;

const ratio = (value: number) => `${value.toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}:1`;

export function Pagina() {
  const business = useResource<BusinessDto>("/api/v1/panel/business");
  return (
    <>
      <Encabezado titulo="Mi página y color" bajada="Cómo te ven tus clientes. El color es solo de tu página: el panel queda en blanco y negro." />
      {business.status === "loading" ? (
        <Cargando texto="Cargando tu página…" />
      ) : business.status === "error" ? (
        <ErrorCarga mensaje={business.error} onRetry={business.reload} />
      ) : (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(0,420px)] xl:items-start">
          <Marca business={business.data} onSaved={(brand) => business.setData((b) => ({ ...b, brand }))} />
          <Imagenes business={business.data} onChange={(patch) => business.setData((b) => ({ ...b, ...patch }))} />
        </div>
      )}
    </>
  );
}

function Marca({ business, onSaved }: { business: BusinessDto; onSaved: (brand: BusinessDto["brand"]) => void }) {
  const { readOnly } = usePanel();
  const [value, setValue] = useState(business.brand.brandColor);
  const [saved, setSaved] = useState(business.brand.brandColor);
  const [preview, setPreview] = useState<BrandColors | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [general, setGeneral] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [pending, setPending] = useState(false);
  const seq = useRef(0);

  const valid = HEX.test(value.trim());
  const normalized = value.trim().toLowerCase();

  useEffect(() => {
    if (!valid) return;
    const current = (seq.current += 1);
    const timer = setTimeout(() => {
      api
        .post<BrandColors>("/api/v1/panel/business/brand/preview", { brandColor: normalized })
        .then((result) => {
          if (current !== seq.current) return;
          setPreview(result);
          setGeneral(null);
        })
        .catch((error) => current === seq.current && setGeneral(generalMessage(error)));
    }, 180);
    return () => clearTimeout(timer);
  }, [normalized, valid]);

  async function save() {
    if (!valid) {
      setFieldError("Usá un color con el formato #RRGGBB, por ejemplo #1d4ed8.");
      return;
    }
    setPending(true);
    setGeneral(null);
    setOk(false);
    try {
      const result = await api.put<BrandColors>("/api/v1/panel/business/brand", { brandColor: normalized });
      setPreview(result);
      setSaved(result.brandColor);
      setValue(result.brandColor);
      onSaved({
        brandColor: result.brandColor,
        brandForeground: result.brandForeground,
        brandStrong: result.brandStrong,
        brandContrast: result.contrast.foregroundOnBrand,
      });
      setOk(true);
    } catch (error) {
      if (error instanceof ApiError && error.code === "VALIDATION_ERROR") setFieldError("Usá un color con el formato #RRGGBB, por ejemplo #1d4ed8.");
      else setGeneral(generalMessage(error));
    } finally {
      setPending(false);
    }
  }

  const colors = preview ?? {
    brandColor: business.brand.brandColor,
    brandForeground: business.brand.brandForeground,
    brandStrong: business.brand.brandStrong,
    contrast: null,
    adjusted: false,
  };
  const style = brandStyle({ brand: colors.brandColor, brandForeground: colors.brandForeground, brandStrong: colors.brandStrong });
  const foregroundName = colors.brandForeground === "#ffffff" ? "blanco" : "negro";

  return (
    <section aria-labelledby="color" className="tarjeta flex min-w-0 flex-col gap-5">
      <div>
        <h2 id="color" className="text-subheading font-semibold">
          Color de tu marca
        </h2>
        <p className="t-muted mt-1">Se usa en el botón para reservar, en lo que elige tu cliente y en los detalles de tu página.</p>
      </div>

      <div className="campo">
        <label htmlFor="color-hex">Color</label>
        <div className="flex items-center gap-2">
          <input
            type="color"
            className="selector-color"
            aria-label="Elegir color con el selector"
            value={valid ? normalized : saved}
            disabled={readOnly}
            onChange={(e) => {
              setValue(e.target.value);
              setFieldError(null);
              setOk(false);
            }}
          />
          <input
            id="color-hex"
            className="control num max-w-[12rem]"
            value={value}
            maxLength={7}
            spellCheck={false}
            autoCapitalize="none"
            disabled={readOnly}
            aria-invalid={fieldError || (!valid && value.length >= 7) ? true : undefined}
            aria-describedby="color-ayuda"
            onChange={(e) => {
              setValue(e.target.value);
              setFieldError(null);
              setOk(false);
            }}
          />
        </div>
        {fieldError ? <MensajeError>{fieldError}</MensajeError> : null}
        <p id="color-ayuda" className="ayuda">
          Elegilo con el selector o escribí el código, por ejemplo #1d4ed8.
        </p>
      </div>

      <div className="vista-previa" style={style} aria-label="Vista previa de tu página" role="group">
        <p className="t-caption mb-3">Vista previa</p>
        <div className="flex items-center gap-3">
          <span className="avatar avatar--cuadrado" aria-hidden="true">
            {initials(business.name)}
          </span>
          <div className="min-w-0">
            <p className="truncate text-body-lg font-semibold">{business.name}</p>
            <span className="badge badge--marca">Turnos online</span>
          </div>
        </div>
        <div className="opcion-demo mt-4" aria-hidden="true">
          <span className="radio-demo">
            <Check className="h-3.5 w-3.5" strokeWidth={3} />
          </span>
          <span>
            <span className="block text-body-lg font-medium">Servicio elegido</span>
            <span className="text-small t-muted inline-flex items-center gap-1">
              <Clock className="h-3.5 w-3.5" strokeWidth={1.75} />
              45 min
            </span>
          </span>
          <span className="num text-body-lg font-semibold">$&nbsp;13.500</span>
        </div>
        <div className="campo mt-4" aria-hidden="true">
          <span className="etiqueta">Campo con foco</span>
          <span className="control foco-demo block">Lucía</span>
        </div>
        <span className="btn btn--marca btn--grande btn--bloque mt-4" aria-hidden="true">
          Reservar turno
        </span>
      </div>

      {colors.contrast ? (
        <div aria-live="polite">
          <h3 className="etiqueta mb-2">Contraste (WCAG)</h3>
          <ul className="flex flex-col gap-2 text-small">
            <li className="flex items-start gap-2">
              <Icono icon={Check} small className="mt-0.5" />
              <span>
                Texto de los botones en {foregroundName}: <b className="num">{ratio(colors.contrast.foregroundOnBrand)}</b> (mínimo 4,5:1). Cumple.
              </span>
            </li>
            <li className="flex items-start gap-2">
              <Icono icon={colors.adjusted ? TriangleAlert : Check} small className="mt-0.5" />
              <span>
                Tu color sobre blanco, para bordes, íconos y el foco: <b className="num">{ratio(colors.contrast.brandOnWhite)}</b> (mínimo 3:1).{" "}
                {colors.adjusted ? "No llega." : "Cumple."}
              </span>
            </li>
            {colors.adjusted ? (
              <li className="flex items-start gap-2">
                <Icono icon={Check} small className="mt-0.5" />
                <span>
                  Versión más oscura <span className="muestra" style={{ background: colors.brandStrong }} aria-hidden="true" />{" "}
                  <b className="num">{colors.brandStrong}</b>: <b className="num">{ratio(colors.contrast.strongOnWhite)}</b> sobre blanco y{" "}
                  <b className="num">{ratio(colors.contrast.strongOnCanvas)}</b> sobre el fondo gris. Cumple.
                </span>
              </li>
            ) : null}
          </ul>
          {colors.adjusted ? (
            <div className="mt-3">
              <Aviso titulo="Ajustamos tu color para que se lea bien">
                Es muy claro para bordes, íconos y el foco sobre fondo claro. Ahí usamos la versión más oscura; los botones y lo que
                se rellena mantienen tu color.
              </Aviso>
            </div>
          ) : null}
        </div>
      ) : null}

      {general ? (
        <Aviso tipo="error" role="alert">
          {general}
        </Aviso>
      ) : null}
      {ok ? <MensajeOk>Guardamos tu color. Tu página lo usa desde la próxima vez que se abra.</MensajeOk> : null}
      {readOnly ? null : (
        <button
          type="button"
          className="btn btn--tinta self-start"
          onClick={save}
          disabled={pending || (valid && normalized === saved)}
          aria-busy={pending || undefined}
        >
          {pending ? "Guardando…" : "Guardar color"}
        </button>
      )}
    </section>
  );
}

function Imagenes({ business, onChange }: { business: BusinessDto; onChange: (patch: Partial<BusinessDto>) => void }) {
  const { readOnly } = usePanel();
  const style = brandStyle({
    brand: business.brand.brandColor,
    brandForeground: business.brand.brandForeground,
    brandStrong: business.brand.brandStrong,
  });
  return (
    <div className="flex min-w-0 flex-col gap-6">
      <section aria-labelledby="logo" className="tarjeta">
        <h2 id="logo" className="text-subheading mb-3 font-semibold">
          Logo
        </h2>
        <ImageUpload
          endpoint="/api/v1/panel/business/images/logo"
          url={business.logoUrl}
          onChange={(logoUrl) => onChange({ logoUrl })}
          label="logo"
          help="JPG, PNG o WebP de hasta 2 MB. Mejor si es cuadrado. Sin logo, mostramos tus iniciales sobre tu color."
          disabled={readOnly}
          preview={(url) => (
            <span className="avatar avatar--xl" style={style}>
              {url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={url} alt={`Logo de ${business.name}`} width={64} height={64} />
              ) : (
                <span aria-label={`Sin logo: iniciales de ${business.name}`} role="img">
                  {initials(business.name)}
                </span>
              )}
            </span>
          )}
        />
      </section>
      <section aria-labelledby="portada" className="tarjeta">
        <h2 id="portada" className="text-subheading mb-3 font-semibold">
          Foto de portada <span className="opcional text-body">(opcional)</span>
        </h2>
        <ImageUpload
          endpoint="/api/v1/panel/business/images/cover"
          url={business.coverUrl}
          onChange={(coverUrl) => onChange({ coverUrl })}
          label="portada"
          help="Una foto horizontal de tu local o de tu trabajo. Se recorta a 16:9."
          disabled={readOnly}
          preview={(url) =>
            url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={url} alt={`Portada de ${business.name}`} className="imagen-portada" width={1600} height={900} />
            ) : (
              <div className="imagen-portada grid place-items-center border border-dashed border-control-border">
                <span className="t-muted text-small">Sin portada</span>
              </div>
            )
          }
        />
      </section>
    </div>
  );
}
