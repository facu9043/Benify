import { readFileSync } from "node:fs";
import path from "node:path";
import { wcagContrast } from "culori";
import { describe, expect, it } from "vitest";
import { ownerNotificationKinds, type OwnerNotificationDto, type OwnerNotificationKind } from "@/contracts/owner-notifications";
import {
  agruparPorDia,
  combinar,
  destinoAviso,
  etiquetaAviso,
  etiquetaDia,
  ICONOS,
  marcarLeidos,
  nombreCampana,
  resumenNoLeidos,
  textoAviso,
  textoContador,
  TONOS,
} from "./avisos";
import { turnosEnPie } from "./labels";

const TURNO = {
  id: "8a821be3-fdc3-41c8-9347-31a49004329b",
  startsAt: "2026-12-30T17:00:00.000-03:00",
  clientName: "Pablo Díaz",
  status: "confirmado" as const,
  serviceName: "Corte y barba",
  professionalName: "Sofía",
};

function aviso(kind: OwnerNotificationKind, extra: Partial<OwnerNotificationDto> = {}): OwnerNotificationDto {
  return {
    id: `00000000-0000-4000-8000-${String(Math.floor(Math.random() * 1e12)).padStart(12, "0")}`,
    kind,
    data: kind === "prueba_extendida" ? { newEnd: "2027-02-02", trial: true } : {},
    createdAt: "2026-12-27T16:23:33.000-03:00",
    readAt: null,
    appointment: kind.startsWith("turno_") || kind === "email_no_enviado" ? TURNO : null,
    professional: kind === "profesional_se_unio" ? { id: "089cd774-e3ea-4fb1-b30e-2492193eafb6", name: "Sofía" } : null,
    ...extra,
  } as OwnerNotificationDto;
}

describe("contador de la campana", () => {
  it("oculto en 0, número hasta 9 y 9+ desde 10", () => {
    expect(textoContador(0)).toBeNull();
    expect(textoContador(1)).toBe("1");
    expect(textoContador(9)).toBe("9");
    expect(textoContador(10)).toBe("9+");
    expect(textoContador(250)).toBe("9+");
  });

  it("el nombre accesible lleva la cantidad real", () => {
    expect(nombreCampana(0)).toBe("Avisos");
    expect(nombreCampana(1)).toBe("Avisos, 1 sin leer");
    expect(nombreCampana(37)).toBe("Avisos, 37 sin leer");
  });
});

describe("textos por tipo", () => {
  it("cada tipo arma su texto con los datos resueltos", () => {
    expect(textoAviso(aviso("turno_reservado"))).toBe("Pablo Díaz reservó Corte y barba con Sofía para el miércoles 30 de diciembre a las 17:00.");
    expect(textoAviso(aviso("turno_cancelado_cliente"))).toBe(
      "Pablo Díaz canceló su turno de Corte y barba con Sofía del miércoles 30 de diciembre a las 17:00. El horario quedó libre.",
    );
    expect(textoAviso(aviso("turno_reprogramado_cliente"))).toBe(
      "Pablo Díaz cambió el horario de su turno de Corte y barba: ahora es el miércoles 30 de diciembre a las 17:00 con Sofía.",
    );
    expect(textoAviso(aviso("email_no_enviado"))).toBe(
      "No pudimos mandarle el email a Pablo Díaz por su turno del miércoles 30 de diciembre a las 17:00. Avisale vos o reenvialo desde el turno.",
    );
    expect(textoAviso(aviso("profesional_se_unio"))).toBe("Sofía aceptó la invitación y ya es parte de tu equipo.");
    expect(textoAviso(aviso("negocio_suspendido"))).toBe(
      "Tu negocio quedó suspendido. La página no toma reservas nuevas y el panel queda solo para ver. Los turnos ya reservados siguen en pie.",
    );
    expect(textoAviso(aviso("negocio_reactivado"))).toBe("Tu negocio volvió a estar activo: ya toma reservas y podés hacer cambios en el panel.");
  });

  it("prueba_extendida cambia según data.trial", () => {
    const prueba = aviso("prueba_extendida");
    const pago = aviso("prueba_extendida", { data: { newEnd: "2027-03-15", trial: false } } as Partial<OwnerNotificationDto>);
    expect(textoAviso(prueba)).toBe("Te extendimos la prueba gratis hasta el 02/02/2027.");
    expect(etiquetaAviso(prueba)).toBe("Prueba extendida");
    expect(textoAviso(pago)).toBe("Extendimos el vencimiento de tu negocio hasta el 15/03/2027.");
    expect(etiquetaAviso(pago)).toBe("Vencimiento extendido");
  });

  it("sin turno o sin profesional, texto genérico y sin destino", () => {
    for (const kind of ["turno_reservado", "turno_cancelado_cliente", "turno_reprogramado_cliente", "email_no_enviado"] as const) {
      const a = aviso(kind, { appointment: null });
      expect(textoAviso(a)).toMatch(/ya no está en la agenda\.$/);
      expect(destinoAviso(a)).toBeNull();
    }
    expect(textoAviso(aviso("profesional_se_unio", { professional: null }))).toBe("Un profesional aceptó la invitación y se sumó a tu equipo.");
  });

  it("'Cliente eliminado' se muestra tal cual llega", () => {
    const a = aviso("turno_reservado", { appointment: { ...TURNO, clientName: "Cliente eliminado" } });
    expect(textoAviso(a)).toMatch(/^Cliente eliminado reservó/);
  });
});

