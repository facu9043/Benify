import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { config } from "dotenv";

config({ path: ".env.local", quiet: true });

/** Una línea por pregunta; con `hidden`, lo que se escribe no se muestra. */
function ask(question: string, hidden = false): Promise<string> {
  let muted = false;
  const output = new Writable({
    write(chunk, _encoding, done) {
      if (!muted) process.stdout.write(chunk);
      done();
    },
  });
  // Sin historial: nada de lo escrito queda disponible con las flechas.
  const rl = createInterface({ input: process.stdin, output, terminal: true, historySize: 0 });
  return new Promise((resolve, reject) => {
    rl.on("SIGINT", () => {
      rl.close();
      reject(new Error("Cancelado."));
    });
    rl.question(question, (answer) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(answer);
    });
    muted = hidden;
  });
}

async function main() {
  // La contraseña solo se escribe en una terminal: ni argumentos, ni variables, ni un archivo.
  if (process.argv.length > 2) throw new Error("Este comando no recibe argumentos: pregunta todo en pantalla.");
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error("Este comando es interactivo: ejecutalo en una terminal (PowerShell o Windows Terminal).");
  }
  const url = process.env.DATABASE_URL_OWNER;
  if (!url) throw new Error("Falta DATABASE_URL_OWNER (ver .env.example)");

  const { drizzle } = await import("drizzle-orm/postgres-js");
  const { default: postgres } = await import("postgres");
  const { z } = await import("zod");
  const { hasControlChars } = await import("../src/domain/text");
  const { isPasswordPwned } = await import("../src/server/security/pwned-passwords");
  const { createSuperAdmin, superAdminBlocker } = await import("../src/server/admin-bootstrap");

  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const db = drizzle(sql);
  try {
    let blocker = await superAdminBlocker(db);
    if (blocker) throw new Error(blocker);

    let email = "";
    while (!email) {
      const value = (await ask("Email: ")).trim().toLowerCase();
      if (z.email().max(254).safeParse(value).success) email = value;
      else console.log("Ingresá un email válido.");
    }
    blocker = await superAdminBlocker(db, email);
    if (blocker) throw new Error(blocker);

    let name = "";
    while (!name) {
      const value = (await ask("Nombre y apellido: ")).trim();
      if (value.length >= 1 && value.length <= 80 && !hasControlChars(value)) name = value;
      else console.log("El nombre tiene que tener entre 1 y 80 caracteres.");
    }

    let password = "";
    while (!password) {
      const value = await ask("Contraseña (10 caracteres o más, no se ve al escribir): ", true);
      if (value.length < 10 || value.length > 128) console.log("La contraseña tiene que tener entre 10 y 128 caracteres.");
      else if (await isPasswordPwned(value)) console.log("Esa contraseña apareció en filtraciones conocidas. Elegí otra.");
      else if ((await ask("Repetí la contraseña: ", true)) !== value) console.log("Las contraseñas no coinciden.");
      else password = value;
    }

    await createSuperAdmin(db, { email, name, password });
    const app = process.env.BETTER_AUTH_URL ?? "http://localhost:3100";
    console.log(`\nListo. Entrá en ${new URL("/ingresar", app)} con ese email.`);
    console.log("En el primer ingreso vas a configurar la verificación en dos pasos (necesitás una app de autenticación).");
  } finally {
    await sql.end();
    // Que la terminal quede libre al terminar.
    process.stdin.destroy();
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : "No se pudo crear el super-admin.");
  process.exit(1);
});
