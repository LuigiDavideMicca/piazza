// What this server calls itself, from PUBLIC_URL - never from a request.
// A card is named by an absolute address, and an instance without one, or
// with one that is more than a scheme and a host, has no card: as before,
// when only a PUBLIC_URL made an og:image.
export function publicOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    if ((url.protocol !== "https:" && url.protocol !== "http:") || url.username || url.password) return null;
    if (url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch {
    return null;
  }
}
