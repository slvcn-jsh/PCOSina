import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

import main


def test_require_app_check_rejects_missing_token_when_enforced(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "true")

    try:
        main.require_app_check(None)
        assert False, "Expected HTTPException"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401


def test_require_app_check_verifies_token(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "true")
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])

    captured = {}

    def fake_verify(token: str):
        captured["token"] = token
        return {"app_id": "pcosina-test"}

    monkeypatch.setattr(main.app_check, "verify_token", fake_verify)

    claims = main.require_app_check("app-check-token")
    assert claims["app_id"] == "pcosina-test"
    assert captured["token"] == "app-check-token"


def test_require_app_check_skips_invalid_token_when_not_enforced(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "false")
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])

    def fail_verify(_token: str):
        raise AssertionError("App Check verifier should not run when enforcement is disabled")

    monkeypatch.setattr(main.app_check, "verify_token", fail_verify)

    assert main.require_app_check(None) is None
    assert main.require_app_check("invalid-app-check-token") is None


def test_generate_plan_requires_app_check_header(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "true")
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])
    monkeypatch.setattr(main.app_check, "verify_token", lambda token: {"app_id": "pcosina-test"})
    monkeypatch.setattr(main, "solve_meal_plan", lambda _request, _recipes, weight_set=None, policy=None: (None, "Infeasible", None))
    monkeypatch.setattr(main.database, "get_all_recipes", lambda: [])
    monkeypatch.setattr(main, "_load_runtime_policy", lambda force_refresh=False: ({}, "policy-v1:test"))

    main.app.dependency_overrides[main.require_firebase_auth] = lambda: {"uid": "test"}
    main.app.dependency_overrides[main.require_schema_version] = lambda: None

    payload = {
        "profile": {
            "displayName": "Test",
            "age": 25,
            "heightCm": 160,
            "weightKg": 60,
            "activityLevel": "Lightly Active",
            "goal": "General Health",
            "dietaryRestrictions": [],
            "allergies": [],
            "pantryItems": []
        },
        "days": 7,
        "mealsPerDay": 3
    }

    try:
        with TestClient(main.app) as client:
            missing = client.post("/generate-plan", json=payload)
            allowed = client.post("/generate-plan", json=payload, headers={"X-Firebase-AppCheck": "app-check-token"})
        assert missing.status_code == 401
        assert allowed.status_code == 200
    finally:
        main.app.dependency_overrides = {}


def test_plan_job_requires_app_check_when_enforced(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "true")
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])
    main.app.dependency_overrides[main.require_firebase_auth] = lambda: {"uid": "test"}

    try:
        with TestClient(main.app) as client:
            missing = client.get("/plan-jobs/job-1")
            invalid = client.get("/plan-jobs/job-1", headers={"X-Firebase-AppCheck": "bad-token"})
        assert missing.status_code == 401
        assert invalid.status_code == 401
    finally:
        main.app.dependency_overrides = {}


def test_mobile_operator_access_requires_app_check_when_enforced(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "true")
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])
    main.app.dependency_overrides[main.require_firebase_auth] = lambda: {
        "uid": "ops-mobile-1",
        "email": "ops-mobile@example.com",
        "email_verified": True,
    }

    try:
        with TestClient(main.app) as client:
            missing = client.get("/mobile/operator/access")
            invalid = client.get("/mobile/operator/access", headers={"X-Firebase-AppCheck": "bad-token"})
        assert missing.status_code == 401
        assert invalid.status_code == 401
    finally:
        main.app.dependency_overrides = {}


def test_anonymous_firebase_user_requires_app_check_even_when_global_enforcement_disabled(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "false")
    monkeypatch.delenv("FIREBASE_AUTH_DISABLED", raising=False)
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])
    monkeypatch.setattr(
        main.auth,
        "verify_id_token",
        lambda token, check_revoked=True: {
            "uid": "anon-user-1",
            "firebase": {"sign_in_provider": "anonymous"},
        },
    )

    def fake_verify_app_check(token: str):
        if token != "valid-anon-app-check":
            raise ValueError("bad app check token")
        return {"app_id": "pcosina-web-demo"}

    monkeypatch.setattr(main.app_check, "verify_token", fake_verify_app_check)

    try:
        main.require_firebase_auth(authorization="Bearer anon-id-token", x_firebase_appcheck=None)
        assert False, "Expected HTTPException for missing App Check token"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401
        assert "Missing Firebase App Check token" in str(getattr(exc, "detail", ""))

    try:
        main.require_firebase_auth(authorization="Bearer anon-id-token", x_firebase_appcheck="bad-token")
        assert False, "Expected HTTPException for invalid App Check token"
    except Exception as exc:
        assert getattr(exc, "status_code", None) == 401
        assert "Invalid Firebase App Check token" in str(getattr(exc, "detail", ""))

    decoded = main.require_firebase_auth(
        authorization="Bearer anon-id-token",
        x_firebase_appcheck="valid-anon-app-check",
    )
    assert decoded["uid"] == "anon-user-1"


