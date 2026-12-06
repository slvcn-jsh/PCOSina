import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { defaultProfile, toBackendProfile } from "../domain/profile";

const firebase = vi.hoisted(() => {
  const normalUser = { getIdToken: vi.fn(async () => "normal-token") };
  const demoUser = { getIdToken: vi.fn(async () => "demo-token") };
  return {
    apps: [] as Array<{ name: string }>,
    normalAuth: { currentUser: normalUser },
    demoAuth: { currentUser: null as unknown },
    demoUser,
    anonymous: vi.fn(),
    initializeAuth: vi.fn(),
    authListener: vi.fn(),
    getAuth: vi.fn(),
    appCheckToken: vi.fn()
  };
});

vi.mock("firebase/app", () => ({
  initializeApp: vi.fn((_options, name = "[DEFAULT]") => {
    const app = { name };
    firebase.apps.push(app);
    return app;
  }),
  getApps: () => firebase.apps,
  getApp: () => {
    const app = firebase.apps.find((candidate) => candidate.name === "[DEFAULT]");
    if (!app) throw new Error("Default app not initialized");
    return app;
  }
}));
vi.mock("firebase/auth", () => ({
  getAuth: firebase.getAuth,
  initializeAuth: firebase.initializeAuth,
  inMemoryPersistence: { type: "NONE" },
  signInAnonymously: firebase.anonymous,
  onAuthStateChanged: firebase.authListener,
  GoogleAuthProvider: vi.fn(),
  getRedirectResult: vi.fn(),
  signInWithPopup: vi.fn(),
  signInWithRedirect: vi.fn(),
  signOut: vi.fn()
}));
vi.mock("firebase/firestore", () => ({ getFirestore: vi.fn(() => ({})) }));
vi.mock("firebase/app-check", () => ({
  initializeAppCheck: vi.fn((app) => ({ app })),
  ReCaptchaEnterpriseProvider: vi.fn(),
  getToken: firebase.appCheckToken
}));