describe("destinos", () => {
  it("los de turnos abren el detalle en su día; el email, la sección de emails", () => {
    const dia = "/panel/agenda?dia=2026-12-30&turno=8a821be3-fdc3-41c8-9347-31a49004329b";
    expect(destinoAviso(aviso("turno_reservado"))).toBe(dia);
    expect(destinoAviso(aviso("turno_cancelado_cliente"))).toBe(dia);
    expect(destinoAviso(aviso("turno_reprogramado_cliente"))).toBe(dia);
    expect(destinoAviso(aviso("email_no_enviado"))).toBe(`${dia}&seccion=emails`);
  });

  it("el día del turno es el de Argentina aunque en UTC ya sea el siguiente", () => {
    const tarde = aviso("turno_reservado", { appointment: { ...TURNO, startsAt: "2026-12-30T23:30:00.000-03:00" } });
    expect(destinoAviso(tarde)).toContain("dia=2026-12-30");
  });

  it("profesional_se_unio lleva a Equipo; los del negocio no llevan a ningún lado", () => {
    expect(destinoAviso(aviso("profesional_se_unio"))).toBe("/panel/equipo");
    expect(destinoAviso(aviso("negocio_suspendido"))).toBeNull();
    expect(destinoAviso(aviso("negocio_reactivado"))).toBeNull();
    expect(destinoAviso(aviso("prueba_extendida"))).toBeNull();
  });
});

describe("agrupado por día", () => {
  it("Hoy, Ayer y fecha (con año si no es el actual), en hora argentina", () => {
    expect(etiquetaDia("2026-12-27", "2026-12-27")).toBe("Hoy");
    expect(etiquetaDia("2026-12-26", "2026-12-27")).toBe("Ayer");
    expect(etiquetaDia("2026-12-21", "2026-12-27")).toBe("Lunes 21 de diciembre");
    expect(etiquetaDia("2026-12-31", "2027-01-01")).toBe("Ayer");
    expect(etiquetaDia("2026-12-30", "2027-01-02")).toBe("Miércoles 30 de diciembre de 2026");
  });

  it("corta los grupos donde cambia el día argentino", () => {
    const grupos = agruparPorDia(
      [
        aviso("turno_reservado", { createdAt: "2026-12-27T10:00:00.000-03:00" }),
        aviso("turno_reservado", { createdAt: "2026-12-27T00:10:00.000-03:00" }),
        aviso("turno_reservado", { createdAt: "2026-12-26T23:50:00.000-03:00" }),
        aviso("turno_reservado", { createdAt: "2026-12-20T12:00:00.000-03:00" }),
      ],
      "2026-12-27",
    );
    expect(grupos.map((g) => [g.titulo, g.avisos.length])).toEqual([
      ["Hoy", 2],
      ["Ayer", 1],
      ["Domingo 20 de diciembre", 1],
    ]);
  });
});

describe("resumen con muchos avisos", () => {
  const porTipo = (cambios: Partial<Record<OwnerNotificationKind, number>>) =>
    Object.fromEntries(ownerNotificationKinds.map((k) => [k, cambios[k] ?? 0])) as Record<OwnerNotificationKind, number>;

  it("no aparece con menos de 10 sin leer", () => {
    expect(resumenNoLeidos({ unread: 9, unreadByKind: porTipo({ turno_reservado: 9 }) })).toEqual([]);
  });

  it("con 10 o más, una línea por tipo con plural y lo urgente primero", () => {
    const lineas = resumenNoLeidos({
      unread: 16,
      unreadByKind: porTipo({ turno_reservado: 12, turno_cancelado_cliente: 1, email_no_enviado: 2, profesional_se_unio: 1 }),
    });
    expect(lineas.map((l) => l.texto)).toEqual(["2 emails sin enviar", "1 cancelación", "12 reservas nuevas", "1 alta en el equipo"]);
  });
});

