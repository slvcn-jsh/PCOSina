"""Exercise the configured application middleware without hosted data or auth."""
import os
import subprocess
import sys
from pathlib import Path

import pytest


ROOT = Path(__file__).resolve().parents[1]
PREVIEW = "https://pcosina.joshuasalvacion.dev"


def _run_app(code, tmp_path, **configuration):
    env = dict(os.environ)
    for name in (
        "DATABASE_URL", "FIREBASE_SERVICE_ACCOUNT_JSON", "GOOGLE_APPLICATION_CREDENTIALS",
        "SENTRY_DSN", "PCOSINA_REDIS_URL", "RENDER", "FIREBASE_AUTH_DISABLED",
    ):
        env.pop(name, None)
    env.update({
        "PCOSINA_ENV": "production",
        "PCOSINA_CORS_ORIGINS": "",
        "PCOSINA_CORS_EXTRA_ORIGINS": PREVIEW,
        "PCOSINA_ALLOWED_HOSTS": "testserver",
        "PCOSINA_DB_NAME": str(tmp_path / "cors.sqlite3"),
        "PCOSINA_QUEUE_BACKEND": "db",
        "PCOSINA_RATE_LIMIT_BACKEND": "memory",
        "PCOSINA_ENFORCE_APP_CHECK": "true",
        "FIREBASE_CREDENTIALS_PATH": str(tmp_path / "unused-credentials.json"),
        **configuration,
    })
    return subprocess.run(
        [sys.executable, "-c", code], cwd=ROOT, env=env,
        capture_output=True, text=True, timeout=45,
    )


def test_additional_preview_preserves_origins_and_authentication(tmp_path):
    result = _run_app('''
import firebase_admin
from fastapi.testclient import TestClient
import main

assert main.cors_origins == ["https://existing.example", "https://pcosina.joshuasalvacion.dev"]
assert main.cors_origin_regex is None
client = TestClient(main.app)
for origin in main.cors_origins:
    response = client.options("/recipes/swap-plan", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "Authorization,X-Firebase-AppCheck,X-PCOSINA-Schema-Version",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
response = client.options("/recipes/swap-plan", headers={
    "Origin": "https://unrelated.example", "Access-Control-Request-Method": "POST",
})
assert response.status_code == 400
assert "access-control-allow-origin" not in response.headers

# Initialize only a disposable Firebase app; no credentials or verification
# network calls are needed for the real dependencies' missing-header checks.
firebase_admin.initialize_app(options={"projectId": "cors-test"})
response = client.post("/recipes/swap-plan", json={}, headers={"Origin": main.cors_origins[-1]})
assert response.status_code == 401
assert response.json()["detail"] == "Missing or invalid Authorization header"
assert response.headers["access-control-allow-origin"] == main.cors_origins[-1]
main.auth.verify_id_token = lambda *args, **kwargs: {"uid": "cors-test"}
response = client.post("/recipes/swap-plan", json={}, headers={
    "Origin": main.cors_origins[-1], "Authorization": "Bearer disposable-test-token",
})
assert response.status_code == 401
assert response.json()["detail"] == "Missing Firebase App Check token"
''', tmp_path, PCOSINA_CORS_ORIGINS="https://existing.example/,https://existing.example",
        PCOSINA_CORS_EXTRA_ORIGINS=f" {PREVIEW}/, {PREVIEW} ")
    assert result.returncode == 0, result.stderr


def test_additional_preview_preserves_development_lan_regex(tmp_path):
    result = _run_app('''
from fastapi.testclient import TestClient
import main
assert main.cors_origin_regex is not None
client = TestClient(main.app)
for origin in ["http://192.168.1.10:5173", "https://pcosina.joshuasalvacion.dev"]:
    response = client.options("/recipes/plan", headers={
        "Origin": origin, "Access-Control-Request-Method": "POST",
    })
    assert response.status_code == 200
    assert response.headers["access-control-allow-origin"] == origin
''', tmp_path, PCOSINA_ENV="development")
    assert result.returncode == 0, result.stderr


@pytest.mark.parametrize("origin", ["*", "https://*.example", "https://example.com/app", "https://user:pass@example.com"])
def test_additional_origins_reject_wildcards_paths_and_credentials(tmp_path, origin):
    result = _run_app("import main", tmp_path, PCOSINA_CORS_EXTRA_ORIGINS=origin)
    assert result.returncode != 0
    assert "PCOSINA_CORS_EXTRA_ORIGINS must contain exact HTTP(S) origins" in result.stderr
