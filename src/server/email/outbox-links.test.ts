import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { latestOutboxLinks, linksInText } from "./outbox-links";

let dir: string;

const save = (name: string, to: string, text: string) =>
  writeFile(path.join(dir, name), JSON.stringify({ to, subject: name, html: '<a href="https://html.test/?a=1&amp;b=2">x</a>', text }, null, 2));

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "beni-outbox-"));
  await save("2026-01-02T10-00-00-000Z-b.json", "Amigo@Example.com", "Hola\n\nAceptar: http://127.0.0.1:3100/invitacion/abc_-1\n\nEl link vence en 24 horas.");
  await save("2026-01-01T10-00-00-000Z-z.json", "amigo@example.com", "Viejo: http://127.0.0.1:3100/viejo");
  await save("2026-01-03T10-00-00-000Z-a.json", "otra@example.com", "Uno: http://127.0.0.1:3100/uno?a=1&b=2\n\nDos: http://127.0.0.1:3100/dos");
});

afterAll(() => rm(dir, { recursive: true, force: true }));

describe("linksInText", () => {
  it("corta en saltos de línea y comillas, sin repetir", () => {
    expect(linksInText('a http://x.test/1\n\nb "http://x.test/2" http://x.test/1')).toEqual(["http://x.test/1", "http://x.test/2"]);
  });
});

describe("latestOutboxLinks", () => {
  it("toma el email más nuevo, con todos sus links y sin &amp;", async () => {
    expect((await latestOutboxLinks(dir))?.links).toEqual(["http://127.0.0.1:3100/uno?a=1&b=2", "http://127.0.0.1:3100/dos"]);
  });

  it("filtra por destinatario sin distinguir mayúsculas", async () => {
    expect((await latestOutboxLinks(dir, " AMIGO@example.com "))?.links).toEqual(["http://127.0.0.1:3100/invitacion/abc_-1"]);
  });

  it("devuelve null sin emails para esa dirección o sin carpeta", async () => {
    expect(await latestOutboxLinks(dir, "nadie@example.com")).toBeNull();
    expect(await latestOutboxLinks(path.join(dir, "no-existe"))).toBeNull();
  });

  it("no modifica la bandeja", async () => {
    const snapshot = async () => Promise.all((await readdir(dir)).map(async (n) => [n, await readFile(path.join(dir, n), "utf8")]));
    const before = await snapshot();
    await latestOutboxLinks(dir);
    expect(await snapshot()).toEqual(before);
  });
});
