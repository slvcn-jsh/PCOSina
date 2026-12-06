import type { PlanSnapshot } from "../types";

export function mealLoggingLock(snapshot: PlanSnapshot, dayIndex: number, mealIndex: number,
  logs: Record<string, "logged" | "skipped">, today = new Date()): string {
  const token = snapshot.response.weekLabel.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const date = token ? new Date(`${token}T00:00:00`) : new Date(snapshot.generatedAtMs);
  date.setHours(0, 0, 0, 0);
  date.setDate(date.getDate() + dayIndex);
  const now = new Date(today);
  now.setHours(0, 0, 0, 0);
  if (date > now) return "Future-day logging is locked. You can only log meals for today.";
  if (date < now) return "Past-day logging is locked. Log meals on the same day to keep insights accurate.";
  const meals = snapshot.response.days[dayIndex]?.meals ?? [];
  const missing = meals.slice(0, mealIndex).filter((meal, index) => !logs[`${snapshot.planId}:${dayIndex}:${index}:${meal.recipeId}`]);
  return missing.length ? `Log or skip ${missing.map((meal) => meal.mealLabel.toLowerCase()).join(" and ")} before ${meals[mealIndex]?.mealLabel.toLowerCase()}.` : "";
}
