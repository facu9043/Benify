export function urlAs(baseUrl: string, user: "beni_owner" | "beni_app"): string {
  const url = new URL(baseUrl);
  url.username = user;
  const password = user === "beni_owner" ? process.env.BENI_OWNER_PASSWORD : process.env.BENI_APP_PASSWORD;
  url.password = password ?? `${user}_dev_only`;
  return url.toString();
}
