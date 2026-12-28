/**
 * Client address for rate limiting. The left end of X-Forwarded-For is written by
 * the caller, so only values set by the platform or the nearest proxy are used.
 */
export function getClientIp(headers: Headers): string {
  if (process.env.VERCEL) {
    const platform = headers.get("x-vercel-forwarded-for") ?? headers.get("x-real-ip");
    if (platform) return platform.split(",")[0].trim();
  }
  const chain = headers.get("x-forwarded-for")?.split(",") ?? [];
  return chain[chain.length - 1]?.trim() || "unknown";
}
