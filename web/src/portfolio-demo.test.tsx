import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDB, deleteDB } from "idb";
import App from "./App";
import { createDemoWorkspace, demoRecipes } from "./domain/demo";
import { initializeDemo, resetDemo } from "./domain/demoStorage";
import { getProfile, getActivePlanSnapshot, listPendingOperations, resetDatabaseForTests, saveProfile } from "./storage/db";
import { DEMO_UID } from "./domain/demoMode";
import { generateDemoPlan } from "./services/api";
import { onFirebaseUserChanged } from "./services/firebase";
import { syncWithCloud } from "./services/cloudSync";

vi.mock("./domain/demoMode", () => ({ isPortfolioDemo: () => true, isPortfolioEmbed: () => false, DEMO_UID: "portfolio-demo" }));
vi.mock("./services/firebase", () => ({
  demoLivePlanningConfigured: () => true, firebaseConfigured: () => false,
  onFirebaseUserChanged: vi.fn(), getGoogleRedirectUser: vi.fn(), signInWithGoogle: vi.fn(), signOutFirebase: vi.fn()
}));
vi.mock("./services/cloudSync", () => ({ syncWithCloud: vi.fn() }));
vi.mock("./services/api", () => ({
  ApiError: class extends Error {}, apiBaseUrl: () => "https://demo.invalid",
  generateDemoPlan: vi.fn(), fetchDemoRecipeCatalog: vi.fn(async () => demoRecipes),
  fetchDemoRecipe: vi.fn(), fetchRecipe: vi.fn(), fetchRecipeCatalog: vi.fn(), generatePlan: vi.fn()
  , demoPlannerHealthy: vi.fn(async () => true), fetchDemoSwapOptions: vi.fn(async () => []), swapDemoMeal: vi.fn()
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let container: HTMLDivElement;
beforeEach(async () => {
  vi.clearAllMocks();
  await resetDatabaseForTests();
  localStorage.clear();
  window.scrollTo = vi.fn();
  window.history.replaceState(null, "", "/");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  act(() => root.unmount());
  container.remove();
  await resetDatabaseForTests();
});

async function mountDemo() {
  await act(async () => { root.render(<App />); });
  await act(async () => { await initializeDemo(); });
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(container.textContent).toContain("Welcome, Alex!");
  });
}
function button(label: string) {
  const match = [...container.querySelectorAll("button")].find((node) => node.textContent === label || node.getAttribute("aria-label") === label || node.title === label);
  if (!match) throw new Error(`Missing button: ${label}`);
  return match;
}

async function generateWeek() {
  act(() => button("Try planning").click());
  await act(async () => button("Replace week").click());
  await vi.waitFor(async () => {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
    expect(button("Try planning").disabled).toBe(false);
  });
}

describe("portfolio demo", () => {
  it("opens a prepared week without normal authentication, cloud sync, or queued writes", async () => {
    await mountDemo();
    expect(container.textContent).toContain("Welcome, Alex!");
    expect(container.textContent).not.toContain("Take a quick tour");
    expect(onFirebaseUserChanged).not.toHaveBeenCalled();
    expect(syncWithCloud).not.toHaveBeenCalled();
    expect(await listPendingOperations(DEMO_UID)).toEqual([]);
    const plan = await getActivePlanSnapshot(DEMO_UID);
    expect(plan?.source).toBe("demo");
    expect(plan?.response.days).toHaveLength(7);
    expect(plan?.response.days.every((day) => day.meals.length === 3)).toBe(true);
  });

  it("keeps browser planning shortcuts outside the Android app frame", async () => {
    await mountDemo();
    act(() => button("Plan").click());
    expect(container.querySelector(".android-plan")).not.toBeNull();
    expect(container.querySelector("aside")?.textContent).toContain("Try planning");
    expect(container.querySelector(".workspace")?.textContent).not.toContain("Try planning");
    act(() => button("Settings").click());
    expect(container.textContent).toContain("Edit my profile");
  });

  it("keeps the sample plan when live generation fails", async () => {
    vi.mocked(generateDemoPlan).mockRejectedValueOnce(new Error("Planner unavailable"));
    await mountDemo();
    act(() => button("Plan").click());
    await generateWeek();
    expect(container.textContent).toContain("Your saved week is unchanged");
    expect((await getActivePlanSnapshot(DEMO_UID))?.source).toBe("demo");
    expect(button("Try planning").disabled).toBe(false);
  });

  it("labels actual planner results and sends edited profile inputs", async () => {
    await initializeDemo();
    const profile = await getProfile(DEMO_UID);
    await saveProfile(DEMO_UID, { ...profile, weeklyBudgetPhp: 3200, allergies: ["peanut"] }, { queue: false });
    vi.mocked(generateDemoPlan).mockResolvedValueOnce({ ...createDemoWorkspace().response, planId: "live-validated-plan" });
    await mountDemo();
    act(() => button("Plan").click());
    await generateWeek();
    expect(generateDemoPlan).toHaveBeenCalledWith(expect.objectContaining({ profile: expect.objectContaining({ weeklyBudgetPhp: 3200, allergies: ["peanut"] }) }));
    await vi.waitFor(async () => {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
      expect(container.textContent).toContain("Your weekly plan is ready.");
    });
    expect((await getActivePlanSnapshot(DEMO_UID))?.source).toBe("backend");
    expect(syncWithCloud).not.toHaveBeenCalled();
  });

  it("resets only demo data and leaves the normal database untouched", async () => {
    const normal = await openDB("pcosina-web", 1, { upgrade(db) { db.createObjectStore("meta"); } });
    await normal.put("meta", "normal-account-sentinel", "session");
    await initializeDemo();
    const otherDemoTab = await openDB("pcosina-portfolio-demo");
    await saveProfile(DEMO_UID, { ...await getProfile(DEMO_UID), displayName: "Changed sample" }, { queue: false });
    localStorage.setItem("pcosina-demo:notes", "demo-only");
    localStorage.setItem("pcosina-reminders:real-user", "keep");
    await resetDemo();
    await initializeDemo();
    expect((await getProfile(DEMO_UID)).displayName).toBe("Alex");
    expect(await normal.get("meta", "session")).toBe("normal-account-sentinel");
    expect(localStorage.getItem("pcosina-demo:notes")).toBeNull();
    expect(localStorage.getItem("pcosina-reminders:real-user")).toBe("keep");
    otherDemoTab.close();
    normal.close();
    await deleteDB("pcosina-web");
  });

  it("shows infeasibility without replacing the last saved safe plan", async () => {
    vi.mocked(generateDemoPlan).mockResolvedValueOnce({
      ...createDemoWorkspace().response, status: "no-safe-plan", days: [],
      message: "No safe plan meets these constraints."
    });
    await mountDemo();
    act(() => button("Plan").click());
    await generateWeek();
    await vi.waitFor(async () => {
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 5)); });
      expect(container.textContent).toContain("No safe plan meets these constraints.");
    });
    expect((await getActivePlanSnapshot(DEMO_UID))?.source).toBe("demo");
  });

  it("preserves the verified solver totals and starts without fictional logs", () => {
    const sample = createDemoWorkspace(new Date(2026, 11, 7));
    for (const day of sample.response.days) {
      expect(day.totalCalories).toBe(day.meals.reduce((sum, meal) => sum + (demoRecipes.find((recipe) => recipe.id === meal.recipeId)?.calories ?? 0), 0));
    }
    expect(sample.response.status).toBe("success");
    expect(Object.keys(sample.mealLogs)).toHaveLength(0);
    expect(sample.response.groceryOutput?.items?.length).toBeGreaterThan(0);
  });
});
