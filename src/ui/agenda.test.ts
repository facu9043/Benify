import { describe, expect, it } from "vitest";
import type { AgendaAppointmentDto } from "@/contracts/agenda";
import {
  armarGrilla,
  bloqueosDe,
  columnasCss,
  fueraDeHorario,
  horarioEnDia,
  hrefAgenda,
  inicioDeColumnas,
  leerParamsAgenda,
  lunesDe,
  minutosEn,
  proximoTurno,
  rangoHoras,
  resumenDia,
  separarCancelados,
} from "./agenda";

const DIA = "2026-12-29";
const iso = (dia: string, hora: string) => `${dia}T${hora}:00.000-03:00`;

function turno(id: string, desde: string, hasta: string, extra: Partial<AgendaAppointmentDto> = {}): AgendaAppointmentDto {
  return {
    id,
    version: "v",
    startsAt: iso(DIA, desde),
    endsAt: iso(DIA, hasta),
    status: "confirmado",
    source: "online",
    clientName: `Cliente ${id}`,
    service: { id: "s", name: "Corte", durationMin: 30 },
    professionalId: "p1",
    emailIssue: false,
    outsideHours: false,
    overTimeOff: false,
    can: { cancel: true, move: true, attendance: false },
    ...extra,
  };
}

describe("URL de la agenda", () => {
  it("lee día, vista, profesional y turno válidos e ignora lo demás", () => {
    const id = "0e42613b-43fc-4f83-a8f6-648a9fabce56";
    expect(leerParamsAgenda(new URLSearchParams(`dia=${DIA}&vista=semana&pro=${id}&turno=${id}`))).toEqual({
      dia: DIA,
      vista: "semana",
      pro: id,
      turno: id,
    });
    expect(leerParamsAgenda(new URLSearchParams("dia=29-12-2026&vista=mes&pro=x&turno=<script>"))).toEqual({
      dia: null,
      vista: "dia",
      pro: null,
      turno: null,
    });
  });

  it("arma el link sin parámetros vacíos", () => {
    expect(hrefAgenda({})).toBe("/panel/agenda");
    expect(hrefAgenda({ dia: DIA, vista: "dia" })).toBe(`/panel/agenda?dia=${DIA}`);
    expect(hrefAgenda({ dia: DIA, vista: "semana" })).toBe(`/panel/agenda?dia=${DIA}&vista=semana`);
  });

  it("la semana empieza el lunes", () => {
    expect(lunesDe("2026-12-29")).toBe("2026-12-28");
    expect(lunesDe("2026-12-28")).toBe("2026-12-28");
    expect(lunesDe("2027-01-03")).toBe("2026-12-28");
  });
});

describe("horas en el día (E8-01, E8-08)", () => {
  it("cuenta minutos en hora de Argentina aunque el instante venga en UTC", () => {
    expect(minutosEn(DIA, "2026-12-29T13:15:00.000Z")).toBe(10 * 60 + 15);
    expect(minutosEn(DIA, iso("2026-12-28", "23:30"))).toBe(-30);
    expect(minutosEn(DIA, iso("2026-12-30", "00:30"))).toBe(1440 + 30);
  });

  it("rotula el turno que cruza la medianoche en los dos días", () => {
    const t = { startsAt: iso("2026-12-29", "23:30"), endsAt: iso("2026-12-30", "00:30") };
    expect(horarioEnDia("2026-12-29", t)).toBe("23:30 – 00:30 (día siguiente)");
    expect(horarioEnDia("2026-12-30", t)).toBe("Viene de ayer, hasta 00:30");
    expect(horarioEnDia(DIA, { startsAt: iso(DIA, "10:00"), endsAt: iso(DIA, "10:45") })).toBe("10:00 – 10:45");
  });
});

describe("resumen del día (01.4)", () => {
  it("usa singular y plural y suma el próximo", () => {
    expect(resumenDia(1, 1, null)).toBe("1 turno · 1 cancelado");
    expect(resumenDia(9, 0, { hora: "14:00", cliente: "Micaela Ruiz", profesional: "Caro" })).toBe(
      "9 turnos · 0 cancelados · próximo: 14:00, Micaela Ruiz con Caro",
    );
  });

  it("el próximo es el primer confirmado que todavía no empezó, solo hoy", () => {
    const lista = [turno("a", "09:00", "10:00"), turno("b", "15:00", "16:00"), turno("c", "12:00", "13:00", { status: "asistio" })];
    const ahora = new Date(iso(DIA, "11:00"));
    expect(proximoTurno(DIA, DIA, ahora, lista)?.id).toBe("b");
    expect(proximoTurno(DIA, "2026-12-28", ahora, lista)).toBeNull();
  });
});

