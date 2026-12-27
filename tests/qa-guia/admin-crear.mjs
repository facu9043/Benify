// Maneja `npm run admin:crear` sin terminal real: el preload marca stdin/stdout como TTY y este
// script contesta cada pregunta por una tubería. Uso: node admin-crear.mjs <carpeta> <archivo de respuestas JSON>
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";

const [dir, answersFile] = process.argv.slice(2);
const answers = JSON.parse(readFileSync(answersFile, "utf8"));
const preload = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), "fake-tty.mjs")).href;
const child = spawn("npm run admin:crear", {
  cwd: dir,
  shell: true,
  env: { ...process.env, NODE_OPTIONS: `--import ${preload}` },
});
let output = "";
let seen = 0;
const onData = (chunk) => {
  output += chunk;
  process.stdout.write(chunk);
  const prompts = output.match(/(Email|Nombre y apellido|Contraseña \([^)]*\)|Repetí la contraseña): /g) ?? [];
  while (seen < prompts.length && answers.length > 0) {
    seen += 1;
    const answer = answers.shift();
    setTimeout(() => child.stdin.write(`${answer}\n`), 300);
  }
};
child.stdout.on("data", onData);
child.stderr.on("data", onData);
const timer = setTimeout(() => child.kill(), 30_000);
child.on("exit", (code) => {
  clearTimeout(timer);
  console.log(`\n[exit ${code}]`);
  process.exit(0);
});
