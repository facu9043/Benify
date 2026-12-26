import { describe, expect, it } from "vitest";
import { bookingConfirmationEmail, newBookingEmail, ownerInvitationEmail, type BookingEmailData } from "./templates";

const data: BookingEmailData = {
  businessName: "Demo",
  serviceName: "Corte",
  professionalName: "Ana",
  when: "lunes 4 de enero de 2027, 10:00",
  durationMin: 30,
  priceCents: null,
  address: null,
  phone: "+541145551234",
  cancelLimitHours: 0,
};

describe("teléfonos en los emails (QA-E6-03)", () => {
  it("el del negocio se muestra como en el panel", () => {
    for (const [guardado, visible] of [
      ["+541145551234", "+54 11 4555-1234"],
      ["+5491155550000", "+54 9 11 5555-0000"],
    ] as const) {
      const mail = bookingConfirmationEmail("a@example.com", { ...data, phone: guardado });
      expect(mail.text).toContain(`Teléfono del negocio: ${visible}`);
      expect(mail.html).toContain(visible);
      expect(mail.text).not.toContain(guardado);
    }
  });

  it("el del cliente, en el aviso al negocio, también", () => {
    const mail = newBookingEmail("a@example.com", { ...data, clientName: "Berta", clientPhone: "+5491155550000", comment: null });
    expect(mail.text).toContain("Cliente: Berta (+54 9 11 5555-0000)");
  });
});

describe("invitación de dueño", () => {
  const url = "http://localhost:3100/invitacion-negocio/abc";

  it("trae asunto, botón, link visible y texto plano; cambia según haya cuenta", () => {
    const fresh = ownerInvitationEmail("a@example.com", "Ana", url, false);
    expect(fresh.subject).toBe("Te invitaron a BENi");
    expect(fresh.text).toContain("Hola Ana,");
    expect(fresh.text).toContain("para crear tu cuenta");
    expect(fresh.text).toContain(`Aceptar la invitación: ${url}`);
    expect(fresh.html).toContain(`href="${url}"`);
    expect(fresh.html).toContain(`<br>${url}</p>`);
    const existing = ownerInvitationEmail("a@example.com", null, url, true);
    expect(existing.text.startsWith("Hola,\n")).toBe(true);
    expect(existing.text).toContain("ingresá con tu contraseña de siempre");
  });

  it("el nombre no puede meter etiquetas ni links (RNF-INV-08)", () => {
    expect(ownerInvitationEmail("a@example.com", "<b>Ana</b> Paz", url, false).html).not.toContain("<b>");
    for (const name of ["Entrá a http://evil.example", "www.evil.example", "evil.com", "a@evil.com", "ver evil.io/x"]) {
      const mail = ownerInvitationEmail("a@example.com", name, url, false);
      expect(mail.text.startsWith("Hola,\n"), name).toBe(true);
      expect(mail.html, name).not.toContain("evil");
    }
    expect(ownerInvitationEmail("a@example.com", "María J. Pérez", url, false).text).toContain("Hola María J. Pérez,");
  });
});