describe("cancelados (01.7, PP-9)", () => {
  it("van en su lugar si el horario está libre y aparte si otro turno lo ocupa", () => {
    const activos = [turno("a", "10:00", "11:00")];
    const libre = turno("c1", "12:00", "13:00", { status: "cancelado_por_cliente" });
    const tapado = turno("c2", "10:30", "11:30", { status: "cancelado_por_negocio" });
    const otroPro = turno("c3", "10:00", "11:00", { status: "cancelado_por_cliente", professionalId: "p2" });
    const { enLugar, aparte } = separarCancelados(activos, [libre, tapado, otroPro]);
    expect(enLugar.map((t) => t.id)).toEqual(["c1", "c3"]);
    expect(aparte.map((t) => t.id)).toEqual(["c2"]);
  });
});

describe("grilla que crece (PP-1) y carriles", () => {
  it("corta en cada hora y en cada borde de turno de 15, 30 y 45 minutos", () => {
    const piezas = [
      { id: "a", columna: "p1", desde: 600, hasta: 615 },
      { id: "b", columna: "p1", desde: 615, hasta: 645 },
      { id: "c", columna: "p2", desde: 600, hasta: 645 },
    ];
    const g = armarGrilla(["p1", "p2"], piezas, [], [540, 720]);
    expect(g.filas.map((f) => f.desde)).toEqual([540, 600, 615, 645, 660]);
    expect(g.filas.find((f) => f.desde === 600)?.alto).toBe(16);
    expect(g.piezas.get("c")).toEqual({ fila: 1, filas: 2, carril: 0, ancho: 1 });
    expect(g.piezas.get("a")).toEqual({ fila: 1, filas: 1, carril: 0, ancho: 1 });
  });

  it("un No vino encimado con el turno nuevo ocupa dos carriles; uno pegado al otro no", () => {
    const piezas = [
      { id: "novino", columna: "p1", desde: 600, hasta: 660 },
      { id: "nuevo", columna: "p1", desde: 615, hasta: 645 },
      { id: "despues", columna: "p1", desde: 660, hasta: 720 },
    ];
    const g = armarGrilla(["p1"], piezas, [], [540, 780]);
    expect(g.carriles.get("p1")).toBe(2);
    expect(g.piezas.get("novino")).toMatchObject({ carril: 0, ancho: 1 });
    expect(g.piezas.get("nuevo")).toMatchObject({ carril: 1, ancho: 1 });
    expect(g.piezas.get("despues")).toMatchObject({ carril: 0, ancho: 2 });
    expect(columnasCss(["p1"], g.carriles, 160)).toBe("56px minmax(160px, 0.5fr) minmax(160px, 0.5fr)");
    expect(columnasCss(["p1"], g.carriles, 400)).toBe("56px minmax(200px, 0.5fr) minmax(200px, 0.5fr)");
    expect(columnasCss(["p1"], new Map(), 110)).toBe("56px minmax(110px, 1fr)");
    expect(inicioDeColumnas(["p1", "p2"], new Map([["p1", 2]]))).toEqual(new Map([["p1", 2], ["p2", 4]]));
  });

  it("agrega un corte en la hora actual y recorta lo que sale del rango", () => {
    const g = armarGrilla(["p1"], [{ id: "x", columna: "p1", desde: -30, hasta: 30 }], [], [0, 120], 47);
    expect(g.filaDe(47)).not.toBeNull();
    expect(g.piezas.get("x")).toMatchObject({ fila: 0 });
  });

  it("el rango cubre horario y turnos, redondeado a horas en punto", () => {
    expect(rangoHoras([])).toEqual([540, 1140]);
    expect(rangoHoras([{ desde: 545, hasta: 1100 }, { desde: 1380, hasta: 1470 }])).toEqual([540, 1440]);
  });
});

describe("horario y bloqueos", () => {
  it("lo que queda fuera de los tramos de atención", () => {
    expect(fueraDeHorario([{ desde: 600, hasta: 780 }, { desde: 840, hasta: 1080 }], [540, 1140])).toEqual([
      { desde: 540, hasta: 600 },
      { desde: 780, hasta: 840 },
      { desde: 1080, hasta: 1140 },
    ]);
    expect(fueraDeHorario([], [540, 600])).toEqual([{ desde: 540, hasta: 600 }]);
  });

  it("bloqueos propios y del negocio, recortados al día", () => {
    const timeOff = [
      { id: "b1", professionalId: "p1", startsAt: iso(DIA, "13:00"), endsAt: iso(DIA, "14:00"), kind: "bloqueo" as const },
      { id: "b2", professionalId: null, startsAt: iso("2026-12-28", "00:00"), endsAt: iso("2027-01-04", "00:00"), kind: "vacaciones" as const },
      { id: "b3", professionalId: "p2", startsAt: iso(DIA, "09:00"), endsAt: iso(DIA, "10:00"), kind: "bloqueo" as const },
    ];
    const propios = bloqueosDe(timeOff, "p1", DIA);
    expect(propios.map((b) => [b.id, b.desde, b.hasta])).toEqual([
      ["b1", 780, 840],
      ["b2", 0, 1440],
    ]);
    expect(propios[1]!.hastaInstante).toBe(iso("2027-01-04", "00:00"));
  });
});
