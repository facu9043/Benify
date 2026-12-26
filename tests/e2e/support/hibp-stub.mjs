import { createHash } from "node:crypto";
import { appendFileSync, mkdirSync } from "node:fs";
import path from "node:path";

const COMPROMISED = "clave-filtrada-qa-0001";
const SERVICE_DOWN = "servicio-caido-qa-0001";
const LOG = path.join(process.cwd(), "test-results", "hibp-stub.log");
const sha1 = (value) => createHash("sha1").update(value).digest("hex").toUpperCase();

function log(line) {
  try {
    mkdirSync(path.dirname(LOG), { recursive: true });
    appendFileSync(LOG, `${line}\n`);
  } catch {
    /* sin log no se rompe la app */
  }
}

const originalFetch = globalThis.fetch;
globalThis.fetch = async function stubbedFetch(input, init) {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  const match = /^https:\/\/api\.pwnedpasswords\.com\/range\/([0-9A-Fa-f]+)$/.exec(url);
  if (!match) return originalFetch(input, init);
  const prefix = match[1].toUpperCase();
  log(`REQUEST prefix=${prefix} length=${prefix.length}`);
  if (prefix === sha1(SERVICE_DOWN).slice(0, 5)) return new Response("servicio caido", { status: 503 });
  const padding = "0000000000000000000000000000000000A:0\r\n";
  const body = prefix === sha1(COMPROMISED).slice(0, 5) ? `${sha1(COMPROMISED).slice(5)}:42\r\n${padding}` : padding;
  return new Response(body, { status: 200 });
};

const originalWarn = console.warn;
console.warn = function stubbedWarn(...args) {
  const text = args.map(String).join(" ");
  if (text.includes("haveIBeenPwned")) log(`WARN ${text}`);
  return originalWarn.apply(console, args);
};
