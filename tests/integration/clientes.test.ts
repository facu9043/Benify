import { readFileSync } from "node:fs";
import postgres from "postgres";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { findOrCreateClientByPhone } from "@/server/repos/clients";
import { createBusiness, createClient, openSql, type Sql } from "../db/helpers";
import { urlAs } from "../db/roles-url";

let sql: Sql;
let businessId: string;

beforeAll(async () => {
  sql = openSql(5);
  businessId = await createBusiness(sql);
});
afterAll(async () => {
  await sql.end();
});

const rows = (business: string) =>
  sql<{ phone_e164: string; phone_key: string }[]>`
    select phone_e164, phone_key from client where business_id = ${business} order by phone_e164`;

describe("D-39: ficha única por teléfono", () => {
  it("CA-TEL-07: el mismo número con y sin 9 da la misma ficha y conserva el +549", async () => {
    const business = await createBusiness(sql);
    const first = await findOrCreateClientByPhone(business, "+54 9 11 5555 0000", { name: "Ana" });
    const second = await findOrCreateClientByPhone(business, "+54 11 5555-0000", { name: "Otro nombre" });
    expect([first.created, second.created]).toEqual([true, false]);
    expect(second.client).toEqual(first.client);
    expect(await rows(business)).toEqual([{ phone_e164: "+5491155550000", phone_key: "1155550000" }]);
  });

  it("CA-TEL-08: una ficha cargada sin 9 se encuentra al escribirlo como celular, sin duplicar", async () => {
    const business = await createBusiness(sql);
    const first = await findOrCreateClientByPhone(business, "+54 11 4555-1234", { name: "Beto" });
    const second = await findOrCreateClientByPhone(business, "011 15 4555-1234", { name: "Beto" });
    expect(second.client.id).toBe(first.client.id);
    expect(await rows(business)).toEqual([{ phone_e164: "+541145551234", phone_key: "1145551234" }]);
  });

  it("cada negocio tiene sus fichas", async () => {
    const [one, two] = [await createBusiness(sql), await createBusiness(sql)];
    const a = await findOrCreateClientByPhone(one, "11 5555-0000", { name: "Ana" });
    const b = await findOrCreateClientByPhone(two, "11 5555-0000", { name: "Ana" });
    expect(a.client.id).not.toBe(b.client.id);
  });

  it("pedidos simultáneos crean una sola ficha", async () => {
    const business = await createBusiness(sql);
    const results = await Promise.all(
      ["11 5555-0000", "+54 11 5555-0000", "+54 9 11 5555 0000", "011 15 5555-0000"].map((phone) =>
        findOrCreateClientByPhone(business, phone, { name: "Ana" }),
      ),
    );
    expect(new Set(results.map((r) => r.client.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
  });

  it("sin código de área da VALIDATION_ERROR y no crea nada", async () => {
    await expect(findOrCreateClientByPhone(businessId, "5555-0000", { name: "Ana" })).rejects.toMatchObject({
      status: 400,
      code: "VALIDATION_ERROR",
    });
    expect(await rows(businessId)).toEqual([]);
  });

  it("la base rechaza una segunda ficha del mismo número aunque se inserte a mano", async () => {
    await createClient(sql, businessId, "+5491155550000");
    await expect(createClient(sql, businessId, "+541155550000")).rejects.toMatchObject({
      constraint_name: "client_business_phone_key_uk",
    });
  });
});

describe("migración 0006 con datos existentes", () => {
  const statements = readFileSync("drizzle/0006_cliente_phone_key.sql", "utf8").split("--> statement-breakpoint");

  /** Deja `client` como antes de la migración, carga `phones`, la aplica y deshace todo. */
  async function migrate(phones: string[]) {
    const owner = postgres(urlAs(process.env.TEST_DATABASE_URL!, "beni_owner"), { max: 1, onnotice: () => {} });
    const rollback = new Error("rollback");
    let result: unknown;
    try {
      await owner.begin(async (tx) => {
        await tx.unsafe(`alter table client drop column phone_key`);
        // La 0006 corre antes de que existan fichas sin teléfono (0011). Se deshace con el rollback.
        await tx.unsafe(`truncate client cascade`);
        const [business] = await tx<{ id: string }[]>`
          insert into business (slug, name, category) values ('be-migracion', 'Migración', 'otro') returning id`;
        for (const phone of phones) {
          await tx`insert into client (business_id, name, phone_e164) values (${business!.id}, 'Demo', ${phone})`;
        }
        try {
          for (const statement of statements) await tx.unsafe(statement);
          result = await tx`select phone_key from client where business_id = ${business!.id} order by phone_key`;
        } catch (error) {
          result = error;
        }
        throw rollback;
      });
    } catch (error) {
      if (error !== rollback) throw error;
    } finally {
      await owner.end();
    }
    return result;
  }

  it("completa las filas existentes", async () => {
    expect(await migrate(["+5491155550000", "+541145551234"])).toEqual([
      { phone_key: "1145551234" },
      { phone_key: "1155550000" },
    ]);
  });

  it("con repetidos falla con un mensaje claro, sin teléfonos en el texto", async () => {
    const error = (await migrate(["+5491155550000", "+541155550000"])) as Error;
    expect(error.message).toContain("Hay clientes repetidos por teléfono");
    expect(error.message).toContain("No se borró nada");
    expect(error.message).not.toContain("1155550000");
  });
});
