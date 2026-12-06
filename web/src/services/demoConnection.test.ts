import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { demoPlanningAvailable, localDemoApiUrl } from "./demoConnection";
import { demoLivePlanningConfigured } from "./firebase";

vi.mock("./firebase", () => ({ demoLivePlanningConfigured: vi.fn(() => false) }));

beforeEach(() => {
  vi.stubEnv("DEV", true);
  vi.stubEnv("VITE_PCOSINA_DEMO_LOCAL_API", "http://127.0.0.1:8001");
  vi.stubGlobal("window", { location: { hostname: "localhost" } });
  vi.mocked(demoLivePlanningConfigured).mockReturnValue(false);
});
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

describe("local demo transport boundary", () => {
  it("returns the explicitly configured loopback origin in local development", () => {
    expect(localDemoApiUrl()).toBe("http://127.0.0.1:8001");
    expect(demoPlanningAvailable()).toBe(true);
  });

  it("rejects the local override in production even on localhost", () => {
    vi.stubEnv("DEV", false);
    expect(localDemoApiUrl()).toBeNull();
    expect(demoPlanningAvailable()).toBe(false);
  });

  it("rejects local authentication bypass from remote and LAN pages", () => {
    for (const hostname of ["portfolio.example.com", "192.168.1.5", "127.0.0.1.example.com"]) {
      vi.stubGlobal("window", { location: { hostname } });
      expect(localDemoApiUrl()).toBeNull();
    }
  });

  it.each([
    "", "not-a-url", "https://127.0.0.1:8001", "http://planner.example.com:8001",
    "http://127.0.0.1.example.com:8001", "http://user:password@127.0.0.1:8001",
    "http://127.0.0.1:8001/api", "http://127.0.0.1:8001/?auth=disabled", "http://127.0.0.1:8001/#demo"
  ])("rejects an unsafe or nonexact backend URL: %s", (url) => {
    vi.stubEnv("VITE_PCOSINA_DEMO_LOCAL_API", url);
    expect(localDemoApiUrl()).toBeNull();
  });

  it("allows hosted planning only through the independently configured authenticated transport", () => {
    vi.stubEnv("DEV", false);
    vi.stubGlobal("window", { location: { hostname: "portfolio.example.com" } });
    vi.mocked(demoLivePlanningConfigured).mockReturnValue(true);
    expect(localDemoApiUrl()).toBeNull();
    expect(demoPlanningAvailable()).toBe(true);
  });
});
