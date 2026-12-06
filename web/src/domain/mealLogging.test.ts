import { describe, expect, it } from "vitest";
import { mealLoggingLock } from "./mealLogging";
import type { PlanSnapshot } from "../types";

const snapshot: PlanSnapshot = {
  planId: "week-1", uid: "test-user", active: true, source: "backend",
  generatedAtMs: new Date("2026-06-08T08:00:00").getTime(), updatedAtMs: 0,
  response: {
    weekLabel: "2026-06-08", status: "success", message: "Ready",
    days: ["Mon", "Tue"].map((dayLabel) => ({
      dayLabel, totalCalories: 1500,
      meals: ["Breakfast", "Lunch", "Dinner"].map((mealLabel) => ({ mealLabel, recipeId: mealLabel.toLowerCase(), title: mealLabel }))
    }))
  }
};

describe("Android meal logging policy", () => {
  it("allows only the plan day that matches the local date", () => {
    expect(mealLoggingLock(snapshot, 0, 0, {}, new Date("2026-06-07T23:59:00"))).toContain("Future-day logging is locked");
    expect(mealLoggingLock(snapshot, 0, 0, {}, new Date("2026-06-09T00:01:00"))).toContain("Past-day logging is locked");
    expect(mealLoggingLock(snapshot, 1, 0, {}, new Date("2026-06-09T12:00:00"))).toBe("");
  });

  it("requires earlier planned meals to be logged or skipped", () => {
    const today = new Date("2026-06-08T12:00:00");
    expect(mealLoggingLock(snapshot, 0, 0, {}, today)).toBe("");
    expect(mealLoggingLock(snapshot, 0, 1, {}, today)).toBe("Log or skip breakfast before lunch.");
    expect(mealLoggingLock(snapshot, 0, 2, {}, today)).toBe("Log or skip breakfast and lunch before dinner.");
    expect(mealLoggingLock(snapshot, 0, 2, {
      "week-1:0:0:breakfast": "logged", "week-1:0:1:lunch": "skipped"
    }, today)).toBe("");
  });

  it("does not unlock a meal using another week or day’s logs", () => {
    expect(mealLoggingLock(snapshot, 1, 1, {
      "week-1:0:0:breakfast": "logged", "old-week:1:0:breakfast": "skipped"
    }, new Date("2026-06-09T12:00:00"))).toContain("Log or skip breakfast before lunch");
  });

  it("uses the saved generation date when the week label has no date", () => {
    const legacy = { ...snapshot, response: { ...snapshot.response, weekLabel: "Saved week" } };
    expect(mealLoggingLock(legacy, 0, 0, {}, new Date("2026-06-08T12:00:00"))).toBe("");
    expect(mealLoggingLock(legacy, 1, 0, {}, new Date("2026-06-08T12:00:00"))).toContain("Future-day logging is locked");
  });
});
