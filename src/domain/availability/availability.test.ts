import { describe, expect, it } from "vitest";
import { dayInZone, toZonedIso, zonedTime } from "../time";
import {
  checkStart,
  computeAvailability,
  dayStatus,
  rankByLoad,
  type AvailabilityInput,
  type AvailabilityProfessional,
  type AvailabilitySettings,
} from ".";

const TZ = "America/Argentina/Buenos_Aires";
// 2027-01-04 es lunes.
const MONDAY = "2027-01-04";
const at = (time: string, day = MONDAY) => zonedTime(day, time, TZ);

const settings: AvailabilitySettings = { slotIntervalMin: 30, bufferMin: 0, minAdvanceMin: 0, maxAdvanceDays: 30 };

const pro = (patch: Partial<AvailabilityProfessional> = {}): AvailabilityProfessional => ({
  id: "a",
  sortOrder: 0,
  displayName: "Ana",
  weekly: [{ weekday: 1, start: "09:00", end: "13:00" }],
  timeOff: [],
  busy: [],
  ...patch,
});

const input = (patch: Partial<AvailabilityInput> = {}): AvailabilityInput => ({
  now: at("08:00", "2027-01-01"),
  timeZone: TZ,
  fromDate: MONDAY,
  days: 1,
  service: { durationMin: 60 },
  settings,
  professionals: [pro()],
  ...patch,
});

const hours = (patch: Partial<AvailabilityInput> = {}) =>
  computeAvailability(input(patch))[0]!.slots.map((s) => toZonedIso(s.startsAt, patch.timeZone ?? TZ).slice(11, 16));

const busy = (from: string, to: string) => ({ startsAt: at(from), occupiedUntil: at(to) });
const off = (from: string, to: string) => ({ startsAt: at(from), endsAt: at(to) });

describe("grilla (HU-DIS-01, CL-03, CL-22)", () => {
  it("09:00–13:00, 60 min, grilla 30: el último inicio es 12:00", () => {
    expect(hours()).toEqual(["09:00", "09:30", "10:00", "10:30", "11:00", "11:30", "12:00"]);
  });

  it("las marcas se cuentan desde el inicio de cada tramo", () => {
    const weekly = [
      { weekday: 1, start: "09:10", end: "10:40" },
      { weekday: 1, start: "15:05", end: "16:35" },
    ];
    expect(hours({ professionals: [pro({ weekly })] })).toEqual(["09:10", "09:40", "15:05", "15:35"]);
  });

  it("un servicio más largo que el tramo no se ofrece", () => {
    expect(hours({ service: { durationMin: 241 } })).toEqual([]);
    expect(hours({ service: { durationMin: 240 } })).toEqual(["09:00"]);
  });

  it("un servicio no se reparte entre dos tramos contiguos", () => {
    const weekly = [
      { weekday: 1, start: "09:00", end: "10:00" },
      { weekday: 1, start: "10:00", end: "11:00" },
    ];
    expect(hours({ professionals: [pro({ weekly })] })).toEqual(["09:00", "10:00"]);
  });

  it("un día sin tramos no tiene huecos y está cerrado", () => {
    const [day] = computeAvailability(input({ fromDate: "2027-01-05" }));
    expect(dayStatus(day!)).toBe("closed");
  });
});

describe("turnos ocupados y buffer (HU-DIS-02, HU-DIS-03)", () => {
  it("rangos semiabiertos: se puede empezar cuando termina otro turno y terminar cuando empieza", () => {
    expect(hours({ professionals: [pro({ busy: [busy("10:00", "11:00")] })] })).toEqual(["09:00", "11:00", "11:30", "12:00"]);
  });

  it("el buffer tiene que caber en el tramo", () => {
    expect(hours({ settings: { ...settings, bufferMin: 15 } }).at(-1)).toBe("11:30");
    expect(hours({ settings: { ...settings, bufferMin: 30 } }).at(-1)).toBe("11:30");
  });

  it("el buffer del turno nuevo no puede pisar a otro turno", () => {
    // 09:00 + 60 + 15 = 10:15, pisa el turno de las 10:00.
    const professionals = [pro({ busy: [busy("10:00", "11:15")] })];
    expect(hours({ professionals, settings: { ...settings, bufferMin: 15 } })).toEqual(["11:30"]);
  });

  it("otro profesional sí puede a la misma hora", () => {
    const professionals = [pro({ busy: [busy("09:00", "13:00")] }), pro({ id: "b", displayName: "Beto" })];
    const [day] = computeAvailability(input({ professionals }));
    expect(day!.slots).toHaveLength(7);
    expect(day!.slots[0]!.professionalIds).toEqual(["b"]);
  });

  it("todo ocupado: el día está completo, no cerrado", () => {
    const [day] = computeAvailability(input({ professionals: [pro({ busy: [busy("09:00", "13:00")] })] }));
    expect(dayStatus(day!)).toBe("full");
  });
});

