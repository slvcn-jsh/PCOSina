import verified from "./demo-verified-plan.json";
import catalog from "./demo-recipes.json";
import { defaultProfile } from "./profile";
import type { GeneratePlanResponse, PantryEntry, RecipeDetail, UserProfile } from "../types";

// Historical actual solver output; original capture revision/catalog identity is unknown.
// Only display dates/identifiers are rebased; meals, quantities and totals are preserved.
export const demoRecipes: RecipeDetail[] = catalog.map((recipe) => ({
  ...recipe, sodiumMg: recipe.sodiumMg ?? undefined, sugarGrams: recipe.sugarGrams ?? undefined
}));
export function createDemoWorkspace(now = new Date()) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (start.getDay() + 6) % 7);
  const dateToken = `${start.getFullYear()}-${String(start.getMonth() + 1).padStart(2, "0")}-${String(start.getDate()).padStart(2, "0")}`;
  const response = structuredClone(verified.response) as GeneratePlanResponse;
  response.planId = `verified-preview-${dateToken}`;
  response.weekLabel = dateToken;
  response.days.forEach((day, index) => {
    const date = new Date(start);
    date.setDate(date.getDate() + index);
    day.dayLabel = date.toLocaleDateString("en-US", { weekday: "short" });
  });
  response.timestamps = { requestedAtMs: start.getTime(), completedAtMs: start.getTime() };
  const profile: UserProfile = { ...defaultProfile(), ...verified.profile, heightUnit: "cm", weightUnit: "kg", displayName: "Alex", updatedAtMs: now.getTime() };
  const pantry: PantryEntry[] = [];
  return { profile, pantry, response, mealLogs: {} as Record<string, "logged" | "skipped"> };
}