describe("lista", () => {
  it("combinar: sin repetidos, lo nuevo pisa a lo viejo y queda en el orden de la API", () => {
    const a = aviso("turno_reservado", { id: "00000000-0000-4000-8000-00000000000a", createdAt: "2026-12-27T10:00:00.000-03:00" });
    const b = aviso("turno_reservado", { id: "00000000-0000-4000-8000-00000000000b", createdAt: "2026-12-27T10:00:00.000-03:00" });
    const c = aviso("turno_reservado", { id: "00000000-0000-4000-8000-00000000000c", createdAt: "2026-12-27T11:00:00.000-03:00" });
    const leidoA = { ...a, readAt: "2026-12-27T12:00:00.000-03:00" };
    const lista = combinar([a, b], [c, leidoA]);
    expect(lista.map((x) => x.id.slice(-1))).toEqual(["c", "b", "a"]);
    expect(lista.find((x) => x.id === a.id)?.readAt).toBe(leidoA.readAt);
  });

  it("marcar leídos solo toca los pedidos y conserva una lectura anterior", () => {
    const viejo = "2026-12-01T10:00:00.000-03:00";
    const items = [aviso("turno_reservado"), aviso("negocio_suspendido"), aviso("negocio_reactivado", { readAt: viejo })];
    const uno = marcarLeidos(items, new Set([items[0]!.id]), "ahora");
    expect(uno.map((x) => x.readAt)).toEqual(["ahora", null, viejo]);
    expect(marcarLeidos(items, "todos", "ahora").map((x) => x.readAt)).toEqual(["ahora", "ahora", viejo]);
  });
});

describe("paleta de la campanita (direccion-de-arte.md §11)", () => {
  const PAPER = "#ffffff";
  const SURFACE_ALT = "#fafafa";

  it("cada tipo tiene color, ícono y etiqueta; texto AA sobre paper, surface-alt y su tinte", () => {
    for (const kind of ownerNotificationKinds) {
      const { color, tinte } = TONOS[kind];
      expect(ICONOS[kind], kind).toBeDefined();
      expect(wcagContrast(color, PAPER), `${kind} sobre paper`).toBeGreaterThanOrEqual(4.5);
      expect(wcagContrast(color, SURFACE_ALT), `${kind} sobre surface-alt`).toBeGreaterThanOrEqual(4.5);
      expect(wcagContrast(color, tinte), `${kind} sobre su tinte`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("el rojo es solo de lo negativo, y esos tres se distinguen por ícono y etiqueta", () => {
    const rojos = ownerNotificationKinds.filter((k) => TONOS[k].color === "#c4000a");
    expect(rojos.sort()).toEqual(["email_no_enviado", "negocio_suspendido", "turno_cancelado_cliente"]);
    expect(new Set(rojos.map((k) => ICONOS[k])).size).toBe(3);
    expect(new Set(rojos.map((k) => textoAviso(aviso(k)).slice(0, 20))).size).toBe(3);
    const otros = ownerNotificationKinds.filter((k) => !rojos.includes(k)).map((k) => TONOS[k].color);
    expect(new Set(otros).size).toBe(otros.length);
  });

  it("globals.css usa los mismos colores", () => {
    const css = readFileSync(path.join(process.cwd(), "src", "app", "globals.css"), "utf8");
    for (const kind of ownerNotificationKinds) {
      const { color, tinte } = TONOS[kind];
      expect(css, kind).toContain(`.aviso-tipo--${kind} { --aviso: ${color}; --aviso-tinte: ${tinte}; }`);
    }
  });
});

describe("plural de la ventana Suspender (§C)", () => {
  it("0, 1 y N", () => {
    expect(turnosEnPie(0)).toBe("no hay turnos confirmados de hoy en adelante");
    expect(turnosEnPie(1)).toBe("1 confirmado de hoy en adelante");
    expect(turnosEnPie(2)).toBe("2 confirmados de hoy en adelante");
    expect(turnosEnPie(15)).toBe("15 confirmados de hoy en adelante");
  });
});
