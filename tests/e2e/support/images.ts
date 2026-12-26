import { randomBytes } from "node:crypto";
import sharp from "sharp";

const gradient = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: { r: 29, g: 78, b: 216 } } });

export const realJpeg = (width = 800, height = 600) =>
  gradient(width, height)
    .withExif({ IFD0: { Copyright: "QA-EXIF-SECRETO", Artist: "QA Persona" } })
    .jpeg()
    .toBuffer();

export const realPng = (width = 640, height = 640) => gradient(width, height).png().toBuffer();

export const realWebp = (width = 300, height = 300) => gradient(width, height).webp().toBuffer();

export const noisyPng = (side = 1200) =>
  sharp(randomBytes(side * side * 3), { raw: { width: side, height: side, channels: 3 } })
    .png({ compressionLevel: 0 })
    .toBuffer();

export const fakeJpeg = () => Buffer.from("esto no es una imagen, solo texto con extension .jpg\n".repeat(20));

export const svgFile = () =>
  Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');

export const jpegMagicThenGarbage = () =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.from("basura-no-decodificable".repeat(40))]);

export const jpegMagicOversized = (bytes = 2 * 1024 * 1024 + 1024) =>
  Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(bytes)]);

export async function dimensions(bytes: Buffer) {
  const meta = await sharp(bytes).metadata();
  return { width: meta.width ?? 0, height: meta.height ?? 0, format: meta.format, exif: meta.exif };
}
