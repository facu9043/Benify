// Solo para QA: hace creer al script que corre en una terminal interactiva.
if (process.argv[1]?.includes("crear-admin")) {
  Object.defineProperty(process.stdin, "isTTY", { value: true, configurable: true });
  Object.defineProperty(process.stdout, "isTTY", { value: true, configurable: true });
  process.stdin.setRawMode = () => process.stdin;
}
