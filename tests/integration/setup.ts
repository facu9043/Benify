import { createHash } from "node:crypto";
import { vi } from "vitest";
import { urlAs } from "../db/roles-url";

// La app de las pruebas corre como beni_app, igual que en local.
process.env.DATABASE_URL = urlAs(process.env.TEST_DATABASE_URL!, "beni_app");
process.env.BETTER_AUTH_URL = "http://localhost:3100";
process.env.BETTER_AUTH_SECRET = "secreto-solo-para-pruebas-de-integracion-0123456789";
process.env.CRON_SECRET = "cron-solo-para-pruebas";
delete process.env.TRUSTED_IP_HEADER;

// `revalidateTag` solo funciona dentro de un pedido de Next; acá se registran las llamadas.
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), cacheTag: vi.fn(), cacheLife: vi.fn() }));

/** Doble sin red de haveIBeenPwned: "filtrada" marca como comprometida cualquier contraseña. */
export type PwnedMode = "ok" | "filtrada" | "caida" | "colgada";

const state = globalThis as unknown as { pwnedMode: PwnedMode; pwnedRequests: string[]; pwnedPassword?: string };
state.pwnedMode = "ok";
state.pwnedRequests = [];

vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.startsWith("https://api.pwnedpasswords.com/range/")) throw new Error(`Red no permitida en pruebas: ${url}`);
  state.pwnedRequests.push(url);
  if (state.pwnedMode === "caida") return new Response("fuera de servicio", { status: 503 });
  if (state.pwnedMode === "colgada") return new Promise<Response>(() => {});
  let body = `${"0".repeat(35)}:0`;
  if (state.pwnedMode === "filtrada") {
    const hash = createHash("sha1").update(state.pwnedPassword!).digest("hex").toUpperCase();
    body = `${hash.slice(5)}:42`;
  }
  return new Response(body, { headers: { "content-type": "text/plain" } });
});