describe("bloqueos (HU-PRO-03..05)", () => {
  it("el servicio no pisa el bloqueo; puede terminar justo cuando empieza", () => {
    expect(hours({ professionals: [pro({ timeOff: [off("11:00", "12:00")] })] })).toEqual(["09:00", "09:30", "10:00", "12:00"]);
  });

  it("el buffer puede caer sobre un bloqueo (solo el servicio no puede)", () => {
    const professionals = [pro({ timeOff: [off("11:00", "13:00")] })];
    expect(hours({ professionals, settings: { ...settings, bufferMin: 30 } })).toEqual(["09:00", "09:30", "10:00"]);
  });

  it("un feriado (bloqueo del negocio, que llega en todos) cierra el día", () => {
    const holiday = [off("00:00", "23:59")];
    const professionals = [pro({ timeOff: holiday }), pro({ id: "b", timeOff: holiday })];
    const [day] = computeAvailability(input({ professionals }));
    expect(dayStatus(day!)).toBe("closed");
  });

  it("varios bloqueos que juntos tapan el tramo cierran el día", () => {
    const [day] = computeAvailability(
      input({ professionals: [pro({ timeOff: [off("11:00", "14:00"), off("08:00", "11:00")] })] }),
    );
    expect(dayStatus(day!)).toBe("closed");
  });

  it("si queda un resto donde no entra el servicio, el día está completo", () => {
    const [day] = computeAvailability(input({ professionals: [pro({ timeOff: [off("09:30", "13:00")] })] }));
    expect(dayStatus(day!)).toBe("full");
  });
});

describe("anticipación (HU-DIS-04, CL-04, CL-05)", () => {
  it("mínima 2 h a las 10:00: 12:00 se ofrece, 11:30 no", () => {
    const patch = { now: at("10:00"), settings: { ...settings, minAdvanceMin: 120 } };
    expect(hours(patch)).toEqual(["12:00"]);
  });

  it("un minuto después del borde, 12:00 ya no se ofrece", () => {
    expect(hours({ now: at("10:01"), settings: { ...settings, minAdvanceMin: 120 } })).toEqual([]);
  });

  it("máxima: entran hoy y los siguientes maxAdvanceDays - 1 días", () => {
    const now = at("08:00", "2027-01-04");
    const [inside] = computeAvailability(input({ now, fromDate: "2027-01-11", settings: { ...settings, maxAdvanceDays: 8 } }));
    const [outside] = computeAvailability(input({ now, fromDate: "2027-01-11", settings: { ...settings, maxAdvanceDays: 7 } }));
    expect(inside!.slots).toHaveLength(7);
    expect(outside!.slots).toEqual([]);
    expect(dayStatus(outside!)).toBe("closed");
  });

  it("los días pasados están cerrados", () => {
    const [day] = computeAvailability(input({ now: at("08:00", "2027-01-05") }));
    expect(dayStatus(day!)).toBe("closed");
  });

  it("a las 23:30 hora argentina (ya es el día siguiente en UTC) hoy sigue siendo hoy", () => {
    const now = at("23:30", "2027-01-03");
    expect(now.toISOString().startsWith("2027-01-04")).toBe(true);
    expect(dayInZone(now, TZ)).toBe("2027-01-03");
    const [day] = computeAvailability(input({ now, settings: { ...settings, maxAdvanceDays: 2 } }));
    expect(day!.slots).toHaveLength(7);
  });
});

describe("zona horaria con nombre (HU-DIS-05)", () => {
  it("Argentina: 09:00 local es 12:00 UTC", () => {
    expect(computeAvailability(input())[0]!.slots[0]!.startsAt.toISOString()).toBe("2027-01-04T12:00:00.000Z");
  });

  it("la misma hora local tiene otro instante según el offset del día", () => {
    const zone = "America/New_York";
    const weekly = [{ weekday: 1, start: "09:00", end: "10:00" }];
    const run = (date: string) =>
      computeAvailability(
        input({ timeZone: zone, fromDate: date, now: new Date("2027-03-01T00:00:00Z"), professionals: [pro({ weekly })] }),
      )[0]!.slots[0]!.startsAt.toISOString();
    expect(run("2027-03-08")).toBe("2027-03-08T14:00:00.000Z");
    expect(run("2027-03-15")).toBe("2027-03-15T13:00:00.000Z");
  });

  it("un tramo que cruza el salto de hora dura las horas reales", () => {
    const zone = "America/New_York";
    // 2027-03-14 es domingo y de 02:00 se pasa a 03:00: de 01:00 a 04:00 hay 2 horas.
    const weekly = [{ weekday: 0, start: "01:00", end: "04:00" }];
    expect(
      hours({ timeZone: zone, fromDate: "2027-03-14", now: new Date("2027-03-01T00:00:00Z"), professionals: [pro({ weekly })] }),
    ).toEqual(["01:00", "01:30", "03:00"]);
  });
});

