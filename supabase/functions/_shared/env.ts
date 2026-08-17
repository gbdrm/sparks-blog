/** Reads an optional secret. Empty strings count as unset so a blank dashboard
 *  field disables a network instead of half-configuring it. */
export function env(name: string): string | undefined {
  const value = Deno.env.get(name);
  return value && value.trim() !== "" ? value.trim() : undefined;
}

/** Reads a secret that the function cannot run without. */
export function requireEnv(name: string): string {
  const value = env(name);
  if (!value) throw new Error(`Missing required secret: ${name}`);
  return value;
}

/** Comma-separated numeric list, e.g. TELEGRAM_ALLOWED_USER_IDS="123,456". */
export function envIdList(name: string): number[] {
  return (env(name) ?? "")
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((id) => Number.isFinite(id) && id !== 0);
}

/** Public base URL of the blog, used to link syndicated copies back to the canonical post. */
export function siteUrl(): string {
  return (env("SITE_URL") ?? "").replace(/\/+$/, "");
}
