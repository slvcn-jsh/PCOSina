import { afterEach, describe, expect, it } from "vitest";
import { isPortfolioDemo, isPortfolioEmbed } from "./demoMode";

const originalUrl = window.location.href;
afterEach(() => { window.history.replaceState(null, "", originalUrl); });

describe("portfolio presentation mode", () => {
  it.each(["/", "/?embed=1", "/?demo=0&embed=1", "/?demo=true&embed=1", "/?demo=1&embed=0"])(
    "does not activate embedding for %s", (url) => {
      window.history.replaceState(null, "", url);
      expect(isPortfolioEmbed()).toBe(false);
    }
  );

  it("keeps the standalone preview unless embedding is explicitly selected", () => {
    window.history.replaceState(null, "", "/?demo=1");
    expect(isPortfolioDemo()).toBe(true);
    expect(isPortfolioEmbed()).toBe(false);
  });

  it("activates only the embed presentation while retaining normal demo behavior", () => {
    window.history.replaceState(null, "", "/?embed=1&demo=1#plan");
    expect(isPortfolioDemo()).toBe(true);
    expect(isPortfolioEmbed()).toBe(true);
  });
});
