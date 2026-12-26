import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { slugExists } from "@/server/services/slug-exists";
import { openSql, type Sql } from "../db/helpers";
import { newSlug } from "./fixtures";

let sql: Sql;
beforeAll(() => {
  sql = openSql(2);
});
afterAll(async () => {
  await sql.end();
});

const insert = (slug: string) => sql`insert into business (slug, name, category) values (${slug}, 'Negocio', 'barberia')`;

describe("slugExists con la base", () => {
  it("ve un negocio sin publicar igual que cualquier otro, y responde desde la caché", async () => {
    const slug = newSlug();
    await insert(slug);
    expect(await slugExists(slug)).toBe(true);
    await sql`delete from business where slug = ${slug}`;
    expect(await slugExists(slug)).toBe(true);
  });

  it("un slug libre da false y sigue así hasta que vence la caché negativa", async () => {
    const slug = newSlug();
    expect(await slugExists(slug)).toBe(false);
    await insert(slug);
    expect(await slugExists(slug)).toBe(false);
    await sql`delete from business where slug = ${slug}`;
  });
});
