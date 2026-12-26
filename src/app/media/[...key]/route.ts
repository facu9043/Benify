import { storage } from "@/server/storage";

interface KeyContext {
  params: Promise<{ key: string[] }>;
}

export async function GET(_request: Request, context: KeyContext) {
  const { key } = await context.params;
  const bytes = await storage().read(key.join("/"));
  if (!bytes) return new Response(null, { status: 404, headers: { "X-Content-Type-Options": "nosniff" } });
  return new Response(bytes, {
    headers: {
      "Content-Type": "image/webp",
      "X-Content-Type-Options": "nosniff",
      // La clave es aleatoria y cambia con cada subida.
      "Cache-Control": "public, max-age=31536000, immutable",
    },
  });
}