describe('"cualquiera" y asignación (HU-DIS-07, decisión 21)', () => {
  it("lista a todos los libres, por sortOrder y nombre", () => {
    const professionals = [
      pro({ id: "z", sortOrder: 1, displayName: "Ana" }),
      pro({ id: "y", displayName: "Zoe" }),
      pro({ id: "x", displayName: "Beto", busy: [busy("09:00", "10:00")] }),
    ];
    const [day] = computeAvailability(input({ professionals }));
    expect(day!.slots[0]!.professionalIds).toEqual(["y", "z"]);
    expect(day!.slots.at(-1)!.professionalIds).toEqual(["x", "y", "z"]);
  });

  const dayStart = at("00:00");
  const dayEnd = at("00:00", "2027-01-05");

  it("gana el de menos turnos ese día", () => {
    const professionals = [pro({ busy: [busy("09:00", "10:00")] }), pro({ id: "b", displayName: "Beto" })];
    expect(rankByLoad(professionals, ["a", "b"], dayStart, dayEnd)).toEqual(["b", "a"]);
  });

  it("los turnos de otro día no cuentan", () => {
    const professionals = [
      pro({ displayName: "Ana", busy: [{ startsAt: at("09:00", "2027-01-05"), occupiedUntil: at("10:00", "2027-01-05") }] }),
      pro({ id: "b", displayName: "Beto" }),
    ];
    expect(rankByLoad(professionals, ["a", "b"], dayStart, dayEnd)).toEqual(["a", "b"]);
  });

  it("empate: orden alfabético es-AR (con tildes y ñ), después id", () => {
    const professionals = [
      pro({ id: "3", displayName: "Óscar" }),
      pro({ id: "4", displayName: "Nora" }),
      pro({ id: "2", displayName: "Ñata" }),
      pro({ id: "1", displayName: "Óscar" }),
    ];
    expect(rankByLoad(professionals, ["1", "2", "3", "4"], dayStart, dayEnd)).toEqual(["4", "2", "1", "3"]);
  });

  it("solo ordena a los candidatos", () => {
    expect(rankByLoad([pro(), pro({ id: "b" })], ["b"], dayStart, dayEnd)).toEqual(["b"]);
  });
});

describe("checkStart", () => {
  const check = (time: string, patch: Partial<AvailabilityInput> = {}) => checkStart(input(patch), at(time));

  it("libre: devuelve quiénes pueden", () => {
    expect(check("09:00")).toEqual({ ok: true, professionalIds: ["a"] });
  });

  it("fuera de la grilla, fuera de horario o en bloqueo", () => {
    expect(check("09:15")).toEqual({ ok: false, reason: "outside_hours" });
    expect(check("12:30")).toEqual({ ok: false, reason: "outside_hours" });
    expect(check("09:00", { professionals: [pro({ timeOff: [off("08:00", "10:00")] })] })).toEqual({
      ok: false,
      reason: "outside_hours",
    });
  });

  it("fuera de la anticipación mínima o máxima", () => {
    expect(check("09:00", { now: at("08:00"), settings: { ...settings, minAdvanceMin: 120 } })).toEqual({
      ok: false,
      reason: "outside_window",
    });
    expect(check("09:00", { settings: { ...settings, maxAdvanceDays: 3 } })).toEqual({ ok: false, reason: "outside_window" });
  });

  it("ocupado", () => {
    expect(check("09:00", { professionals: [pro({ busy: [busy("09:00", "10:00")] })] })).toEqual({
      ok: false,
      reason: "taken",
    });
  });
});

describe("rendimiento", () => {
  it("14 días × 10 profesionales × grilla de 10 min en menos de 50 ms", () => {
    const weekly = [0, 1, 2, 3, 4, 5, 6].flatMap((weekday) => [
      { weekday, start: "09:00", end: "13:00" },
      { weekday, start: "14:00", end: "20:00" },
    ]);
    const professionals = Array.from({ length: 10 }, (_, i) =>
      pro({
        id: String(i),
        displayName: `Profesional ${i}`,
        weekly,
        // 6 turnos por día y profesional.
        busy: Array.from({ length: 14 }, (_, d) =>
          [9, 10, 11, 15, 16, 18].map((hour) => {
            const startsAt = new Date(at(`${String(hour).padStart(2, "0")}:00`).getTime() + d * 86_400_000);
            return { startsAt, occupiedUntil: new Date(startsAt.getTime() + 45 * 60_000) };
          }),
        ).flat(),
      }),
    );
    const heavy = input({
      days: 14,
      service: { durationMin: 30 },
      settings: { ...settings, slotIntervalMin: 10 },
      professionals,
    });
    computeAvailability(heavy);
    const times = Array.from({ length: 5 }, () => {
      const started = performance.now();
      expect(computeAvailability(heavy)).toHaveLength(14);
      return performance.now() - started;
    }).sort((a, b) => a - b);
    console.log(`computeAvailability 14x10x10min: mediana ${times[2]!.toFixed(1)} ms`);
    expect(times[2]).toBeLessThan(50);
  });
});
