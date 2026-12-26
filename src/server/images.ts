import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { ApiError, validationError } from "./http/errors";
import { readBytes } from "./http/route";
import { keyFromUrl, storage } from "./storage";

export const MAX_IMAGE_BYTES = 2 * 1024 * 1024;
const MULTIPART_OVERHEAD = 16 * 1024;
const MAX_PIXELS = 40_000_000;

export const IMAGE_SIZES = {
  logo: { width: 512, height: 512 },
  cover: { width: 1600, height: 900 },
  photo: { width: 512, height: 512 },
} as const;

const tooLarge = () => new ApiError(413, "FILE_TOO_LARGE", "La imagen no puede pesar más de 2 MB.");
const unsupported = () => new ApiError(415, "UNSUPPORTED_MEDIA_TYPE", "Subí una imagen JPG, PNG o WebP.");

export function detectImageType(bytes: Uint8Array): "jpeg" | "png" | "webp" | null {
  const starts = (signature: number[], at = 0) => signature.every((byte, i) => bytes[at + i] === byte);
  if (starts([0xff, 0xd8, 0xff])) return "jpeg";
  if (starts([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (starts([0x52, 0x49, 0x46, 0x46]) && starts([0x57, 0x45, 0x42, 0x50], 8)) return "webp";
  return null;
}

export async function readImageUpload(request: Request): Promise<Uint8Array> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.startsWith("multipart/form-data")) throw validationError({ file: "Enviá un formulario multipart" });
  const body = await readBytes(request, MAX_IMAGE_BYTES + MULTIPART_OVERHEAD);
  if (!body) throw tooLarge();
  let form: FormData;
  try {
    form = await new Response(body, { headers: { "content-type": contentType } }).formData();
  } catch {
    throw validationError({ file: "Formulario inválido" });
  }
  const file = form.get("file");
  if (!(file instanceof Blob)) throw validationError({ file: "Falta el archivo" });
  if (file.size > MAX_IMAGE_BYTES) throw tooLarge();
  return new Uint8Array(await file.arrayBuffer());
}

/** Valida por bytes mágicos, reprocesa a WebP sin metadatos y guarda. Devuelve la URL pública. */
export async function storeImage(businessId: string, bytes: Uint8Array, size: { width: number; height: number }) {
  if (!detectImageType(bytes)) throw unsupported();
  let output: Buffer;
  try {
    // rotate() aplica la orientación EXIF; sharp no copia metadatos salvo que se le pida.
    output = await sharp(bytes, { limitInputPixels: MAX_PIXELS })
      .rotate()
      .resize({ ...size, fit: "inside", withoutEnlargement: true })
      .webp({ quality: 82 })
      .toBuffer();
  } catch {
    throw unsupported();
  }
  const store = storage();
  const key = `${businessId}/${randomUUID()}.webp`;
  await store.put(key, output, "image/webp");
  return { key, url: store.publicUrl(key) };
}

/** Borra una imagen anterior. Un fallo acá no rompe el pedido: queda un archivo huérfano. */
export async function discardImage(url: string | null): Promise<void> {
  const key = keyFromUrl(url);
  if (!key) return;
  try {
    await storage().delete(key);
  } catch (error) {
    console.warn("[storage] no se pudo borrar una imagen anterior", (error as NodeJS.ErrnoException).code);
  }
}
