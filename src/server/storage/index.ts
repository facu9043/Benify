import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

export interface Storage {
  put(key: string, bytes: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  publicUrl(key: string): string;
}

const UUID = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
/** Única forma de clave que se guarda o se sirve: `{businessId}/{uuid}.webp`. */
const KEY_PATTERN = new RegExp(`^${UUID}/${UUID}\\.webp$`);
const MEDIA_PREFIX = "/media/";

export const isValidKey = (key: string) => KEY_PATTERN.test(key);

export function keyFromUrl(url: string | null): string | null {
  if (!url?.startsWith(MEDIA_PREFIX)) return null;
  const key = url.slice(MEDIA_PREFIX.length);
  return isValidKey(key) ? key : null;
}

/** Disco local (D-27), servido por GET /media/[...key]. */
export class LocalDiskStorage implements Storage {
  constructor(private readonly root = path.join(process.cwd(), ".data", "uploads")) {}

  private file(key: string): string {
    if (!isValidKey(key)) throw new Error("Clave de almacenamiento inválida");
    return path.join(this.root, ...key.split("/"));
  }

  async put(key: string, bytes: Uint8Array): Promise<void> {
    const file = this.file(key);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }

  async delete(key: string): Promise<void> {
    await rm(this.file(key), { force: true });
  }

  async read(key: string): Promise<Uint8Array<ArrayBuffer> | null> {
    if (!isValidKey(key)) return null;
    try {
      return new Uint8Array(await readFile(this.file(key)));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw error;
    }
  }

  publicUrl(key: string): string {
    return `${MEDIA_PREFIX}${key}`;
  }
}

export function storage(): Storage & Pick<LocalDiskStorage, "read"> {
  const driver = process.env.STORAGE_DRIVER ?? "local";
  if (driver !== "local") throw new Error(`STORAGE_DRIVER desconocido: ${driver}`);
  return new LocalDiskStorage();
}
