"use client";

import { Check, MailCheck } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { businessCategories } from "@/contracts/business";
import { accessRequestSchema } from "@/contracts/owners";
import { api, ApiError, generalMessage } from "@/ui/api";
import { Aviso, BotonEnvio, Campo, Icono, MensajeError } from "@/ui/components";
import { CATEGORY_LABELS } from "@/ui/labels";
import { check, serverFields, type Fields } from "@/ui/validate";

type Category = (typeof businessCategories)[number];

const FRIENDLY: Fields = {
  name: "Escribí tu nombre y apellido, de 2 a 80 caracteres.",
  email: "Ingresá un email válido.",
  businessName: "Escribí el nombre de tu negocio, de 2 a 80 caracteres.",
  category: "Elegí un rubro.",
};

export const TOO_MANY_REQUESTS_MESSAGE = "Estamos recibiendo muchos pedidos. Probá de nuevo en un rato.";

/** HU-INV-02: el registro está cerrado; quien quiere usar BENi deja sus datos y espera la invitación. */
export function SolicitarAcceso() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [businessName, setBusinessName] = useState("");
  const [category, setCategory] = useState<Category | null>(null);
  const [website, setWebsite] = useState("");
  const [fields, setFields] = useState<Fields>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const done = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (sentTo) done.current?.focus();
  }, [sentTo]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const input = { name, email, businessName, category: category ?? undefined, website };
    const result = check(accessRequestSchema, input, FRIENDLY);
    if (!result.ok) return setFields(result.fields);
    setFields({});
    setPending(true);
    try {
      await api.post("/api/v1/access-requests", result.data);
      setSentTo(result.data.email);
    } catch (error) {
      setPending(false);
      if (error instanceof ApiError && error.status === 429) return setGeneral(TOO_MANY_REQUESTS_MESSAGE);
      const server = serverFields(error, FRIENDLY);
      if (Object.keys(server).length > 0) return setFields(server);
      setGeneral(generalMessage(error));
    }
  }

  return (
    <>
      <h1 className="text-heading-sm">Solicitar acceso</h1>
      <p className="t-muted mt-1">
        BENi funciona por invitación. Dejá tus datos y, si te habilitamos, te llega un email para crear tu cuenta.
      </p>
      {sentTo ? (
        <div className="tarjeta mt-6 flex items-start gap-3">
          <span className="estado__icono m-0 shrink-0">
            <Icono icon={MailCheck} />
          </span>
          <p ref={done} tabIndex={-1} role="status" className="text-body-lg outline-none">
            Recibimos tu pedido. Si te habilitamos, te va a llegar una invitación a{" "}
            <b className="font-medium break-all">{sentTo}</b>.
          </p>
        </div>
      ) : (
        <form className="tarjeta campos-16 mt-6 flex flex-col gap-4" onSubmit={onSubmit} noValidate>
          {general ? (
            <Aviso tipo="error" role="alert">
              {general}
            </Aviso>
          ) : null}
          <Campo label="Nombre y apellido" error={fields.name}>
            {(f) => (
              <input {...f} className="control" name="name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
            )}
          </Campo>
          <Campo label="Email" error={fields.email}>
            {(f) => (
              <input
                {...f}
                className="control"
                type="email"
                name="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                maxLength={254}
                required
              />
            )}
          </Campo>
          <Campo label="Nombre del negocio" error={fields.businessName}>
            {(f) => (
              <input
                {...f}
                className="control"
                name="businessName"
                autoComplete="organization"
                value={businessName}
                onChange={(e) => setBusinessName(e.target.value)}
                maxLength={80}
                required
              />
            )}
          </Campo>
          <fieldset className="grupo-campos" aria-describedby={fields.category ? "pedido-rubro-error" : undefined}>
            <legend>Rubro</legend>
            <div className="opciones-chip">
              {businessCategories.map((value) => (
                <label key={value} className="opcion-chip">
                  <input
                    type="radio"
                    name="category"
                    value={value}
                    checked={category === value}
                    onChange={() => setCategory(value)}
                  />
                  <span>
                    <Icono icon={Check} small />
                    {CATEGORY_LABELS[value]}
                  </span>
                </label>
              ))}
            </div>
            {fields.category ? (
              <div className="mt-2">
                <MensajeError id="pedido-rubro-error">{fields.category}</MensajeError>
              </div>
            ) : null}
          </fieldset>
          <div className="trampa" aria-hidden="true">
            <label htmlFor="pedido-website">No completes este campo</label>
            <input
              id="pedido-website"
              name="website"
              type="text"
              tabIndex={-1}
              autoComplete="off"
              value={website}
              onChange={(e) => setWebsite(e.target.value)}
            />
          </div>
          <BotonEnvio pendiente={pending} textoPendiente="Enviando…" className="btn btn--tinta btn--grande mt-1">
            Enviar pedido
          </BotonEnvio>
          <p className="ayuda">Usamos estos datos solo para responder tu pedido de acceso.</p>
        </form>
      )}
      <p className="mt-5 text-center">
        ¿Ya tenés cuenta?{" "}
        <Link className="enlace" href="/ingresar">
          Ingresar
        </Link>
      </p>
    </>
  );
}
