"use client";

import { Check, CircleCheck, LoaderCircle } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { businessCategories, createBusinessSchema, type BusinessDto, type MeDto, type SlugCheckDto } from "@/contracts/business";
import { parseSlug } from "@/domain/slug";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, AvisoAltaBloqueada, BotonEnvio, type CreateBlockedReason, Campo, Cargando, ErrorCarga, Icono, MensajeError } from "@/ui/components";
import { slugify } from "@/ui/format";
import { signOut } from "../../_componentes/panel-shell";
import { CATEGORY_LABELS } from "@/ui/labels";
import { check, serverFields, type Fields } from "@/ui/validate";

type Category = (typeof businessCategories)[number];

type SlugState =
  | { kind: "empty" }
  | { kind: "checking" }
  | { kind: "free"; slug: string }
  | { kind: "taken" | "reserved" | "invalid"; slug: string }
  | { kind: "unknown"; message: string };

const FRIENDLY: Fields = {
  name: "Escribí el nombre del negocio, de 2 a 80 caracteres.",
  category: "Elegí el rubro.",
};

const SLUG_FORMAT = "Usá de 3 a 40 letras minúsculas, números o guiones, sin guion al principio ni al final.";

function suggestions(slug: string, category: Category | null): string[] {
  const base = slug.slice(0, 34).replace(/-+$/, "");
  const extra = category && category !== "otro" ? slugify(CATEGORY_LABELS[category]) : "turnos-online";
  return [`${base}-${extra}`.slice(0, 40).replace(/-+$/, ""), `${base}-2`, `${base}-oficial`].filter((s) => parseSlug(s).ok);
}

