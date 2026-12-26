export function appOrigin(): string {
  const url = process.env.BETTER_AUTH_URL;
  if (!url) throw new Error("Falta BETTER_AUTH_URL (ver .env.example)");
  return new URL(url).origin;
}