def test_non_anonymous_firebase_user_skips_app_check_when_global_enforcement_disabled(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "false")
    monkeypatch.delenv("FIREBASE_AUTH_DISABLED", raising=False)
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])
    monkeypatch.setattr(
        main.auth,
        "verify_id_token",
        lambda token, check_revoked=True: {
            "uid": "tester-1",
            "firebase": {"sign_in_provider": "google.com"},
        },
    )

    def fail_verify(_token: str):
        raise AssertionError("App Check verifier should not run for non-anonymous staging tester")

    monkeypatch.setattr(main.app_check, "verify_token", fail_verify)

    decoded = main.require_firebase_auth(authorization="Bearer tester-id-token", x_firebase_appcheck=None)
    assert decoded["uid"] == "tester-1"


def test_generate_plan_enforces_app_check_for_anonymous_but_not_named_staging_users(monkeypatch):
    monkeypatch.setenv("PCOSINA_ENFORCE_APP_CHECK", "false")
    monkeypatch.delenv("FIREBASE_AUTH_DISABLED", raising=False)
    monkeypatch.setattr(main.firebase_admin, "_apps", [object()])

    def fake_verify_id_token(token: str, check_revoked: bool = True):
        if token == "anon-token":
            return {"uid": "anon-1", "firebase": {"sign_in_provider": "anonymous"}}
        return {"uid": "tester-1", "firebase": {"sign_in_provider": "password"}}

    monkeypatch.setattr(main.auth, "verify_id_token", fake_verify_id_token)
    monkeypatch.setattr(
        main.app_check,
        "verify_token",
        lambda token: {"app_id": "pcosina-web"} if token == "good-appcheck" else (_ for _ in ()).throw(ValueError("bad")),
    )
    monkeypatch.setattr(main, "solve_meal_plan", lambda _request, _recipes, weight_set=None, policy=None: (None, "Infeasible", None))
    monkeypatch.setattr(main.database, "get_all_recipes", lambda: [])
    monkeypatch.setattr(main, "_load_runtime_policy", lambda force_refresh=False: ({}, "policy-v1:test"))

    main.app.dependency_overrides[main.require_schema_version] = lambda: None
    payload = {
        "profile": {
            "displayName": "Test",
            "age": 25,
            "heightCm": 160,
            "weightKg": 60,
            "activityLevel": "Lightly Active",
            "goal": "General Health",
            "dietaryRestrictions": [],
            "allergies": [],
            "pantryItems": [],
        },
        "days": 7,
        "mealsPerDay": 3,
    }

    try:
        with TestClient(main.app) as client:
            anon_missing = client.post(
                "/generate-plan",
                json=payload,
                headers={"Authorization": "Bearer anon-token"},
            )
            anon_invalid = client.post(
                "/generate-plan",
                json=payload,
                headers={"Authorization": "Bearer anon-token", "X-Firebase-AppCheck": "bad"},
            )
            anon_allowed = client.post(
                "/generate-plan",
                json=payload,
                headers={"Authorization": "Bearer anon-token", "X-Firebase-AppCheck": "good-appcheck"},
            )
            tester_allowed = client.post(
                "/generate-plan",
                json=payload,
                headers={"Authorization": "Bearer tester-token"},
            )
        assert anon_missing.status_code == 401
        assert "app check" in anon_missing.json()["detail"].lower()
        assert anon_invalid.status_code == 401
        assert "app check" in anon_invalid.json()["detail"].lower()
        assert anon_allowed.status_code == 200
        assert tester_allowed.status_code == 200
    finally:
        main.app.dependency_overrides = {}