const request = { profile: toBackendProfile(defaultProfile(), []), days: 7, mealsPerDay: 3 };
const response = { status: "success", days: [], weekLabel: "Test", message: "Generated" };

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  firebase.apps.length = 0;
  firebase.demoAuth.currentUser = null;
  firebase.getAuth.mockReturnValue(firebase.normalAuth);
  firebase.initializeAuth.mockReturnValue(firebase.demoAuth);
  firebase.anonymous.mockResolvedValue({ user: firebase.demoUser });
  firebase.appCheckToken.mockImplementation(async (checked) => ({ token: `${checked.app.name}-check` }));
  vi.stubEnv("VITE_PCOSINA_DEMO_LIVE_ENABLED", "true");
  vi.stubEnv("VITE_PCOSINA_API_BASE_URL", "https://planner.example.test/");
  vi.stubEnv("VITE_FIREBASE_API_KEY", "test-key");
  vi.stubEnv("VITE_FIREBASE_PROJECT_ID", "test-project");
  vi.stubEnv("VITE_FIREBASE_APP_ID", "test-app");
  vi.stubEnv("VITE_FIREBASE_APP_CHECK_SITE_KEY", "test-site");
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, text: async () => JSON.stringify(response) })));
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("portfolio live planner access", () => {
  it("uses the isolated authenticated identity for validated swaps", async () => {
    const { swapDemoMeal, fetchDemoSwapOptions } = await import("./api");
    await fetchDemoSwapOptions(request.profile, "Breakfast", "current", ["current"]);
    await swapDemoMeal(request.profile, [], 0, 0, "replacement", "2026-12-05");
    expect(fetch).toHaveBeenLastCalledWith("https://planner.example.test/recipes/swap-plan", expect.objectContaining({
      method: "POST", headers: expect.objectContaining({ Authorization: "Bearer demo-token", "X-Firebase-AppCheck": "pcosina-portfolio-demo-check", "X-PCOSINA-Schema-Version": "1.5.0" }),
      body: JSON.stringify({ profile: request.profile, currentDays: [], dayIndex: 0, mealIndex: 0, replacementRecipeId: "replacement", startDate: "2026-12-05" })
    }));
    expect(firebase.getAuth).not.toHaveBeenCalled();
  });
  it("does not initialize Firebase or fetch anything just by importing demo support", async () => {
    const { demoLivePlanningConfigured } = await import("./firebase");
    await import("./api");
    expect(demoLivePlanningConfigured()).toBe(true);
    expect(firebase.apps).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("uses a named, memory-only anonymous identity and the original protected planner endpoint", async () => {
    const { generateDemoPlan } = await import("./api");
    expect(await generateDemoPlan(request)).toEqual(response);
    expect(firebase.initializeAuth).toHaveBeenCalledWith({ name: "pcosina-portfolio-demo" }, { persistence: { type: "NONE" } });
    expect(firebase.anonymous).toHaveBeenCalledWith(firebase.demoAuth);
    expect(firebase.getAuth).not.toHaveBeenCalled();
    expect(firebase.authListener).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith("https://planner.example.test/generate-plan", expect.objectContaining({
      method: "POST",
      body: JSON.stringify(request),
      headers: expect.objectContaining({
        Authorization: "Bearer demo-token",
        "X-Firebase-AppCheck": "pcosina-portfolio-demo-check",
        "X-PCOSINA-Schema-Version": "1.5.0",
        "Idempotency-Key": expect.stringMatching(/^web-demo-/)
      })
    }));
  });

  it("keeps ordinary account planning separate even when the demo app was initialized first", async () => {
    const { generateDemoPlan, generatePlan } = await import("./api");
    await generateDemoPlan(request);
    await generatePlan(request);
    expect(firebase.apps.map((app) => app.name)).toEqual(["pcosina-portfolio-demo", "[DEFAULT]"]);
    expect(fetch).toHaveBeenLastCalledWith("https://planner.example.test/generate-plan", expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer normal-token", "X-Firebase-AppCheck": "[DEFAULT]-check" })
    }));
    expect(firebase.normalAuth.currentUser).not.toBeNull();
  });

  it("reuses the demo identity for authenticated recipe details without creating a normal account session", async () => {
    const { generateDemoPlan, fetchDemoRecipeCatalog, fetchDemoRecipe } = await import("./api");
    await generateDemoPlan(request);
    await fetchDemoRecipeCatalog(12);
    await fetchDemoRecipe("recipe one");
    expect(firebase.anonymous).toHaveBeenCalledTimes(1);
    expect(firebase.getAuth).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenNthCalledWith(2, "https://planner.example.test/recipes/catalog?limit=12", expect.objectContaining({
      headers: expect.objectContaining({ Authorization: "Bearer demo-token" })
    }));
    expect(fetch).toHaveBeenLastCalledWith("https://planner.example.test/recipe/recipe%20one", expect.any(Object));
  });

  it("refuses live access unless explicitly configured, before creating any anonymous identity", async () => {
    vi.stubEnv("VITE_PCOSINA_DEMO_LIVE_ENABLED", "false");
    const { generateDemoPlan } = await import("./api");
    await expect(generateDemoPlan(request)).rejects.toThrow("Live planning is not configured");
    expect(firebase.apps).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
  });

  it("refuses incomplete App Check configuration", async () => {
    vi.stubEnv("VITE_FIREBASE_APP_CHECK_SITE_KEY", "");
    const { generateDemoPlan } = await import("./api");
    await expect(generateDemoPlan(request)).rejects.toThrow("Live planning is not configured");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("explains disabled anonymous authentication and allows a later retry", async () => {
    firebase.anonymous.mockRejectedValueOnce({ code: "auth/operation-not-allowed" });
    const { generateDemoPlan } = await import("./api");
    await expect(generateDemoPlan(request)).rejects.toThrow("Live demo access is not enabled yet");
    expect(fetch).not.toHaveBeenCalled();
    await expect(generateDemoPlan(request)).resolves.toEqual(response);
  });

  it("retains backend rejection instead of replacing it with a sample success", async () => {
    vi.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 401, text: async () => JSON.stringify({ detail: "Invalid Firebase App Check token" }) } as Response);
    const { generateDemoPlan } = await import("./api");
    await expect(generateDemoPlan(request)).rejects.toMatchObject({ status: 401, message: "Invalid Firebase App Check token" });
  });

  it("bounds stalled anonymous authentication without sending a planner request and permits retry", async () => {
    vi.useFakeTimers();
    firebase.anonymous.mockImplementationOnce(() => new Promise(() => undefined));
    const { generateDemoPlan } = await import("./api");
    const pending = expect(generateDemoPlan(request)).rejects.toThrow("Live demo access took too long");
    await vi.advanceTimersByTimeAsync(15_000);
    await pending;
    expect(fetch).not.toHaveBeenCalled();
    await expect(generateDemoPlan(request)).resolves.toEqual(response);
    expect(firebase.anonymous).toHaveBeenCalledTimes(2);
  });

  it("bounds stalled App Check verification before catalog retrieval", async () => {
    vi.useFakeTimers();
    firebase.appCheckToken.mockImplementationOnce(() => new Promise(() => undefined));
    const { fetchDemoRecipeCatalog } = await import("./api");
    const pending = expect(fetchDemoRecipeCatalog()).rejects.toThrow("Live demo access took too long");
    await vi.advanceTimersByTimeAsync(15_000);
    await pending;
    expect(fetch).not.toHaveBeenCalled();
  });

  it("aborts a stalled live request and explains that the sample remains available", async () => {
    vi.useFakeTimers();
    vi.mocked(fetch).mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
    }));
    const { generateDemoPlan } = await import("./api");
    const pending = expect(generateDemoPlan(request)).rejects.toThrow("Live planning took too long");
    await vi.advanceTimersByTimeAsync(60_000);
    await pending;
  });
});
