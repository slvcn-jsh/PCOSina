import { act, useState, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlanView } from "./App";
import type { PlanSnapshot, RecipeDetail } from "./types";

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const recipes: RecipeDetail[] = [
  recipe("breakfast-1", "Egg Breakfast", "Breakfast"),
  recipe("breakfast-2", "Oat Breakfast", "Breakfast"),
  recipe("lunch-1", "Chicken Lunch", "Lunch"),
  recipe("lunch-2", "Fish Lunch", "Lunch"),
  recipe("dinner-1", "Vegetable Dinner", "Dinner"),
  recipe("dinner-2", "Tofu Dinner", "Dinner")
];

const snapshot: PlanSnapshot = {
  planId: "plan-1",
  uid: "user-1",
  generatedAtMs: new Date("2026-06-08T08:00:00").getTime(),
  updatedAtMs: new Date("2026-06-08T08:00:00").getTime(),
  active: true,
  source: "backend",
  response: {
    weekLabel: "2026-06-08",
    status: "success",
    message: "Ready",
    days: [
      {
        dayLabel: "Mon",
        totalCalories: 1500,
        meals: [
          { mealLabel: "Breakfast", recipeId: "breakfast-1", title: "Egg Breakfast" },
          { mealLabel: "Lunch", recipeId: "lunch-1", title: "Chicken Lunch" },
          { mealLabel: "Dinner", recipeId: "dinner-1", title: "Vegetable Dinner" }
        ]
      }
    ],
    explanation: {
      targetCalories: 1800,
      targetProtein: 90,
      targetCarbs: 220,
      fiberMinTarget: 25
    }
  }
};

let container: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.setSystemTime(new Date("2026-06-08T08:00:00"));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

