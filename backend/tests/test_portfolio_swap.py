"""A replacement is a fully constrained re-solve, never a client-side edit."""
import copy
import sys
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

import main
from domain.models import DayPlan, GeneratePlanRequest, PlannedMeal, UserProfile
from services import meal_planner


def _recipe(recipe_id, meal, *, calories=500, ingredients=None):
    return {
        "id": recipe_id, "title": recipe_id, "mealType": meal,
        "calories": calories, "proteinGrams": 30, "carbsGrams": 45,
        "fatsGrams": 16, "fiberGrams": 8, "minutes": 20, "tags": [],
        "ingredients": ingredients or [{"name": "tomato", "quantity": "100 g"}],
    }


@pytest.fixture
def solver_case(monkeypatch):
    profile = UserProfile(
        displayName="Swap regression", age=25, heightCm=160, weightKg=60,
        activityLevel="Lightly Active", goal="General Health", weeklyBudgetPhp=1000,
        maxCookingTimeMinutes=60,
    )
    request = GeneratePlanRequest(profile=profile, days=1, mealsPerDay=3)
    recipes = [_recipe("breakfast", "Breakfast"), _recipe("alternate", "Breakfast"),
               _recipe("lunch", "Lunch"), _recipe("dinner", "Dinner")]
    policy = {
        "planning": {"planning_horizon_days": 1, "meals_per_day": 3, "recipe_repeat_limits": [3]},
        "stage1": {
            "max_candidates_per_slot": 10, "ranking_cutoff": 1.0, "similarity_threshold": 1.0,
            "restricted_shortlist_multiplier": 1.0, "budget_keep_min_count": 1,
            "budget_keep_min_ratio": 1.0, "pantry_match_threshold": 0,
            "minimum_candidates_required": 1, "pool_cap_top_share": 1.0,
            "ML_shadow_enabled": False, "ML_canary_enabled": False,
        },
        "solver": {"solver_time_limit_seconds": 1.0, "solver_max_seconds": 2.0,
                   "total_solver_seconds": 3.0, "retry_attempts": 0,
                   "optimality_gap_target": 0.1, "solver_workers": 1},
    }
    monkeypatch.setattr(meal_planner, "estimate_cost", lambda recipe, **kwargs: 20)
    return request, recipes, policy


def _solve(case, fixed, telemetry=None):
    request, recipes, policy = case
    return meal_planner.solve_meal_plan(
        request, recipes, policy=policy,
        telemetry_out=telemetry if telemetry is not None else {},
        fixed_recipe_ids_by_slot=fixed,
    )


def test_safe_fixed_swap_preserves_every_slot_and_refreshes_groceries(solver_case):
    telemetry = {}
    result, message, explanation = _solve(solver_case, {0: "alternate", 1: "lunch", 2: "dinner"}, telemetry)
    assert message == "Success"
    assert [meal.recipeId for day in result for meal in day.meals] == ["alternate", "lunch", "dinner"]
    assert result[0].totalCalories == 1500
    assert telemetry["grocery_output"]["withinBudget"] is True
    assert explanation["authority"] == "cp-sat"


def test_fixed_nutritionally_infeasible_meal_never_falls_back_to_another_recipe(solver_case):
    solver_case[1][1]["calories"] = 10000
    result, message, _ = _solve(solver_case, {0: "alternate", 1: "lunch", 2: "dinner"})
    assert result is None
    assert message != "Success"


def test_fixed_allergenic_meal_is_rejected_by_existing_profile_filter(solver_case):
    solver_case[0].profile.allergies = ["peanut"]
    solver_case[1][1]["ingredients"] = [{"name": "peanut", "quantity": "100 g"}]
    result, message, _ = _solve(solver_case, {0: "alternate"})
    assert result is None
    assert "not available" in message


def test_fixed_wrong_meal_type_is_rejected(solver_case):
    result, message, _ = _solve(solver_case, {0: "dinner"})
    assert result is None
    assert "meal slot" in message


def test_fixed_choices_do_not_override_adjacent_repeat_constraint(solver_case):
    solver_case[1][1]["mealType"] = "Universal"
    result, message, _ = _solve(solver_case, {0: "alternate", 1: "alternate", 2: "dinner"})
    assert result is None
    assert message != "Success"


def test_fixed_recipe_removed_by_rank_cap_is_preserved_without_bypassing_filters(solver_case, monkeypatch):
    # Simulate aggressive rank capping after all four recipes survived filters.
    monkeypatch.setattr(meal_planner, "_budget_aware_pool_limit", lambda **kwargs: 3)
    monkeypatch.setattr(meal_planner, "_cap_pool", lambda pool, *args, **kwargs: [r for r in pool if r["id"] != "alternate"])
    result, message, _ = _solve(solver_case, {0: "alternate", 1: "lunch", 2: "dinner"})
    assert message == "Success"
    assert result[0].meals[0].recipeId == "alternate"


def test_fixed_plan_rechecks_final_grocery_budget(solver_case, monkeypatch):
    monkeypatch.setattr(meal_planner, "_build_selected_grocery_output", lambda *args, **kwargs: {
        "estimatedTotalPhp": 2000, "withinBudget": False,
    })
    result, message, _ = _solve(solver_case, {0: "alternate", 1: "lunch", 2: "dinner"})
    assert result is None
    assert "budget" in message.lower()


