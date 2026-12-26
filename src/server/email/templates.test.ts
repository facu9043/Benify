import { describe, expect, it } from "vitest";
import { bookingConfirmationEmail, newBookingEmail, type BookingEmailData } from "./templates";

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
