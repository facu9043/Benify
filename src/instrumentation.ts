// Next llama a register() al arrancar el servidor, no durante `next build`.
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { enforceProductionConfig } = await import("./server/startup");
  enforceProductionConfig();
}
