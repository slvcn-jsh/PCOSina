export const DEMO_UID = "portfolio-demo";

export function isPortfolioDemo(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("demo") === "1";
}

/** Explicit presentation mode only; it never changes planning or account access. */
export function isPortfolioEmbed(): boolean {
  return isPortfolioDemo() && new URLSearchParams(window.location.search).get("embed") === "1";
}