export function AltaNegocio() {
  const router = useRouter();
  const [me, setMe] = useState<MeDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);
  const [category, setCategory] = useState<Category | null>(null);
  const [phone, setPhone] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [blocked, setBlocked] = useState<CreateBlockedReason | null>(null);
  const [slugState, setSlugState] = useState<SlugState>({ kind: "empty" });
  const checkSeq = useRef(0);

  useEffect(() => {
    api
      .get<MeDto>("/api/v1/panel/me")
      .then((result) => {
        setMe(result);
        const prefill = result.ownerInvitationPrefill;
        if (prefill?.businessName) {
          setName(prefill.businessName);
          setSlug(slugify(prefill.businessName));
        }
        if (prefill?.category) setCategory(prefill.category);
      })
      .catch((error) => {
        if (error instanceof ApiError && error.status === 401) router.replace("/ingresar?siguiente=%2Fpanel%2Falta");
        else setLoadError(generalMessage(error));
      });
  }, [router]);

  useEffect(() => {
    const value = slug.trim().toLowerCase();
    const seq = (checkSeq.current += 1);
    if (!value) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSlugState({ kind: "empty" });
      return;
    }
    const local = parseSlug(value);
    if (!local.ok) {
      setSlugState({ kind: local.reason === "reserved" ? "reserved" : "invalid", slug: value });
      return;
    }
    setSlugState({ kind: "checking" });
    const timer = setTimeout(() => {
      api
        .get<SlugCheckDto>(`/api/v1/panel/business/slug-check?slug=${encodeURIComponent(value)}`)
        .then((result) => {
          if (seq !== checkSeq.current) return;
          setSlugState(result.available ? { kind: "free", slug: result.slug } : { kind: result.reason ?? "invalid", slug: result.slug });
        })
        .catch((error) => {
          if (seq !== checkSeq.current) return;
          setSlugState({
            kind: "unknown",
            message:
              error instanceof ApiError && error.status === 429
                ? "Probaste muchas direcciones seguidas. En un minuto lo revisamos de nuevo; igual podés seguir."
                : "No pudimos revisar si está libre. Lo vamos a revisar al crear el negocio.",
          });
        });
    }, 350);
    return () => clearTimeout(timer);
  }, [slug]);

  function onName(value: string) {
    setName(value);
    if (!slugEdited) setSlug(slugify(value));
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const input = {
      name,
      slug,
      category: category ?? undefined,
      phone: phone.trim() || null,
      whatsapp: whatsapp.trim() || null,
    };
    const result = check(createBusinessSchema, input, FRIENDLY);
    const problems: Fields = result.ok ? {} : { ...result.fields };
    const localSlug = parseSlug(slug);
    if (!localSlug.ok) problems.slug = localSlug.reason === "reserved" ? "Esa dirección está reservada. Probá con otra." : SLUG_FORMAT;
    else if (slugState.kind === "taken") problems.slug = "Esa dirección ya la usa otro negocio. Probá con otra.";
    setFields(problems);
    if (Object.keys(problems).length > 0) return;
    setPending(true);
    try {
      await api.post<BusinessDto>("/api/v1/panel/business", input);
      router.replace("/panel/agenda?bienvenida=1");
    } catch (error) {
      setPending(false);
      if (error instanceof ApiError && error.code === "SLUG_TAKEN") {
        setSlugState({ kind: "taken", slug: slug.trim().toLowerCase() });
        return setFields({ slug: "Esa dirección ya la usa otro negocio. Probá con otra." });
      }
      if (error instanceof ApiError && error.code === "OWNER_SUSPENDED") return setBlocked("suspended");
      if (error instanceof ApiError && error.code === "OWNER_INVITATION_REQUIRED") return setBlocked("invitation_required");
      if (error instanceof ApiError && error.status === 429) {
        return setGeneral("Creaste varios negocios en las últimas 24 horas. Para cuidar las direcciones, esperá hasta mañana para crear otro.");
      }
      const server = serverFields(error, FRIENDLY);
      if (Object.keys(server).length > 0) return setFields(server);
      setGeneral(generalMessage(error));
    }
  }

  if (loadError) return <ErrorCarga mensaje={loadError} onRetry={() => window.location.reload()} />;
  if (!me) return <Cargando />;

  const blockedReason: CreateBlockedReason | null = blocked ?? (me.canCreateBusiness ? null : (me.createBlockedReason ?? "suspended"));
  if (blockedReason) {
    const hasBusiness = me.memberships.length > 0;
    return (
      <>
        <h1 className="text-heading-sm">{hasBusiness ? "Crear otro negocio" : "Crear tu negocio"}</h1>
        <div className="mt-6">
          <AvisoAltaBloqueada motivo={blockedReason} />
        </div>
        <p className="mt-5 text-center">
          {hasBusiness ? (
            <Link className="enlace" href="/panel">
              Volver al panel
            </Link>
          ) : (
            <button type="button" className="enlace min-h-[44px]" onClick={() => void signOut()}>
              Cerrar sesión
            </button>
          )}
        </p>
      </>
    );
  }

  const origin = typeof window === "undefined" ? "" : window.location.host;
  const slugValue = slug.trim().toLowerCase();

  return (
    <>
      <p className="t-caption">Hola, {me.user.name.split(" ")[0]}</p>
      <h1 className="text-heading-sm mt-2">Contanos de tu negocio</h1>
      <p className="t-muted mt-1">Con esto armamos tu página de turnos. Lo podés cambiar después, salvo la dirección.</p>
      <form className="tarjeta mt-6 flex flex-col gap-5" onSubmit={onSubmit} noValidate>
        {general ? (
          <Aviso tipo="error" role="alert">
            {general}
          </Aviso>
        ) : null}
        <Campo label="Nombre del negocio" error={fields.name}>
          {(f) => (
            <input {...f} className="control" name="name" autoComplete="organization" value={name} onChange={(e) => onName(e.target.value)} maxLength={80} required />
          )}
        </Campo>

        <Campo
          label="Dirección de tu página"
          error={fields.slug}
          help={
            <>
              Así te encuentran: <span className="num break-all">{origin}/{slugValue || "tu-negocio"}</span>. Después no se puede cambiar.
            </>
          }
        >
          {(f) => (
            <input
              {...f}
              className="control"
              name="slug"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={slug}
              onChange={(e) => {
                setSlugEdited(true);
                setSlug(e.target.value);
              }}
              maxLength={40}
              required
            />
          )}
        </Campo>
        {!fields.slug ? <SlugStatus state={slugState} /> : null}
        {slugState.kind === "taken" ? (
          <div className="-mt-2 flex flex-wrap items-center gap-2">
            <span className="text-small t-muted">Probá con:</span>
            {suggestions(slugState.slug, category).map((s) => (
              <button
                key={s}
                type="button"
                className="btn btn--sec min-h-[44px] px-3.5 text-small"
                onClick={() => {
                  setSlugEdited(true);
                  setSlug(s);
                  setFields((current) => ({ ...current, slug: "" }));
                }}
              >
                {s}
              </button>
            ))}
          </div>
        ) : null}

        <fieldset className="grupo-campos" aria-describedby={fields.category ? "rubro-error" : undefined}>
          <legend>Rubro</legend>
          <div className="opciones-chip">
            {businessCategories.map((value) => (
              <label key={value} className="opcion-chip">
                <input type="radio" name="category" value={value} checked={category === value} onChange={() => setCategory(value)} />
                <span>
                  <Icono icon={Check} small />
                  {CATEGORY_LABELS[value]}
                </span>
              </label>
            ))}
          </div>
          {fields.category ? (
            <div className="mt-2">
              <MensajeError id="rubro-error">{fields.category}</MensajeError>
            </div>
          ) : null}
        </fieldset>

        <div className="flex flex-col gap-1">
          <p className="etiqueta">Contacto</p>
          <p className="ayuda">Cargá al menos uno. Tus clientes lo ven en tu página.</p>
        </div>
        <div className="-mt-2 grid gap-4 sm:grid-cols-2">
          <Campo label="WhatsApp" optional error={fields.whatsapp} help="Un celular, por ejemplo 11 5555-0000.">
            {(f) => (
              <input {...f} className="control num" type="tel" inputMode="tel" autoComplete="tel" name="whatsapp" value={whatsapp} onChange={(e) => setWhatsapp(e.target.value)} />
            )}
          </Campo>
          <Campo label="Teléfono" optional error={fields.phone} help="Puede ser un fijo, con código de área.">
            {(f) => (
              <input {...f} className="control num" type="tel" inputMode="tel" autoComplete="tel" name="phone" value={phone} onChange={(e) => setPhone(e.target.value)} />
            )}
          </Campo>
        </div>

        <BotonEnvio pendiente={pending} textoPendiente="Creando tu página…" className="btn btn--tinta btn--grande mt-1">
          Crear mi negocio
        </BotonEnvio>
      </form>
      {me.memberships.length > 0 ? (
        <p className="mt-5 text-center">
          <Link className="enlace" href="/panel">
            Volver al panel
          </Link>
        </p>
      ) : null}
    </>
  );
}

function SlugStatus({ state }: { state: SlugState }) {
  if (state.kind === "empty") return null;
  return (
    <div className="-mt-2" aria-live="polite">
      {state.kind === "checking" ? (
        <p className="msj-ok t-muted">
          <LoaderCircle aria-hidden="true" strokeWidth={1.75} className="icono motion-safe:animate-spin" />
          Revisando si está libre…
        </p>
      ) : state.kind === "free" ? (
        <p className="msj-ok">
          <Icono icon={CircleCheck} />
          <span>
            <b className="num font-medium">{state.slug}</b> está libre.
          </span>
        </p>
      ) : state.kind === "taken" ? (
        <MensajeError>Esa dirección ya la usa otro negocio.</MensajeError>
      ) : state.kind === "reserved" ? (
        <MensajeError>Esa dirección está reservada. Probá con otra.</MensajeError>
      ) : state.kind === "invalid" ? (
        <MensajeError>{SLUG_FORMAT}</MensajeError>
      ) : state.kind === "unknown" ? (
        <p className="ayuda">{state.message}</p>
      ) : null}
    </div>
  );
}
