import { useEffect, useState } from "react";
import { DEMO_UID, isPortfolioDemo } from "./demoMode";
import { createDemoWorkspace, demoRecipes } from "./demo";
import { cacheRecipes, clearUserWeekData, getSession, replacePantry, resetDemoDatabase, savePlanSnapshot, saveProfile, saveSession } from "../storage/db";
import type { AppSession } from "../types";

const PREFIX = "pcosina-demo:";
let initialization: Promise<AppSession> | null = null;

export function initializeDemo(): Promise<AppSession> {
  if (!isPortfolioDemo()) return Promise.reject(new Error("Open the portfolio demo first."));
  if (!initialization) initialization = seedIfEmpty().finally(() => { initialization = null; });
  return initialization;
}

async function seedIfEmpty(): Promise<AppSession> {
  const stored = await getSession();
  if (stored && readDemoState<number>("workspace-version", 0) === 3) return stored;
  // Replace the earlier hand-arranged preview in the isolated demo database only.
  if (stored) await clearUserWeekData(DEMO_UID);
  const sample = createDemoWorkspace();
  await saveProfile(DEMO_UID, sample.profile, { queue: false });
  await replacePantry(DEMO_UID, sample.pantry, { queue: false });
  await cacheRecipes(demoRecipes);
  await savePlanSnapshot(DEMO_UID, sample.response, "demo", { queue: false });
  writeDemoState("meal-logs", sample.mealLogs);
  const session: AppSession = { uid: DEMO_UID, mode: "guest", displayName: sample.profile.displayName, updatedAtMs: Date.now() };
  await saveSession(session);
  writeDemoState("workspace-version", 3);
  return session;
}

export function readDemoState<T>(key: string, fallback: T): T {
  if (!isPortfolioDemo()) return fallback;
  try { return JSON.parse(localStorage.getItem(PREFIX + key) || "null") ?? fallback; }
  catch { return fallback; }
}

export function writeDemoState(key: string, value: unknown): void {
  if (!isPortfolioDemo()) return;
  try { localStorage.setItem(PREFIX + key, JSON.stringify(value)); } catch { /* Session remains usable if browser storage is full. */ }
}

export function useDemoState<T>(key: string, fallback: T) {
  const [stored, setStored] = useState(() => ({ key, value: readDemoState(key, fallback) }));
  const value = stored.key === key ? stored.value : readDemoState(key, fallback);
  const setValue = (next: T | ((current: T) => T)) => setStored((current) => ({
    key, value: typeof next === "function" ? (next as (current: T) => T)(current.key === key ? current.value : readDemoState(key, fallback)) : next
  }));
  useEffect(() => { writeDemoState(key, value); }, [key, value]);
  return [value, setValue] as const;
}

export function useDemoSet(key: string) {
  const [stored, setStored] = useDemoState<string[]>(key, []);
  const setValue = (next: Set<string> | ((current: Set<string>) => Set<string>)) => setStored((current) => [...(typeof next === "function" ? next(new Set(current)) : next)]);
  return [new Set(stored), setValue] as const;
}

export async function resetDemo(): Promise<void> {
  await resetDemoDatabase();
  for (const key of Object.keys(localStorage)) {
    if (key.startsWith(PREFIX) || key === `pcosina-reminders:${DEMO_UID}`) localStorage.removeItem(key);
  }
}
