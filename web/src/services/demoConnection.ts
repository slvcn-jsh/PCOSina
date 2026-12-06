import { demoLivePlanningConfigured } from "./firebase";

/** Development transport is restricted to loopback on both sides and stripped
 * from production builds. Public demos always use Firebase + App Check. */
export function localDemoApiUrl(): string | null {
  if (!import.meta.env.DEV || typeof window === "undefined") return null;
  if (!["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname)) return null;
  const configured = import.meta.env.VITE_PCOSINA_DEMO_LOCAL_API?.trim();
  if (!configured) return null;
  try {
    const url = new URL(configured);
    if (url.protocol !== "http:" || !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
      || url.username || url.password || url.pathname !== "/" || url.search || url.hash) return null;
    return url.origin;
  } catch { return null; }
}

export function demoPlanningAvailable(): boolean {
  return Boolean(localDemoApiUrl()) || demoLivePlanningConfigured();
}