@pytest.mark.parametrize("fixed", [{99: "alternate"}, {-1: "alternate"}, {True: "alternate"}, {0: ""}, {0: "missing"}])
def test_invalid_or_unavailable_fixed_assignments_fail_closed(solver_case, fixed):
    result, message, _ = _solve(solver_case, fixed)
    assert result is None
    assert message != "Success"


def _payload():
    return {
        "profile": {"displayName": "API swap", "age": 25, "heightCm": 160, "weightKg": 60,
                    "activityLevel": "Lightly Active", "goal": "General Health"},
        "currentDays": [{"dayLabel": f"Day {day + 1}", "totalCalories": -999,
                         "meals": [{"mealLabel": label, "recipeId": f"r{day}-{meal}", "title": "Client title"}
                                   for meal, label in enumerate(["Breakfast", "Lunch", "Dinner"])]}
                        for day in range(7)],
        "dayIndex": 2, "mealIndex": 1, "replacementRecipeId": "replacement", "startDate": "2026-12-05",
    }


@pytest.fixture
def api(monkeypatch):
    main.app.dependency_overrides[main.require_firebase_auth] = lambda: {"uid": "swap-test"}
    main.app.dependency_overrides[main.require_app_check] = lambda: {"app_id": "test"}
    main.app.dependency_overrides[main.require_schema_version] = lambda: None
    monkeypatch.setattr(main, "_load_runtime_policy", lambda: ({}, "test-policy"))
    monkeypatch.setattr(main, "_is_circuit_open", lambda policy: False)
    monkeypatch.setattr(main.database, "get_all_recipes", lambda: [])
    client = TestClient(main.app)
    yield client
    client.close()
    main.app.dependency_overrides = {}


def _fixed_result(fixed):
    return [DayPlan(dayLabel=f"Day {day + 1}", totalCalories=1500, meals=[
        PlannedMeal(mealLabel=label, recipeId=fixed[day * 3 + index], title="Catalog title")
        for index, label in enumerate(["Breakfast", "Lunch", "Dinner"])
    ]) for day in range(7)]


def test_endpoint_pins_exact_week_uses_server_nutrition_and_returns_groceries(api, monkeypatch):
    captured = {}
    def solve(request, recipes, **kwargs):
        captured.update(kwargs)
        kwargs["telemetry_out"]["grocery_output"] = {"estimatedTotalPhp": 900, "withinBudget": True}
        return _fixed_result(kwargs["fixed_recipe_ids_by_slot"]), "Success", {"authority": "cp-sat"}
    monkeypatch.setattr(main, "solve_meal_plan", solve)
    response = api.post("/recipes/swap-plan", json=_payload())
    assert response.status_code == 200
    body = response.json()
    assert body["status"] == "success"
    assert len(captured["fixed_recipe_ids_by_slot"]) == 21
    assert captured["fixed_recipe_ids_by_slot"][7] == "replacement"
    assert captured["owner_uid"] == "swap-test"
    assert body["days"][0]["totalCalories"] == 1500
    assert body["days"][2]["meals"][1]["title"] == "Catalog title"
    assert body["groceryOutput"]["estimatedTotalPhp"] == 900
    assert body["solverMetadata"]["fixedAssignmentsValidated"] is True


def test_endpoint_rejects_solver_that_ignores_fixed_assignments(api, monkeypatch):
    def solve(request, recipes, **kwargs):
        result = _fixed_result(kwargs["fixed_recipe_ids_by_slot"])
        result[0].meals[0].recipeId = "unrequested"
        return result, "Success", {}
    monkeypatch.setattr(main, "solve_meal_plan", solve)
    assert api.post("/recipes/swap-plan", json=_payload()).status_code == 500


def test_endpoint_returns_no_safe_plan_without_unconstrained_retry(api, monkeypatch):
    calls = []
    def solve(request, recipes, **kwargs):
        calls.append(kwargs)
        return None, "Infeasible", None
    monkeypatch.setattr(main, "solve_meal_plan", solve)
    body = api.post("/recipes/swap-plan", json=_payload()).json()
    assert body["status"] == "no-safe-plan"
    assert len(calls) == 1
    assert len(calls[0]["fixed_recipe_ids_by_slot"]) == 21


@pytest.mark.parametrize("dependency", [main.require_firebase_auth, main.require_app_check, main.require_schema_version])
def test_endpoint_retains_each_authentication_and_schema_boundary(api, dependency):
    def deny():
        raise HTTPException(status_code=401, detail="Rejected")
    main.app.dependency_overrides[dependency] = deny
    assert api.post("/recipes/swap-plan", json=_payload()).status_code == 401


@pytest.mark.parametrize("mutation", ["extra_day", "missing_meal", "wrong_label", "bad_index"])
def test_endpoint_rejects_invalid_week_shapes(api, mutation):
    payload = copy.deepcopy(_payload())
    if mutation == "extra_day":
        payload["currentDays"].append(copy.deepcopy(payload["currentDays"][0]))
    elif mutation == "missing_meal":
        payload["currentDays"][0]["meals"].pop()
    elif mutation == "wrong_label":
        payload["currentDays"][0]["meals"][0]["mealLabel"] = "Dinner"
    else:
        payload["dayIndex"] = 7
    assert api.post("/recipes/swap-plan", json=payload).status_code == 422