describe("PlanView Android interaction parity", () => {
  it("does not open recipe details when keyboard-activating a nested meal action", () => {
    const onOpenRecipe = vi.fn();
    renderPlan({ onOpenRecipe });
    const log = button("LOG")!;
    act(() => log.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
    act(() => log.click());
    expect(onOpenRecipe).not.toHaveBeenCalled();
    expect(container.querySelector('[aria-label="Log this meal"]')).not.toBeNull();
  });
  it("only previews alternatives in the demo without mutating a validated plan", () => {
    const onOpenRecipe = vi.fn();
    renderPlan({ previewOnlySwaps: true, onOpenRecipe });
    act(() => swapButtons()[2].click());
    expect(container.textContent).toContain("Replacing a meal needs a newly validated plan");
    act(() => buttonContaining("Tofu Dinner")?.click());
    expect(onOpenRecipe).toHaveBeenCalledWith("dinner-2");
    expect(mealCard("Vegetable Dinner")).toBeTruthy();
    expect(container.textContent).not.toContain("Dinner swapped to Tofu Dinner.");
  });
  it("opens recipe details from the meal card without an Open button", () => {
    const onOpenRecipe = vi.fn();
    renderPlan({ onOpenRecipe });

    expect(button("Open")).toBeNull();
    act(() => mealCard("Egg Breakfast").click());

    expect(onOpenRecipe).toHaveBeenCalledWith("breakfast-1");
  });

  it("confirms logging and locks handled meals from swapping", () => {
    const onMealStatusChange = vi.fn();
    act(() => root.render(<PlanHarness onMealStatusChange={onMealStatusChange} />));

    act(() => button("LOG")?.click());
    expect(container.textContent).toContain("Log this meal?");
    act(() => button("Log meal")?.click());

    expect(onMealStatusChange).toHaveBeenCalledWith(expect.any(String), "logged");
    expect(button("LOGGED")?.disabled).toBe(true);
    expect(swapButtons()[0]?.disabled).toBe(true);
    expect(container.querySelector('[role="dialog"][aria-label="Meal check-in"]')).not.toBeNull();
    expect(container.textContent).toContain("How did that meal feel?");
  });

  it("supports skip undo and explicit swap selection", () => {
    const onMealStatusChange = vi.fn();
    act(() => root.render(<PlanHarness onMealStatusChange={onMealStatusChange} initialLogs={{ "plan-1:0:0:breakfast-1": "logged" }} />));

    const lunchSkip = mealCard("Chicken Lunch").querySelector<HTMLButtonElement>(".meal-actions .muted")!;
    act(() => lunchSkip.click());
    expect(onMealStatusChange).toHaveBeenLastCalledWith("plan-1:0:1:lunch-1", "skipped");
    expect(button("UNDO")).not.toBeNull();
    act(() => button("UNDO")!.click());
    expect(mealCard("Chicken Lunch").textContent).toContain("SKIP");

    act(() => swapButtons()[2].click());
    expect(container.textContent).toContain("Swap Dinner");
    act(() => buttonContaining("Tofu Dinner")?.click());
    expect(container.textContent).toContain("Dinner swapped to Tofu Dinner.");
    expect(mealCard("Tofu Dinner")).toBeTruthy();
  });

  it.each([
    ["2026-06-07T08:00:00", "Future-day logging is locked"],
    ["2026-06-09T08:00:00", "Past-day logging is locked"]
  ])("keeps the plan read-only outside today (%s)", (date, guidance) => {
    vi.setSystemTime(new Date(date));
    const onMealStatusChange = vi.fn();
    renderPlan({ onMealStatusChange });
    expect(container.textContent).toContain(guidance);
    expect(buttons("LOG").every((item) => item.disabled)).toBe(true);
    expect(buttons("SKIP").every((item) => item.disabled)).toBe(true);
    act(() => button("LOG")!.click());
    expect(onMealStatusChange).not.toHaveBeenCalled();
  });

  it("requires breakfast to be handled before today’s lunch", () => {
    renderPlan();
    expect(mealCard("Egg Breakfast").querySelector<HTMLButtonElement>(".meal-actions button")!.disabled).toBe(false);
    const lunchLog = mealCard("Chicken Lunch").querySelector<HTMLButtonElement>(".meal-actions button")!;
    expect(lunchLog.disabled).toBe(true);
    expect(lunchLog.title).toContain("Log or skip breakfast before lunch");

    renderPlan({ mealLogState: { "plan-1:0:0:breakfast-1": "skipped" } });
    expect(mealCard("Chicken Lunch").querySelector<HTMLButtonElement>(".meal-actions button")!.disabled).toBe(false);
  });

  it("retains the displayed plan when remote alternatives fail and retries when reopened", async () => {
    const onLoadSwapOptions = vi.fn().mockRejectedValueOnce(new Error("Offline"))
      .mockResolvedValueOnce([recipes[5]]);
    const onSwapMeal = vi.fn();
    renderPlan({ onLoadSwapOptions, onSwapMeal });
    await act(async () => swapButtons()[2].click());
    expect(onLoadSwapOptions).toHaveBeenCalledWith("Dinner", "dinner-1");
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Meal alternatives couldn’t load");
    expect(mealCard("Vegetable Dinner")).toBeTruthy();
    expect(onSwapMeal).not.toHaveBeenCalled();

    act(() => button("Close")!.click());
    await act(async () => swapButtons()[2].click());
    expect(onLoadSwapOptions).toHaveBeenCalledTimes(2);
    expect(buttonContaining("Tofu Dinner")).not.toBeNull();
  });

  it("keeps the original meal after a rejected remote swap and permits retry", async () => {
    const onLoadSwapOptions = vi.fn().mockResolvedValue([recipes[5]]);
    const onSwapMeal = vi.fn().mockRejectedValueOnce(new Error("Meal replacement failed. Your plan is unchanged."))
      .mockResolvedValueOnce(undefined);
    renderPlan({ onLoadSwapOptions, onSwapMeal });
    await act(async () => swapButtons()[2].click());
    await act(async () => buttonContaining("Tofu Dinner")!.click());
    expect(onSwapMeal).toHaveBeenLastCalledWith(0, 2, recipes[5]);
    expect(container.querySelector('[role="alert"]')?.textContent).toContain("Your plan is unchanged");
    expect(mealCard("Vegetable Dinner")).toBeTruthy();
    expect(buttonContaining("Tofu Dinner")!.disabled).toBe(false);

    await act(async () => buttonContaining("Tofu Dinner")!.click());
    expect(onSwapMeal).toHaveBeenCalledTimes(2);
    expect(container.querySelector('[role="dialog"][aria-label="Swap Dinner"]')).toBeNull();
    // The owner must publish the saved replacement; PlanView must not fake it locally.
    expect(mealCard("Vegetable Dinner")).toBeTruthy();
  });
});

function PlanHarness({ onMealStatusChange, initialLogs = {} }: {
  onMealStatusChange: ReturnType<typeof vi.fn>;
  initialLogs?: Record<string, "logged" | "skipped">;
}) {
  const [mealLogState, setMealLogState] = useState<Record<string, "logged" | "skipped">>(initialLogs);
  return (
    <PlanView
      {...defaultProps()}
      mealLogState={mealLogState}
      onMealStatusChange={(key, status) => {
        onMealStatusChange(key, status);
        setMealLogState((current) => {
          const next = { ...current };
          if (current[key] === status) delete next[key];
          else next[key] = status;
          return next;
        });
      }}
    />
  );
}

function renderPlan(overrides: Partial<ComponentProps<typeof PlanView>> = {}) {
  const props: ComponentProps<typeof PlanView> = {
    ...defaultProps(),
    ...overrides
  };
  act(() => root.render(<PlanView {...props} />));
}

function defaultProps(): ComponentProps<typeof PlanView> {
  return {
    snapshot,
    recipesById: new Map(recipes.map((item) => [item.id, item])),
    busy: false,
    onGenerate: vi.fn(),
    onOpenRecipe: vi.fn(),
    onOpenGrocery: vi.fn(),
    mealLogState: {},
    onMealStatusChange: vi.fn()
  };
}

function mealCard(title: string): HTMLElement {
  const card = [...container.querySelectorAll<HTMLElement>(".android-plan-meal")]
    .find((item) => item.textContent?.includes(title));
  if (!card) throw new Error(`Meal card not found: ${title}`);
  return card;
}

function button(label: string): HTMLButtonElement | null {
  return buttons(label)[0] ?? null;
}

function buttonContaining(label: string): HTMLButtonElement | null {
  return [...container.querySelectorAll<HTMLButtonElement>("button")]
    .find((item) => item.textContent?.includes(label)) ?? null;
}

function buttons(label: string): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>("button")]
    .filter((item) => item.textContent?.trim() === label);
}

function swapButtons(): HTMLButtonElement[] {
  return [...container.querySelectorAll<HTMLButtonElement>(".android-swap-action")];
}

function recipe(id: string, title: string, mealType: string): RecipeDetail {
  return {
    id,
    title,
    mealType,
    calories: 500,
    proteinGrams: 25,
    carbsGrams: 45,
    fiberGrams: 8,
    minutes: 25,
    tags: [mealType],
    ingredients: [],
    steps: []
  };
}
